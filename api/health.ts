import type { VercelRequest, VercelResponse } from '../src/types/vercel.js';

export default function handler(req: VercelRequest, res: VercelResponse): void {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    res.status(405).json({ ok: false, error: 'Method Not Allowed' });
    return;
  }

  res.status(200).json({
    ok: true,
    service: 'bot-nota-pulsa-sync',
    timestamp: new Date().toISOString(),
  });
}
