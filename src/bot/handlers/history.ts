import { Bot } from 'grammy';
import { formatHistoryListHtml } from '../../utils/formatter.js';
import { BotContext } from '../context.js';
import { buildCustomerHistoryKeyboard, buildCustomerMainMenuKeyboard } from '../keyboards.js';
import {
  ensurePrivateChat,
  getSafeUserErrorMessage,
  safeReplyOrEdit,
} from '../middleware.js';

export async function showCustomerHistory(
  ctx: BotContext,
  cursor: string | null = null
): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'riwayat');
  if (!allowedPrivate) return;

  const limit = ctx.services.env.customerHistoryPageSize;

  try {
    const result = await ctx.services.historyService.getCustomerHistory({
      telegramUserId: ctx.auth.telegramUserId,
      limit,
      cursor,
    });

    if (result.items.length === 0) {
      await safeReplyOrEdit(
        ctx,
        '📜 <b>RIWAYAT TRANSAKSI</b>\n\nBelum ada transaksi yang tertaut dengan akun Telegram Anda.',
        buildCustomerMainMenuKeyboard()
      );
      return;
    }

    const html = formatHistoryListHtml(result.items, {
      title: '📜 RIWAYAT TRANSAKSI',
      subtitle: 'Pilih ID transaksi di bawah untuk melihat nota lengkap:',
      startIndex: 1,
    });

    await safeReplyOrEdit(
      ctx,
      html,
      buildCustomerHistoryKeyboard(result.items, result.pagination)
    );
  } catch (error) {
    await safeReplyOrEdit(
      ctx,
      getSafeUserErrorMessage(error),
      buildCustomerMainMenuKeyboard()
    );
  }
}

export function registerHistoryHandlers(bot: Bot<BotContext>): void {
  bot.command('riwayat', async (ctx) => {
    await showCustomerHistory(ctx, null);
  });

  bot.callbackQuery('h:p:', async (ctx) => {
    await ctx.answerCallbackQuery({ text: 'Memuat riwayat transaksi...' });
    await showCustomerHistory(ctx, null);
  });

  bot.callbackQuery(/^h:n:(.+)$/, async (ctx) => {
    const cursor = ctx.match[1];
    await ctx.answerCallbackQuery({ text: 'Memuat halaman berikutnya...' });
    await showCustomerHistory(ctx, cursor);
  });
}
