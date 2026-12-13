import { AdminLookupQuery, ReceiptItem } from '../types/receipt.js';
import { PulsaSyncReceiptAdapter, ReceiptBackendAdapter } from './pulsa-sync-adapter.js';

export class ReceiptService {
  constructor(private readonly adapter: ReceiptBackendAdapter = new PulsaSyncReceiptAdapter()) {}

  async getCustomerReceipt(params: {
    transactionId: string;
    telegramUserId: string;
  }): Promise<ReceiptItem> {
    const res = await this.adapter.lookupCustomerReceipt(params);
    await this.adapter.trackBotUsage({
      eventType: 'RECEIPT_LOOKUP',
      telegramUserId: params.telegramUserId,
      isAdmin: false,
      transactionId: params.transactionId,
    });
    return res.receipt;
  }

  async getAdminLookup(params: AdminLookupQuery): Promise<{
    matchType: 'transactionId' | 'userId' | 'telegramUserId';
    items: ReceiptItem[];
  }> {
    const res = await this.adapter.adminLookup(params);
    await this.adapter.trackBotUsage({
      eventType: 'ADMIN_LOOKUP',
      telegramUserId: params.adminTelegramId,
      isAdmin: true,
      transactionId: 'transactionId' in params ? params.transactionId : undefined,
      metadata: { matchType: res.matchType },
    });
    return {
      matchType: res.matchType,
      items: res.items,
    };
  }

  async trackImageRender(params: {
    telegramUserId: string;
    isAdmin: boolean;
    transactionId: string;
  }): Promise<void> {
    await this.adapter.trackBotUsage({
      eventType: 'RECEIPT_IMAGE_RENDER',
      telegramUserId: params.telegramUserId,
      isAdmin: params.isAdmin,
      transactionId: params.transactionId,
    });
  }
}
