import type { PrismaClient } from '../../generated/prisma/client.ts';
import { ConflictError, NotFoundError } from '../errors.ts';

export const ERPNEXT_SYNC_ENTITIES = [
  'erpnext_customers',
  'erpnext_addresses',
  'erpnext_contacts',
  'erpnext_items',
  'erpnext_employees',
  'erpnext_holidays',
] as const;

export type ErpNextSyncEntity = (typeof ERPNEXT_SYNC_ENTITIES)[number];

export const ENTITY_LABELS: Record<ErpNextSyncEntity, string> = {
  erpnext_customers: 'Customers',
  erpnext_addresses: 'Addresses',
  erpnext_contacts: 'Contacts',
  erpnext_items: 'Items',
  erpnext_employees: 'Employees',
  erpnext_holidays: 'Holidays',
};

export type SyncTrigger = 'schedule' | 'manual' | 'retry';

export const STALE_MINUTES = 30;
export const STALE_MESSAGE = 'Stopped before finishing (server restarted or timed out). Retry to run it again.';

export async function closeStaleSyncRuns(prisma: PrismaClient, branchId?: bigint): Promise<number> {
  const before = new Date(Date.now() - STALE_MINUTES * 60_000);
  const res = await prisma.erpnextSyncLog.updateMany({
    where: {
      status: 'running',
      startedAt: { lt: before },
      ...(branchId !== undefined ? { branchId } : {}),
    },
    data: {
      status: 'failed',
      message: STALE_MESSAGE,
      finishedAt: new Date(),
    },
  });
  return res.count;
}

export async function startSyncLogRun(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    entity: ErpNextSyncEntity;
    mode: 'full' | 'incremental';
    trigger: SyncTrigger;
    triggeredBy: bigint | null;
    retryOfId?: bigint | null;
  },
) {
  await closeStaleSyncRuns(prisma, input.branchId);

  const running = await prisma.erpnextSyncLog.findFirst({
    where: {
      branchId: input.branchId,
      source: 'erpnext',
      entity: input.entity,
      status: 'running',
    },
    select: { id: true },
  });
  if (running) {
    throw new ConflictError(`${ENTITY_LABELS[input.entity]} sync is already running in this branch.`);
  }

  return prisma.erpnextSyncLog.create({
    data: {
      branchId: input.branchId,
      source: 'erpnext',
      entity: input.entity,
      direction: 'in',
      mode: input.mode,
      status: 'running',
      trigger: input.trigger,
      triggeredBy: input.triggeredBy,
      retryOfId: input.retryOfId ?? null,
      startedAt: new Date(),
    },
  });
}

async function notifyWatchersOnStateChange(
  prisma: PrismaClient,
  log: {
    id: bigint;
    branchId: bigint;
    source: string;
    entity: string;
    status: string;
    triggeredBy: bigint | null;
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    message: string;
  },
) {
  const previous = await prisma.erpnextSyncLog.findFirst({
    where: {
      branchId: log.branchId,
      source: log.source,
      entity: log.entity,
      id: { not: log.id },
      status: { not: 'running' },
    },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { status: true },
  });

  const label = ENTITY_LABELS[log.entity as ErpNextSyncEntity] ?? log.entity;
  const wasFailing = previous?.status === 'failed';
  const failedNow = log.status === 'failed';
  const recoveredNow = log.status === 'success' && wasFailing;
  const firstFailure = failedNow && !wasFailing;
  if (!firstFailure && !recoveredNow) return;

  const grants = await prisma.branchGrant.findMany({
    where: {
      branchId: log.branchId,
      user: { disabled: false },
      role: {
        permissions: {
          some: {
            permission: {
              code: { in: ['*', 'masters:write', 'admin:write'] },
            },
          },
        },
      },
    },
    select: { userId: true },
  });

  const targetUserIds = [...new Set(grants.map(g => g.userId))].filter(
    uid => log.triggeredBy === null || uid !== log.triggeredBy,
  );
  if (targetUserIds.length === 0) return;

  const title = firstFailure
    ? `ERPNext sync failed: ${label}`
    : `ERPNext sync recovered: ${label}`;
  const body = firstFailure
    ? log.message.slice(0, 500) || 'ERPNext synchronization failed.'
    : `Created ${log.createdCount}, updated ${log.updatedCount}, skipped ${log.skippedCount}.`;

  await prisma.appNotification.createMany({
    data: targetUserIds.map(userId => ({
      branchId: log.branchId,
      userId,
      kind: firstFailure ? 'erpnext_sync_failed' : 'erpnext_sync_recovered',
      title: title.slice(0, 140),
      body,
      link: '/integrations',
      refModule: 'SyncLog',
      refId: log.id,
      actorId: log.triggeredBy,
    })),
  });
}

export async function finishSyncLogRun(
  prisma: PrismaClient,
  input: {
    logId: bigint;
    status: 'success' | 'failed';
    recordsFetched: number;
    createdCount: number;
    updatedCount: number;
    skippedCount: number;
    failedCount: number;
    message: string;
  },
) {
  const updated = await prisma.erpnextSyncLog.update({
    where: { id: input.logId },
    data: {
      status: input.status,
      recordsFetched: input.recordsFetched,
      createdCount: input.createdCount,
      updatedCount: input.updatedCount,
      skippedCount: input.skippedCount,
      failedCount: input.failedCount,
      message: input.message.slice(0, 4000),
      finishedAt: new Date(),
    },
  });

  await notifyWatchersOnStateChange(prisma, updated).catch(err => {
    console.error('notifyWatchersOnStateChange failed:', err);
  });
  return updated;
}

export async function listSyncLogs(
  prisma: PrismaClient,
  branchId: bigint,
  q: { entity?: string; status?: string; page?: number; pageSize?: number },
) {
  await closeStaleSyncRuns(prisma, branchId);
  const pageSize = Math.min(Math.max(q.pageSize ?? 25, 1), 100);
  const page = Math.max(q.page ?? 1, 1);

  const where = {
    branchId,
    source: 'erpnext',
    ...(q.entity ? { entity: q.entity } : {}),
    ...(q.status ? { status: q.status } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.erpnextSyncLog.count({ where }),
    prisma.erpnextSyncLog.findMany({
      where,
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  const userIds = [...new Set(rows.map(r => r.triggeredBy).filter((v): v is bigint => v !== null))];
  const users = userIds.length
    ? await prisma.user.findMany({
        where: { id: { in: userIds } },
        select: { id: true, fullName: true, login: true },
      })
    : [];
  const userMap = new Map(users.map(u => [u.id.toString(), u.fullName || u.login]));

  const rowIds = rows.map(r => r.id);
  const retries = rowIds.length
    ? await prisma.erpnextSyncLog.findMany({
        where: { branchId, retryOfId: { in: rowIds } },
        select: { id: true, retryOfId: true, status: true },
      })
    : [];
  const retriedBy = new Map(retries.map(r => [r.retryOfId!.toString(), { id: r.id, status: r.status }]));

  const newestByEntity = new Map<string, bigint>();
  for (const entity of new Set(rows.map(r => r.entity))) {
    const latest = await prisma.erpnextSyncLog.findFirst({
      where: { branchId, source: 'erpnext', entity },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: { id: true },
    });
    if (latest) newestByEntity.set(entity, latest.id);
  }

  return {
    total,
    page,
    pageSize,
    items: rows.map(r => ({
      ...r,
      label: ENTITY_LABELS[r.entity as ErpNextSyncEntity] ?? r.entity,
      triggeredByName: r.triggeredBy ? (userMap.get(r.triggeredBy.toString()) ?? 'Removed user') : 'Scheduled',
      seconds: r.finishedAt ? Math.max(0, Math.round((r.finishedAt.getTime() - r.startedAt.getTime()) / 1000)) : null,
      retriedAs: retriedBy.get(r.id.toString()) ?? null,
      canRetry:
        r.status === 'failed'
        && !retriedBy.has(r.id.toString())
        && newestByEntity.get(r.entity) === r.id,
    })),
  };
}

export async function getSyncLogSummary(prisma: PrismaClient, branchId: bigint) {
  await closeStaleSyncRuns(prisma, branchId);
  const summary = [];
  for (const entity of ERPNEXT_SYNC_ENTITIES) {
    const recent = await prisma.erpnextSyncLog.findMany({
      where: { branchId, source: 'erpnext', entity },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      take: 25,
    });
    const finished = recent.filter(r => r.status !== 'running');
    let consecutiveFailures = 0;
    for (const r of finished) {
      if (r.status !== 'failed') break;
      consecutiveFailures += 1;
    }
    const lastSuccess = await prisma.erpnextSyncLog.findFirst({
      where: { branchId, source: 'erpnext', entity, status: 'success' },
      orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
      select: { finishedAt: true },
    });
    summary.push({
      entity,
      label: ENTITY_LABELS[entity],
      latest: recent[0] ?? null,
      running: recent[0]?.status === 'running',
      lastSuccessAt: lastSuccess?.finishedAt ?? null,
      consecutiveFailures,
    });
  }
  return summary;
}

export async function getRetryableSyncLog(prisma: PrismaClient, branchId: bigint, logId: bigint) {
  const log = await prisma.erpnextSyncLog.findFirst({
    where: { id: logId, branchId, source: 'erpnext' },
  });
  if (!log) throw new NotFoundError('Sync run not found');
  if (log.status !== 'failed') {
    throw new ConflictError('Only a failed sync run can be retried.');
  }
  const existingRetry = await prisma.erpnextSyncLog.findFirst({
    where: { branchId, retryOfId: log.id },
    select: { id: true },
  });
  if (existingRetry) {
    throw new ConflictError(`This run was already retried (run #${existingRetry.id.toString()}).`);
  }
  const newest = await prisma.erpnextSyncLog.findFirst({
    where: { branchId, source: 'erpnext', entity: log.entity },
    orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
    select: { id: true },
  });
  if (newest && newest.id !== log.id) {
    throw new ConflictError(`A newer ${log.entity} run (#${newest.id.toString()}) exists. Retry that one or run Sync Now.`);
  }
  return log;
}
