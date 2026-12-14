import type { Bot } from 'grammy';
import type { Update } from 'grammy/types';
import type { VercelRequest, VercelResponse } from '../src/types/vercel.js';
import { BotContext } from '../src/bot/context.js';
import { createBot } from '../src/bot/instance.js';
import {
  isValidTelegramUpdate,
  MAX_WEBHOOK_BODY_BYTES,
  verifyTelegramWebhookSecret,
} from '../src/bot/webhook-security.js';
import { getEnv } from '../src/config/env.js';

let cachedBot: Bot<BotContext> | null = null;
let botInitPromise: Promise<void> | null = null;

async function getInitializedBot(): Promise<Bot<BotContext>> {
  if (!cachedBot) {
    cachedBot = createBot();
    botInitPromise = cachedBot.init().catch((err) => {
      cachedBot = null;
      botInitPromise = null;
      throw err;
    });
  }
  if (botInitPromise) {
    await botInitPromise;
  }
  return cachedBot;
}

async function extractJsonBody(req: VercelRequest): Promise<unknown> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > MAX_WEBHOOK_BODY_BYTES) {
        throw new Error('PAYLOAD_TOO_LARGE');
      }
      return JSON.parse(req.body);
    }
    const serializedLen = Buffer.byteLength(JSON.stringify(req.body), 'utf8');
    if (serializedLen > MAX_WEBHOOK_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    return req.body;
  }

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_WEBHOOK_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : null;
}

export async function handleWebhookRequest(
  req: VercelRequest,
  res: VercelResponse,
  options: {
    botOverride?: Bot<BotContext>;
    expectedSecret?: string;
  } = {}
): Promise<void> {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  let expectedSecret: string;
  try {
    expectedSecret = options.expectedSecret ?? getEnv().telegramWebhookSecret;
  } catch (error) {
    console.error(
      '[BotNotaPulsaSync] Configuration error:',
      error instanceof Error ? error.message : 'Invalid environment configuration'
    );
    res.status(500).json({ ok: false, error: 'Server configuration error' });
    return;
  }

  const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
  if (!verifyTelegramWebhookSecret(headerSecret, expectedSecret)) {
    res.status(401).json({ ok: false, error: 'Unauthorized' });
    return;
  }

  let body: unknown;
  try {
    body = await extractJsonBody(req);
  } catch (error) {
    if (error instanceof Error && error.message === 'PAYLOAD_TOO_LARGE') {
      res.status(413).json({ ok: false, error: 'Payload too large' });
      return;
    }
    res.status(400).json({ ok: false, error: 'Invalid JSON payload' });
    return;
  }

  if (!isValidTelegramUpdate(body)) {
    res.status(400).json({ ok: false, error: 'Invalid Telegram update payload' });
    return;
  }

  try {
    const bot = options.botOverride ?? (await getInitializedBot());
    await bot.handleUpdate(body as Update);
    res.status(200).json({ ok: true });
  } catch (error) {
    console.error(
      '[BotNotaPulsaSync] Webhook processing error:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    res.status(500).json({ ok: false, error: 'Webhook processing failed' });
  }
}

export default async function handler(req: VercelRequest, res: VercelResponse): Promise<void> {
  await handleWebhookRequest(req, res);
}
