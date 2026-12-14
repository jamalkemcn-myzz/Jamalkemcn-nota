import { z } from 'zod';
import { BotEnv, getEnv } from '../config/env.js';

export const DEFAULT_API_TIMEOUT_MS = 8000;
export const MAX_RESPONSE_BYTES = 1_048_576; // 1 MB

export type ApiErrorCode =
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'RESPONSE_TOO_LARGE'
  | 'INVALID_RESPONSE'
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR';

export class PulsaSyncApiError extends Error {
  readonly code: ApiErrorCode;
  readonly statusCode: number;
  readonly userMessage: string;

  constructor(code: ApiErrorCode, statusCode: number, userMessage: string, internalMessage?: string) {
    super(internalMessage ?? userMessage);
    this.name = 'PulsaSyncApiError';
    this.code = code;
    this.statusCode = statusCode;
    this.userMessage = userMessage;
  }
}

export type FetchLike = typeof fetch;

export interface PulsaSyncClientOptions {
  env?: BotEnv;
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  maxResponseBytes?: number;
}

const errorBodySchema = z.object({
  ok: z.literal(false).optional(),
  error: z.string().optional(),
  message: z.string().optional(),
});

async function readTextWithLimit(response: Response, maxBytes: number): Promise<string> {
  const contentLengthHeader = response.headers.get('content-length');
  if (contentLengthHeader) {
    const declaredLength = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declaredLength) && declaredLength > maxBytes) {
      throw new PulsaSyncApiError(
        'RESPONSE_TOO_LARGE',
        502,
        'Respons dari server utama terlalu besar untuk diproses.'
      );
    }
  }

  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      throw new PulsaSyncApiError(
        'RESPONSE_TOO_LARGE',
        502,
        'Respons dari server utama terlalu besar untuk diproses.'
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new PulsaSyncApiError(
          'RESPONSE_TOO_LARGE',
          502,
          'Respons dari server utama terlalu besar untuk diproses.'
        );
      }
      chunks.push(value);
    }
  }

  return Buffer.concat(chunks).toString('utf8');
}

export class PulsaSyncApiClient {
  private readonly env: BotEnv;
  private readonly fetchImpl: FetchLike;
  private readonly timeoutMs: number;
  private readonly maxResponseBytes: number;

  constructor(options: PulsaSyncClientOptions = {}) {
    this.env = options.env ?? getEnv();
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = Math.min(options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS, DEFAULT_API_TIMEOUT_MS);
    this.maxResponseBytes = options.maxResponseBytes ?? MAX_RESPONSE_BYTES;
  }

  async postJson<TResponse>(
    path: string,
    body: Record<string, unknown>,
    schema: z.ZodType<TResponse>,
    options: { timeoutMs?: number } = {}
  ): Promise<TResponse> {
    if (!this.env.pulsaSyncApiUrl || !this.env.pulsaSyncReceiptApiSecret) {
      throw new PulsaSyncApiError(
        'SERVER_ERROR',
        503,
        'Integrasi ke server utama Pulsa Sync belum dikonfigurasi.'
      );
    }

    const normalizedPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${this.env.pulsaSyncApiUrl}${normalizedPath}`;
    const effectiveTimeout = Math.min(options.timeoutMs ?? this.timeoutMs, DEFAULT_API_TIMEOUT_MS);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), effectiveTimeout);

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.env.pulsaSyncReceiptApiSecret}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'PulsaSync-ReceiptBot/1.0',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
    } catch (error) {
      if (error instanceof Error && error.name === 'AbortError') {
        throw new PulsaSyncApiError(
          'TIMEOUT',
          504,
          'Koneksi ke server utama Pulsa Sync melebihi batas waktu. Silakan coba beberapa saat lagi.'
        );
      }
      throw new PulsaSyncApiError(
        'NETWORK_ERROR',
        503,
        'Server utama Pulsa Sync sedang tidak dapat dihubungi. Silakan coba beberapa saat lagi.'
      );
    } finally {
      clearTimeout(timer);
    }

    const rawText = await readTextWithLimit(response, this.maxResponseBytes);
    let parsedJson: unknown;
    try {
      parsedJson = rawText.length > 0 ? JSON.parse(rawText) : {};
    } catch {
      throw new PulsaSyncApiError(
        'INVALID_RESPONSE',
        502,
        'Format respons server utama tidak valid.'
      );
    }

    if (!response.ok) {
      const errParsed = errorBodySchema.safeParse(parsedJson);
      const serverMsg = errParsed.success
        ? errParsed.data.error ?? errParsed.data.message
        : undefined;

      if (response.status === 400) {
        throw new PulsaSyncApiError(
          'BAD_REQUEST',
          400,
          serverMsg || 'Permintaan tidak valid. Periksa kembali data yang dikirim.'
        );
      }
      if (response.status === 401) {
        throw new PulsaSyncApiError(
          'UNAUTHORIZED',
          401,
          'Autentikasi internal ke server utama gagal.'
        );
      }
      if (response.status === 403) {
        throw new PulsaSyncApiError(
          'FORBIDDEN',
          403,
          serverMsg || 'Akses ditolak oleh server utama.'
        );
      }
      if (response.status === 404) {
        throw new PulsaSyncApiError(
          'NOT_FOUND',
          404,
          serverMsg || 'Data tidak ditemukan.'
        );
      }
      if (response.status === 429) {
        throw new PulsaSyncApiError(
          'RATE_LIMITED',
          429,
          'Terlalu banyak permintaan. Mohon tunggu sebentar lalu coba lagi.'
        );
      }
      throw new PulsaSyncApiError(
        'SERVER_ERROR',
        response.status,
        'Terjadi gangguan sementara pada server utama Pulsa Sync.'
      );
    }

    const validated = schema.safeParse(parsedJson);
    if (!validated.success) {
      throw new PulsaSyncApiError(
        'INVALID_RESPONSE',
        502,
        'Struktur data dari server utama tidak sesuai kontrak API.'
      );
    }

    return validated.data;
  }
}
