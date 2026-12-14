import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { getConfig } from '../config/config';

export interface PayPalResponse {
  ok: boolean;
  status: number;
  data: any;
}

/** Thin PayPal REST client (Orders v2 + webhook verification) using Node's built-in fetch. */
@Injectable()
export class PayPalClient {
  private readonly logger = new Logger(PayPalClient.name);
  private token: { value: string; expiresAt: number } | null = null;

  private config() {
    const c = getConfig().paypal;
    if (!c.clientId || !c.clientSecret) throw new ServiceUnavailableException('PayPal is not configured.');
    return c as { clientId: string; clientSecret: string; webhookId?: string; baseUrl: string };
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 30_000) return this.token.value;
    const c = this.config();
    const res = await fetch(`${c.baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${c.clientId}:${c.clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || !data.access_token) {
      this.logger.error(`PayPal auth failed (${res.status})`);
      throw new ServiceUnavailableException('Could not authenticate with PayPal.');
    }
    this.token = { value: data.access_token, expiresAt: Date.now() + (Number(data.expires_in) || 300) * 1000 };
    return this.token.value;
  }

  async request(method: string, path: string, body?: unknown, requestId?: string): Promise<PayPalResponse> {
    const c = this.config();
    const res = await fetch(`${c.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await this.accessToken()}`,
        'Content-Type': 'application/json',
        ...(requestId ? { 'PayPal-Request-Id': requestId } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  }

  createOrder(body: unknown, requestId: string) {
    return this.request('POST', '/v2/checkout/orders', body, requestId);
  }
  captureOrder(orderId: string, requestId: string) {
    return this.request('POST', `/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`, {}, requestId);
  }
  getOrder(orderId: string) {
    return this.request('GET', `/v2/checkout/orders/${encodeURIComponent(orderId)}`);
  }

  async verifyWebhook(headers: Record<string, string | string[] | undefined>, event: unknown): Promise<boolean> {
    const c = this.config();
    if (!c.webhookId) throw new ServiceUnavailableException('PayPal webhook is not configured.');
    const h = (name: string) => String(headers[name] ?? '');
    const res = await this.request('POST', '/v1/notifications/verify-webhook-signature', {
      auth_algo: h('paypal-auth-algo'),
      cert_url: h('paypal-cert-url'),
      transmission_id: h('paypal-transmission-id'),
      transmission_sig: h('paypal-transmission-sig'),
      transmission_time: h('paypal-transmission-time'),
      webhook_id: c.webhookId,
      webhook_event: event,
    });
    return res.ok && res.data?.verification_status === 'SUCCESS';
  }
}
