import { Bot } from 'grammy';
import { formatReceiptHtml } from '../../utils/formatter.js';
import { normalizeTransactionId } from '../../utils/validation.js';
import { BotContext } from '../context.js';
import {
  buildCustomerMainMenuKeyboard,
  buildReceiptActionsKeyboard,
} from '../keyboards.js';
import {
  ensurePrivateChat,
  getSafeUserErrorMessage,
  safeReplyOrEdit,
} from '../middleware.js';

export async function showCustomerReceipt(
  ctx: BotContext,
  rawTransactionId: string
): Promise<void> {
  const transactionId = normalizeTransactionId(rawTransactionId);
  if (!transactionId) {
    await ctx.reply(
      'Format ID transaksi tidak valid.\nContoh format yang benar: <code>TRX-20261213-ABCD1234</code>',
      { parse_mode: 'HTML' }
    );
    return;
  }

  const allowedPrivate = await ensurePrivateChat(ctx, `cek_${transactionId}`);
  if (!allowedPrivate) return;

  try {
    const receipt = await ctx.services.receiptService.getCustomerReceipt({
      transactionId,
      telegramUserId: ctx.auth.telegramUserId,
    });

    const html = formatReceiptHtml(receipt, {
      timeZone: ctx.services.env.receiptTimezone,
      watermark: ctx.services.env.receiptWatermark,
      isAdminView: false,
    });

    await safeReplyOrEdit(
      ctx,
      html,
      buildReceiptActionsKeyboard(receipt.transactionId, { isAdmin: false })
    );
  } catch (error) {
    await safeReplyOrEdit(
      ctx,
      getSafeUserErrorMessage(error),
      buildCustomerMainMenuKeyboard()
    );
  }
}

export function registerReceiptHandlers(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^r:(v|f):(.+)$/, async (ctx) => {
    const action = ctx.match[1];
    const rawTrxId = ctx.match[2];

    await ctx.answerCallbackQuery({
      text: action === 'f' ? 'Memperbarui status transaksi...' : 'Memuat nota transaksi...',
    });

    await showCustomerReceipt(ctx, rawTrxId);
  });
}
