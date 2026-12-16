import { z } from 'zod';
import {
  AdminBotStatisticsResponse,
  AdminHistoryFilter,
  AdminLookupQuery,
  AdminLookupResponse,
  AdminTransactionStatisticsResponse,
  BotUsageTrackPayload,
  CustomerHistoryFilter,
  LookupReceiptResponse,
  PaginatedReceiptsResponse,
  ReceiptItem,
  TRANSACTION_STATUSES,
  TransactionPlatform,
  TransactionStatus,
} from '../types/receipt.js';
import { isKnownTransactionStatus, normalizeStatusGroup } from '../utils/validation.js';
import { PulsaSyncApiClient, PulsaSyncApiError } from './api.js';

export const INTERNAL_API_ENDPOINTS = {
  customerLookup: '/api/internal/receipt/lookup',
  customerHistory: '/api/internal/receipt/history',
  adminLookup: '/api/internal/receipt/admin/lookup',
  adminHistory: '/api/internal/receipt/admin/history',
  adminStatistics: '/api/internal/receipt/admin/statistics',
  botUsageTrack: '/api/internal/receipt/bot-usage/track',
  adminBotStatistics: '/api/internal/receipt/admin/bot-statistics',
} as const;

const rawReceiptRecordSchema = z
  .object({
    transactionId: z.string().min(1).optional(),
    transaction_id: z.string().min(1).optional(),
    status: z.string().optional(),
    rawStatus: z.string().optional(),
    transaction_status: z.string().optional(),
    paymentStatus: z.string().nullable().optional(),
    payment_status: z.string().nullable().optional(),
    supplierStatus: z.string().nullable().optional(),
    supplier_status: z.string().nullable().optional(),
    platform: z.enum(['WHATSAPP', 'TELEGRAM', 'DASHBOARD']).nullable().optional(),
    productName: z.string().optional(),
    product_name_snapshot: z.string().optional(),
    sku: z.string().optional(),
    product_sku_snapshot: z.string().optional(),
    targetNumber: z.string().optional(),
    destination: z.string().optional(),
    paymentMethod: z.string().optional(),
    payment_method: z.string().optional(),
    totalAmount: z.number().optional(),
    payment_amount: z.number().optional(),
    discountAmount: z.number().nullable().optional(),
    discount_snapshot: z.number().nullable().optional(),
    couponCode: z.string().nullable().optional(),
    coupon_code_snapshot: z.string().nullable().optional(),
    sn: z.string().nullable().optional(),
    supplier_sn: z.string().nullable().optional(),
    supplierMessage: z.string().nullable().optional(),
    supplier_message: z.string().nullable().optional(),
    createdAt: z.string().optional(),
    created_at: z.string().optional(),
    paidAt: z.string().nullable().optional(),
    paid_at: z.string().nullable().optional(),
    completedAt: z.string().nullable().optional(),
    completed_at: z.string().nullable().optional(),
    expiredAt: z.string().nullable().optional(),
    expired_at: z.string().nullable().optional(),
    userId: z.union([z.string(), z.number()]).nullable().optional(),
    customer_id: z.union([z.string(), z.number()]).nullable().optional(),
    telegramUserId: z.union([z.string(), z.number()]).nullable().optional(),
    telegramUsername: z.string().nullable().optional(),
  })
  .passthrough();

type RawReceiptRecord = z.infer<typeof rawReceiptRecordSchema>;

function toTransactionStatus(raw: string): TransactionStatus {
  const upper = raw.toUpperCase();
  if (isKnownTransactionStatus(upper)) return upper;
  return 'UNKNOWN';
}

function mapRawReceiptToDto(raw: RawReceiptRecord, includeAdminFields: boolean): ReceiptItem {
  const transactionId = raw.transactionId ?? raw.transaction_id;
  const rawStatusStr = raw.rawStatus ?? raw.transaction_status ?? raw.status ?? 'UNKNOWN';
  const rawStatus = toTransactionStatus(rawStatusStr);
  const status = raw.status && ['SUCCESS', 'PENDING', 'FAILED'].includes(raw.status.toUpperCase())
    ? (raw.status.toUpperCase() as ReceiptItem['status'])
    : normalizeStatusGroup(rawStatus);

  const productName = raw.productName ?? raw.product_name_snapshot ?? '-';
  const sku = raw.sku ?? raw.product_sku_snapshot ?? '-';
  const targetNumber = raw.targetNumber ?? raw.destination ?? '-';
  const paymentMethod = raw.paymentMethod ?? raw.payment_method ?? '-';
  const totalAmount = raw.totalAmount ?? raw.payment_amount ?? 0;
  const discountAmount = raw.discountAmount ?? raw.discount_snapshot ?? 0;
  const couponCode = raw.couponCode ?? raw.coupon_code_snapshot ?? null;
  const sn = raw.sn ?? raw.supplier_sn ?? null;
  const createdAt = raw.createdAt ?? raw.created_at ?? '';

  if (!transactionId || !createdAt) {
    throw new PulsaSyncApiError(
      'INVALID_RESPONSE',
      502,
      'Data nota transaksi dari server utama tidak lengkap.'
    );
  }

  const dto: ReceiptItem = {
    transactionId,
    status,
    rawStatus,
    paymentStatus: raw.paymentStatus ?? raw.payment_status ?? null,
    supplierStatus: raw.supplierStatus ?? raw.supplier_status ?? null,
    platform: (raw.platform as TransactionPlatform | null | undefined) ?? null,
    productName,
    sku,
    targetNumber,
    paymentMethod,
    totalAmount: Number.isFinite(totalAmount) ? totalAmount : 0,
    discountAmount: Number.isFinite(discountAmount) ? discountAmount : 0,
    couponCode: couponCode && couponCode.trim() !== '' ? couponCode : null,
    sn: sn && sn.trim() !== '' ? sn : null,
    supplierMessage: raw.supplierMessage ?? raw.supplier_message ?? null,
    createdAt,
    paidAt: raw.paidAt ?? raw.paid_at ?? null,
    completedAt: raw.completedAt ?? raw.completed_at ?? null,
    expiredAt: raw.expiredAt ?? raw.expired_at ?? null,
  };

  if (includeAdminFields) {
    const rawUserId = raw.userId ?? raw.customer_id;
    dto.userId = rawUserId !== undefined && rawUserId !== null ? String(rawUserId) : null;
    dto.telegramUserId =
      raw.telegramUserId !== undefined && raw.telegramUserId !== null
        ? String(raw.telegramUserId)
        : null;
    dto.telegramUsername = raw.telegramUsername ?? null;
  }

  return dto;
}

const paginationSchema = z.object({
  cursor: z.string().nullable().optional().default(null),
  nextCursor: z.string().nullable().optional().default(null),
  prevCursor: z.string().nullable().optional(),
  hasMore: z.boolean().optional().default(false),
  limit: z.number().int().positive().optional().default(10),
});

const customerLookupResponseSchema = z.object({
  ok: z.literal(true),
  receipt: rawReceiptRecordSchema.optional(),
  data: rawReceiptRecordSchema.optional(),
});

const paginatedHistoryResponseSchema = z.object({
  ok: z.literal(true),
  items: z.array(rawReceiptRecordSchema),
  pagination: paginationSchema,
});

const adminLookupResponseSchema = z.object({
  ok: z.literal(true),
  matchType: z.enum(['transactionId', 'userId', 'telegramUserId']).optional(),
  items: z.array(rawReceiptRecordSchema).optional(),
  receipt: rawReceiptRecordSchema.optional(),
});

const adminStatisticsResponseSchema = z.object({
  ok: z.literal(true),
  statistics: z.object({
    totalTransactions: z.number().nonnegative(),
    successCount: z.number().nonnegative(),
    failedCount: z.number().nonnegative(),
    pendingCount: z.number().nonnegative(),
    totalAmount: z.number(),
    byPeriod: z
      .array(
        z.object({
          period: z.string(),
          totalTransactions: z.number().nonnegative(),
          successCount: z.number().nonnegative(),
          failedCount: z.number().nonnegative(),
          pendingCount: z.number().nonnegative(),
          totalAmount: z.number(),
        })
      )
      .optional()
      .default([]),
    byStatus: z
      .array(
        z.object({
          status: z.string(),
          count: z.number().nonnegative(),
          totalAmount: z.number(),
        })
      )
      .optional()
      .default([]),
  }),
});

const botUsageTrackResponseSchema = z.object({
  ok: z.literal(true),
});

const adminBotStatisticsResponseSchema = z.object({
  ok: z.literal(true),
  statistics: z.object({
    totalReceiptRequests: z.number().nonnegative(),
    totalSearches: z.number().nonnegative(),
    totalImagesGenerated: z.number().nonnegative(),
    totalUniqueUsers: z.number().nonnegative(),
    byPeriod: z
      .array(
        z.object({
          period: z.string(),
          totalEvents: z.number().nonnegative(),
          receiptLookups: z.number().nonnegative(),
          imageRenders: z.number().nonnegative(),
          uniqueUsers: z.number().nonnegative(),
        })
      )
      .optional()
      .default([]),
    byEventType: z.record(z.string(), z.number().nonnegative()).optional(),
  }),
});

export interface ReceiptBackendAdapter {
  lookupCustomerReceipt(params: {
    transactionId: string;
    telegramUserId: string;
  }): Promise<LookupReceiptResponse>;

  getCustomerHistory(params: CustomerHistoryFilter): Promise<PaginatedReceiptsResponse>;

  adminLookup(params: AdminLookupQuery): Promise<AdminLookupResponse>;

  adminHistory(params: AdminHistoryFilter): Promise<PaginatedReceiptsResponse>;

  adminStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<AdminTransactionStatisticsResponse>;

  trackBotUsage(payload: BotUsageTrackPayload): Promise<void>;

  adminBotStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<AdminBotStatisticsResponse>;
}

export class PulsaSyncReceiptAdapter implements ReceiptBackendAdapter {
  constructor(private readonly client: PulsaSyncApiClient = new PulsaSyncApiClient()) {}

  async lookupCustomerReceipt(params: {
    transactionId: string;
    telegramUserId: string;
  }): Promise<LookupReceiptResponse> {
    try {
      const res = await this.client.postJson(
        INTERNAL_API_ENDPOINTS.customerLookup,
        {
          transactionId: params.transactionId,
          telegramUserId: params.telegramUserId,
        },
        customerLookupResponseSchema
      );
      const raw = res.receipt ?? res.data;
      if (!raw) {
        throw new PulsaSyncApiError(
          'NOT_FOUND',
          404,
          'Transaksi tidak ditemukan atau bukan milik akun Telegram Anda.'
        );
      }
      return {
        ok: true,
        receipt: mapRawReceiptToDto(raw, false),
      };
    } catch (error) {
      if (error instanceof PulsaSyncApiError && error.code === 'NOT_FOUND') {
        throw new PulsaSyncApiError(
          'NOT_FOUND',
          404,
          'Transaksi tidak ditemukan atau bukan milik akun Telegram Anda.'
        );
      }
      throw error;
    }
  }

  async getCustomerHistory(params: CustomerHistoryFilter): Promise<PaginatedReceiptsResponse> {
    const payload: Record<string, unknown> = {
      telegramUserId: params.telegramUserId,
      limit: params.limit,
      cursor: params.cursor,
    };
    if (params.status) payload.status = params.status;
    if (params.dateFrom) payload.dateFrom = params.dateFrom;
    if (params.dateTo) payload.dateTo = params.dateTo;
    if (params.query) payload.query = params.query;

    const res = await this.client.postJson(
      INTERNAL_API_ENDPOINTS.customerHistory,
      payload,
      paginatedHistoryResponseSchema
    );

    return {
      ok: true,
      items: res.items.map((item) => mapRawReceiptToDto(item, false)),
      pagination: {
        cursor: res.pagination.cursor ?? null,
        nextCursor: res.pagination.nextCursor ?? null,
        prevCursor: res.pagination.prevCursor ?? null,
        hasMore: res.pagination.hasMore,
        limit: res.pagination.limit,
      },
    };
  }

  async adminLookup(params: AdminLookupQuery): Promise<AdminLookupResponse> {
    const res = await this.client.postJson(
      INTERNAL_API_ENDPOINTS.adminLookup,
      params as unknown as Record<string, unknown>,
      adminLookupResponseSchema
    );

    const rawItems = res.items ?? (res.receipt ? [res.receipt] : []);
    const inferredMatchType: AdminLookupResponse['matchType'] =
      res.matchType ??
      ('transactionId' in params
        ? 'transactionId'
        : 'userId' in params
          ? 'userId'
          : 'telegramUserId');

    return {
      ok: true,
      matchType: inferredMatchType,
      items: rawItems.map((item) => mapRawReceiptToDto(item, true)),
    };
  }

  async adminHistory(params: AdminHistoryFilter): Promise<PaginatedReceiptsResponse> {
    const payload: Record<string, unknown> = {
      adminTelegramId: params.adminTelegramId,
      limit: params.limit,
      cursor: params.cursor,
    };
    if (params.status) payload.status = params.status;
    if (params.dateFrom) payload.dateFrom = params.dateFrom;
    if (params.dateTo) payload.dateTo = params.dateTo;
    if (params.query) payload.query = params.query;
    if (params.userId) payload.userId = params.userId;
    if (params.telegramUserId) payload.telegramUserId = params.telegramUserId;

    const res = await this.client.postJson(
      INTERNAL_API_ENDPOINTS.adminHistory,
      payload,
      paginatedHistoryResponseSchema
    );

    return {
      ok: true,
      items: res.items.map((item) => mapRawReceiptToDto(item, true)),
      pagination: {
        cursor: res.pagination.cursor ?? null,
        nextCursor: res.pagination.nextCursor ?? null,
        prevCursor: res.pagination.prevCursor ?? null,
        hasMore: res.pagination.hasMore,
        limit: res.pagination.limit,
      },
    };
  }

  async adminStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<AdminTransactionStatisticsResponse> {
    const payload: Record<string, unknown> = {
      adminTelegramId: params.adminTelegramId,
    };
    if (params.dateFrom) payload.dateFrom = params.dateFrom;
    if (params.dateTo) payload.dateTo = params.dateTo;

    const res = await this.client.postJson(
      INTERNAL_API_ENDPOINTS.adminStatistics,
      payload,
      adminStatisticsResponseSchema
    );

    return {
      ok: true,
      statistics: res.statistics,
    };
  }

  async trackBotUsage(payload: BotUsageTrackPayload): Promise<void> {
    try {
      await this.client.postJson(
        INTERNAL_API_ENDPOINTS.botUsageTrack,
        payload as unknown as Record<string, unknown>,
        botUsageTrackResponseSchema,
        { timeoutMs: 2500 }
      );
    } catch {
      // Usage tracking is best-effort and must never interrupt receipt delivery.
    }
  }

  async adminBotStatistics(params: {
    adminTelegramId: string;
    dateFrom?: string;
    dateTo?: string;
  }): Promise<AdminBotStatisticsResponse> {
    const payload: Record<string, unknown> = {
      adminTelegramId: params.adminTelegramId,
    };
    if (params.dateFrom) payload.dateFrom = params.dateFrom;
    if (params.dateTo) payload.dateTo = params.dateTo;

    const res = await this.client.postJson(
      INTERNAL_API_ENDPOINTS.adminBotStatistics,
      payload,
      adminBotStatisticsResponseSchema
    );

    return {
      ok: true,
      statistics: res.statistics,
    };
  }
}

export { TRANSACTION_STATUSES };
