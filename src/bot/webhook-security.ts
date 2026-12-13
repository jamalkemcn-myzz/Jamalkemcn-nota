import crypto from 'node:crypto';
import type { Update } from 'grammy/types';

export const MAX_WEBHOOK_BODY_BYTES = 524_288; // 512 KB

export function verifyTelegramWebhookSecret(
  headerValue: string | string[] | undefined,
  expectedSecret: string
): boolean {
  if (typeof headerValue !== 'string' || !expectedSecret) {
    return false;
  }

  const providedBuf = Buffer.from(headerValue, 'utf8');
  const expectedBuf = Buffer.from(expectedSecret, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function isValidTelegramUpdate(payload: unknown): payload is Update {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return false;
  }
  const obj = payload as Record<string, unknown>;
  return typeof obj.update_id === 'number' && Number.isInteger(obj.update_id);
}
