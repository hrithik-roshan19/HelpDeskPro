import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';
import type { ZohoFsmClient } from '../integrations/zohoClient.ts';
import { istDateString } from '../utils/calendar.ts';
import { refreshMasterDataForBranch, rolloverPlannerForBranch, syncStatusesForBranch } from '../services/syncService.ts';

export type JobKind = 'sync_status' | 'refresh_master_data' | 'planner_rollover';

export async function enqueueJob(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    kind: JobKind;
    idempotencyKey: string;
    scheduledAtUtc?: Date;
    payload?: Prisma.InputJsonValue;
    maxAttempts?: number;
  },
) {
  return prisma.backgroundJob.upsert({
    where: {
      branchId_idempotencyKey: {
        branchId: input.branchId,
        idempotencyKey: input.idempotencyKey,
      },
    },
    create: {
      branchId: input.branchId,
      kind: input.kind,
      idempotencyKey: input.idempotencyKey,
      status: 'pending',
      scheduledAtUtc: input.scheduledAtUtc ?? new Date(),
      maxAttempts: input.maxAttempts ?? 5,
      payload: input.payload,
    },
    update: {},
  });
}

export async function claimNextJob(
  prisma: PrismaClient,
  leaseOwner: string,
  leaseMs = 120_000,
  now = new Date(),
) {
  const candidates = await prisma.backgroundJob.findMany({
    where: {
      OR: [
        { status: 'pending', scheduledAtUtc: { lte: now } },
        { status: 'retry_wait', retryAfterUtc: { lte: now } },
        { status: 'running', leaseUntilUtc: { lt: now } },
      ],
    },
    orderBy: [{ scheduledAtUtc: 'asc' }, { id: 'asc' }],
    take: 5,
  });

  const leaseUntil = new Date(now.getTime() + leaseMs);
  for (const job of candidates) {
    if (job.attempts >= job.maxAttempts) {
      await prisma.backgroundJob.updateMany({
        where: { id: job.id, status: job.status },
        data: { status: 'dead_letter', finishedAtUtc: now, lastFailureCode: 'MAX_ATTEMPTS_EXCEEDED' },
      });
      continue;
    }

    const claimed = await prisma.backgroundJob.updateMany({
      where: {
        id: job.id,
        status: job.status,
      },
      data: {
        status: 'running',
        leaseOwner,
        leaseUntilUtc: leaseUntil,
        startedAtUtc: job.startedAtUtc ?? now,
        lastAttemptUtc: now,
        attempts: { increment: 1 },
      },
    });
    if (claimed.count === 1) {
      return prisma.backgroundJob.findUnique({ where: { id: job.id } });
    }
  }
  return null;
}

export async function processJob(
  prisma: PrismaClient,
  zoho: ZohoFsmClient,
  leaseOwner: string,
  now = new Date(),
) {
  const job = await claimNextJob(prisma, leaseOwner, 120_000, now);
  if (!job) return null;

  const startedMs = Date.now();
  try {
    let result: Record<string, unknown>;
    if (job.kind === 'sync_status') {
      result = await syncStatusesForBranch(prisma, job.branchId, zoho);
    } else if (job.kind === 'refresh_master_data') {
      const md = await refreshMasterDataForBranch(prisma, job.branchId, zoho);
      result = { success: !md.error, companies: md.companies.length, contacts: md.contacts.length };
    } else if (job.kind === 'planner_rollover') {
      result = await rolloverPlannerForBranch(prisma, job.branchId, zoho, { now, forceRetry: true });
    } else {
      throw new Error(`Unsupported job kind: ${job.kind}`);
    }

    if (result.success === false) {
      throw new Error(String(result.error ?? 'Job reported failure'));
    }

    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: 'completed',
        finishedAtUtc: new Date(),
        leaseUntilUtc: null,
        lastDiagnostic: {
          durationMs: Date.now() - startedMs,
          ...result,
        } as Prisma.InputJsonValue,
      },
    });
    return { jobId: job.id, status: 'completed', result };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : 'Job execution failed').slice(0, 500);
    const exhausted = job.attempts >= job.maxAttempts;
    const backoffMs = Math.min(300_000, 1000 * 2 ** Math.max(0, job.attempts - 1));
    await prisma.backgroundJob.update({
      where: { id: job.id },
      data: {
        status: exhausted ? 'dead_letter' : 'retry_wait',
        leaseUntilUtc: null,
        finishedAtUtc: exhausted ? new Date() : null,
        retryAfterUtc: exhausted ? null : new Date(now.getTime() + backoffMs),
        lastFailureCode: exhausted ? 'MAX_ATTEMPTS_EXCEEDED' : 'EXECUTION_ERROR',
        lastErrorSummary: msg,
        lastDiagnostic: { durationMs: Date.now() - startedMs } as Prisma.InputJsonValue,
      },
    });
    return { jobId: job.id, status: exhausted ? 'dead_letter' : 'retry_wait', error: msg };
  }
}

export async function ensureScheduledBranchJobs(
  prisma: PrismaClient,
  branchId: bigint,
  now = new Date(),
) {
  const istToday = istDateString(now);
  const quarterHourBucket = Math.floor(now.getTime() / (15 * 60_000));
  const hourBucket = Math.floor(now.getTime() / (60 * 60_000));

  await enqueueJob(prisma, {
    branchId,
    kind: 'sync_status',
    idempotencyKey: `sync_status:${quarterHourBucket}`,
    scheduledAtUtc: now,
  });
  await enqueueJob(prisma, {
    branchId,
    kind: 'refresh_master_data',
    idempotencyKey: `refresh_master_data:${hourBucket}`,
    scheduledAtUtc: now,
  });
  await enqueueJob(prisma, {
    branchId,
    kind: 'planner_rollover',
    idempotencyKey: `planner_rollover:${istToday}`,
    scheduledAtUtc: now,
  });
}
