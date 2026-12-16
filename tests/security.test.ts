import assert from 'node:assert/strict';
import test from 'node:test';
import type { VercelRequest, VercelResponse } from '../src/types/vercel.js';
import { handleWebhookRequest } from '../api/webhook.js';
import { verifyTelegramWebhookSecret, isValidTelegramUpdate } from '../src/bot/webhook-security.js';
import { parseBotEnv } from '../src/config/env.js';
import { escapeHtml, escapeXml } from '../src/utils/escape-html.js';
import { redactForLog } from '../src/utils/redaction.js';
import {
  safeCallbackData,
  normalizeTransactionId,
  normalizeSearchKeyword,
  parseDateRangeInput,
} from '../src/utils/validation.js';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;

  const res = {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return res;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: unknown) {
      body = payload;
      return res;
    },
  } as unknown as VercelResponse;

  return {
    res,
    getStatus: () => statusCode,
    getBody: () => body,
    getHeaders: () => headers,
  };
}

test('verifyTelegramWebhookSecret uses constant-time check and rejects length mismatch', () => {
  const expected = 'super_secret_webhook_token_12345';
  assert.equal(verifyTelegramWebhookSecret(expected, expected), true);
  assert.equal(verifyTelegramWebhookSecret('short', expected), false);
  assert.equal(verifyTelegramWebhookSecret('super_secret_webhook_token_12346', expected), false);
  assert.equal(verifyTelegramWebhookSecret(undefined, expected), false);
  assert.equal(verifyTelegramWebhookSecret(['a', 'b'], expected), false);
});

test('handleWebhookRequest rejects non-POST with 405 and bad secret with 401', async () => {
  const getMock = createMockRes();
  await handleWebhookRequest(
    { method: 'GET', headers: {} } as unknown as VercelRequest,
    getMock.res,
    { expectedSecret: 'secret_1234567890123456' }
  );
  assert.equal(getMock.getStatus(), 405);

  const unauthMock = createMockRes();
  await handleWebhookRequest(
    {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'wrong_secret_123456789' },
      body: { update_id: 1 },
    } as unknown as VercelRequest,
    unauthMock.res,
    { expectedSecret: 'secret_1234567890123456' }
  );
  assert.equal(unauthMock.getStatus(), 401);
});

test('handleWebhookRequest rejects invalid update body with 400', async () => {
  const badBodyMock = createMockRes();
  await handleWebhookRequest(
    {
      method: 'POST',
      headers: { 'x-telegram-bot-api-secret-token': 'secret_1234567890123456' },
      body: { hello: 'world' },
    } as unknown as VercelRequest,
    badBodyMock.res,
    { expectedSecret: 'secret_1234567890123456' }
  );
  assert.equal(badBodyMock.getStatus(), 400);
  assert.equal(isValidTelegramUpdate({ update_id: 100 }), true);
  assert.equal(isValidTelegramUpdate({ update_id: '100' }), false);
});

test('parseBotEnv enforces HTTPS in production and blocks metadata SSRF hosts', () => {
  assert.throws(() =>
    parseBotEnv({
      TELEGRAM_BOT_TOKEN: '123456:ABCDEF123456',
      TELEGRAM_BOT_USERNAME: 'pulsasync_nota_bot',
      TELEGRAM_WEBHOOK_SECRET: 'webhook_secret_1234567890',
      PULSASYNC_API_URL: 'http://api.pulsasync.example.com',
      PULSASYNC_RECEIPT_API_SECRET: 'internal_secret_1234567890',
      NODE_ENV: 'production',
    })
  );

  assert.throws(() =>
    parseBotEnv({
      TELEGRAM_BOT_TOKEN: '123456:ABCDEF123456',
      TELEGRAM_BOT_USERNAME: 'pulsasync_nota_bot',
      TELEGRAM_WEBHOOK_SECRET: 'webhook_secret_1234567890',
      PULSASYNC_API_URL: 'https://169.254.169.254',
      PULSASYNC_RECEIPT_API_SECRET: 'internal_secret_1234567890',
    })
  );

  const valid = parseBotEnv({
    TELEGRAM_BOT_TOKEN: '123456:ABCDEF123456',
    TELEGRAM_BOT_USERNAME: '@pulsasync_nota_bot',
    TELEGRAM_WEBHOOK_SECRET: 'webhook_secret_1234567890',
    PULSASYNC_API_URL: 'https://api.pulsasync.id/',
    PULSASYNC_RECEIPT_API_SECRET: 'internal_secret_1234567890',
    ADMIN_TELEGRAM_IDS: '111222333, 444555666',
  });
  assert.equal(valid.telegramBotUsername, 'pulsasync_nota_bot');
  assert.equal(valid.pulsaSyncApiUrl, 'https://api.pulsasync.id');
  assert.equal(valid.adminTelegramIds.has('111222333'), true);
  assert.equal(valid.adminTelegramIds.has('444555666'), true);
});

test('HTML/XML escaping, callback safety, validation, and log redaction', () => {
  assert.equal(escapeHtml('<script>alert("x")</script>'), '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
  assert.equal(escapeXml('A & B\u0000'), 'A &amp; B');

  assert.equal(normalizeTransactionId('trx-20261213-abcd1234'), 'TRX-20261213-ABCD1234');
  assert.equal(normalizeTransactionId('DROP TABLE transactions;'), null);
  assert.equal(normalizeSearchKeyword('  Telkomsel\u0000   10k  '), 'Telkomsel 10k');
  assert.equal(normalizeSearchKeyword('   \u0007 '), null);
  assert.equal(normalizeSearchKeyword('x'.repeat(65)), null);
  assert.deepEqual(parseDateRangeInput('2026-12-01..2026-12-13'), {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-13',
  });
  assert.equal(parseDateRangeInput('2026-12-15..2026-12-01'), null);

  const over64 = `h:n:${'x'.repeat(80)}`;
  assert.equal(safeCallbackData(over64, 'h:p:'), 'h:p:');

  const redacted = redactForLog({
    authorization: 'Bearer super-secret',
    sn: '00112233445566778899',
    transactionId: 'TRX-20261213-ABCD1234',
  }) as Record<string, unknown>;
  assert.equal(redacted.authorization, '[REDACTED]');
  assert.equal(redacted.sn, '[REDACTED]');
  assert.equal(redacted.transactionId, 'TRX-20261213-ABCD1234');
});
