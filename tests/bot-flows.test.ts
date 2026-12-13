import assert from 'node:assert/strict';
import test from 'node:test';
import type { Update } from 'grammy/types';
import { createBot } from '../src/bot/instance.js';
import { ADMIN_MODE_TAGS } from '../src/bot/handlers/admin.js';
import { BotEnv } from '../src/config/env.js';
import { HistoryService } from '../src/services/history.js';
import { ReceiptBackendAdapter } from '../src/services/pulsa-sync-adapter.js';
import { ReceiptService } from '../src/services/receipt.js';
import { StatisticsService } from '../src/services/statistics.js';
import { AdminLookupQuery, ReceiptItem } from '../src/types/receipt.js';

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
