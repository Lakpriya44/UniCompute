import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import Stripe from 'stripe';
import * as request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, registerUser } from './helpers/create-app';

describe('Payments, wallet top-ups (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const api = () => request(app.getHttpServer());
  const stripe = new Stripe('sk_test_dummy');

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });
  afterAll(async () => {
    await app.close();
  });
  afterEach(() => jest.restoreAllMocks());

  const balance = async (auth: Record<string, string>) => (await api().get('/api/v1/wallet').set(auth).expect(200)).body.credits.available;

  describe('demo top-up', () => {
    it('adds credits for valid package sizes only', async () => {
      const u = await registerUser(app);
      const res = await api().post('/api/v1/wallet/demo-topup').set(u.auth).send({ amount: 100 }).expect(201);
      expect(res.body.credits.available).toBe(350);
      await api().post('/api/v1/wallet/demo-topup').set(u.auth).send({ amount: 123 }).expect(400);
    });

    it('is forbidden when ENABLE_DEMO_TOPUP is false', async () => {
      const u = await registerUser(app);
      process.env.ENABLE_DEMO_TOPUP = 'false';
      try {
        await api().post('/api/v1/wallet/demo-topup').set(u.auth).send({ amount: 100 }).expect(403);
      } finally {
        process.env.ENABLE_DEMO_TOPUP = 'true';
      }
    });

    it('lists the purchasable packages', async () => {
      const u = await registerUser(app);
      const res = await api().get('/api/v1/wallet/packages').set(u.auth).expect(200);
      expect(res.body.map((p: any) => p.credits)).toEqual([100, 250, 500]);
      expect(res.body[0].currency).toBe('USD');
    });
  });

  describe('Stripe webhook', () => {
    const makeEvent = (paymentId: string, over: Record<string, unknown> = {}, type = 'checkout.session.completed') =>
      JSON.stringify({
        id: `evt_${Math.random().toString(36).slice(2)}`,
        object: 'event',
        type,
        data: {
          object: {
            id: 'cs_test_1',
            object: 'checkout.session',
            payment_status: 'paid',
            amount_total: 1100,
            currency: 'usd',
            metadata: { paymentId },
            ...over,
          },
        },
      });
    const sign = (payload: string) => stripe.webhooks.generateTestHeaderString({ payload, secret: 'whsec_test_secret' });
    const post = (payload: string, signature: string) =>
      api().post('/api/v1/payments/stripe/webhook').set('Content-Type', 'application/json').set('stripe-signature', signature).send(payload);
    const pending = (userId: string, providerRef = 'cs_test_1') =>
      prisma.payment.create({
        data: { userId, provider: 'STRIPE', providerRef, credits: 250, amountCents: 1100, currency: 'USD', status: 'PENDING' },
      });

    it('credits the user once, even if Stripe retries the event', async () => {
      const u = await registerUser(app);
      const p = await pending(u.user.id, `cs_${Date.now()}_a`);
      const payload = makeEvent(p.id);

      await post(payload, sign(payload)).expect(200);
      expect(await balance(u.auth)).toBe(500);
      await post(payload, sign(payload)).expect(200);
      const second = makeEvent(p.id); // different event id, same payment
      await post(second, sign(second)).expect(200);
      expect(await balance(u.auth)).toBe(500);

      const payments = await api().get('/api/v1/payments').set(u.auth).expect(200);
      expect(payments.body[0].status).toBe('COMPLETED');
      const grants = (await api().get('/api/v1/wallet').set(u.auth)).body.grants;
      expect(grants.filter((g: any) => g.kind === 'Credit purchase')).toHaveLength(1);
    });

    it('rejects a bad signature or missing signature and credits nothing', async () => {
      const u = await registerUser(app);
      const p = await pending(u.user.id, `cs_${Date.now()}_b`);
      const payload = makeEvent(p.id);
      await post(payload, 't=1,v1=deadbeef').expect(400);
      await api().post('/api/v1/payments/stripe/webhook').set('Content-Type', 'application/json').send(payload).expect(400);
      expect(await balance(u.auth)).toBe(250);
    });

    it('does not credit when the paid amount differs from the package price', async () => {
      const u = await registerUser(app);
      const p = await pending(u.user.id, `cs_${Date.now()}_c`);
      const payload = makeEvent(p.id, { amount_total: 100 });
      await post(payload, sign(payload)).expect(200);
      expect(await balance(u.auth)).toBe(250);
    });

    it('marks the payment failed when the session expires', async () => {
      const u = await registerUser(app);
      const p = await pending(u.user.id, `cs_${Date.now()}_d`);
      const payload = makeEvent(p.id, { payment_status: 'unpaid' }, 'checkout.session.expired');
      await post(payload, sign(payload)).expect(200);
      expect((await prisma.payment.findUnique({ where: { id: p.id } })).status).toBe('FAILED');
      expect(await balance(u.auth)).toBe(250);
    });
  });

  describe('PayPal', () => {
    const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

    function mockPayPal(captureAmount = '11.00') {
      const calls: { url: string; body?: any }[] = [];
      jest.spyOn(global, 'fetch').mockImplementation(async (input: any, init?: any) => {
        const url = String(input);
        calls.push({ url, body: init?.body && url.includes('/v2/') ? JSON.parse(init.body) : undefined });
        if (url.endsWith('/v1/oauth2/token')) return json({ access_token: 'tok', expires_in: 3600 });
        if (url.endsWith('/v2/checkout/orders')) {
          // Unique per order: Payment.providerRef is unique, and the database outlives a single test run.
          return json({ id: `ORDER-${randomUUID()}`, links: [{ rel: 'payer-action', href: 'https://paypal.test/approve' }] });
        }
        if (url.endsWith('/capture')) {
          return json({
            status: 'COMPLETED',
            purchase_units: [{ payments: { captures: [{ status: 'COMPLETED', amount: { value: captureAmount, currency_code: 'USD' } }] } }],
          });
        }
        return json({}, 404);
      });
      return calls;
    }

    it('creates an order, captures it server-side and credits once', async () => {
      const u = await registerUser(app);
      const calls = mockPayPal();

      const order = await api().post('/api/v1/payments/paypal/order').set(u.auth).send({ credits: 250 }).expect(201);
      expect(order.body.approvalUrl).toBe('https://paypal.test/approve');
      const sent = calls.find((c) => c.url.endsWith('/v2/checkout/orders'))!.body;
      expect(sent.purchase_units[0].amount).toEqual({ currency_code: 'USD', value: '11.00' });

      const captured = await api().post('/api/v1/payments/paypal/capture').set(u.auth).send({ orderId: order.body.orderId }).expect(200);
      expect(captured.body.status).toBe('COMPLETED');
      expect(await balance(u.auth)).toBe(500);

      await api().post('/api/v1/payments/paypal/capture').set(u.auth).send({ orderId: order.body.orderId }).expect(200);
      expect(await balance(u.auth)).toBe(500);
    });

    it('does not let another user capture someone else\'s order', async () => {
      const alice = await registerUser(app);
      const mallory = await registerUser(app);
      mockPayPal();
      const order = await api().post('/api/v1/payments/paypal/order').set(alice.auth).send({ credits: 100 }).expect(201);
      await api().post('/api/v1/payments/paypal/capture').set(mallory.auth).send({ orderId: order.body.orderId }).expect(404);
      expect(await balance(mallory.auth)).toBe(250);
    });

    it('does not credit when PayPal reports a different amount', async () => {
      const u = await registerUser(app);
      mockPayPal('1.00');
      const order = await api().post('/api/v1/payments/paypal/order').set(u.auth).send({ credits: 250 }).expect(201);
      await api().post('/api/v1/payments/paypal/capture').set(u.auth).send({ orderId: order.body.orderId }).expect(400);
      expect(await balance(u.auth)).toBe(250);
    });

    it('rejects unknown credit packages', async () => {
      const u = await registerUser(app);
      await api().post('/api/v1/payments/paypal/order').set(u.auth).send({ credits: 7 }).expect(400);
      await api().post('/api/v1/payments/stripe/checkout').set(u.auth).send({ credits: 7 }).expect(400);
    });

    it('rejects webhook calls whose signature PayPal does not verify', async () => {
      jest.spyOn(global, 'fetch').mockImplementation(async (input: any) =>
        String(input).endsWith('/v1/oauth2/token')
          ? json({ access_token: 'tok', expires_in: 3600 })
          : json({ verification_status: 'FAILURE' })
      );
      await api().post('/api/v1/payments/paypal/webhook').send({ event_type: 'PAYMENT.CAPTURE.COMPLETED', resource: {} }).expect(400);
    });
  });
});
