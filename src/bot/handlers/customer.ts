import { Bot } from 'grammy';
import { normalizeTransactionId } from '../../utils/validation.js';
import { BotContext } from '../context.js';
import { buildCustomerMainMenuKeyboard } from '../keyboards.js';
import { ensurePrivateChat } from '../middleware.js';
import { showCustomerReceipt } from './receipt.js';

export const CUSTOMER_LOOKUP_PROMPT =
  '🧾 <b>CEK NOTA TRANSAKSI</b>\n' +
  '━━━━━━━━━━━━━━━━━━\n' +
  'Silakan kirim ID transaksi yang ingin Anda periksa.\n' +
  'Contoh: <code>TRX-20261213-ABCD1234</code>';

export async function promptCustomerLookup(ctx: BotContext): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'menu');
  if (!allowedPrivate) return;

  await ctx.reply(CUSTOMER_LOOKUP_PROMPT, {
    parse_mode: 'HTML',
    reply_markup: {
      force_reply: true,
      input_field_placeholder: 'TRX-20261213-ABCD1234',
    },
  });
}

export function registerCustomerHandlers(bot: Bot<BotContext>): void {
  bot.command('cek', async (ctx) => {
    const arg = (ctx.match ?? '').trim();
    if (!arg) {
      await promptCustomerLookup(ctx);
      return;
    }

    const trxId = normalizeTransactionId(arg);
    if (!trxId) {
      const allowedPrivate = await ensurePrivateChat(ctx, 'menu');
      if (!allowedPrivate) return;
      await ctx.reply(
        'Format ID transaksi tidak valid.\nGunakan format seperti: <code>/cek TRX-20261213-ABCD1234</code>',
        { parse_mode: 'HTML' }
      );
      return;
    }

    await showCustomerReceipt(ctx, trxId);
  });

  bot.callbackQuery('m:lookup', async (ctx) => {
    await ctx.answerCallbackQuery();
    await promptCustomerLookup(ctx);
  });
}

export async function handleCustomerTextFallback(ctx: BotContext, text: string): Promise<void> {
  if (!ctx.auth.isPrivateChat) return;

  const trxId = normalizeTransactionId(text);
  if (trxId) {
    await showCustomerReceipt(ctx, trxId);
    return;
  }

  const replyText = ctx.message?.reply_to_message?.text ?? '';
  if (replyText.includes('kirim ID transaksi')) {
    await ctx.reply(
      'Format ID transaksi tidak dikenali.\nSilakan kirim ulang ID transaksi yang valid, contoh: <code>TRX-20261213-ABCD1234</code>',
      { parse_mode: 'HTML', reply_markup: buildCustomerMainMenuKeyboard() }
    );
    return;
  }

  await ctx.reply(
    'ID transaksi tidak dikenali. Kirim ID transaksi (contoh: <code>TRX-20261213-ABCD1234</code>) atau pilih menu di bawah ini:',
    { parse_mode: 'HTML', reply_markup: buildCustomerMainMenuKeyboard() }
  );
}
