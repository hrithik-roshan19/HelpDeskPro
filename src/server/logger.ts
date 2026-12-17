const REDACTED_KEYS = new Set([
  'password', 'newpassword', 'currentpassword', 'confirmpassword', 'inviteurl', 'reseturl', 'rawtoken', 'signaturedataurl',
  'passwordhash',
  'token',
  'tokenhash',
  'secret',
  'sessionsecret',
  'authorization',
  'cookie',
  'databaseurl',
  'database_url',
  'connectionstring',
  'refresh_token',
  'client_secret',
]);

const LEVEL_RANK = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
} as const;

export type LogLevel = keyof typeof LEVEL_RANK;

export function sanitizeLogValue(value: unknown, depth = 0): unknown {
  if (depth > 5) return '[truncated]';
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') {
    return value.replace(/mysql:\/\/[^\s]+/gi, 'mysql://[REDACTED]');
  }
  if (Array.isArray(value)) {
    return value.map(item => sanitizeLogValue(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (REDACTED_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = sanitizeLogValue(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export class StructuredLogger {
  private readonly minRank: number;
  private readonly sink: (line: string) => void;

  constructor(level: LogLevel = 'info', sink: (line: string) => void = line => console.log(line)) {
    this.minRank = LEVEL_RANK[level];
    this.sink = sink;
  }

  log(level: LogLevel, event: string, meta?: Record<string, unknown>) {
    if (LEVEL_RANK[level] < this.minRank) return;
    const entry = {
      at: new Date().toISOString(),
      level,
      event,
      ...(meta ? (sanitizeLogValue(meta) as Record<string, unknown>) : {}),
    };
    this.sink(JSON.stringify(entry));
  }

  debug(event: string, meta?: Record<string, unknown>) {
    this.log('debug', event, meta);
  }

  info(event: string, meta?: Record<string, unknown>) {
    this.log('info', event, meta);
  }

  warn(event: string, meta?: Record<string, unknown>) {
    this.log('warn', event, meta);
  }

  error(event: string, meta?: Record<string, unknown>) {
    this.log('error', event, meta);
  }
}
