import { z } from 'zod';

const BLOCKED_HOSTS = new Set([
  '169.254.169.254',
  'metadata.google.internal',
]);

function isValidTimezone(tz: string): boolean {
  try {
    Intl.DateTimeFormat('id-ID', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function clampPageSize(raw: string | undefined, fallback: number): number {
  if (!raw || raw.trim() === '') return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, 25);
}

export function parseAdminTelegramIds(raw: string | undefined): Set<string> {
  const result = new Set<string>();
  if (!raw) return result;
  for (const part of raw.split(',')) {
    const trimmed = part.trim();
    if (/^\d{4,20}$/.test(trimmed)) {
      result.add(trimmed);
    }
  }
  return result;
}

const rawEnvSchema = z.object({
  TELEGRAM_BOT_TOKEN: z.string().trim().min(10, 'TELEGRAM_BOT_TOKEN wajib diisi.'),
  TELEGRAM_BOT_USERNAME: z
    .string()
    .trim()
    .min(3, 'TELEGRAM_BOT_USERNAME wajib diisi.')
    .transform((v) => v.replace(/^@/, '')),
  TELEGRAM_WEBHOOK_SECRET: z
    .string()
    .trim()
    .min(1, 'TELEGRAM_WEBHOOK_SECRET wajib diisi.'),
  PULSASYNC_API_URL: z.string().trim().optional().default(''),
  PULSASYNC_RECEIPT_API_SECRET: z.string().trim().optional().default(''),
  ADMIN_TELEGRAM_IDS: z.string().optional().default(''),
  RECEIPT_WATERMARK: z.string().trim().optional().default('Pulsa Sync'),
  RECEIPT_TIMEZONE: z.string().trim().optional().default('Asia/Jakarta'),
  CUSTOMER_HISTORY_PAGE_SIZE: z.string().optional(),
  ADMIN_HISTORY_PAGE_SIZE: z.string().optional(),
  NODE_ENV: z.string().optional(),
  VERCEL: z.string().optional(),
});

export interface BotEnv {
  telegramBotToken: string;
  telegramBotUsername: string;
  telegramWebhookSecret: string;
  pulsaSyncApiUrl: string;
  pulsaSyncReceiptApiSecret: string;
  adminTelegramIds: Set<string>;
  receiptWatermark: string;
  receiptTimezone: string;
  customerHistoryPageSize: number;
  adminHistoryPageSize: number;
  isProduction: boolean;
}

export function parseBotEnv(source: Record<string, string | undefined> = process.env): BotEnv {
  const parsed = rawEnvSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Konfigurasi environment tidak valid: ${issues}`);
  }

  const data = parsed.data;
  const isProduction = data.NODE_ENV === 'production' || data.VERCEL === '1';

  let normalizedApiUrl = '';
  if (data.PULSASYNC_API_URL !== '') {
    let apiUrl: URL;
    try {
      apiUrl = new URL(data.PULSASYNC_API_URL);
    } catch {
      throw new Error('PULSASYNC_API_URL bukan URL yang valid.');
    }

    const hostname = apiUrl.hostname.toLowerCase();
    if (BLOCKED_HOSTS.has(hostname)) {
      throw new Error('PULSASYNC_API_URL mengarah ke host yang tidak diizinkan.');
    }

    const isLocalDevHost = hostname === 'localhost' || hostname === '127.0.0.1';
    if (
      apiUrl.protocol !== 'https:' &&
      !(apiUrl.protocol === 'http:' && !isProduction && isLocalDevHost)
    ) {
      throw new Error('PULSASYNC_API_URL wajib menggunakan HTTPS.');
    }

    normalizedApiUrl = apiUrl.toString().replace(/\/+$/, '');
  }

  const timezone = data.RECEIPT_TIMEZONE && isValidTimezone(data.RECEIPT_TIMEZONE)
    ? data.RECEIPT_TIMEZONE
    : 'Asia/Jakarta';

  return {
    telegramBotToken: data.TELEGRAM_BOT_TOKEN,
    telegramBotUsername: data.TELEGRAM_BOT_USERNAME,
    telegramWebhookSecret: data.TELEGRAM_WEBHOOK_SECRET,
    pulsaSyncApiUrl: normalizedApiUrl,
    pulsaSyncReceiptApiSecret: data.PULSASYNC_RECEIPT_API_SECRET,
    adminTelegramIds: parseAdminTelegramIds(data.ADMIN_TELEGRAM_IDS),
    receiptWatermark: data.RECEIPT_WATERMARK || 'Pulsa Sync',
    receiptTimezone: timezone,
    customerHistoryPageSize: clampPageSize(data.CUSTOMER_HISTORY_PAGE_SIZE, 5),
    adminHistoryPageSize: clampPageSize(data.ADMIN_HISTORY_PAGE_SIZE, 10),
    isProduction,
  };
}

let cachedEnv: BotEnv | null = null;

export function getEnv(): BotEnv {
  if (!cachedEnv) {
    cachedEnv = parseBotEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache(): void {
  cachedEnv = null;
}
