const SENSITIVE_KEYS = new Set([
  'sn',
  'token',
  'authorization',
  'secret',
  'password',
  'telegrambottoken',
  'pulsasyncreceiptapisecret',
  'telegramwebhooksecret',
]);

export function maskSecret(value: string): string {
  if (!value) return '[empty]';
  if (value.length <= 6) return '***';
  return `${value.slice(0, 2)}***${value.slice(-2)}`;
}

export function redactForLog(input: unknown): unknown {
  if (input === null || input === undefined) return input;
  if (typeof input === 'string') {
    if (input.toLowerCase().startsWith('bearer ')) {
      return 'Bearer [REDACTED]';
    }
    return input;
  }
  if (Array.isArray(input)) {
    return input.map((item) => redactForLog(item));
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactForLog(v);
      }
    }
    return out;
  }
  return input;
}
