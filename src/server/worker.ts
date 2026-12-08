import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createPrismaClient, disconnectPrisma } from './db.ts';
import { loadEnv, loadLocalEnvFile } from './env.ts';
import { ZohoFsmClient, loadZohoConfigFromEnv } from './integrations/zohoClient.ts';
import { StructuredLogger } from './logger.ts';
import { ensureScheduledBranchJobs, processJob } from './workers/jobRunner.ts';

export type WorkerTickResult = {
  branchesVisited: number;
  processed: Array<{
    jobId: bigint;
    status: string;
    error?: string;
    result?: Record<string, unknown>;
  }>;
};

export async function runWorkerTick(options: {
  prisma: PrismaClient;
  zoho: ZohoFsmClient;
  logger: StructuredLogger;
  leaseOwner?: string;
  now?: Date;
  scheduleBranches?: boolean;
  maxJobs?: number;
}): Promise<WorkerTickResult> {
  const now = options.now ?? new Date();
  const leaseOwner = options.leaseOwner ?? `worker-${process.pid}`;
  const maxJobs = options.maxJobs ?? 25;

  let branchesVisited = 0;
  if (options.scheduleBranches !== false) {
    const branches = await options.prisma.branch.findMany({
      select: { id: true, code: true },
      orderBy: { id: 'asc' },
    });
    branchesVisited = branches.length;
    for (const branch of branches) {
      await ensureScheduledBranchJobs(options.prisma, branch.id, now);
    }
  }

  const processed: WorkerTickResult['processed'] = [];
  for (let i = 0; i < maxJobs; i++) {
    const outcome = await processJob(options.prisma, options.zoho, leaseOwner, now);
    if (!outcome) break;
    processed.push(outcome);
    options.logger.info('worker_job_processed', {
      jobId: outcome.jobId.toString(),
      status: outcome.status,
      ...(outcome.error ? { error: outcome.error } : {}),
    });
  }

  return { branchesVisited, processed };
}

export async function startWorker(options?: {
  once?: boolean;
  scheduleBranches?: boolean;
  pollIntervalMs?: number;
}) {
  loadLocalEnvFile();
  const env = loadEnv();
  const logger = new StructuredLogger(env.LOG_LEVEL);
  if (!env.DATABASE_URL) {
    throw new Error('DATABASE_URL is required to run the background worker.');
  }
  const prisma = createPrismaClient(env.DATABASE_URL);
  const zoho = new ZohoFsmClient(loadZohoConfigFromEnv());
  const pollIntervalMs = options?.pollIntervalMs ?? 30_000;
  const leaseOwner = `worker-${process.pid}`;

  logger.info('worker_started', {
    once: Boolean(options?.once),
    pollIntervalMs,
    zohoConfigured: zoho.isConfigured(),
  });

  if (options?.once) {
    try {
      return await runWorkerTick({
        prisma,
        zoho,
        logger,
        leaseOwner,
        scheduleBranches: options.scheduleBranches,
      });
    } finally {
      await disconnectPrisma(prisma);
      logger.info('worker_stopped', { mode: 'once' });
    }
  }

  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await runWorkerTick({
        prisma,
        zoho,
        logger,
        leaseOwner,
        scheduleBranches: options?.scheduleBranches,
      });
    } catch (err) {
      logger.error('worker_tick_failed', {
        message: err instanceof Error ? err.message : 'Worker tick failed',
      });
    } finally {
      running = false;
    }
  };

  await tick();
  const timer = setInterval(() => {
    void tick();
  }, pollIntervalMs);

  const shutdown = async (signal: string) => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    logger.info('worker_shutdown_started', { signal });
    while (running) {
      await new Promise(r => setTimeout(r, 50));
    }
    await disconnectPrisma(prisma);
    logger.info('worker_stopped', { signal });
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM').finally(() => process.exit(0));
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT').finally(() => process.exit(0));
  });

  return { shutdown };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const once = process.argv.includes('--once');
  const scheduleBranches = !process.argv.includes('--no-schedule');
  void startWorker({ once, scheduleBranches }).catch(err => {
    console.error('Worker failed:', err instanceof Error ? err.message : 'unknown error');
    process.exitCode = 1;
  });
}
