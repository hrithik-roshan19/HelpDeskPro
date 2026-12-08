import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { PrismaClient } from '../generated/prisma/client.ts';

export function createPrismaClient(databaseUrl: string): PrismaClient {
  const url = new URL(databaseUrl);
  if (url.protocol !== 'mysql:') {
    throw new Error('DATABASE_URL must use mysql://');
  }
  const database = url.pathname.replace(/^\//, '');
  if (!database || !url.username) {
    throw new Error('DATABASE_URL must include database name and username');
  }

  const isLocalDev = ['localhost', '127.0.0.1'].includes(url.hostname) && process.env.NODE_ENV !== 'production';
  const adapter = new PrismaMariaDb({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database,
    connectionLimit: 10,
    timezone: '+00:00',
    charset: 'utf8mb4',
    ...(isLocalDev ? { allowPublicKeyRetrieval: true } : {}),
  });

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
      SELECT DATABASE() AS db, VERSION() AS version
    `;
    const row = rows[0];
    if (!row?.db || !row.version) {
      return { ok: false, error: 'Database metadata query returned empty result' };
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
