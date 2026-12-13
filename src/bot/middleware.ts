import { InlineKeyboard, MiddlewareFn } from 'grammy';
import { PulsaSyncApiError } from '../services/api.js';
import { escapeHtml } from '../utils/escape-html.js';
import { BotContext, BotServices } from './context.js';

export function createAuthMiddleware(services: BotServices): MiddlewareFn<BotContext> {
  return async (ctx, next) => {
    if (!ctx.from?.id) {
      return;
    }

    const telegramUserId = String(ctx.from.id);
    const isAdmin = services.env.adminTelegramIds.has(telegramUserId);
    const isPrivateChat = ctx.chat?.type === 'private';

    ctx.services = services;
    ctx.auth = {
      telegramUserId,
      isAdmin,
      isPrivateChat,
    };

    await next();
  };
}

export async function ensureAdminAccess(ctx: BotContext): Promise<boolean> {
  if (!ctx.auth?.isAdmin) {
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery({
        text: '⛔ Akses ditolak. Anda bukan admin Pulsa Sync.',
        show_alert: true,
      });
    } else {
      await ctx.reply('⛔ Akses ditolak. Fitur ini hanya tersedia untuk Admin Pulsa Sync.');
    }
    return false;
  }

  if (!ctx.auth.isPrivateChat) {
    const url = `https://t.me/${ctx.services.env.telegramBotUsername}?start=admin`;
    const kb = new InlineKeyboard().url('🛡️ Buka Admin Panel di DM', url);
    if (ctx.callbackQuery) {
      await ctx.answerCallbackQuery({
        text: 'Demi keamanan, Panel Admin hanya dapat dibuka melalui DM.',
        show_alert: true,
      });
    } else {
      await ctx.reply(
        '🛡️ Demi keamanan data pelanggan, akses Admin hanya tersedia melalui chat pribadi (DM) dengan bot.',
        { reply_markup: kb }
      );
    }
    return false;
  }

  return true;
}

export async function ensurePrivateChat(
  ctx: BotContext,
  deepLinkStartParam: string,
  noticeText = '🔒 Demi privasi transaksi Anda, nota dan riwayat hanya ditampilkan melalui chat pribadi (DM) bot.'
): Promise<boolean> {
  if (ctx.auth.isPrivateChat) {
    return true;
  }

  const deepLinkUrl = `https://t.me/${ctx.services.env.telegramBotUsername}?start=${encodeURIComponent(
    deepLinkStartParam
  )}`;
  const keyboard = new InlineKeyboard().url('📩 Buka DM Bot Nota', deepLinkUrl);

  if (ctx.callbackQuery) {
    await ctx.answerCallbackQuery({
      text: 'Buka chat pribadi (DM) bot untuk melihat nota Anda.',
      show_alert: true,
    });
  }

  await ctx.reply(noticeText, {
    reply_markup: keyboard,
  });

  return false;
}

export async function safeReplyOrEdit(
  ctx: BotContext,
  htmlText: string,
  keyboard?: InlineKeyboard
): Promise<void> {
  const options = {
    parse_mode: 'HTML' as const,
    reply_markup: keyboard,
    link_preview_options: { is_disabled: true },
  };

  if (ctx.callbackQuery?.message && 'text' in ctx.callbackQuery.message) {
    try {
      await ctx.editMessageText(htmlText, options);
      return;
    } catch (error) {
      const msg = error instanceof Error ? error.message.toLowerCase() : '';
      if (msg.includes('message is not modified')) {
        return;
      }
      // Fall through to reply if original message cannot be edited
    }
  }

  await ctx.reply(htmlText, options);
}

export function getSafeUserErrorMessage(error: unknown): string {
  if (error instanceof PulsaSyncApiError) {
    return escapeHtml(error.userMessage);
  }
  return 'Terjadi kendala saat memproses permintaan Anda. Silakan coba beberapa saat lagi.';
}
