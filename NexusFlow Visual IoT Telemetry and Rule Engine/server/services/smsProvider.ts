import type { SmsProviderStatus } from '../../shared/types.ts';
import { resolveSafeWebhookTarget } from '../middleware/validation.ts';

export interface SmsDispatchRequest {
  to: string;
  message: string;
  metadata?: Record<string, unknown>;
}

export interface SmsDispatchResult {
  delivered: boolean;
  mode: 'simulated' | 'live_provider';
  detail: string;
  error?: string;
}

export interface SmsProviderAdapter {
  getStatus(): SmsProviderStatus;
  send(req: SmsDispatchRequest): Promise<SmsDispatchResult>;
}

class ConfiguredSmsProvider implements SmsProviderAdapter {
  private getWebhookUrl(): string {
    return (process.env.SMS_WEBHOOK_URL ?? '').trim();
  }

  getStatus(): SmsProviderStatus {
    const webhookUrl = this.getWebhookUrl();
    if (webhookUrl) {
      return {
        mode: 'live_webhook',
        configured: true,
        description:
          'Live SMS webhook adapter configured via SMS_WEBHOOK_URL (server-side dispatch).',
      };
    }
    return {
      mode: 'simulated',
      configured: false,
      description:
        'Safe Simulated Mode active (SMS_WEBHOOK_URL not configured). Alerts are recorded locally without external carrier charges.',
    };
  }

  async send(req: SmsDispatchRequest): Promise<SmsDispatchResult> {
    const webhookUrl = this.getWebhookUrl();
    if (!webhookUrl) {
      return {
        delivered: false,
        mode: 'simulated',
        detail: `Simulated SMS recorded for ${req.to} (no live SMS provider configured).`,
      };
    }

    const safeCheck = await resolveSafeWebhookTarget(webhookUrl);
    if (!safeCheck.safe) {
      return {
        delivered: false,
        mode: 'live_provider',
        detail: `SMS provider blocked: ${safeCheck.reason ?? 'restricted URL'}`,
        error: safeCheck.reason,
      };
    }

    try {
      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: req.to,
          message: req.message,
          metadata: req.metadata,
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) {
        return {
          delivered: false,
          mode: 'live_provider',
          detail: `SMS provider returned HTTP ${res.status}`,
          error: `HTTP ${res.status}`,
        };
      }
      return {
        delivered: true,
        mode: 'live_provider',
        detail: `Dispatched via SMS webhook (HTTP ${res.status})`,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        delivered: false,
        mode: 'live_provider',
        detail: `SMS dispatch error: ${msg}`,
        error: msg,
      };
    }
  }
}

export const smsProvider: SmsProviderAdapter = new ConfiguredSmsProvider();
