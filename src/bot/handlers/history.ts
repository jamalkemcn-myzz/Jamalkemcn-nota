import { Bot } from 'grammy';
import { escapeHtml } from '../../utils/escape-html.js';
import { formatHistoryListHtml } from '../../utils/formatter.js';
import { getDateInTimezone, getRelativeDateRange } from '../../utils/timezone.js';
import { normalizeSearchKeyword, parseDateRangeInput } from '../../utils/validation.js';
import { BotContext } from '../context.js';
import {
  buildCustomerFilterMenuKeyboard,
  buildCustomerHistoryKeyboard,
  buildCustomerMainMenuKeyboard,
  codeToStatusFilter,
  CustomerDateRangeCode,
  CustomerStatusFilterCode,
} from '../keyboards.js';
import {
  ensurePrivateChat,
  getSafeUserErrorMessage,
  safeReplyOrEdit,
} from '../middleware.js';

export const CUSTOMER_MODE_TAGS = {
  DATE_FILTER: '[Mode: CUST_DATE_FILTER]',
  KEYWORD_FILTER: '[Mode: CUST_KEYWORD_FILTER]',
} as const;

function resolveCustomerDateRange(
  rangeCode: CustomerDateRangeCode,
  timeZone: string
): { dateFrom?: string; dateTo?: string; label: string } {
  const now = new Date();
  if (rangeCode === '1') {
    const today = getDateInTimezone(now, timeZone);
    return { dateFrom: today, dateTo: today, label: 'Hari Ini' };
  }
  if (rangeCode === '7') {
    const range = getRelativeDateRange(6, timeZone, now);
    return { ...range, label: '7 Hari Terakhir' };
  }
  if (rangeCode === '3') {
    const range = getRelativeDateRange(29, timeZone, now);
    return { ...range, label: '30 Hari Terakhir' };
  }
  return { label: 'Semua Tanggal' };
}

function parseStatusKeywordArg(raw: string): CustomerStatusFilterCode | null {
  const lower = raw.trim().toLowerCase();
  if (lower === 'sukses' || lower === 'success' || lower === 'berhasil') return 'S';
  if (lower === 'pending' || lower === 'proses') return 'P';
  if (lower === 'gagal' || lower === 'failed' || lower === 'expired' || lower === 'batal') return 'F';
  if (lower === 'semua' || lower === 'all') return 'A';
  return null;
}

export async function showCustomerFilterMenu(ctx: BotContext): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'filter');
  if (!allowedPrivate) return;

  const html =
    '🔎 <b>FILTER &amp; CARI NOTA TRANSAKSI</b>\n\n' +
    'Pilih filter status, periode tanggal, atau cari berdasarkan nama produk, SKU, nomor tujuan, maupun ID transaksi Anda:';

  await safeReplyOrEdit(ctx, html, buildCustomerFilterMenuKeyboard());
}

export async function showCustomerHistory(
  ctx: BotContext,
  options: {
    cursor?: string | null;
    statusCode?: CustomerStatusFilterCode;
    rangeCode?: CustomerDateRangeCode;
    customDateFrom?: string;
    customDateTo?: string;
    query?: string;
  } = {}
): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'riwayat');
  if (!allowedPrivate) return;

  const statusCode: CustomerStatusFilterCode = options.statusCode ?? 'A';
  const rangeCode: CustomerDateRangeCode = options.rangeCode ?? '0';
  const statusFilter = codeToStatusFilter(statusCode);
  const timeZone = ctx.services.env.receiptTimezone;
  const limit = ctx.services.env.customerHistoryPageSize;

  const resolvedRange =
    options.customDateFrom && options.customDateTo
      ? {
          dateFrom: options.customDateFrom,
          dateTo: options.customDateTo,
          label: `${options.customDateFrom} s/d ${options.customDateTo}`,
        }
      : resolveCustomerDateRange(rangeCode, timeZone);

  const hasCustomFilter = Boolean(
    (options.customDateFrom && options.customDateTo) || options.query
  );
  const isFiltered = statusCode !== 'A' || rangeCode !== '0' || hasCustomFilter;

  try {
    const result = await ctx.services.historyService.getCustomerHistory({
      telegramUserId: ctx.auth.telegramUserId,
      limit,
      cursor: options.cursor ?? null,
      status: statusFilter,
      dateFrom: resolvedRange.dateFrom,
      dateTo: resolvedRange.dateTo,
      query: options.query,
      timeZone,
    });

    if (result.items.length === 0 && !isFiltered) {
      await safeReplyOrEdit(
        ctx,
        '📜 <b>RIWAYAT TRANSAKSI</b>\n\nBelum ada transaksi yang tertaut dengan akun Telegram Anda.',
        buildCustomerMainMenuKeyboard()
      );
      return;
    }

    const filterParts: string[] = [];
    if (statusFilter) filterParts.push(`Status=${statusFilter}`);
    if (rangeCode !== '0' || (options.customDateFrom && options.customDateTo)) {
      filterParts.push(`Periode=${resolvedRange.label}`);
    }
    if (options.query) filterParts.push(`Kata kunci="${options.query}"`);

    const subtitle =
      filterParts.length > 0
        ? `Filter aktif: ${filterParts.join(' | ')}`
        : 'Pilih ID transaksi di bawah untuk melihat nota lengkap:';

    const html =
      result.items.length === 0
        ? `<b>📜 RIWAYAT TRANSAKSI</b>\n${escapeHtml(subtitle)}\n\nTidak ada transaksi yang cocok dengan filter tersebut.`
        : formatHistoryListHtml(result.items, {
            title: '📜 RIWAYAT TRANSAKSI',
            subtitle,
            startIndex: 1,
          });

    await safeReplyOrEdit(
      ctx,
      html,
      buildCustomerHistoryKeyboard(result.items, result.pagination, {
        statusCode,
        rangeCode,
        hasCustomFilter,
      })
    );
  } catch (error) {
    await safeReplyOrEdit(
      ctx,
      getSafeUserErrorMessage(error),
      buildCustomerMainMenuKeyboard()
    );
  }
}

export async function promptCustomerKeywordSearch(ctx: BotContext): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'filter');
  if (!allowedPrivate) return;

  await ctx.reply(
    `${CUSTOMER_MODE_TAGS.KEYWORD_FILTER}\nBalas pesan ini dengan kata kunci pencarian nota milik Anda (nama produk, SKU, nomor tujuan, atau ID transaksi).\nContoh: <code>081234567890</code> atau <code>Telkomsel</code>`,
    {
      parse_mode: 'HTML',
      reply_markup: {
        force_reply: true,
        input_field_placeholder: 'Contoh: 0812... atau Telkomsel',
      },
    }
  );
}

export function registerHistoryHandlers(bot: Bot<BotContext>): void {
  bot.command('riwayat', async (ctx) => {
    const arg = (ctx.match ?? '').trim();
    if (!arg) {
      await showCustomerHistory(ctx, { cursor: null });
      return;
    }

    const statusCode = parseStatusKeywordArg(arg);
    if (statusCode) {
      await showCustomerHistory(ctx, { cursor: null, statusCode, rangeCode: '0' });
      return;
    }

    const keyword = normalizeSearchKeyword(arg);
    await showCustomerHistory(ctx, { cursor: null, query: keyword ?? undefined });
  });

  bot.command('filter', async (ctx) => {
    await showCustomerFilterMenu(ctx);
  });

  bot.command('cari', async (ctx) => {
    const arg = (ctx.match ?? '').trim();
    if (!arg) {
      await promptCustomerKeywordSearch(ctx);
      return;
    }
    const keyword = normalizeSearchKeyword(arg);
    if (!keyword) {
      await ctx.reply('Kata kunci pencarian tidak valid (maks. 64 karakter).');
      return;
    }
    await showCustomerHistory(ctx, { cursor: null, query: keyword });
  });

  bot.callbackQuery('h:filter', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCustomerFilterMenu(ctx);
  });

  bot.callbackQuery('h:p:', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Memuat riwayat transaksi...' });
    await showCustomerHistory(ctx, { cursor: null, statusCode: 'A', rangeCode: '0' });
  });

  bot.callbackQuery('h:s:kw', async (ctx) => {
    await ctx.answerCallbackQuery();
    await promptCustomerKeywordSearch(ctx);
  });

  bot.callbackQuery('h:f:custom', async (ctx) => {
    const allowedPrivate = await ensurePrivateChat(ctx, 'filter');
    if (!allowedPrivate) return;
    await ctx.answerCallbackQuery();
    await ctx.reply(
      `${CUSTOMER_MODE_TAGS.DATE_FILTER}\nBalas pesan ini dengan tanggal atau rentang tanggal (WIB) format <code>YYYY-MM-DD..YYYY-MM-DD</code> atau <code>YYYY-MM-DD</code>.\nContoh: <code>2026-12-01..2026-12-13</code>`,
      {
        parse_mode: 'HTML',
        reply_markup: {
          force_reply: true,
          input_field_placeholder: '2026-12-01..2026-12-13',
        },
      }
    );
  });

  bot.callbackQuery(/^h:f:(A|S|P|F):(0|1|7|3)$/, async (ctx) => {
    const statusCode = ctx.match[1] as CustomerStatusFilterCode;
    const rangeCode = ctx.match[2] as CustomerDateRangeCode;
    await ctx.answerCallbackQuery({ text: 'Menerapkan filter...' });
    await showCustomerHistory(ctx, { cursor: null, statusCode, rangeCode });
  });

  bot.callbackQuery(/^h:fn:(A|S|P|F):(0|1|7|3):(.+)$/, async (ctx) => {
    const statusCode = ctx.match[1] as CustomerStatusFilterCode;
    const rangeCode = ctx.match[2] as CustomerDateRangeCode;
    const cursor = ctx.match[3];
    await ctx.answerCallbackQuery({ text: 'Memuat halaman berikutnya...' });
    await showCustomerHistory(ctx, { cursor, statusCode, rangeCode });
  });

  bot.callbackQuery(/^h:n:(.+)$/, async (ctx) => {
    const cursor = ctx.match[1];
    await ctx.answerCallbackQuery({ text: 'Memuat halaman berikutnya...' });
    await showCustomerHistory(ctx, { cursor, statusCode: 'A', rangeCode: '0' });
  });
}

export async function handleCustomerFilterReplyInput(
  ctx: BotContext,
  text: string
): Promise<boolean> {
  const repliedText = ctx.message?.reply_to_message?.text ?? '';
  const isDatePrompt = repliedText.includes(CUSTOMER_MODE_TAGS.DATE_FILTER);
  const isKeywordPrompt = repliedText.includes(CUSTOMER_MODE_TAGS.KEYWORD_FILTER);

  if (!isDatePrompt && !isKeywordPrompt) {
    return false;
  }

  if (!ctx.auth.isPrivateChat) {
    await ensurePrivateChat(ctx, 'filter');
    return true;
  }

  if (isDatePrompt) {
    const parsedRange = parseDateRangeInput(text);
    if (!parsedRange) {
      await ctx.reply(
        'Format tanggal tidak valid. Gunakan <code>YYYY-MM-DD..YYYY-MM-DD</code> atau <code>YYYY-MM-DD</code>.\nContoh: <code>2026-12-01..2026-12-13</code>',
        { parse_mode: 'HTML' }
      );
      return true;
    }
    await showCustomerHistory(ctx, {
      cursor: null,
      statusCode: 'A',
      rangeCode: '0',
      customDateFrom: parsedRange.dateFrom,
      customDateTo: parsedRange.dateTo,
    });
    return true;
  }

  const keyword = normalizeSearchKeyword(text);
  if (!keyword) {
    await ctx.reply('Kata kunci pencarian tidak valid (1–64 karakter).');
    return true;
  }
  await showCustomerHistory(ctx, {
    cursor: null,
    statusCode: 'A',
    rangeCode: '0',
    query: keyword,
  });
  return true;
}
