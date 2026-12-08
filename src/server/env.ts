import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform(v => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('127.0.0.1'),
  TZ: z.string().min(1).default('UTC'),
  DATABASE_URL: z
    .string()
    .optional()
    .refine(
      v => !v || v.startsWith('mysql://'),
      'DATABASE_URL must use the mysql:// scheme',
    ),
  HELPDESK_SESSION_SECRET: z.string().optional(),
  TRUST_PROXY: booleanString,
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type AppEnv = z.infer<typeof envSchema> & {
  sessionSecret: string;
};

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production') {
    if (!data.DATABASE_URL) {
      throw new Error('Invalid environment configuration: DATABASE_URL is required in production');
    }
    if (!data.HELPDESK_SESSION_SECRET || data.HELPDESK_SESSION_SECRET.length < 32) {
      throw new Error('Invalid environment configuration: HELPDESK_SESSION_SECRET must be at least 32 characters in production');
    }
  }

  return {
    ...data,
    sessionSecret: data.HELPDESK_SESSION_SECRET && data.HELPDESK_SESSION_SECRET.length >= 16
      ? data.HELPDESK_SESSION_SECRET
      : 'dev-only-ephemeral-session-secret-not-for-production',
  };
}
