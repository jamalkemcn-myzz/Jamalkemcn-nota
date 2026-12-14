import type { VercelRequest, VercelResponse } from '../src/types/vercel.js';
import { parseAdminTelegramIds } from '../src/config/env.js';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  const botToken = (process.env.TELEGRAM_BOT_TOKEN ?? '').trim();
  const botUsername = (process.env.TELEGRAM_BOT_USERNAME ?? '').trim();
  const webhookSecret = (process.env.TELEGRAM_WEBHOOK_SECRET ?? '').trim();
  const apiUrl = (process.env.PULSASYNC_API_URL ?? '').trim();
  const apiSecret = (process.env.PULSASYNC_RECEIPT_API_SECRET ?? '').trim();
  const adminIds = parseAdminTelegramIds(process.env.ADMIN_TELEGRAM_IDS);

  res.status(200).json({
    ok: true,
    service: 'bot-nota-pulsa-sync',
    timestamp: new Date().toISOString(),
    config: {
      telegramTokenSet: botToken.length >= 10,
      telegramUsernameSet: botUsername.length >= 3,
      webhookSecretSet: webhookSecret.length >= 1,
      pulsaSyncApiUrlSet: apiUrl.startsWith('https://'),
      pulsaSyncSecretSet: apiSecret.length >= 1,
      adminIdsCount: adminIds.size,
    },
  });
}
