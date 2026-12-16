import { Bot, InputFile } from 'grammy';
import { normalizeTransactionId } from '../../utils/validation.js';
import { BotContext } from '../context.js';
import { buildReceiptActionsKeyboard } from '../keyboards.js';
import {
  ensureAdminAccess,
  ensurePrivateChat,
  getSafeUserErrorMessage,
} from '../middleware.js';

export function registerImageHandlers(bot: Bot<BotContext>): void {
  bot.callbackQuery(/^r:i:(.+)$/, async (ctx) => {
    const transactionId = normalizeTransactionId(ctx.match[1]);
    if (!transactionId) {
      await ctx.answerCallbackQuery({
        text: 'ID transaksi tidak valid.',
        show_alert: true,
      });
      return;
    }

    const allowedPrivate = await ensurePrivateChat(ctx, `cek_${transactionId}`);
    if (!allowedPrivate) return;

    await ctx.answerCallbackQuery({ text: 'Membuat gambar nota...' });

    try {
      const receipt = await ctx.services.receiptService.getCustomerReceipt({
        transactionId,
        telegramUserId: ctx.auth.telegramUserId,
      });

      const { renderReceiptPng } = await import('../../services/image-generator.js');
      const pngBuffer = renderReceiptPng(receipt, {
        watermark: ctx.services.env.receiptWatermark,
        timeZone: ctx.services.env.receiptTimezone,
      });

      await ctx.replyWithPhoto(
        new InputFile(pngBuffer, `nota-${receipt.transactionId}.png`),
        {
          caption: `🧾 Nota Transaksi · ${receipt.transactionId}`,
          reply_markup: buildReceiptActionsKeyboard(receipt.transactionId, { isAdmin: false }),
        }
      );

      await ctx.services.receiptService.trackImageRender({
        telegramUserId: ctx.auth.telegramUserId,
        isAdmin: false,
        transactionId: receipt.transactionId,
      });
    } catch (error) {
      const msg =
        error instanceof Error && error.message.includes('Resvg')
          ? 'Gagal membuat gambar nota. Silakan coba lagi.'
          : getSafeUserErrorMessage(error);
      await ctx.reply(msg, { parse_mode: 'HTML' });
    }
  });

  bot.callbackQuery(/^a:r:i:(.+)$/, async (ctx) => {
    const allowedAdmin = await ensureAdminAccess(ctx);
    if (!allowedAdmin) return;

    const transactionId = normalizeTransactionId(ctx.match[1]);
    if (!transactionId) {
      await ctx.answerCallbackQuery({
        text: 'ID transaksi tidak valid.',
        show_alert: true,
      });
      return;
    }

    await ctx.answerCallbackQuery({ text: 'Membuat gambar nota pelanggan...' });

    try {
      const result = await ctx.services.receiptService.getAdminLookup({
        adminTelegramId: ctx.auth.telegramUserId,
        transactionId,
      });

      const receipt = result.items[0];
      if (!receipt) {
        await ctx.reply('Transaksi tidak ditemukan.');
        return;
      }

      const { renderReceiptPng } = await import('../../services/image-generator.js');
      const pngBuffer = renderReceiptPng(receipt, {
        watermark: ctx.services.env.receiptWatermark,
        timeZone: ctx.services.env.receiptTimezone,
      });

      await ctx.replyWithPhoto(
        new InputFile(pngBuffer, `nota-${receipt.transactionId}.png`),
        {
          caption: `🛡️ Nota Transaksi (Admin) · ${receipt.transactionId}`,
          reply_markup: buildReceiptActionsKeyboard(receipt.transactionId, { isAdmin: true }),
        }
      );

      await ctx.services.receiptService.trackImageRender({
        telegramUserId: ctx.auth.telegramUserId,
        isAdmin: true,
        transactionId: receipt.transactionId,
      });
    } catch (error) {
      await ctx.reply(getSafeUserErrorMessage(error), { parse_mode: 'HTML' });
    }
  });
}
