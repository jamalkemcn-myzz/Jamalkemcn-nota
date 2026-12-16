import { Bot } from 'grammy';
import { AdminLookupQuery } from '../../types/receipt.js';
import {
  formatAdminStatsHtml,
  formatBotUsageStatsHtml,
  formatHistoryListHtml,
  formatReceiptHtml,
} from '../../utils/formatter.js';
import { getDateInTimezone, getRelativeDateRange } from '../../utils/timezone.js';
import {
  normalizePulsaSyncUserId,
  normalizeTelegramUserId,
  normalizeTransactionId,
  parseDateRangeInput,
} from '../../utils/validation.js';
import { BotContext } from '../context.js';
import {
  AdminDateRangeCode,
  AdminStatusFilterCode,
  buildAdminHistoryKeyboard,
  buildAdminMainMenuKeyboard,
  buildAdminSearchMenuKeyboard,
  buildAdminSearchResultsKeyboard,
  buildReceiptActionsKeyboard,
  codeToStatusFilter,
} from '../keyboards.js';
import {
  ensureAdminAccess,
  getSafeUserErrorMessage,
  safeReplyOrEdit,
} from '../middleware.js';

export const ADMIN_MODE_TAGS = {
  SEARCH_TRX: '[Mode: ADMIN_SEARCH_TRX]',
  SEARCH_UID: '[Mode: ADMIN_SEARCH_UID]',
  SEARCH_TG: '[Mode: ADMIN_SEARCH_TG]',
  DATE_FILTER: '[Mode: ADMIN_DATE_FILTER]',
} as const;

function resolveDateRange(
  rangeCode: AdminDateRangeCode,
  timeZone: string
): { dateFrom?: string; dateTo?: string; label: string } {
  const now = new Date();
  if (rangeCode === '1') {
    const today = getDateInTimezone(now, timeZone);
    return { dateFrom: today, dateTo: today, label: 'Hari Ini' };
  }
  if (rangeCode === '7') {
    const range = getRelativeDateRange(6, timeZone, now);
    return { ...range, label: '7 Hari' };
  }
  if (rangeCode === '30') {
    const range = getRelativeDateRange(29, timeZone, now);
    return { ...range, label: '30 Hari' };
  }
  return { label: 'Semua Tanggal' };
}

export async function showAdminMainMenu(ctx: BotContext): Promise<void> {
  const ok = await ensureAdminAccess(ctx);
  if (!ok) return;

  const html =
    '🛡️ <b>ADMIN PANEL — PULSA SYNC</b>\n' +
    '━━━━━━━━━━━━━━━━━━\n' +
    '<i>Mode READ-ONLY aktif. Admin hanya dapat melihat data, statistik, dan mencetak ulang nota.</i>\n\n' +
    'Pilih menu pengelolaan di bawah ini:';

  await safeReplyOrEdit(ctx, html, buildAdminMainMenuKeyboard());
}

async function showAdminHistory(
  ctx: BotContext,
  options: {
    cursor: string | null;
    statusCode: AdminStatusFilterCode;
    rangeCode: AdminDateRangeCode;
    customDateFrom?: string;
    customDateTo?: string;
  }
): Promise<void> {
  const ok = await ensureAdminAccess(ctx);
  if (!ok) return;

  const statusFilter = codeToStatusFilter(options.statusCode);
  const resolvedRange =
    options.customDateFrom && options.customDateTo
      ? {
          dateFrom: options.customDateFrom,
          dateTo: options.customDateTo,
          label: `${options.customDateFrom} s/d ${options.customDateTo}`,
        }
      : resolveDateRange(options.rangeCode, ctx.services.env.receiptTimezone);

  try {
    const result = await ctx.services.historyService.getAdminHistory({
      adminTelegramId: ctx.auth.telegramUserId,
      limit: ctx.services.env.adminHistoryPageSize,
      cursor: options.cursor,
      status: statusFilter,
      dateFrom: resolvedRange.dateFrom,
      dateTo: resolvedRange.dateTo,
    });

    const statusLabel =
      statusFilter === 'SUCCESS'
        ? '✅ Sukses'
        : statusFilter === 'PENDING'
          ? '⏳ Pending'
          : statusFilter === 'FAILED'
            ? '❌ Gagal'
            : 'Semua Status';

    const hasCustomDate = Boolean(options.customDateFrom && options.customDateTo);
    const html = formatHistoryListHtml(result.items, {
      title: '📜 SEMUA RIWAYAT TRANSAKSI (ADMIN)',
      subtitle: `Filter aktif: ${resolvedRange.label} · ${statusLabel}`,
      startIndex: 1,
    });

    await safeReplyOrEdit(
      ctx,
      html,
      buildAdminHistoryKeyboard(
        result.items,
        result.pagination,
        options.statusCode,
        options.rangeCode,
        hasCustomDate
      )
    );
  } catch (error) {
    await safeReplyOrEdit(
      ctx,
      getSafeUserErrorMessage(error),
      buildAdminMainMenuKeyboard()
    );
  }
}

async function showAdminReceipt(ctx: BotContext, rawTransactionId: string): Promise<void> {
  const ok = await ensureAdminAccess(ctx);
  if (!ok) return;

  const transactionId = normalizeTransactionId(rawTransactionId);
  if (!transactionId) {
    await safeReplyOrEdit(ctx, 'Format ID transaksi tidak valid.', buildAdminSearchMenuKeyboard());
    return;
  }

  try {
    const res = await ctx.services.receiptService.getAdminLookup({
      adminTelegramId: ctx.auth.telegramUserId,
      transactionId,
    });

    const receipt = res.items[0];
    if (!receipt) {
      await safeReplyOrEdit(
        ctx,
        'Transaksi tidak ditemukan.',
        buildAdminSearchMenuKeyboard()
      );
      return;
    }

    const html = formatReceiptHtml(receipt, {
      timeZone: ctx.services.env.receiptTimezone,
      watermark: ctx.services.env.receiptWatermark,
      isAdminView: true,
    });

    await safeReplyOrEdit(
      ctx,
      html,
      buildReceiptActionsKeyboard(receipt.transactionId, { isAdmin: true })
    );
  } catch (error) {
    await safeReplyOrEdit(ctx, getSafeUserErrorMessage(error), buildAdminMainMenuKeyboard());
  }
}

async function executeAdminSearch(ctx: BotContext, query: AdminLookupQuery): Promise<void> {
  const ok = await ensureAdminAccess(ctx);
  if (!ok) return;

  try {
    const res = await ctx.services.receiptService.getAdminLookup(query);
    if (res.items.length === 0) {
      await ctx.reply('Tidak ada transaksi yang cocok dengan parameter pencarian tersebut.', {
        reply_markup: buildAdminSearchMenuKeyboard(),
      });
      return;
    }

    if (res.items.length === 1) {
      const receipt = res.items[0];
      const html = formatReceiptHtml(receipt, {
        timeZone: ctx.services.env.receiptTimezone,
        watermark: ctx.services.env.receiptWatermark,
        isAdminView: true,
      });
      await ctx.reply(html, {
        parse_mode: 'HTML',
        reply_markup: buildReceiptActionsKeyboard(receipt.transactionId, { isAdmin: true }),
      });
      return;
    }

    const html = formatHistoryListHtml(res.items.slice(0, 10), {
      title: '🔎 HASIL PENCARIAN ADMIN',
      subtitle: `Ditemukan ${res.items.length} transaksi. Pilih salah satu untuk membuka nota:`,
      startIndex: 1,
    });

    await ctx.reply(html, {
      parse_mode: 'HTML',
      reply_markup: buildAdminSearchResultsKeyboard(res.items),
    });
  } catch (error) {
    await ctx.reply(getSafeUserErrorMessage(error), {
      parse_mode: 'HTML',
      reply_markup: buildAdminSearchMenuKeyboard(),
    });
  }
}

export function registerAdminHandlers(bot: Bot<BotContext>): void {
  bot.command('admin', async (ctx) => {
    await showAdminMainMenu(ctx);
  });

  bot.callbackQuery('a:home', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await showAdminMainMenu(ctx);
  });

  bot.callbackQuery('a:stats', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery({ text: 'Memuat statistik transaksi...' });

    try {
      const stats = await ctx.services.statisticsService.getTransactionStatistics({
        adminTelegramId: ctx.auth.telegramUserId,
      });
      await safeReplyOrEdit(ctx, formatAdminStatsHtml(stats), buildAdminMainMenuKeyboard());
    } catch (error) {
      await safeReplyOrEdit(ctx, getSafeUserErrorMessage(error), buildAdminMainMenuKeyboard());
    }
  });

  bot.callbackQuery('a:botstats', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery({ text: 'Memuat statistik Bot Nota...' });

    try {
      const stats = await ctx.services.statisticsService.getBotUsageStatistics({
        adminTelegramId: ctx.auth.telegramUserId,
      });
      await safeReplyOrEdit(ctx, formatBotUsageStatsHtml(stats), buildAdminMainMenuKeyboard());
    } catch (error) {
      await safeReplyOrEdit(ctx, getSafeUserErrorMessage(error), buildAdminMainMenuKeyboard());
    }
  });

  bot.callbackQuery('a:search', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await safeReplyOrEdit(
      ctx,
      '🔎 <b>CARI TRANSAKSI (ADMIN)</b>\n━━━━━━━━━━━━━━━━━━\nPilih jenis identitas pencarian:',
      buildAdminSearchMenuKeyboard()
    );
  });

  bot.callbackQuery('a:s:trx', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await ctx.reply(
      '🧾 <b>CARI BERDASARKAN ID TRANSAKSI</b>\n' +
        '━━━━━━━━━━━━━━━━━━\n' +
        'Balas pesan ini dengan <b>ID Transaksi</b>.\n' +
        'Contoh: <code>TRX-20261213-ABCD1234</code>\n\n' +
        `<code>${ADMIN_MODE_TAGS.SEARCH_TRX}</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: { force_reply: true, input_field_placeholder: 'TRX-20261213-ABCD1234' },
      }
    );
  });

  bot.callbackQuery('a:s:uid', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await ctx.reply(
      '👤 <b>CARI BERDASARKAN ID USER PULSA SYNC</b>\n' +
        '━━━━━━━━━━━━━━━━━━\n' +
        'Balas pesan ini dengan <b>ID User Pulsa Sync</b> (customer_id).\n' +
        'Contoh: <code>1024</code>\n\n' +
        `<code>${ADMIN_MODE_TAGS.SEARCH_UID}</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: { force_reply: true, input_field_placeholder: 'ID User Pulsa Sync' },
      }
    );
  });

  bot.callbackQuery('a:s:tg', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await ctx.reply(
      '💬 <b>CARI BERDASARKAN TELEGRAM ID</b>\n' +
        '━━━━━━━━━━━━━━━━━━\n' +
        'Balas pesan ini dengan <b>Telegram ID</b> pelanggan.\n' +
        'Contoh: <code>123456789</code>\n\n' +
        `<code>${ADMIN_MODE_TAGS.SEARCH_TG}</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: { force_reply: true, input_field_placeholder: '123456789' },
      }
    );
  });

  bot.callbackQuery('a:hist', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery({ text: 'Memuat riwayat transaksi...' });
    await showAdminHistory(ctx, { cursor: null, statusCode: 'A', rangeCode: '0' });
  });

  bot.callbackQuery('a:hf:custom', async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    await ctx.answerCallbackQuery();
    await ctx.reply(
      '📅 <b>FILTER TANGGAL CUSTOM (ADMIN)</b>\n' +
        '━━━━━━━━━━━━━━━━━━\n' +
        'Balas pesan ini dengan tanggal atau rentang tanggal (WIB) format <code>YYYY-MM-DD..YYYY-MM-DD</code> atau <code>YYYY-MM-DD</code>.\n' +
        'Contoh: <code>2026-12-01..2026-12-13</code>\n\n' +
        `<code>${ADMIN_MODE_TAGS.DATE_FILTER}</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          force_reply: true,
          input_field_placeholder: '2026-12-01..2026-12-13',
        },
      }
    );
  });

  bot.callbackQuery(/^a:hf:(A|S|P|F):(0|1|7|30)$/, async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    const statusCode = ctx.match[1] as AdminStatusFilterCode;
    const rangeCode = ctx.match[2] as AdminDateRangeCode;
    await ctx.answerCallbackQuery({ text: 'Menerapkan filter...' });
    await showAdminHistory(ctx, { cursor: null, statusCode, rangeCode });
  });

  bot.callbackQuery(/^a:hn:(A|S|P|F):(0|1|7|30):(.+)$/, async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    const statusCode = ctx.match[1] as AdminStatusFilterCode;
    const rangeCode = ctx.match[2] as AdminDateRangeCode;
    const cursor = ctx.match[3];
    await ctx.answerCallbackQuery({ text: 'Memuat halaman berikutnya...' });
    await showAdminHistory(ctx, { cursor, statusCode, rangeCode });
  });

  bot.callbackQuery(/^a:r:(v|f):(.+)$/, async (ctx) => {
    const ok = await ensureAdminAccess(ctx);
    if (!ok) return;
    const action = ctx.match[1];
    const trxId = ctx.match[2];
    await ctx.answerCallbackQuery({
      text: action === 'f' ? 'Memperbarui nota...' : 'Memuat nota...',
    });
    await showAdminReceipt(ctx, trxId);
  });
}

export async function handleAdminReplyInput(ctx: BotContext, text: string): Promise<boolean> {
  const repliedText = ctx.message?.reply_to_message?.text ?? '';
  const isAdminPrompt = Object.values(ADMIN_MODE_TAGS).some((tag) => repliedText.includes(tag));

  if (!isAdminPrompt) {
    return false;
  }

  // Strictly re-verify admin status regardless of reply prompt content
  const ok = await ensureAdminAccess(ctx);
  if (!ok) return true;

  if (repliedText.includes(ADMIN_MODE_TAGS.SEARCH_TRX)) {
    const trxId = normalizeTransactionId(text);
    if (!trxId) {
      await ctx.reply('Format ID Transaksi tidak valid. Contoh: <code>TRX-20261213-ABCD1234</code>', {
        parse_mode: 'HTML',
      });
      return true;
    }
    await executeAdminSearch(ctx, {
      adminTelegramId: ctx.auth.telegramUserId,
      transactionId: trxId,
    });
    return true;
  }

  if (repliedText.includes(ADMIN_MODE_TAGS.SEARCH_UID)) {
    const userId = normalizePulsaSyncUserId(text);
    if (!userId) {
      await ctx.reply('Format ID User Pulsa Sync tidak valid.');
      return true;
    }
    await executeAdminSearch(ctx, {
      adminTelegramId: ctx.auth.telegramUserId,
      userId,
    });
    return true;
  }

  if (repliedText.includes(ADMIN_MODE_TAGS.SEARCH_TG)) {
    const telegramUserId = normalizeTelegramUserId(text);
    if (!telegramUserId) {
      await ctx.reply('Format Telegram ID tidak valid (harus berupa angka).');
      return true;
    }
    await executeAdminSearch(ctx, {
      adminTelegramId: ctx.auth.telegramUserId,
      telegramUserId,
    });
    return true;
  }

  if (repliedText.includes(ADMIN_MODE_TAGS.DATE_FILTER)) {
    const parsedRange = parseDateRangeInput(text);
    if (!parsedRange) {
      await ctx.reply(
        'Format rentang tanggal tidak valid. Gunakan <code>YYYY-MM-DD..YYYY-MM-DD</code> (contoh: <code>2026-12-01..2026-12-13</code>).',
        { parse_mode: 'HTML' }
      );
      return true;
    }
    await showAdminHistory(ctx, {
      cursor: null,
      statusCode: 'A',
      rangeCode: '0',
      customDateFrom: parsedRange.dateFrom,
      customDateTo: parsedRange.dateTo,
    });
    return true;
  }

  return false;
}
