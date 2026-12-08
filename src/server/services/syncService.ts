import { createHash, randomUUID } from 'node:crypto';
import type { PrismaClient, Prisma } from '../../generated/prisma/client.ts';
import {
  fsmPageHasMoreRecords,
  fsmRecords,
  fsmStatusIsClosed,
  fsmStatusToLocal,
  type ZohoFsmClient,
} from '../integrations/zohoClient.ts';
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

function formatFsmAddress(addr: unknown): string {
  if (!addr || typeof addr !== 'object') return '';
  const a = addr as Record<string, unknown>;
  return [a.Street_1, a.Street_2, a.City, a.State, a.Zip_Code]
    .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    .join(', ');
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
    return {
      fetched_at: null,
      companies: [],
      contacts: [],
      services: [],
      territories: [],
      error: 'FSM data has not been cached yet. Use Refresh from Zoho to load it.',
    };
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
          warning: 'Cached FSM data is older than one hour. Use Refresh from Zoho to update it.',
        }),
  };
}

export async function refreshMasterDataForBranch(
  prisma: PrismaClient,
  branchId: bigint,
  zoho: ZohoFsmClient,
): Promise<MasterDataPayload> {
  if (!zoho.isConfigured()) {
    const existing = await readMasterDataCache(prisma, branchId);
    if (existing.fetched_at) {
      return { ...existing, warning: 'Zoho not configured; showing cached data.' };
    }
    return {
      fetched_at: null,
      companies: [],
      contacts: [],
      services: [],
      territories: [],
      error: 'Zoho is not configured.',
    };
  }

  try {
    const [rawCompanies, rawContacts, rawServices, rawTerritories] = await Promise.all([
      zoho.fetchAllPages('Companies'),
      zoho.fetchAllPages('Contacts'),
      zoho.fetchAllPages('Service_And_Parts'),
      zoho.fetchAllPages('Territories'),
    ]);

    const companies: MasterDataPayload['companies'] = [];
    for (const rec of rawCompanies) {
      if (!rec.id) continue;
      const service = rec.Service_Address && typeof rec.Service_Address === 'object' ? (rec.Service_Address as Record<string, unknown>) : null;
      const billing = rec.Billing_Address && typeof rec.Billing_Address === 'object' ? (rec.Billing_Address as Record<string, unknown>) : null;
      companies.push({
        id: String(rec.id),
        name: String(rec.Company_Name ?? '(unnamed)'),
        service_address_id: service?.id ? String(service.id) : null,
        billing_address_id: billing?.id ? String(billing.id) : service?.id ? String(service.id) : null,
        address_text: formatFsmAddress(service ?? billing),
        phone: String(rec.Phone ?? rec.Mobile ?? ''),
        email: String(rec.Email ?? ''),
      });
    }

    const contacts: MasterDataPayload['contacts'] = [];
    for (const rec of rawContacts) {
      if (!rec.id) continue;
      const comp = rec.Company as Record<string, unknown> | string | undefined;
      const compId = comp && typeof comp === 'object' ? comp.id : comp;
      const firstName = String(rec.First_Name ?? '');
      const lastName = String(rec.Last_Name ?? '');
      contacts.push({
        id: String(rec.id),
        name: String(rec.Full_Name ?? `${firstName} ${lastName}`.trim()),
        first_name: firstName,
        last_name: lastName,
        company_id: compId ? String(compId) : null,
        phone: String(rec.Mobile ?? rec.Phone ?? ''),
        email: String(rec.Email ?? ''),
      });
    }

    const services: MasterDataPayload['services'] = [];
    for (const rec of rawServices) {
      if (!rec.id) continue;
      if (String(rec.Type ?? 'service').toLowerCase() === 'part') continue;
      services.push({
        id: String(rec.id),
        name: String(rec.Name ?? '(unnamed)'),
        price: Number(rec.Unit_Price ?? rec.List_Price ?? 0) || 0,
        unit: String(rec.Unit ?? 'Each'),
      });
    }

    const territories: MasterDataPayload['territories'] = [];
    for (const rec of rawTerritories) {
      if (!rec.id) continue;
      territories.push({
        id: String(rec.id),
        name: String(rec.Name ?? rec.Territory_Name ?? '(unnamed)'),
      });
    }

    companies.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    contacts.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    services.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
    territories.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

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
    const existing = await readMasterDataCache(prisma, branchId);
    if (existing.fetched_at) {
      return { ...existing, warning: `Refresh failed, showing cached data: ${message}` };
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
    warning = 'The local FSM work-order snapshot is not available yet; direct-FSM jobs cannot be verified until a background sync succeeds.';
  } else if (lastError) {
    warning = lastError;
  } else if (stale && fetchedAt) {
    warning = `The local FSM snapshot is stale; last successful refresh: ${fetchedAt.toISOString()}.`;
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
  zoho: ZohoFsmClient,
) {
  const syncedTickets = await prisma.ticket.findMany({
    where: {
      branchId,
      zohoRecordId: { not: null },
      NOT: { zohoRecordId: '' },
    },
    select: { id: true, localId: true, zohoRecordId: true, fsmStatus: true, fsmTechnician: true },
  });

  if (!syncedTickets.length) {
    const warn = 'No synced tickets were available for the background FSM refresh.';
    await recordSyncFailure(prisma, {
      branchId,
      stream: 'status_sync',
      errorMessage: '',
      warningMessage: warn,
    });
    return {
      success: true,
      checked: 0,
      updated: 0,
      closed: 0,
      snapshot_refreshed: false,
      snapshot_warning: warn,
      message: 'No tickets have been synced to FSM yet.',
    };
  }

  if (!zoho.isConfigured()) {
    const msg = 'Zoho FSM is not configured.';
    await recordSyncFailure(prisma, { branchId, stream: 'status_sync', errorMessage: msg });
    await recordSyncFailure(prisma, { branchId, stream: 'today_fsm', errorMessage: msg });
    return {
      success: false,
      checked: syncedTickets.length,
      updated: 0,
      closed: 0,
      snapshot_refreshed: false,
      error: msg,
    };
  }

  const workOrders = await zoho.fetchAllPages('Work_Orders', 20);
  const statuses = new Map<string, { status: string; name: string }>();
  const todayWorkOrders: TodayFsmSnapshotPayload['work_orders'] = [];

  for (const wo of workOrders) {
    if (!wo.id) continue;
    const id = String(wo.id);
    const comp = wo.Company as Record<string, unknown> | undefined;
    statuses.set(id, {
      status: String(wo.Status ?? ''),
      name: String(wo.Name ?? ''),
    });
    todayWorkOrders.push({
      record_id: id,
      name: String(wo.Name ?? ''),
      company: comp && typeof comp === 'object' ? String(comp.name ?? '') : '',
      summary: String(wo.Summary ?? ''),
      status: String(wo.Status ?? ''),
      priority: String(wo.Priority ?? ''),
      created: String(wo.Created_Time ?? ''),
    });
  }

  const techByWorkOrder = new Map<string, string>();
  const todayTechByWorkOrder: Record<string, string> = {};
  let appointmentsComplete = true;

  for (let page = 1; page <= 20; page++) {
    const res = await zoho.getModule('Service_Appointments', { per_page: 100, page });
    if (res.httpCode === 204) break;
    if (res.httpCode < 200 || res.httpCode >= 300) {
      appointmentsComplete = false;
      break;
    }
    const records = fsmRecords(res, 'Service_Appointments');
    const hasMore = fsmPageHasMoreRecords(res, records);
    if (!records.length) {
      if (hasMore) appointmentsComplete = false;
      break;
    }

    for (const ap of records) {
      const wo = ap.Work_Order as Record<string, unknown> | string | undefined;
      const woId = wo && typeof wo === 'object' ? String(wo.id ?? '') : String(wo ?? '');
      if (!woId) continue;

      const names: string[] = [];
      for (const f of ['Dispatcher', 'Owner', 'Technician', 'Assigned_To']) {
        const val = ap[f] as Record<string, unknown> | undefined;
        if (val && typeof val === 'object' && typeof val.name === 'string' && val.name) {
          names.push(val.name);
        }
      }
      const resources = (ap.$Service_Resources ?? ap.Service_Resources ?? ap.Crew) as unknown;
      if (Array.isArray(resources)) {
        const resNames: string[] = [];
        for (const r of resources) {
          if (r && typeof r === 'object' && typeof (r as Record<string, unknown>).name === 'string') {
            const name = String((r as Record<string, unknown>).name);
            names.push(name);
            resNames.push(name);
          }
        }
        if (resNames.length) {
          todayTechByWorkOrder[woId] = [...new Set(resNames)].join(', ');
        }
      }
      const uniqueNames = [...new Set(names.filter(Boolean))];
      if (uniqueNames.length) {
        techByWorkOrder.set(woId, uniqueNames.join(', '));
      }
    }
    if (!hasMore) break;
    if (page === 20) appointmentsComplete = false;
  }

  let updated = 0;
  let closed = 0;
  let missing = 0;
  const now = new Date();

  for (const t of syncedTickets) {
    const rid = t.zohoRecordId!;
    const remote = statuses.get(rid);
    if (!remote) {
      missing++;
      continue;
    }
    const isClosed = fsmStatusIsClosed(remote.status) ? 1n : 0n;
    const tech = techByWorkOrder.get(rid);

    if (tech && t.fsmTechnician !== tech) {
      await prisma.ticket.update({
        where: { branchId_id: { branchId, id: t.id } },
        data: { fsmTechnician: tech },
      });
    }

    if (t.fsmStatus === remote.status) continue;

    await prisma.ticket.update({
      where: { branchId_id: { branchId, id: t.id } },
      data: {
        fsmStatus: remote.status,
        fsmStatusAtUtc: now,
        isClosed,
      },
    });

    const mappedLocal = fsmStatusToLocal(remote.status);
    if (mappedLocal) {
      await prisma.ticket.updateMany({
        where: {
          branchId,
          id: t.id,
          OR: [{ localStatus: null }, { localStatus: { not: 'closed' } }],
        },
        data: { localStatus: mappedLocal },
      });
    }
    updated++;
    if (isClosed === 1n) closed++;
  }

  let snapshotRefreshed = false;
  let snapshotWarning: string | null = null;
  if (appointmentsComplete) {
    const snapshotPayload: TodayFsmSnapshotPayload = {
      fetched_at: now.toISOString(),
      last_attempt_at: now.toISOString(),
      last_error: null,
      work_orders: todayWorkOrders,
      technicians: todayTechByWorkOrder,
    };
    await publishCacheSnapshot(prisma, {
      branchId,
      stream: 'today_fsm',
      payload: snapshotPayload as unknown as Prisma.InputJsonValue,
      recordCount: todayWorkOrders.length,
      lastSuccessUtc: now,
    });
    snapshotRefreshed = true;
  } else {
    snapshotWarning = 'Background FSM sync could not complete the appointment scan; showing the last successful snapshot.';
    await recordSyncFailure(prisma, {
      branchId,
      stream: 'today_fsm',
      errorMessage: snapshotWarning,
      warningMessage: snapshotWarning,
    });
  }

  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId, stream: 'status_sync' } },
    create: {
      branchId,
      stream: 'status_sync',
      lastSuccessUtc: now,
      lastAttemptUtc: now,
      lastError: null,
      snapshotRefreshed,
      snapshotWarning,
    },
    update: {
      lastSuccessUtc: now,
      lastAttemptUtc: now,
      lastError: null,
      snapshotRefreshed,
      snapshotWarning,
    },
  });

  return {
    success: true,
    checked: syncedTickets.length,
    updated,
    closed,
    not_found_in_recent: missing,
    snapshot_refreshed: snapshotRefreshed,
    snapshot_warning: snapshotWarning,
    message: updated
      ? `${updated} ticket(s) updated from FSM, ${closed} now closed.`
      : 'Everything already matches FSM.',
  };
}

export async function rolloverPlannerForBranch(
  prisma: PrismaClient,
  branchId: bigint,
  zoho: ZohoFsmClient,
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
  let failed = 0;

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
        (plan.ticket.localStatus && fsmStatusIsClosed(plan.ticket.localStatus)) ||
        (plan.ticket.fsmStatus && fsmStatusIsClosed(plan.ticket.fsmStatus))
      ) {
        skipped++;
        continue;
      }
    }

    const recordId = plan.ticket?.zohoRecordId?.trim() || '';
    if (recordId) {
      if (!zoho.isConfigured()) {
        failed++;
        continue;
      }
      const woRes = await zoho.getModule(`Work_Orders/${encodeURIComponent(recordId)}`);
      if (woRes.httpCode < 200 || woRes.httpCode >= 300) {
        failed++;
        continue;
      }
      const woRec = fsmRecords(woRes, 'Work_Orders')[0];
      const woStatus = String(woRec?.Status ?? '');
      if (fsmStatusIsClosed(woStatus) || String(woRec?.Completed_Time ?? '').trim() !== '') {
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
      lastSuccessUtc: failed === 0 ? now : null,
      lastSuccessfulDate: failed === 0 ? todayDate : null,
      lastError: failed === 0 ? null : `${failed} plan row(s) failed rollover`,
    },
    update: {
      lastAttemptUtc: now,
      ...(failed === 0 ? { lastSuccessUtc: now, lastSuccessfulDate: todayDate, lastError: null } : { lastError: `${failed} plan row(s) failed rollover` }),
    },
  });

  return { success: failed === 0, moved, skipped, failed };
}
