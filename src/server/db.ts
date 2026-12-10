import { PrismaPg } from '@prisma/adapter-pg';
import pg from 'pg';
import { PrismaClient } from '../generated/prisma/client.ts';

const DEFAULT_ALLOWED_DBS = new Set([
  'helpdesk_pro_pern',
  'helpdesk_pro_pern_test',
  'helpdesk_pro_pern_shadow',
]);

export function parseAllowedDatabases(raw = process.env.HELPDESK_ALLOWED_DBS): Set<string> {
  if (!raw?.trim()) return DEFAULT_ALLOWED_DBS;
  const parsed = raw
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  for (const name of parsed) {
    if (!DEFAULT_ALLOWED_DBS.has(name)) {
      throw new Error(`Database '${name}' is not in the permitted prototype allowlist`);
    }
  }
  return new Set(parsed);
}

export function assertAllowedPrototypeDatabase(databaseUrl: string): string {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'postgresql:' && url.protocol !== 'postgres:') {
    throw new Error('DATABASE_URL must use postgresql://');
  }
  const database = url.pathname.replace(/^\//, '');
  if (!database || !url.username) {
    throw new Error('DATABASE_URL must include database name and username');
  }
  const allowed = parseAllowedDatabases();
  if (!allowed.has(database)) {
    throw new Error(`Refusing connection to non-prototype database '${database}'`);
  }
  return database;
}

export function createPrismaClient(databaseUrl: string): PrismaClient {
  assertAllowedPrototypeDatabase(databaseUrl);
  const pool = new pg.Pool({
    connectionString: databaseUrl,
    max: 15,
    connectionTimeoutMillis: 10_000,
    idleTimeoutMillis: 30_000,
    options: '-c TimeZone=UTC',
  });
  pool.on('error', err => {
    console.error('Unexpected PostgreSQL pool error:', err);
  });
  const adapter = new PrismaPg(pool);
  return new PrismaClient({ adapter, log: [] });
}

export async function checkDatabaseReady(client: PrismaClient): Promise<{
  ok: boolean;
  database?: string;
  version?: string;
  error?: string;
}> {
  try {
    const rows = await client.$queryRaw<Array<{ db: string; version: string }>>`
      SELECT current_database() AS db, version() AS version
    `;
    const row = rows[0];
    if (!row?.db || !row.version) {
      return { ok: false, error: 'Database metadata query returned empty result' };
    }
    const allowed = parseAllowedDatabases();
    if (!allowed.has(row.db)) {
      return { ok: false, error: `Connected database '${row.db}' is not allowlisted` };
    }
    return { ok: true, database: row.db, version: row.version };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Database readiness check failed',
    };
  }
}

export async function disconnectPrisma(client: PrismaClient | null): Promise<void> {
  if (!client) return;
  await client.$disconnect();
}
