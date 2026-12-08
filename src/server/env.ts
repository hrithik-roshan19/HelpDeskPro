import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

const booleanString = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform(v => v === 'true' || v === '1');

const mysqlUrl = z
  .string()
  .optional()
  .refine(
    v => !v || v.startsWith('mysql://'),
    'Connection URL must use the mysql:// scheme',
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().min(1).default('127.0.0.1'),
  TZ: z.string().min(1).default('UTC'),
  DATABASE_URL: mysqlUrl,
  SHADOW_DATABASE_URL: mysqlUrl,
  HELPDESK_TEST_DATABASE_URL: mysqlUrl,
  TEST_DATABASE_URL: mysqlUrl,
  HELPDESK_APPROVED_TEST_DB: z.string().optional(),
  HELPDESK_SESSION_SECRET: z.string().optional(),
  TRUST_PROXY: booleanString,
  LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error']).default('info'),
});

export type AppEnv = z.infer<typeof envSchema> & {
  sessionSecret: string;
  testDatabaseUrl?: string;
};

export function loadLocalEnvFile(filePath = resolve('.env')): void {
  if (existsSync(filePath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(filePath);
  }
}

function parseDbName(url: string): string {
  return new URL(url).pathname.replace(/^\//, '');
}

export function resolveTestDatabaseUrl(
  source: Record<string, string | undefined> = process.env,
): string | undefined {
  const primary = source.HELPDESK_TEST_DATABASE_URL?.trim() || undefined;
  const alias = source.TEST_DATABASE_URL?.trim() || undefined;
  if (primary && alias && primary !== alias) {
    throw new Error('HELPDESK_TEST_DATABASE_URL and TEST_DATABASE_URL conflict; align both to helpdesk_pro_test');
  }
  const chosen = primary ?? alias;
  if (chosen && parseDbName(chosen) !== 'helpdesk_pro_test') {
    throw new Error('Test database URL must target the isolated helpdesk_pro_test database');
  }
  return chosen;
}

export function loadEnv(source: Record<string, string | undefined> = process.env): AppEnv {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const details = parsed.error.issues.map(i => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  const data = parsed.data;
  const testDatabaseUrl = resolveTestDatabaseUrl(source);

  if (data.SHADOW_DATABASE_URL && parseDbName(data.SHADOW_DATABASE_URL) !== 'helpdesk_pro_shadow') {
    throw new Error('Invalid environment configuration: SHADOW_DATABASE_URL must target helpdesk_pro_shadow');
  }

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
    testDatabaseUrl,
    sessionSecret: data.HELPDESK_SESSION_SECRET && data.HELPDESK_SESSION_SECRET.length >= 16
      ? data.HELPDESK_SESSION_SECRET
      : 'dev-only-ephemeral-session-secret-not-for-production',
  };
}
