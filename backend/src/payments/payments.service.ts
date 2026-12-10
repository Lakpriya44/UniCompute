import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  BadGatewayException,
} from '@nestjs/common';
import Stripe from 'stripe';
import { KeyedMutex } from '../common/async-lock';
import { getConfig } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { findPackage } from '../wallet/credit-packages';
import { WalletService } from '../wallet/wallet.service';
import { PayPalClient } from './paypal.client';

export interface PaymentView {
  id: string;
  provider: string;
  credits: number;
  amountCents: number;
  currency: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
}

const toView = (p: any): PaymentView => ({
  id: p.id,
  provider: p.provider,
  credits: p.credits,
  amountCents: p.amountCents,
  currency: p.currency,
  status: p.status,
  createdAt: p.createdAt instanceof Date ? p.createdAt.toISOString() : String(p.createdAt),
  completedAt: p.completedAt ? new Date(p.completedAt).toISOString() : null,
});

const centsOf = (value: string | number) => Math.round(Number(value) * 100);

@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);
  private readonly locks = new KeyedMutex();
  private stripeClient: Stripe | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly wallet: WalletService,
    private readonly paypal: PayPalClient
  ) {}

  // ------------------------------------------------------------------ shared
  async list(userId: string): Promise<PaymentView[]> {
    const rows = await this.prisma.payment.findMany({ where: { userId }, orderBy: { createdAt: 'desc' } });
    return rows.map(toView);
  }

  private async createPending(userId: string, provider: 'STRIPE' | 'PAYPAL', credits: number) {
    const pkg = findPackage(credits);
    if (!pkg) throw new BadRequestException('Unknown credit package.');
    return this.prisma.payment.create({
      data: { userId, provider, credits: pkg.credits, amountCents: pkg.priceCents, currency: getConfig().currency, status: 'PENDING' },
    });
  }

  private async markFailed(paymentId: string) {
    await this.prisma.payment.updateMany({ where: { id: paymentId, status: 'PENDING' }, data: { status: 'FAILED' } });
  }

  /**
   * Idempotent: safe to call from the webhook, the capture endpoint and retries.
   * The unique CreditGrant.paymentId column guarantees credits are granted at most once even across processes.
   */
  async completePayment(paymentId: string): Promise<any> {
    return this.locks.run(paymentId, async () => {
      const payment = await this.prisma.payment.findUnique({ where: { id: paymentId } });
      if (!payment) throw new NotFoundException('Payment not found.');
      if (payment.status === 'COMPLETED') return payment;
      try {
        await this.wallet.grant(payment.userId, payment.credits, 'TOPUP', {
          paymentId: payment.id,
          note: `${payment.provider} purchase`,
        });
      } catch (err: any) {
        if (err?.code !== 'P2002') throw err; // already granted by a concurrent call
      }
      this.logger.log(`Payment ${payment.id} completed: +${payment.credits} credits for user ${payment.userId}`);
      return this.prisma.payment.update({ where: { id: payment.id }, data: { status: 'COMPLETED', completedAt: new Date() } });
    });
  }

  // ------------------------------------------------------------------ Stripe
  private stripe(): Stripe {
    const { secretKey, webhookSecret } = getConfig().stripe;
    if (!secretKey && !webhookSecret) throw new ServiceUnavailableException('Stripe is not configured.');
    return (this.stripeClient ??= new Stripe(secretKey ?? 'sk_unconfigured'));
  }

  async createStripeCheckout(userId: string, credits: number) {
    if (!getConfig().stripe.secretKey) throw new ServiceUnavailableException('Stripe is not configured.');
    const payment = await this.createPending(userId, 'STRIPE', credits);
    const { frontendUrl } = getConfig();
    try {
      const session = await this.stripe().checkout.sessions.create({
        mode: 'payment',
        client_reference_id: payment.id,
        metadata: { paymentId: payment.id, userId },
        line_items: [
          {
            quantity: 1,
            price_data: {
              currency: payment.currency.toLowerCase(),
              unit_amount: payment.amountCents,
              product_data: { name: `${payment.credits} UniCompute credits` },
            },
          },
        ],
        success_url: `${frontendUrl}/credits?payment=success&provider=stripe`,
        cancel_url: `${frontendUrl}/credits?payment=cancelled&provider=stripe`,
      });
      await this.prisma.payment.update({ where: { id: payment.id }, data: { providerRef: session.id } });
      return { paymentId: payment.id, checkoutUrl: session.url };
    } catch (err) {
      await this.markFailed(payment.id);
      this.logger.error(`Stripe checkout failed: ${err instanceof Error ? err.message : err}`);
      throw new BadGatewayException('Could not start the Stripe checkout.');
    }
  }

  async handleStripeWebhook(rawBody: Buffer, signature: string | undefined) {
    const secret = getConfig().stripe.webhookSecret;
    if (!secret) throw new ServiceUnavailableException('Stripe webhook is not configured.');
    if (!signature) throw new BadRequestException('Missing Stripe signature.');

    let event: Stripe.Event;
    try {
      event = this.stripe().webhooks.constructEvent(rawBody, signature, secret);
    } catch {
      throw new BadRequestException('Invalid Stripe signature.');
    }

    if (event.type.startsWith('checkout.session.')) {
      const session = event.data.object as Stripe.Checkout.Session;
      const paymentId = session.metadata?.paymentId ?? session.client_reference_id ?? undefined;
      const payment = paymentId ? await this.prisma.payment.findUnique({ where: { id: paymentId } }) : null;
      if (!payment || payment.provider !== 'STRIPE') {
        this.logger.warn(`Stripe event ${event.id} references an unknown payment`);
        return { received: true };
      }

      if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded') {
        const amountOk = session.amount_total === payment.amountCents && session.currency?.toUpperCase() === payment.currency;
        if (session.payment_status === 'paid' && amountOk) {
          await this.completePayment(payment.id);
        } else if (session.payment_status === 'paid') {
          this.logger.error(`Stripe amount mismatch for payment ${payment.id}; not crediting`);
        } // 'unpaid' = async method still processing; wait for async_payment_succeeded
      } else if (event.type === 'checkout.session.expired' || event.type === 'checkout.session.async_payment_failed') {
        await this.markFailed(payment.id);
      }
    }
    return { received: true };
  }

  // ------------------------------------------------------------------ PayPal
  async createPayPalOrder(userId: string, credits: number) {
    const payment = await this.createPending(userId, 'PAYPAL', credits);
    const { frontendUrl } = getConfig();
    const res = await this.paypal.createOrder(
      {
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: payment.id,
            custom_id: payment.id,
            description: `${payment.credits} UniCompute credits`,
            amount: { currency_code: payment.currency, value: (payment.amountCents / 100).toFixed(2) },
          },
        ],
        payment_source: {
          paypal: {
            experience_context: {
              brand_name: 'UniCompute',
              user_action: 'PAY_NOW',
              return_url: `${frontendUrl}/credits?provider=paypal&paymentId=${payment.id}`,
              cancel_url: `${frontendUrl}/credits?payment=cancelled&provider=paypal`,
            },
          },
        },
      },
      payment.id
    );
    if (!res.ok || !res.data?.id) {
      await this.markFailed(payment.id);
      this.logger.error(`PayPal create order failed (${res.status})`);
      throw new BadGatewayException('Could not start the PayPal checkout.');
    }
    const link = (res.data.links ?? []).find((l: any) => l.rel === 'payer-action' || l.rel === 'approve');
    await this.prisma.payment.update({ where: { id: payment.id }, data: { providerRef: res.data.id } });
    return { paymentId: payment.id, orderId: res.data.id, approvalUrl: link?.href ?? null };
  }

  /** Called by the frontend after PayPal redirects back (user must own the order). */
  async capturePayPalOrder(userId: string, orderId: string): Promise<PaymentView> {
    const payment = await this.prisma.payment.findFirst({ where: { providerRef: orderId, userId, provider: 'PAYPAL' } });
    if (!payment) throw new NotFoundException('PayPal order not found.');
    return toView(await this.capturePayPalPayment(payment));
  }

  private async capturePayPalPayment(payment: any): Promise<any> {
    if (payment.status === 'COMPLETED') return payment;
    const res = await this.paypal.captureOrder(payment.providerRef, payment.id);

    let amountValue: string | undefined;
    let currency: string | undefined;
    let completed = false;

    if (res.ok && res.data?.status === 'COMPLETED') {
      const capture = res.data.purchase_units?.[0]?.payments?.captures?.[0];
      completed = capture?.status === 'COMPLETED';
      amountValue = capture?.amount?.value;
      currency = capture?.amount?.currency_code;
    } else if (!res.ok && (res.data?.details ?? []).some((d: any) => d.issue === 'ORDER_ALREADY_CAPTURED')) {
      const order = await this.paypal.getOrder(payment.providerRef);
      completed = order.ok && order.data?.status === 'COMPLETED';
      amountValue = order.data?.purchase_units?.[0]?.amount?.value;
      currency = order.data?.purchase_units?.[0]?.amount?.currency_code;
    } else if (res.ok) {
      return payment; // e.g. capture PENDING (review); the webhook completes it later
    }

    if (!completed) {
      await this.markFailed(payment.id);
      throw new BadRequestException('PayPal did not complete this payment.');
    }
    if (centsOf(amountValue ?? 'NaN') !== payment.amountCents || currency !== payment.currency) {
      this.logger.error(`PayPal amount mismatch for payment ${payment.id}; not crediting`);
      await this.markFailed(payment.id);
      throw new BadRequestException('PayPal payment amount did not match.');
    }
    return this.completePayment(payment.id);
  }

  async handlePayPalWebhook(headers: Record<string, string | string[] | undefined>, event: any) {
    if (!(await this.paypal.verifyWebhook(headers, event))) throw new BadRequestException('Invalid PayPal webhook signature.');

    const type: string = event?.event_type ?? '';
    const resource = event?.resource ?? {};
    const orderId: string | undefined =
      type === 'CHECKOUT.ORDER.APPROVED' ? resource.id : resource.supplementary_data?.related_ids?.order_id;
    const payment = orderId ? await this.prisma.payment.findFirst({ where: { providerRef: orderId, provider: 'PAYPAL' } }) : null;
    if (!payment) return { received: true };

    if (type === 'CHECKOUT.ORDER.APPROVED') {
      // Buyer approved but may never return to our site: capture server-side.
      await this.capturePayPalPayment(payment).catch((e) => this.logger.warn(`Capture from webhook failed: ${e?.message}`));
    } else if (type === 'PAYMENT.CAPTURE.COMPLETED') {
      if (centsOf(resource.amount?.value ?? 'NaN') === payment.amountCents && resource.amount?.currency_code === payment.currency) {
        await this.completePayment(payment.id);
      } else {
        this.logger.error(`PayPal capture amount mismatch for payment ${payment.id}; not crediting`);
      }
    } else if (type === 'PAYMENT.CAPTURE.DENIED' || type === 'PAYMENT.CAPTURE.DECLINED') {
      await this.markFailed(payment.id);
    }
    return { received: true };
  }
}
