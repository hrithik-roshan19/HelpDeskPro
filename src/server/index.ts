import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createApp } from './app.ts';
import { createPrismaClient, disconnectPrisma } from './db.ts';
import { loadEnv, loadLocalEnvFile } from './env.ts';
import { StructuredLogger } from './logger.ts';

export async function startServer(options: { ephemeral?: boolean } = {}) {
  loadLocalEnvFile();
  const env = loadEnv();
  if (!options.ephemeral && env.NODE_ENV === 'development' && existsSync('.env.development.local')) {
    const localPort = parseEnv(readFileSync('.env.development.local', 'utf8')).HELPDESK_DEV_API_PORT;
    if (localPort) env.PORT = loadEnv({ ...process.env, PORT: localPort }).PORT;
  }
  const logger = new StructuredLogger(env.LOG_LEVEL);
  const prisma = env.DATABASE_URL ? createPrismaClient(env.DATABASE_URL) : null;
  const app = createApp({ env, prisma, logger });

  const server = app.listen(options.ephemeral ? 0 : env.PORT, env.HOST, () => {
    logger.info('server_started', {
      host: env.HOST,
      port: (server.address() as { port: number }).port,
      nodeEnv: env.NODE_ENV,
      databaseConfigured: Boolean(prisma),
    });
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info('server_shutdown_started', { signal });
    await new Promise<void>(resolveClose => server.close(() => resolveClose()));
    await disconnectPrisma(prisma);
    logger.info('server_shutdown_complete', { signal });
  };

  if (!options.ephemeral) process.on('SIGTERM', () => {
    void shutdown('SIGTERM').finally(() => process.exit(0));
  });
  if (!options.ephemeral) process.on('SIGINT', () => {
    void shutdown('SIGINT').finally(() => process.exit(0));
  });

  return { app, server, prisma, shutdown };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  void startServer().catch(err => {
    console.error('Server failed to start:', err instanceof Error ? err.message : 'unknown error');
    process.exitCode = 1;
  });
}
