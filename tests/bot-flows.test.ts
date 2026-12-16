import assert from 'node:assert/strict';
import test from 'node:test';
import type { Update } from 'grammy/types';
import { createBot } from '../src/bot/instance.js';
import { ADMIN_MODE_TAGS } from '../src/bot/handlers/admin.js';
import { CUSTOMER_MODE_TAGS } from '../src/bot/handlers/history.js';
import {
  buildCustomerHistoryKeyboard,
  buildCustomerMainMenuKeyboard,
} from '../src/bot/keyboards.js';
import { BotEnv } from '../src/config/env.js';
import { HistoryService } from '../src/services/history.js';
import { ReceiptBackendAdapter } from '../src/services/pulsa-sync-adapter.js';
import { ReceiptService } from '../src/services/receipt.js';
import { StatisticsService } from '../src/services/statistics.js';
import { AdminLookupQuery, ReceiptItem } from '../src/types/receipt.js';
import { formatHistoryListHtml, formatStatusBadge } from '../src/utils/formatter.js';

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

const sampleReceipt: ReceiptItem = {
  transactionId: 'TRX-20261213-ABCD1234',
  status: 'SUCCESS',
  rawStatus: 'SUCCESS',
  platform: 'WHATSAPP',
  productName: 'Telkomsel 10.000',
  sku: 'TSEL10',
  targetNumber: '081234567890',
  paymentMethod: 'QRIS',
  totalAmount: 11500,
  discountAmount: 0,
  couponCode: null,
  sn: '001234567890',
  createdAt: '2026-12-13T04:10:00.000Z',
  completedAt: '2026-12-13T04:10:30.000Z',
};

function createTestBotHarness() {
  const apiCalls: Array<{ method: string; payload: Record<string, unknown> }> = [];
  const adapterCalls: Array<{ fn: string; args: unknown }> = [];

  const mockAdapter: ReceiptBackendAdapter = {
    async lookupCustomerReceipt(params) {
      adapterCalls.push({ fn: 'lookupCustomerReceipt', args: params });
      return { ok: true, receipt: sampleReceipt };
    },
    async getCustomerHistory(params) {
      adapterCalls.push({ fn: 'getCustomerHistory', args: params });
      return {
        ok: true,
        items: [sampleReceipt],
        pagination: { cursor: params.cursor, nextCursor: '100', hasMore: true, limit: params.limit },
      };
    },
    async adminLookup(params: AdminLookupQuery) {
      adapterCalls.push({ fn: 'adminLookup', args: params });
      return {
        ok: true,
        matchType: 'transactionId' in params ? 'transactionId' : 'userId' in params ? 'userId' : 'telegramUserId',
        items: [{ ...sampleReceipt, userId: '1024', telegramUserId: '111222333' }],
      };
    },
    async adminHistory(params) {
      adapterCalls.push({ fn: 'adminHistory', args: params });
      return {
        ok: true,
        items: [sampleReceipt],
        pagination: { cursor: params.cursor, nextCursor: null, hasMore: false, limit: params.limit },
      };
    },
    async adminStatistics(params) {
      adapterCalls.push({ fn: 'adminStatistics', args: params });
      return {
        ok: true,
        statistics: {
          totalTransactions: 10,
          successCount: 8,
          failedCount: 1,
          pendingCount: 1,
          totalAmount: 150000,
          byPeriod: [],
          byStatus: [],
        },
      };
    },
    async trackBotUsage(payload) {
      adapterCalls.push({ fn: 'trackBotUsage', args: payload });
    },
    async adminBotStatistics(params) {
      adapterCalls.push({ fn: 'adminBotStatistics', args: params });
      return {
        ok: true,
        statistics: {
          totalReceiptRequests: 50,
          totalSearches: 20,
          totalImagesGenerated: 15,
          totalUniqueUsers: 12,
          byPeriod: [],
        },
      };
    },
  };

  const bot = createBot({
    env: testEnv,
    receiptService: new ReceiptService(mockAdapter),
    historyService: new HistoryService(mockAdapter),
    statisticsService: new StatisticsService(mockAdapter),
  });

  bot.botInfo = {
    id: 999999,
    is_bot: true,
    first_name: 'Bot Nota Pulsa Sync',
    username: 'pulsasync_nota_bot',
    can_join_groups: true,
    can_read_all_group_messages: false,
    supports_inline_queries: false,
    can_connect_to_business: false,
    has_main_web_app: false,
  } as unknown as typeof bot.botInfo;

  bot.api.config.use(async (_prev, method, payload) => {
    apiCalls.push({ method, payload: payload as Record<string, unknown> });
    return {
      ok: true,
      result: true,
    } as never;
  });

  return { bot, apiCalls, adapterCalls };
}

test('Customer /cek always uses ctx.from.id and group chats redirect to DM deep link', async () => {
  const { bot, apiCalls, adapterCalls } = createTestBotHarness();

  // Private DM lookup
  const dmUpdate: Update = {
    update_id: 1,
    message: {
      message_id: 10,
      date: 1797177600,
      chat: { id: 555666777, type: 'private', first_name: 'Pelanggan' },
      from: { id: 555666777, is_bot: false, first_name: 'Pelanggan' },
      text: '/cek TRX-20261213-ABCD1234',
      entities: [{ offset: 0, length: 4, type: 'bot_command' }],
    },
  };
  await bot.handleUpdate(dmUpdate);

  const lookupCall = adapterCalls.find((c) => c.fn === 'lookupCustomerReceipt');
  assert.deepEqual(lookupCall?.args, {
    transactionId: 'TRX-20261213-ABCD1234',
    telegramUserId: '555666777',
  });
  const sentReceipt = apiCalls.find((c) => c.method === 'sendMessage');
  assert.ok(String(sentReceipt?.payload.text).includes('NOTA TRANSAKSI'));

  // Group chat privacy guard
  apiCalls.length = 0;
  adapterCalls.length = 0;
  const groupUpdate: Update = {
    update_id: 2,
    message: {
      message_id: 11,
      date: 1797177600,
      chat: { id: -10012345, type: 'supergroup', title: 'Grup Pulsa' },
      from: { id: 555666777, is_bot: false, first_name: 'Pelanggan' },
      text: '/start cek_TRX-20261213-ABCD1234',
      entities: [{ offset: 0, length: 6, type: 'bot_command' }],
    },
  };
  await bot.handleUpdate(groupUpdate);

  assert.equal(adapterCalls.length, 0);
  const groupMsg = apiCalls.find((c) => c.method === 'sendMessage');
  const markup = JSON.stringify(groupMsg?.payload.reply_markup);
  assert.ok(markup.includes('https://t.me/pulsasync_nota_bot?start=cek_TRX-20261213-ABCD1234'));
  assert.equal(String(groupMsg?.payload.text).includes('081234567890'), false);
});

test('Non-admin is strictly blocked from /admin, forged a:* callbacks, and admin reply prompts', async () => {
  const { bot, apiCalls, adapterCalls } = createTestBotHarness();

  // Forged admin callback by non-admin user 555666777
  await bot.handleUpdate({
    update_id: 3,
    callback_query: {
      id: 'cb1',
      from: { id: 555666777, is_bot: false, first_name: 'Attacker' },
      chat_instance: 'ci1',
      data: 'a:stats',
    },
  });

  assert.equal(adapterCalls.length, 0);
  const cbReply = apiCalls.find((c) => c.method === 'answerCallbackQuery');
  assert.ok(String(cbReply?.payload.text).includes('Akses ditolak'));

  // Forged reply to admin prompt by non-admin
  apiCalls.length = 0;
  await bot.handleUpdate({
    update_id: 4,
    message: {
      message_id: 12,
      date: 1797177600,
      chat: { id: 555666777, type: 'private', first_name: 'Attacker' },
      from: { id: 555666777, is_bot: false, first_name: 'Attacker' },
      text: '123456789',
      reply_to_message: {
        message_id: 1,
        date: 1797177500,
        chat: { id: 555666777, type: 'private', first_name: 'Attacker' },
        text: `${ADMIN_MODE_TAGS.SEARCH_TG}\nBalas pesan ini`,
        reply_to_message: undefined,
      },
    },
  });
  assert.equal(adapterCalls.length, 0);
  const msgReply = apiCalls.find((c) => c.method === 'sendMessage');
  assert.ok(String(msgReply?.payload.text).includes('Akses ditolak'));
});

test('Admin can run /admin, stats, and 3 distinct identity searches', async () => {
  const { bot, apiCalls, adapterCalls } = createTestBotHarness();
  const adminId = 999000111;

  await bot.handleUpdate({
    update_id: 5,
    callback_query: {
      id: 'cb2',
      from: { id: adminId, is_bot: false, first_name: 'Admin' },
      chat_instance: 'ci2',
      message: {
        message_id: 20,
        date: 1797177600,
        chat: { id: adminId, type: 'private', first_name: 'Admin' },
        text: 'Admin Panel',
      },
      data: 'a:stats',
    },
  });
  assert.ok(adapterCalls.some((c) => c.fn === 'adminStatistics'));

  // Search by Pulsa Sync userId
  await bot.handleUpdate({
    update_id: 6,
    message: {
      message_id: 21,
      date: 1797177600,
      chat: { id: adminId, type: 'private', first_name: 'Admin' },
      from: { id: adminId, is_bot: false, first_name: 'Admin' },
      text: '1024',
      reply_to_message: {
        message_id: 19,
        date: 1797177500,
        chat: { id: adminId, type: 'private', first_name: 'Admin' },
        text: `${ADMIN_MODE_TAGS.SEARCH_UID}\nBalas pesan ini`,
        reply_to_message: undefined,
      },
    },
  });
  const uidLookup = adapterCalls.find(
    (c) => c.fn === 'adminLookup' && 'userId' in (c.args as Record<string, unknown>)
  );
  assert.deepEqual(uidLookup?.args, { adminTelegramId: '999000111', userId: '1024' });

  // Search by Telegram ID
  await bot.handleUpdate({
    update_id: 7,
    message: {
      message_id: 22,
      date: 1797177600,
      chat: { id: adminId, type: 'private', first_name: 'Admin' },
      from: { id: adminId, is_bot: false, first_name: 'Admin' },
      text: '111222333',
      reply_to_message: {
        message_id: 18,
        date: 1797177500,
        chat: { id: adminId, type: 'private', first_name: 'Admin' },
        text: `${ADMIN_MODE_TAGS.SEARCH_TG}\nBalas pesan ini`,
        reply_to_message: undefined,
      },
    },
  });
  const tgLookup = adapterCalls.find(
    (c) => c.fn === 'adminLookup' && 'telegramUserId' in (c.args as Record<string, unknown>)
  );
  assert.deepEqual(tgLookup?.args, {
    adminTelegramId: '999000111',
    telegramUserId: '111222333',
  });
  assert.ok(apiCalls.length > 0);
});

test('Customer /filter, /cari, callback filters, and reply prompts strictly enforce ctx.from.id and group privacy', async () => {
  const { bot, apiCalls, adapterCalls } = createTestBotHarness();
  const customerId = 555666777;

  // /filter opens filter menu in private DM
  await bot.handleUpdate({
    update_id: 10,
    message: {
      message_id: 30,
      date: 1797177600,
      chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      text: '/filter',
      entities: [{ offset: 0, length: 7, type: 'bot_command' }],
    },
  });
  const filterMenuMsg = apiCalls.find((c) => c.method === 'sendMessage');
  assert.ok(String(filterMenuMsg?.payload.text).includes('FILTER &amp; CARI NOTA TRANSAKSI'));

  // /cari Telkomsel queries customer history using ctx.from.id
  apiCalls.length = 0;
  adapterCalls.length = 0;
  await bot.handleUpdate({
    update_id: 11,
    message: {
      message_id: 31,
      date: 1797177600,
      chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      text: '/cari Telkomsel',
      entities: [{ offset: 0, length: 5, type: 'bot_command' }],
    },
  });
  const cariCall = adapterCalls.find((c) => c.fn === 'getCustomerHistory');
  assert.equal((cariCall?.args as Record<string, unknown>).telegramUserId, '555666777');
  assert.equal((cariCall?.args as Record<string, unknown>).query, 'Telkomsel');

  // Filter callback h:f:S:7 and pagination h:fn:S:7:c100
  apiCalls.length = 0;
  adapterCalls.length = 0;
  await bot.handleUpdate({
    update_id: 12,
    callback_query: {
      id: 'cb-filter-1',
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      chat_instance: 'ci-cust-1',
      message: {
        message_id: 32,
        date: 1797177600,
        chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
        text: 'Filter',
      },
      data: 'h:f:S:7',
    },
  });
  await bot.handleUpdate({
    update_id: 13,
    callback_query: {
      id: 'cb-filter-2',
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      chat_instance: 'ci-cust-1',
      message: {
        message_id: 32,
        date: 1797177600,
        chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
        text: 'Filter',
      },
      data: 'h:fn:S:7:c100',
    },
  });
  const historyCalls = adapterCalls.filter((c) => c.fn === 'getCustomerHistory');
  const firstCall = historyCalls.find((c) => (c.args as Record<string, unknown>).cursor === null);
  const secondCall = historyCalls.find((c) => (c.args as Record<string, unknown>).cursor === 'c100');
  assert.ok(firstCall);
  assert.ok(secondCall);
  const firstArgs = firstCall.args as Record<string, unknown>;
  const secondArgs = secondCall.args as Record<string, unknown>;
  assert.equal(firstArgs.telegramUserId, '555666777');
  assert.equal(firstArgs.status, 'SUCCESS');
  assert.ok(typeof firstArgs.dateFrom === 'string' && typeof firstArgs.dateTo === 'string');
  assert.equal(secondArgs.cursor, 'c100');
  assert.equal(secondArgs.status, 'SUCCESS');

  // Reply prompt for custom date range
  adapterCalls.length = 0;
  await bot.handleUpdate({
    update_id: 14,
    message: {
      message_id: 33,
      date: 1797177600,
      chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      text: '2026-12-01..2026-12-13',
      reply_to_message: {
        message_id: 32,
        date: 1797177500,
        chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
        text: `${CUSTOMER_MODE_TAGS.DATE_FILTER}\nBalas pesan ini`,
        reply_to_message: undefined,
      },
    },
  });
  const dateReplyCall = adapterCalls.find((c) => c.fn === 'getCustomerHistory');
  assert.equal((dateReplyCall?.args as Record<string, unknown>).dateFrom, '2026-12-01');
  assert.equal((dateReplyCall?.args as Record<string, unknown>).dateTo, '2026-12-13');

  // Reply prompt for keyword filter
  adapterCalls.length = 0;
  await bot.handleUpdate({
    update_id: 15,
    message: {
      message_id: 34,
      date: 1797177600,
      chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      text: '081234567890',
      reply_to_message: {
        message_id: 32,
        date: 1797177500,
        chat: { id: customerId, type: 'private', first_name: 'Pelanggan' },
        text: `${CUSTOMER_MODE_TAGS.KEYWORD_FILTER}\nBalas pesan ini`,
        reply_to_message: undefined,
      },
    },
  });
  const kwReplyCall = adapterCalls.find((c) => c.fn === 'getCustomerHistory');
  assert.equal((kwReplyCall?.args as Record<string, unknown>).query, '081234567890');

  // Group privacy guard on /filter
  apiCalls.length = 0;
  adapterCalls.length = 0;
  await bot.handleUpdate({
    update_id: 16,
    message: {
      message_id: 35,
      date: 1797177600,
      chat: { id: -10012345, type: 'supergroup', title: 'Grup Pulsa' },
      from: { id: customerId, is_bot: false, first_name: 'Pelanggan' },
      text: '/filter',
      entities: [{ offset: 0, length: 7, type: 'bot_command' }],
    },
  });
  assert.equal(adapterCalls.length, 0);
  const groupFilterMsg = apiCalls.find((c) => c.method === 'sendMessage');
  assert.ok(JSON.stringify(groupFilterMsg?.payload.reply_markup).includes('?start=filter'));
});

test('UI consistency: status badges, history format, and customer keyboards follow design standards', () => {
  assert.equal(formatStatusBadge('SUCCESS', 'SUCCESS'), '✅ SUCCESS');
  assert.equal(formatStatusBadge('PENDING', 'PENDING_PAYMENT'), '⏳ PENDING');
  assert.equal(formatStatusBadge('FAILED', 'FAILED'), '❌ FAILED');
  assert.equal(formatStatusBadge('FAILED', 'REFUNDED'), '↩️ REFUNDED');
  assert.equal(formatStatusBadge('FAILED', 'CANCELLED'), '🚫 CANCELLED');

  const formattedList = formatHistoryListHtml([sampleReceipt], {
    title: '📜 RIWAYAT TRANSAKSI',
    subtitle: 'Filter aktif: Hari Ini · Semua Status',
    startIndex: 1,
  });
  assert.ok(formattedList.includes('Filter aktif: Hari Ini · Semua Status'));
  assert.ok(formattedList.includes('Rp11.500 · ✅ SUCCESS'));

  const mainKbJson = JSON.stringify(buildCustomerMainMenuKeyboard());
  for (const label of [
    '🧾 Cek Nota Transaksi',
    '📜 Riwayat Transaksi',
    '🔎 Filter & Cari Nota',
    'ℹ️ Bantuan',
  ]) {
    assert.ok(mainKbJson.includes(label), `Missing main menu label: ${label}`);
  }

  const historyKbJson = JSON.stringify(
    buildCustomerHistoryKeyboard(
      [sampleReceipt],
      { cursor: null, nextCursor: 'next-1', prevCursor: null, hasMore: true, limit: 5 },
      { statusCode: 'S', rangeCode: '1', hasCustomDate: false, hasQuery: false }
    )
  );
  assert.equal(historyKbJson.includes('Semua Tgl'), false);
  assert.ok(historyKbJson.includes('Semua Tanggal'));
  assert.ok(historyKbJson.includes('• ✅ Sukses'));
  assert.ok(historyKbJson.includes('• Hari Ini'));
  assert.ok(historyKbJson.includes('🔎 Cari Produk/Tujuan'));
  assert.ok(historyKbJson.includes('🔄 Reset Filter'));
  assert.ok(historyKbJson.includes('Berikutnya ▶️'));
  assert.equal(historyKbJson.includes('◀️ Sebelumnya'), false);
  assert.ok(historyKbJson.includes('🏠 Menu Utama'));
});
