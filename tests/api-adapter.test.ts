import assert from 'node:assert/strict';
import test from 'node:test';
import { BotEnv } from '../src/config/env.js';
import { PulsaSyncApiClient, PulsaSyncApiError } from '../src/services/api.js';
import { HistoryService } from '../src/services/history.js';
import { PulsaSyncReceiptAdapter, ReceiptBackendAdapter } from '../src/services/pulsa-sync-adapter.js';
import { ReceiptItem } from '../src/types/receipt.js';

const testEnv: BotEnv = {
  telegramBotToken: '123456:TESTTOKEN',
  telegramBotUsername: 'pulsasync_nota_bot',
  telegramWebhookSecret: 'webhook_secret_1234567890',
  pulsaSyncApiUrl: 'https://api.pulsasync.test',
  pulsaSyncReceiptApiSecret: 'internal_secret_1234567890',
  adminTelegramIds: new Set(['999000111']),
  receiptWatermark: 'Pulsa Sync',
  receiptTimezone: 'Asia/Jakarta',
  customerHistoryPageSize: 5,
  adminHistoryPageSize: 10,
  isProduction: true,
};

test('PulsaSyncReceiptAdapter sends Bearer auth and maps clean DTO without sensitive fields', async () => {
  let capturedAuth = '';
  let capturedUrl = '';

  const client = new PulsaSyncApiClient({
    env: testEnv,
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      const headers = init?.headers as Record<string, string>;
      capturedAuth = headers.Authorization;
      return new Response(
        JSON.stringify({
          ok: true,
          receipt: {
            transaction_id: 'TRX-20261213-ABCD1234',
            transaction_status: 'SUCCESS',
            platform: 'WHATSAPP',
            product_name_snapshot: 'Telkomsel 10.000',
            product_sku_snapshot: 'TSEL10',
            destination: '081234567890',
            payment_method: 'QRIS',
            payment_amount: 11500,
            discount_snapshot: 500,
            coupon_code_snapshot: 'PROMO500',
            supplier_sn: '001234567890',
            created_at: '2026-12-13T04:10:00.000Z',
            completed_at: '2026-12-13T04:10:30.000Z',
            supplier_price_snapshot: 10200,
            margin_snapshot: 800,
            gateway_reference: 'GW-SECRET-123',
            customer_id: 42,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const adapter = new PulsaSyncReceiptAdapter(client);
  const res = await adapter.lookupCustomerReceipt({
    transactionId: 'TRX-20261213-ABCD1234',
    telegramUserId: '123456789',
  });

  assert.equal(capturedUrl, 'https://api.pulsasync.test/api/internal/receipt/lookup');
  assert.equal(capturedAuth, 'Bearer internal_secret_1234567890');
  assert.equal(res.receipt.transactionId, 'TRX-20261213-ABCD1234');
  assert.equal(res.receipt.status, 'SUCCESS');
  assert.equal(res.receipt.totalAmount, 11500);
  assert.equal(res.receipt.discountAmount, 500);
  assert.equal(res.receipt.couponCode, 'PROMO500');
  assert.equal((res.receipt as unknown as Record<string, unknown>).supplier_price_snapshot, undefined);
  assert.equal((res.receipt as unknown as Record<string, unknown>).margin_snapshot, undefined);
  assert.equal((res.receipt as unknown as Record<string, unknown>).gateway_reference, undefined);
  assert.equal(res.receipt.userId, undefined);
});

test('Customer lookup 404 returns neutral ownership error without leaking existence', async () => {
  const client = new PulsaSyncApiClient({
    env: testEnv,
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: false, error: 'Database detail hidden' }), {
        status: 404,
      }),
  });
  const adapter = new PulsaSyncReceiptAdapter(client);

  await assert.rejects(
    () =>
      adapter.lookupCustomerReceipt({
        transactionId: 'TRX-20261213-OTHER999',
        telegramUserId: '123456789',
      }),
    (err: unknown) => {
      assert.ok(err instanceof PulsaSyncApiError);
      assert.equal(err.statusCode, 404);
      assert.equal(
        err.userMessage,
        'Transaksi tidak ditemukan atau bukan milik akun Telegram Anda.'
      );
      return true;
    }
  );
});

test('API client enforces timeout, response size limit, and schema validation', async () => {
  // Timeout error
  const timeoutClient = new PulsaSyncApiClient({
    env: testEnv,
    timeoutMs: 20,
    fetchImpl: async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const err = new Error('Aborted');
          err.name = 'AbortError';
          reject(err);
        });
      }),
  });
  const timeoutAdapter = new PulsaSyncReceiptAdapter(timeoutClient);
  await assert.rejects(
    () =>
      timeoutAdapter.getCustomerHistory({
        telegramUserId: '123456789',
        limit: 5,
        cursor: null,
      }),
    (err: unknown) => err instanceof PulsaSyncApiError && err.code === 'TIMEOUT'
  );

  // Oversized response error
  const largeClient = new PulsaSyncApiClient({
    env: testEnv,
    maxResponseBytes: 128,
    fetchImpl: async () =>
      new Response(JSON.stringify({ ok: true, padding: 'x'.repeat(500) }), { status: 200 }),
  });
  const largeAdapter = new PulsaSyncReceiptAdapter(largeClient);
  await assert.rejects(
    () =>
      largeAdapter.getCustomerHistory({
        telegramUserId: '123456789',
        limit: 5,
        cursor: null,
      }),
    (err: unknown) => err instanceof PulsaSyncApiError && err.code === 'RESPONSE_TOO_LARGE'
  );

  // Best-effort tracking does not throw when tracking endpoint fails
  const trackingFailClient = new PulsaSyncApiClient({
    env: testEnv,
    fetchImpl: async () => new Response('Server Error', { status: 500 }),
  });
  const trackingAdapter = new PulsaSyncReceiptAdapter(trackingFailClient);
  await trackingAdapter.trackBotUsage({
    eventType: 'RECEIPT_LOOKUP',
    telegramUserId: '123456789',
    isAdmin: false,
  });
});

test('PulsaSyncReceiptAdapter forwards optional customer filter params and omits absent ones', async () => {
  const capturedBodies: Array<Record<string, unknown>> = [];

  const client = new PulsaSyncApiClient({
    env: testEnv,
    fetchImpl: async (_input, init) => {
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          ok: true,
          items: [],
          pagination: { cursor: null, nextCursor: null, hasMore: false, limit: 5 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    },
  });

  const adapter = new PulsaSyncReceiptAdapter(client);
  await adapter.getCustomerHistory({
    telegramUserId: '123456789',
    limit: 5,
    cursor: null,
    status: 'SUCCESS',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-13',
    query: 'Telkomsel',
  });
  await adapter.getCustomerHistory({
    telegramUserId: '123456789',
    limit: 5,
    cursor: 'c1',
  });

  assert.deepEqual(capturedBodies[0], {
    telegramUserId: '123456789',
    limit: 5,
    cursor: null,
    status: 'SUCCESS',
    dateFrom: '2026-12-01',
    dateTo: '2026-12-13',
    query: 'Telkomsel',
  });
  assert.deepEqual(capturedBodies[1], {
    telegramUserId: '123456789',
    limit: 5,
    cursor: 'c1',
  });
});

test('HistoryService applies backward-compatible fallback filtering across pages', async () => {
  const itemsPage1: ReceiptItem[] = [
    {
      transactionId: 'TRX-20261213-FAIL0001',
      status: 'FAILED',
      rawStatus: 'FAILED',
      productName: 'Telkomsel 10.000',
      sku: 'TSEL10',
      targetNumber: '081234567890',
      paymentMethod: 'QRIS',
      totalAmount: 11500,
      discountAmount: 0,
      couponCode: null,
      sn: null,
      createdAt: '2026-12-13T04:10:00.000Z',
    },
    {
      transactionId: 'TRX-20261210-OK000001',
      status: 'SUCCESS',
      rawStatus: 'SUCCESS',
      productName: 'Indosat 25.000',
      sku: 'ISAT25',
      targetNumber: '085712345678',
      paymentMethod: 'BALANCE',
      totalAmount: 25500,
      discountAmount: 0,
      couponCode: null,
      sn: 'SN-ISAT-1',
      createdAt: '2026-12-10T04:10:00.000Z',
    },
  ];
  const itemsPage2: ReceiptItem[] = [
    {
      transactionId: 'TRX-20261213-OK000002',
      status: 'SUCCESS',
      rawStatus: 'SUCCESS',
      productName: 'Telkomsel 50.000',
      sku: 'TSEL50',
      targetNumber: '081234567890',
      paymentMethod: 'QRIS',
      totalAmount: 50500,
      discountAmount: 0,
      couponCode: null,
      sn: 'SN-TSEL-2',
      createdAt: '2026-12-13T18:00:00.000Z', // 2026-12-14 01:00 WIB -> outside 2026-12-13
    },
    {
      transactionId: 'TRX-20261213-OK000003',
      status: 'SUCCESS',
      rawStatus: 'SUCCESS',
      productName: 'Telkomsel 20.000',
      sku: 'TSEL20',
      targetNumber: '081234567890',
      paymentMethod: 'QRIS',
      totalAmount: 21000,
      discountAmount: 0,
      couponCode: null,
      sn: 'SN-TSEL-3',
      createdAt: '2026-12-13T10:00:00.000Z', // 2026-12-13 17:00 WIB -> matches
    },
  ];

  let calls = 0;
  const stubAdapter: ReceiptBackendAdapter = {
    async lookupCustomerReceipt() {
      throw new Error('not used');
    },
    async getCustomerHistory(params) {
      calls += 1;
      if (params.cursor === null) {
        return {
          ok: true,
          items: itemsPage1,
          pagination: { cursor: null, nextCursor: 'p2', hasMore: true, limit: 5 },
        };
      }
      return {
        ok: true,
        items: itemsPage2,
        pagination: { cursor: 'p2', nextCursor: null, hasMore: false, limit: 5 },
      };
    },
    async adminLookup() {
      throw new Error('not used');
    },
    async adminHistory() {
      throw new Error('not used');
    },
    async adminStatistics() {
      throw new Error('not used');
    },
    async trackBotUsage() {
      // no-op
    },
    async adminBotStatistics() {
      throw new Error('not used');
    },
  };

  const service = new HistoryService(stubAdapter);
  const res = await service.getCustomerHistory({
    telegramUserId: '123456789',
    limit: 5,
    cursor: null,
    status: 'SUCCESS',
    dateFrom: '2026-12-13',
    dateTo: '2026-12-13',
    query: 'telkomsel',
    timeZone: 'Asia/Jakarta',
  });

  assert.equal(calls, 2);
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].transactionId, 'TRX-20261213-OK000003');
});
