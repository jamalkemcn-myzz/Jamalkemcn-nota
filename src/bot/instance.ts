import { Bot } from 'grammy';
import { BotEnv, getEnv } from '../config/env.js';
import { HistoryService } from '../services/history.js';
import { PulsaSyncReceiptAdapter } from '../services/pulsa-sync-adapter.js';
import { ReceiptService } from '../services/receipt.js';
import { StatisticsService } from '../services/statistics.js';
import { redactForLog } from '../utils/redaction.js';
import { BotContext, BotServices } from './context.js';
import { handleAdminReplyInput, registerAdminHandlers } from './handlers/admin.js';
import { handleCustomerTextFallback, registerCustomerHandlers } from './handlers/customer.js';
import {
  handleCustomerFilterReplyInput,
  registerHistoryHandlers,
} from './handlers/history.js';
import { registerImageHandlers } from './handlers/image.js';
import { registerReceiptHandlers } from './handlers/receipt.js';
import { registerStartHandlers } from './handlers/start.js';
import { createAuthMiddleware } from './middleware.js';

export function createDefaultBotServices(env: BotEnv = getEnv()): BotServices {
  const adapter = new PulsaSyncReceiptAdapter();
  return {
    env,
    receiptService: new ReceiptService(adapter),
    historyService: new HistoryService(adapter),
    statisticsService: new StatisticsService(adapter),
  };
}

export function createBot(services: BotServices = createDefaultBotServices()): Bot<BotContext> {
  const bot = new Bot<BotContext>(services.env.telegramBotToken);

  bot.use(createAuthMiddleware(services));

  // Register command and callback handlers in explicit priority order
  registerStartHandlers(bot);
  registerCustomerHandlers(bot);
  registerHistoryHandlers(bot);
  registerReceiptHandlers(bot);
  registerImageHandlers(bot);
  registerAdminHandlers(bot);

  // Stateless text input handler (Admin force_reply prompts first, then customer TRX lookup)
  bot.on('message:text', async (ctx) => {
    const text = ctx.message.text.trim();
    if (text.startsWith('/')) {
      if (ctx.auth.isPrivateChat) {
        await ctx.reply('Perintah tidak dikenali. Gunakan /help untuk melihat daftar perintah.');
      }
      return;
    }

    const handledByAdmin = await handleAdminReplyInput(ctx, text);
    if (handledByAdmin) return;

    const handledByCustomerFilter = await handleCustomerFilterReplyInput(ctx, text);
    if (handledByCustomerFilter) return;

    await handleCustomerTextFallback(ctx, text);
  });

  // Fallback for unknown or expired callback queries
  bot.on('callback_query:data', async (ctx) => {
    await ctx.answerCallbackQuery({
      text: 'Tombol sudah kedaluwarsa atau tidak dikenali. Silakan buka /start kembali.',
      show_alert: true,
    });
  });

  // Global error boundary — never leak stack traces or secrets to Telegram
  bot.catch((err) => {
    const safeError = redactForLog({
      updateId: err.ctx?.update?.update_id,
      message: err.error instanceof Error ? err.error.message : 'Unknown bot error',
    });
    console.error('[BotNotaPulsaSync] Error handling update:', JSON.stringify(safeError));
  });

  return bot;
}
