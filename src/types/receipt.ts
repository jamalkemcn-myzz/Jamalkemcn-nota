export const TRANSACTION_STATUSES = [
  'CREATED',
  'PENDING_PAYMENT',
  'PAYMENT_PROCESSING',
  'PAID',
  'PAID_PROCESSING',
  'SUPPLIER_PENDING',
  'SUPPLIER_PROCESSING',
  'SUCCESS',
  'FAILED',
  'EXPIRED',
  'CANCELLED',
  'UNKNOWN',
  'REFUND_PENDING',
  'REFUNDED',
] as const;

export type TransactionStatus = (typeof TRANSACTION_STATUSES)[number];

export type ReceiptStatusGroup = 'SUCCESS' | 'PENDING' | 'FAILED';

export type TransactionPlatform = 'WHATSAPP' | 'TELEGRAM' | 'DASHBOARD';

export type PaymentMethod = 'QRIS' | 'BALANCE' | string;

export interface ReceiptItem {
  transactionId: string;
  status: ReceiptStatusGroup;
  rawStatus: TransactionStatus;
  paymentStatus?: string | null;
  supplierStatus?: string | null;
  platform?: TransactionPlatform | null;
  productName: string;
  sku: string;
  targetNumber: string;
  paymentMethod: PaymentMethod;
  totalAmount: number;
  discountAmount: number;
  couponCode: string | null;
  sn: string | null;
  supplierMessage?: string | null;
  createdAt: string;
  paidAt?: string | null;
  completedAt?: string | null;
  expiredAt?: string | null;
  // Admin-only optional read-only fields (never populated on customer endpoints)
  userId?: string | null;
  telegramUserId?: string | null;
  telegramUsername?: string | null;
}

export interface CursorPagination {
  cursor: string | null;
  nextCursor: string | null;
  prevCursor?: string | null;
  hasMore: boolean;
  limit: number;
}

export interface PaginatedReceiptsResponse {
  ok: true;
  items: ReceiptItem[];
  pagination: CursorPagination;
}

export interface LookupReceiptResponse {
  ok: true;
  receipt: ReceiptItem;
}

export type AdminLookupQuery =
  | {
      adminTelegramId: string;
      transactionId: string;
    }
  | {
      adminTelegramId: string;
      userId: string;
    }
  | {
      adminTelegramId: string;
      telegramUserId: string;
    };

export interface AdminLookupResponse {
  ok: true;
  matchType: 'transactionId' | 'userId' | 'telegramUserId';
  items: ReceiptItem[];
}

export interface CustomerHistoryFilter {
  telegramUserId: string;
  limit: number;
  cursor: string | null;
  status?: ReceiptStatusGroup | TransactionStatus;
  dateFrom?: string;
  dateTo?: string;
  query?: string;
  timeZone?: string;
}

export interface AdminHistoryFilter {
  adminTelegramId: string;
  limit: number;
  cursor: string | null;
  status?: ReceiptStatusGroup | TransactionStatus;
  dateFrom?: string;
  dateTo?: string;
  query?: string;
  userId?: string;
  telegramUserId?: string;
}

export interface PeriodStatisticItem {
  period: string;
  totalTransactions: number;
  successCount: number;
  failedCount: number;
  pendingCount: number;
  totalAmount: number;
}

export interface StatusBreakdownItem {
  status: string;
  count: number;
  totalAmount: number;
}

export interface AdminTransactionStatistics {
  totalTransactions: number;
  successCount: number;
  failedCount: number;
  pendingCount: number;
  totalAmount: number;
  byPeriod: PeriodStatisticItem[];
  byStatus: StatusBreakdownItem[];
}

export interface AdminTransactionStatisticsResponse {
  ok: true;
  statistics: AdminTransactionStatistics;
}

export type BotUsageEventType =
  | 'RECEIPT_LOOKUP'
  | 'HISTORY_VIEW'
  | 'RECEIPT_IMAGE_RENDER'
  | 'ADMIN_LOOKUP'
  | 'ADMIN_STATS_VIEW';

export interface BotUsageTrackPayload {
  eventType: BotUsageEventType;
  telegramUserId: string;
  isAdmin: boolean;
  transactionId?: string;
  metadata?: Record<string, string | number | boolean>;
}

export interface BotUsagePeriodItem {
  period: string;
  totalEvents: number;
  receiptLookups: number;
  imageRenders: number;
  uniqueUsers: number;
}

export interface BotUsageStatistics {
  totalReceiptRequests: number;
  totalSearches: number;
  totalImagesGenerated: number;
  totalUniqueUsers: number;
  byPeriod: BotUsagePeriodItem[];
  byEventType?: Record<string, number>;
}

export interface AdminBotStatisticsResponse {
  ok: true;
  statistics: BotUsageStatistics;
}

export interface PulsaSyncErrorBody {
  ok: false;
  error: string;
}
