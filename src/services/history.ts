import {
  AdminHistoryFilter,
  CustomerHistoryFilter,
  PaginatedReceiptsResponse,
  ReceiptItem,
} from '../types/receipt.js';
import { getDateInTimezone } from '../utils/timezone.js';
import { PulsaSyncReceiptAdapter, ReceiptBackendAdapter } from './pulsa-sync-adapter.js';

function matchesCustomerFilter(item: ReceiptItem, filter: CustomerHistoryFilter): boolean {
  if (filter.status) {
    const wanted = filter.status.toUpperCase();
    if (item.status !== wanted && item.rawStatus !== wanted) {
      return false;
    }
  }

  if (filter.dateFrom || filter.dateTo) {
    const createdDate = new Date(item.createdAt);
    if (Number.isNaN(createdDate.getTime())) return false;
    const itemYmd = getDateInTimezone(createdDate, filter.timeZone ?? 'Asia/Jakarta');
    if (filter.dateFrom && itemYmd < filter.dateFrom) return false;
    if (filter.dateTo && itemYmd > filter.dateTo) return false;
  }

  if (filter.query) {
    const needle = filter.query.trim().toLowerCase();
    if (needle.length > 0) {
      const haystacks = [
        item.transactionId,
        item.productName,
        item.sku,
        item.targetNumber,
      ];
      const matched = haystacks.some((val) => val.toLowerCase().includes(needle));
      if (!matched) return false;
    }
  }

  return true;
}

export class HistoryService {
  constructor(private readonly adapter: ReceiptBackendAdapter = new PulsaSyncReceiptAdapter()) {}

  async getCustomerHistory(params: CustomerHistoryFilter): Promise<PaginatedReceiptsResponse> {
    const hasFilter = Boolean(params.status || params.dateFrom || params.dateTo || params.query);
    let currentCursor = params.cursor;
    let collected: ReceiptItem[] = [];
    let lastPagination: PaginatedReceiptsResponse['pagination'] | null = null;
    const maxAttempts = hasFilter ? 3 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const res = await this.adapter.getCustomerHistory({
        ...params,
        cursor: currentCursor,
      });

      const filtered = hasFilter
        ? res.items.filter((item) => matchesCustomerFilter(item, params))
        : res.items;

      collected = collected.concat(filtered);
      lastPagination = {
        ...res.pagination,
        cursor: params.cursor,
      };

      if (!hasFilter || collected.length >= params.limit || !res.pagination.hasMore || !res.pagination.nextCursor) {
        break;
      }
      currentCursor = res.pagination.nextCursor;
    }

    await this.adapter.trackBotUsage({
      eventType: 'HISTORY_VIEW',
      telegramUserId: params.telegramUserId,
      isAdmin: false,
      metadata: hasFilter
        ? {
            filtered: true,
            status: params.status ?? 'ALL',
            hasQuery: Boolean(params.query),
          }
        : undefined,
    });

    return {
      ok: true,
      items: collected.slice(0, params.limit),
      pagination: lastPagination ?? {
        cursor: params.cursor,
        nextCursor: null,
        prevCursor: null,
        hasMore: false,
        limit: params.limit,
      },
    };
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
