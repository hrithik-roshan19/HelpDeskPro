import { isLystlocLiveAuthorized, LiveLystlocHttpTransport, SimulatedLystlocTransport } from '../integrations/lystlocClient.ts';
import { ingestLiveLystlocVisits, ingestSimulatedVisits, purgeExpiredLocations } from '../services/mapsTrackingService.ts';
import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';
import { istDateString } from '../utils/calendar.ts';
import { isErpNextLiveAuthorized } from '../integrations/erpnextClient.ts';
import { syncAllErpNextMasters } from '../services/erpnextSyncService.ts';
import { refreshMasterDataForBranch, rolloverPlannerForBranch, syncStatusesForBranch } from '../services/syncService.ts';

export type JobKind = 'sync_status' | 'refresh_master_data' | 'planner_rollover' | 'erpnext_sync' | 'lystloc_sync';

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
        status: job.status, attempts: job.attempts, leaseUntilUtc: job.leaseUntilUtc,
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

async function notifySimulation(prisma: PrismaClient, branchId: bigint, jobId: bigint, failed: boolean) {
  const grants = await prisma.branchGrant.findMany({
    where: { branchId, user: { disabled: false, isDeleted: false, isActive: true },
      role: { permissions: { some: { permission: { code: { in: ['*', 'integrations:sync'] } } } } } },
    select: { userId: true },
  });
  const users = [...new Set(grants.map(g => g.userId))];
  if (users.length) await prisma.appNotification.createMany({
    data: users.map(userId => ({ branchId, userId, refId: jobId, refModule: 'lystloc',
      kind: failed ? 'lystloc_sim_failed' : 'lystloc_sim_recovered',
      title: failed ? 'Lystloc simulation failed' : 'Lystloc simulation recovered',
      body: 'Check simulation history in Integration Status.' })),
  });
}

export async function processJob(
  prisma: PrismaClient,
  leaseOwner: string,
  now = new Date(),
) {
  const job = await claimNextJob(prisma, leaseOwner, 120_000, now);
  if (!job) return null;

  const startedMs = Date.now();
  try {
    let result: Record<string, unknown>;
    if (job.kind === 'sync_status') {
      result = await syncStatusesForBranch(prisma, job.branchId);
    } else if (job.kind === 'refresh_master_data') {
      const md = await refreshMasterDataForBranch(prisma, job.branchId);
      result = { success: !md.error, companies: md.companies.length, contacts: md.contacts.length };
    } else if (job.kind === 'planner_rollover') {
      result = await rolloverPlannerForBranch(prisma, job.branchId, { now, forceRetry: true });
    } else if (job.kind === 'lystloc_sync') {
      if (isLystlocLiveAuthorized()) {
        const day = istDateString(now);
        const raw = await new LiveLystlocHttpTransport().dayRaw(day);
        const ingested = await ingestLiveLystlocVisits(prisma, job.branchId, raw.points);
        const purged = process.env.LYSTLOC_RETENTION_ENFORCE === 'true'
          ? await purgeExpiredLocations(prisma, job.branchId, undefined, now)
          : { deleted: 0 };
        result = {
          simulated: false,
          mode: 'live-readonly',
          date: day,
          employeesReturned: raw.employees.length,
          sitePointsFetched: raw.points.length,
          ...ingested,
          purgedRows: purged.deleted,
        };
      } else if (process.env.LYSTLOC_MODE === 'simulated') {
        const points = await new SimulatedLystlocTransport().day(istDateString(now));
        result = { simulated: true, ...await ingestSimulatedVisits(prisma, job.branchId, points) };
      } else {
        throw new Error('Lystloc synchronization blocked');
      }
    } else if (job.kind === 'erpnext_sync') {
      if (!isErpNextLiveAuthorized()) {
        result = { skipped: true, reason: 'ERPNEXT_LIVE_AUTHORIZED is not enabled' };
      } else {
        const results = await syncAllErpNextMasters(prisma, {
          branchId: job.branchId,
          actorRef: 'worker:schedule',
          actorId: null,
          incremental: true,
          trigger: 'schedule',
        });
        const failed = results.filter(r => r.status === 'failed');
        result = {
          success: failed.length === 0,
          streams: results.length,
          failed: failed.length,
          ...(failed.length > 0 ? { error: failed.map(f => `${f.stream}: ${f.error ?? 'failed'}`).join('; ') } : {}),
        };
      }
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
        lastFailureCode: null, lastErrorSummary: null, retryAfterUtc: null,
        finishedAtUtc: new Date(),
        leaseUntilUtc: null,
        lastDiagnostic: {
          durationMs: Date.now() - startedMs,
          ...result,
        } as Prisma.InputJsonValue,
      },
    });
    if (job.kind === 'lystloc_sync' && job.lastFailureCode)
      await notifySimulation(prisma, job.branchId, job.id, false).catch(() => console.warn('Simulation notification failed'));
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
    if (job.kind === 'lystloc_sync' && !job.lastFailureCode)
      await notifySimulation(prisma, job.branchId, job.id, true).catch(() => console.warn('Simulation notification failed'));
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

  if (isLystlocLiveAuthorized() || (process.env.LYSTLOC_MODE === 'simulated' && process.env.LYSTLOC_SIMULATED_SCHEDULE === 'true')) {
    await queueLystlocSimulation(prisma, branchId, now);
  }

  if (isErpNextLiveAuthorized()) {
    const intervalMin = Math.max(5, Number(process.env.ERPNEXT_SYNC_INTERVAL_MINUTES ?? 60));
    const erpBucket = Math.floor(now.getTime() / (intervalMin * 60_000));
    await enqueueJob(prisma, {
      branchId,
      kind: 'erpnext_sync',
      idempotencyKey: `erpnext_sync:${erpBucket}`,
      scheduledAtUtc: now,
    });
  }
}

export function queueLystlocSimulation(prisma: PrismaClient, branchId: bigint, now = new Date()) {
  const minutes = Math.max(5, Math.min(1440, Number(process.env.LYSTLOC_SYNC_INTERVAL_MINUTES) || 5));
  return enqueueJob(prisma, { branchId, kind: 'lystloc_sync', scheduledAtUtc: now,
    idempotencyKey: 'lystloc_sync:' + Math.floor(now.getTime() / (minutes * 60000)) });
}
