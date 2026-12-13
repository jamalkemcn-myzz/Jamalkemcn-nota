import { AdminTransactionStatistics, BotUsageStatistics } from '../types/receipt.js';
import { PulsaSyncReceiptAdapter, ReceiptBackendAdapter } from './pulsa-sync-adapter.js';

export class StatisticsService {
  constructor(private readonly adapter: ReceiptBackendAdapter = new PulsaSyncReceiptAdapter()) {}

  async getTransactionStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<AdminTransactionStatistics> {
    const res = await this.adapter.adminStatistics(params);
    await this.adapter.trackBotUsage({
      eventType: 'ADMIN_STATS_VIEW',
      telegramUserId: params.adminTelegramId,
      isAdmin: true,
      metadata: { kind: 'transactions' },
    });
    return res.statistics;
  }

  async getBotUsageStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<BotUsageStatistics> {
    const res = await this.adapter.adminBotStatistics(params);
    await this.adapter.trackBotUsage({
      eventType: 'ADMIN_STATS_VIEW',
      telegramUserId: params.adminTelegramId,
      isAdmin: true,
      metadata: { kind: 'bot_usage' },
    });
    return res.statistics;
  }
}
