import { AdminHistoryFilter, PaginatedReceiptsResponse } from '../types/receipt.js';
import { PulsaSyncReceiptAdapter, ReceiptBackendAdapter } from './pulsa-sync-adapter.js';

export class HistoryService {
  constructor(private readonly adapter: ReceiptBackendAdapter = new PulsaSyncReceiptAdapter()) {}

  async getCustomerHistory(params: {
    telegramUserId: string;
    limit: number;
    cursor: string | null;
  }): Promise<PaginatedReceiptsResponse> {
    const res = await this.adapter.getCustomerHistory(params);
    await this.adapter.trackBotUsage({
      eventType: 'HISTORY_VIEW',
      telegramUserId: params.telegramUserId,
      isAdmin: false,
    });
    return res;
  }

  async getAdminHistory(params: AdminHistoryFilter): Promise<PaginatedReceiptsResponse> {
    const res = await this.adapter.adminHistory(params);
    await this.adapter.trackBotUsage({
      eventType: 'ADMIN_LOOKUP',
      telegramUserId: params.adminTelegramId,
      isAdmin: true,
      metadata: {
        mode: 'history',
        status: params.status ?? 'ALL',
      },
    });
    return res;
  }
}
