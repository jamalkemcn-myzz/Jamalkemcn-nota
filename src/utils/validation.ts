import { ReceiptStatusGroup, TRANSACTION_STATUSES, TransactionStatus } from '../types/receipt.js';

const TRANSACTION_ID_REGEX = /^TRX-\d{8}-[A-Z0-9]{4,24}$/i;
const FLEXIBLE_TRX_REGEX = /^TRX-[A-Z0-9_-]{6,48}$/i;
const TELEGRAM_ID_REGEX = /^\d{4,20}$/;
const PULSA_SYNC_USER_ID_REGEX = /^[A-Za-z0-9_-]{1,64}$/;
const DATE_YYYY_MM_DD_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function sanitizeControlChars(input: string): string {
  return input.replace(/[\u0000-\u001F\u007F]/g, '').trim();
}

export function normalizeTransactionId(input: string): string | null {
  const cleaned = sanitizeControlChars(input).toUpperCase();
  if (cleaned.length < 8 || cleaned.length > 52) return null;
  if (TRANSACTION_ID_REGEX.test(cleaned) || FLEXIBLE_TRX_REGEX.test(cleaned)) {
    return cleaned;
  }
  return null;
}

export function normalizeTelegramUserId(input: string): string | null {
  const cleaned = sanitizeControlChars(input);
  if (!TELEGRAM_ID_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function normalizePulsaSyncUserId(input: string): string | null {
  const cleaned = sanitizeControlChars(input);
  if (!PULSA_SYNC_USER_ID_REGEX.test(cleaned)) return null;
  return cleaned;
}

export function normalizeSearchKeyword(input: string): string | null {
  const cleaned = sanitizeControlChars(input).replace(/\s+/g, ' ');
  if (cleaned.length < 1 || cleaned.length > 64) return null;
  return cleaned;
}

export function isValidDateYmd(value: string): boolean {
  if (!DATE_YYYY_MM_DD_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map((n) => Number.parseInt(n, 10));
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function parseDateRangeInput(
  raw: string
): { dateFrom: string; dateTo: string } | null {
  const cleaned = sanitizeControlChars(raw);
  const parts = cleaned.split(/\s*(?:\.\.|,|to|s\/d|-)\s+/i);
  if (parts.length === 1 && isValidDateYmd(parts[0])) {
    return { dateFrom: parts[0], dateTo: parts[0] };
  }
  if (parts.length === 2 && isValidDateYmd(parts[0]) && isValidDateYmd(parts[1])) {
    if (parts[0] > parts[1]) return null;
    return { dateFrom: parts[0], dateTo: parts[1] };
  }
  const compactMatch = cleaned.match(/^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/);
  if (compactMatch && isValidDateYmd(compactMatch[1]) && isValidDateYmd(compactMatch[2])) {
    if (compactMatch[1] > compactMatch[2]) return null;
    return { dateFrom: compactMatch[1], dateTo: compactMatch[2] };
  }
  return null;
}

export function normalizeStatusGroup(rawStatus: string): ReceiptStatusGroup {
  const upper = rawStatus.toUpperCase();
  if (upper === 'SUCCESS') return 'SUCCESS';
  if (
    upper === 'FAILED' ||
    upper === 'EXPIRED' ||
    upper === 'CANCELLED' ||
    upper === 'REFUNDED'
  ) {
    return 'FAILED';
  }
  return 'PENDING';
}

export function isKnownTransactionStatus(val: string): val is TransactionStatus {
  return (TRANSACTION_STATUSES as readonly string[]).includes(val);
}

export function assertCallbackLength(data: string): string {
  if (Buffer.byteLength(data, 'utf8') > 64) {
    throw new Error(`Callback data melebihi batas 64 byte Telegram: ${data.length} chars`);
  }
  return data;
}

export function safeCallbackData(data: string, fallback: string): string {
  return Buffer.byteLength(data, 'utf8') <= 64 ? data : fallback;
}
