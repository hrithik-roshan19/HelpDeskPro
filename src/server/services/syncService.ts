import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';
import { istDateString } from '../utils/calendar.ts';

export type MasterDataPayload = {
  fetched_at: string | null;
  companies: Array<{
    id: string;
    name: string;
    service_address_id: string | null;
    billing_address_id: string | null;
    address_text: string;
    phone: string;
    email: string;
  }>;
  contacts: Array<{
    id: string;
    name: string;
    first_name: string;
    last_name: string;
    company_id: string | null;
    phone: string;
    email: string;
  }>;
  services: Array<{ id: string; name: string; price: number; unit: string }>;
  territories: Array<{ id: string; name: string }>;
  from_cache?: boolean;
  stale?: boolean;
  warning?: string;
  error?: string;
};

export type TodayFsmSnapshotPayload = {
  fetched_at: string | null;
  last_attempt_at: string | null;
  last_error: string | null;
  work_orders: Array<{
    record_id: string;
    name: string;
    company: string;
    summary: string;
    status: string;
    priority: string;
    created: string;
  }>;
  technicians: Record<string, string>;
};

const MASTER_CACHE_TTL_MS = 3600_000;
const TODAY_SNAPSHOT_TTL_MS = 1200_000;

export function fsmStatusIsClosed(status: string | null | undefined): boolean {
  const s = (status ?? '').trim().toLowerCase();
  return s === 'completed' || s === 'cancelled' || s === 'closed';
}

export async function publishCacheSnapshot(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    stream: string;
    payload: Prisma.InputJsonValue;
    recordCount: number;
    lastSuccessUtc: Date;
    snapshotWarning?: string | null;
  },
) {
  const version = `${Date.now()}-${randomUUID().slice(0, 8)}`;
  const digest = createHash('sha256').update(JSON.stringify(input.payload), 'utf8').digest();
  const checksum = new Uint8Array(new ArrayBuffer(digest.length));
  checksum.set(digest);

  await prisma.$transaction(async tx => {
    await tx.cacheSnapshot.create({
      data: {
        branchId: input.branchId,
        stream: input.stream,
        version,
        fetchedAtUtc: input.lastSuccessUtc,
        recordCount: input.recordCount,
        checksum,
        payload: input.payload,
      },
    });
    await tx.syncState.upsert({
      where: { branchId_stream: { branchId: input.branchId, stream: input.stream } },
      create: {
        branchId: input.branchId,
        stream: input.stream,
        publishedVersion: version,
        lastSuccessUtc: input.lastSuccessUtc,
        lastAttemptUtc: input.lastSuccessUtc,
        lastError: null,
        snapshotRefreshed: true,
        snapshotWarning: input.snapshotWarning ?? null,
      },
      update: {
        publishedVersion: version,
        lastSuccessUtc: input.lastSuccessUtc,
        lastAttemptUtc: input.lastSuccessUtc,
        lastError: null,
        snapshotRefreshed: true,
        snapshotWarning: input.snapshotWarning ?? null,
      },
    });
  });

  return version;
}

export async function recordSyncFailure(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    stream: string;
    errorMessage: string;
    warningMessage?: string;
  },
) {
  const now = new Date();
  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId: input.branchId, stream: input.stream } },
    create: {
      branchId: input.branchId,
      stream: input.stream,
      publishedVersion: null,
      lastAttemptUtc: now,
      lastError: input.errorMessage,
      snapshotRefreshed: false,
      snapshotWarning: input.warningMessage ?? input.errorMessage,
    },
    update: {
      lastAttemptUtc: now,
      lastError: input.errorMessage,
      snapshotRefreshed: false,
      snapshotWarning: input.warningMessage ?? input.errorMessage,
    },
  });
}

export async function readMasterDataCache(prisma: PrismaClient, branchId: bigint): Promise<MasterDataPayload> {
  const state = await prisma.syncState.findUnique({
    where: { branchId_stream: { branchId, stream: 'master_data' } },
    include: { published: true },
  });

  if (!state?.published) {
    return refreshMasterDataForBranch(prisma, branchId);
  }

  const payload = state.published.payload as unknown as MasterDataPayload;
  const ageMs = Date.now() - state.published.fetchedAtUtc.getTime();
  const fresh = ageMs >= 0 && ageMs < MASTER_CACHE_TTL_MS;

  return {
    ...payload,
    from_cache: true,
    ...(fresh
      ? {}
      : {
          stale: true,
          warning: 'Cached master data is older than one hour. Use Refresh Master Data to update it.',
        }),
  };
}

import { isErpNextLiveAuthorized } from '../integrations/erpnextClient.ts';
import { syncAllErpNextMasters } from './erpnextSyncService.ts';

export async function refreshMasterDataForBranch(
  prisma: PrismaClient,
  branchId: bigint,
): Promise<MasterDataPayload> {
  try {
    if (isErpNextLiveAuthorized()) {
      await syncAllErpNextMasters(prisma, {
        branchId,
        actorRef: 'system:refresh_master_data',
        actorId: null,
        incremental: true,
        trigger: 'schedule',
      }).catch(() => {});
    }
    const [rawCustomers, rawContacts, rawRates, rawServiceItems, rawZones] = await Promise.all([
      prisma.customer.findMany({
        where: { branchId, isDeleted: false },
        include: {
          sites: {
            where: { isDeleted: false },
            take: 1,
            orderBy: { id: 'asc' },
          },
        },
        orderBy: { name: 'asc' },
      }),
      prisma.contact.findMany({
        where: { branchId, isDeleted: false },
        orderBy: { name: 'asc' },
      }),
      prisma.chargeRate.findMany({
        where: { branchId, isActive: true },
        orderBy: { name: 'asc' },
      }),
      prisma.erpnextItem.findMany({
        where: { branchId, isDeleted: false, disabled: false, itemGroup: 'SERVICE' },
        orderBy: { itemName: 'asc' },
      }),
      prisma.serviceZone.findMany({
        where: { branchId, isDeleted: false, isActive: true },
        orderBy: { sortOrder: 'asc' },
      }),
    ]);

    const companies: MasterDataPayload['companies'] = rawCustomers.map(c => {
      const primarySite = c.sites[0];
      const addrId = primarySite?.siteCode ?? c.defaultServiceAddressId ?? c.id.toString();
      return {
        id: c.id.toString(),
        name: c.name || '(unnamed)',
        service_address_id: addrId,
        billing_address_id: addrId,
        address_text: primarySite?.address || c.defaultAddressText || '',
        phone: c.phone ?? '',
        email: c.email ?? '',
      };
    });

    const contacts: MasterDataPayload['contacts'] = rawContacts.map(ct => {
      const fullName = (ct.name ?? '').trim() || '(unnamed)';
      const parts = fullName.split(/\s+/);
      return {
        id: ct.id.toString(),
        name: fullName,
        first_name: parts[0] ?? '',
        last_name: parts.slice(1).join(' '),
        company_id: ct.customerId ? ct.customerId.toString() : null,
        phone: ct.phone ?? '',
        email: ct.email ?? '',
      };
    });

    const rateServices: MasterDataPayload['services'] = rawRates.map(r => ({
      id: r.id.toString(),
      name: r.name,
      price: Number(r.rate ?? 0),
      unit: r.unit ?? 'Visit',
    }));
    const seenSvcNames = new Set(rateServices.map(s => s.name.trim().toLowerCase()));
    const erpServices: MasterDataPayload['services'] = rawServiceItems
      .filter(it => !seenSvcNames.has(it.itemName.trim().toLowerCase()))
      .map(it => ({
        id: `erp-${it.itemCode}`,
        name: it.itemName,
        price: 0,
        unit: 'Visit',
      }));
    const services: MasterDataPayload['services'] = [...rateServices, ...erpServices];

    const territories: MasterDataPayload['territories'] = rawZones.map(z => ({
      id: z.id.toString(),
      name: z.zoneName,
    }));

    const now = new Date();
    const payload: MasterDataPayload = {
      fetched_at: now.toISOString(),
      companies,
      contacts,
      services,
      territories,
    };

    await publishCacheSnapshot(prisma, {
      branchId,
      stream: 'master_data',
      payload: payload as unknown as Prisma.InputJsonValue,
      recordCount: companies.length + contacts.length + services.length + territories.length,
      lastSuccessUtc: now,
    });

    return { ...payload, from_cache: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Master data refresh failed';
    await recordSyncFailure(prisma, { branchId, stream: 'master_data', errorMessage: message });
    const state = await prisma.syncState.findUnique({
      where: { branchId_stream: { branchId, stream: 'master_data' } },
      include: { published: true },
    });
    if (state?.published) {
      const payload = state.published.payload as unknown as MasterDataPayload;
      return { ...payload, from_cache: true, warning: `Refresh failed, showing cached data: ${message}` };
    }
    return {
      fetched_at: new Date().toISOString(),
      companies: [],
      contacts: [],
      services: [],
      territories: [],
      error: message,
    };
  }
}

export async function readTodaySnapshotState(prisma: PrismaClient, branchId: bigint) {
  const [todayState, statusState] = await Promise.all([
    prisma.syncState.findUnique({
      where: { branchId_stream: { branchId, stream: 'today_fsm' } },
      include: { published: true },
    }),
    prisma.syncState.findUnique({
      where: { branchId_stream: { branchId, stream: 'status_sync' } },
    }),
  ]);

  const snapshot = todayState?.published?.payload as unknown as TodayFsmSnapshotPayload | undefined;
  const available = Boolean(todayState?.published && snapshot && Array.isArray(snapshot.work_orders));
  const fetchedAt = todayState?.published?.fetchedAtUtc ?? null;
  const ageMs = fetchedAt ? Date.now() - fetchedAt.getTime() : null;
  const stale = !available || ageMs === null || ageMs < 0 || ageMs >= TODAY_SNAPSHOT_TTL_MS;
  const lastError = todayState?.lastError ?? statusState?.lastError ?? null;

  let warning: string | null = null;
  if (!available) {
    warning = 'No native status snapshot published yet; run status refresh to populate today snapshot.';
  } else if (lastError) {
    warning = lastError;
  } else if (stale && fetchedAt) {
    warning = `The local status snapshot is stale; last successful refresh: ${fetchedAt.toISOString()}.`;
  }

  return {
    available,
    stale,
    fetchedAt: fetchedAt?.toISOString() ?? null,
    lastAttemptAt: todayState?.lastAttemptUtc?.toISOString() ?? statusState?.lastAttemptUtc?.toISOString() ?? null,
    lastError,
    warning,
    snapshot: available ? snapshot! : null,
  };
}

export async function syncStatusesForBranch(
  prisma: PrismaClient,
  branchId: bigint,
) {
  const now = new Date();
  const tickets = await prisma.ticket.findMany({
    where: { branchId, isDeleted: false },
    select: {
      id: true,
      localId: true,
      ticketNo: true,
      companyName: true,
      summary: true,
      localStatus: true,
      fsmStatus: true,
      priority: true,
      fsmTechnician: true,
      createdAtUtc: true,
    },
    orderBy: { createdAtUtc: 'desc' },
    take: 200,
  });

  const todayWorkOrders: TodayFsmSnapshotPayload['work_orders'] = tickets.map(t => ({
    record_id: t.localId,
    name: t.ticketNo ?? t.localId,
    company: t.companyName ?? '',
    summary: t.summary ?? '',
    status: t.fsmStatus ?? t.localStatus ?? 'open',
    priority: t.priority ?? 'Medium',
    created: t.createdAtUtc?.toISOString() ?? now.toISOString(),
  }));

  const todayTechByWorkOrder: Record<string, string> = {};
  for (const t of tickets) {
    if (t.fsmTechnician) todayTechByWorkOrder[t.localId] = t.fsmTechnician;
  }

  const todayPayload: TodayFsmSnapshotPayload = {
    fetched_at: now.toISOString(),
    last_attempt_at: now.toISOString(),
    last_error: null,
    work_orders: todayWorkOrders,
    technicians: todayTechByWorkOrder,
  };

  await publishCacheSnapshot(prisma, {
    branchId,
    stream: 'today_fsm',
    payload: todayPayload as unknown as Prisma.InputJsonValue,
    recordCount: todayWorkOrders.length,
    lastSuccessUtc: now,
  });

  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId, stream: 'status_sync' } },
    create: {
      branchId,
      stream: 'status_sync',
      lastAttemptUtc: now,
      lastSuccessUtc: now,
      lastError: null,
      snapshotRefreshed: true,
      snapshotWarning: null,
    },
    update: {
      lastAttemptUtc: now,
      lastSuccessUtc: now,
      lastError: null,
      snapshotRefreshed: true,
      snapshotWarning: null,
    },
  });

  const closedCount = tickets.filter(t => fsmStatusIsClosed(t.localStatus)).length;

  return {
    success: true,
    checked: tickets.length,
    updated: 0,
    closed: closedCount,
    snapshot_refreshed: true,
    snapshot_warning: null,
    message: `Native PostgreSQL status snapshot refreshed (${tickets.length} ticket(s)).`,
  };
}

export async function rolloverPlannerForBranch(
  prisma: PrismaClient,
  branchId: bigint,
  options?: { now?: Date; forceRetry?: boolean },
) {
  const now = options?.now ?? new Date();
  const todayIst = istDateString(now);
  const todayDate = new Date(`${todayIst}T00:00:00.000Z`);

  const state = await prisma.syncState.findUnique({
    where: { branchId_stream: { branchId, stream: 'planner_rollover' } },
  });
  if (state?.lastSuccessfulDate && state.lastSuccessfulDate.toISOString().slice(0, 10) === todayIst) {
    return { success: true, already_done: true, moved: 0, skipped: 0, failed: 0 };
  }
  if (!options?.forceRetry && state?.lastAttemptUtc && now.getTime() - state.lastAttemptUtc.getTime() < 300_000) {
    return { success: true, deferred: true, moved: 0, skipped: 0, failed: 0 };
  }

  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId, stream: 'planner_rollover' } },
    create: { branchId, stream: 'planner_rollover', lastAttemptUtc: now },
    update: { lastAttemptUtc: now },
  });

  const duePlans = await prisma.callPlan.findMany({
    where: { branchId, planDate: { lt: todayDate } },
    orderBy: [{ planDate: 'asc' }, { id: 'asc' }],
    include: {
      ticket: {
        include: {
          visits: { where: { outcome: 'completed' }, select: { id: true } },
        },
      },
    },
  });

  let moved = 0;
  let skipped = 0;

  for (const plan of duePlans) {
    if (plan.localId && !plan.ticket) {
      skipped++;
      continue;
    }
    if (plan.ticket) {
      if (plan.ticket.visits.length > 0 || plan.ticket.isClosed === 1n) {
        skipped++;
        continue;
      }
      if (
        fsmStatusIsClosed(plan.ticket.localStatus) ||
        fsmStatusIsClosed(plan.ticket.fsmStatus)
      ) {
        skipped++;
        continue;
      }
    }

    const updated = await prisma.callPlan.updateMany({
      where: { branchId, id: plan.id, planDate: plan.planDate },
      data: { planDate: todayDate, planDateSource: todayIst },
    });
    if (updated.count === 1) moved++;
    else skipped++;
  }

  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId, stream: 'planner_rollover' } },
    create: {
      branchId,
      stream: 'planner_rollover',
      lastAttemptUtc: now,
      lastSuccessUtc: now,
      lastSuccessfulDate: todayDate,
      lastError: null,
    },
    update: {
      lastAttemptUtc: now,
      lastSuccessUtc: now,
      lastSuccessfulDate: todayDate,
      lastError: null,
    },
  });

  return { success: true, moved, skipped, failed: 0 };
}
