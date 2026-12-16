import { Bot } from 'grammy';
import { normalizeTransactionId } from '../../utils/validation.js';
import { BotContext } from '../context.js';
import { buildCustomerMainMenuKeyboard } from '../keyboards.js';
import { ensurePrivateChat, safeReplyOrEdit } from '../middleware.js';
import { showAdminMainMenu } from './admin.js';
import { showCustomerHistory } from './history.js';
import { showCustomerReceipt } from './receipt.js';

const WELCOME_HTML =
  '🧾 <b>BOT NOTA PULSA SYNC</b>\n\n' +
  'Selamat datang di layanan nota transaksi Pulsa Sync.\n' +
  'Melalui bot ini, Anda dapat melihat riwayat transaksi, mengecek nota, dan mencetak ulang bukti transaksi dalam format teks maupun gambar.\n\n' +
  'Silakan pilih menu di bawah ini:';

const HELP_HTML =
  'ℹ️ <b>BANTUAN BOT NOTA PULSA SYNC</b>\n' +
  '━━━━━━━━━━━━━━━━━━\n' +
  '<b>Perintah Pelanggan:</b>\n' +
  '• /start — Membuka menu utama bot\n' +
  '• /cek <code>TRX-...</code> — Cek nota berdasarkan ID transaksi\n' +
  '• /riwayat — Melihat riwayat & filter transaksi Anda\n' +
  '• /filter — Membuka filter status, tanggal & pencarian nota\n' +
  '• /cari <code>kata kunci</code> — Cari nota via produk/SKU/tujuan\n' +
  '• /help — Menampilkan panduan ini\n\n' +
  '<b>Catatan Keamanan & Privasi:</b>\n' +
  '• Anda hanya dapat melihat transaksi milik akun Telegram Anda sendiri.\n' +
  '• Jika transaksi dilakukan via WhatsApp, pastikan akun Anda sudah ditautkan di Pulsa Sync agar muncul di sini.\n' +
  '• Nota tidak pernah dikirim ke grup publik dan selalu dibuka melalui DM pribadi.';

export async function showCustomerMainMenu(ctx: BotContext): Promise<void> {
  const allowedPrivate = await ensurePrivateChat(ctx, 'menu');
  if (!allowedPrivate) return;

  await safeReplyOrEdit(ctx, WELCOME_HTML, buildCustomerMainMenuKeyboard());
}

export function registerStartHandlers(bot: Bot<BotContext>): void {
  bot.command('start', async (ctx) => {
    const startPayload = (ctx.match ?? '').trim();

    if (startPayload === 'riwayat') {
      await showCustomerHistory(ctx, { cursor: null });
      return;
    }

    if (startPayload === 'filter') {
      const { showCustomerFilterMenu } = await import('./history.js');
      await showCustomerFilterMenu(ctx);
      return;
    }

    if (startPayload === 'admin') {
      await showAdminMainMenu(ctx);
      return;
    }

    if (startPayload.startsWith('cek_')) {
      const rawTrx = startPayload.slice(4);
      const trxId = normalizeTransactionId(rawTrx);
      if (!trxId) {
        const allowedPrivate = await ensurePrivateChat(ctx, 'menu');
        if (!allowedPrivate) return;
        await ctx.reply(
          'Tautan nota tidak valid. Silakan kirim ID transaksi yang benar, contoh: <code>TRX-20261213-ABCD1234</code>',
          { parse_mode: 'HTML', reply_markup: buildCustomerMainMenuKeyboard() }
        );
        return;
      }
      await showCustomerReceipt(ctx, trxId);
      return;
    }

    await showCustomerMainMenu(ctx);
  });

  bot.command('help', async (ctx) => {
    await safeReplyOrEdit(ctx, HELP_HTML, buildCustomerMainMenuKeyboard());
  });

  bot.callbackQuery('m:home', async (ctx) => {
    await ctx.answerCallbackQuery();
    await showCustomerMainMenu(ctx);
  });

  bot.callbackQuery('m:help', async (ctx) => {
    await ctx.answerCallbackQuery();
    await safeReplyOrEdit(ctx, HELP_HTML, buildCustomerMainMenuKeyboard());
  });
}
