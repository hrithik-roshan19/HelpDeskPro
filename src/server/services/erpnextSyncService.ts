import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import {
  cleanErpNextAddress,
  ErpNextClient,
  type ErpNextContactRecord,
  type ErpNextCustomerRecord,
  type ErpNextEmployeeRecord,
  type ErpNextHolidayRecord,
  type ErpNextItemRecord,
} from '../integrations/erpnextClient.ts';
import { ConflictError } from '../errors.ts';

const activeSyncLocks = new Set<string>();

export function computeOverlapModifiedSince(lastSuccessUtc: Date | null | undefined, overlapMinutes = 5): string | undefined {
  if (!lastSuccessUtc) return undefined;
  return new Date(lastSuccessUtc.getTime() - Math.max(0, overlapMinutes) * 60_000).toISOString();
}

export function acquireErpNextSyncLock(branchId: bigint, stream: string): () => void {
  const key = `${branchId.toString()}:${stream}`;
  if (activeSyncLocks.has(key)) {
    throw new ConflictError(`Synchronization for ${stream} is already running in this branch`);
  }
  activeSyncLocks.add(key);
  return () => activeSyncLocks.delete(key);
}

export { cleanErpNextAddress };

export type ErpNextStreamName =
  | 'erpnext_customers'
  | 'erpnext_contacts'
  | 'erpnext_items'
  | 'erpnext_employees'
  | 'erpnext_holidays';

export type StreamSyncResult = {
  stream: ErpNextStreamName;
  status: 'succeeded' | 'failed';
  recordsFetched: number;
  upserted: number;
  pagesFetched: number;
  error?: string;
};

export function normalizeIndianMobile(raw: string | null | undefined): string {
  const digits = (raw ?? '').replace(/\D/g, '');
  const ten = digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits;
  if (!/^[6-9]\d{9}$/.test(ten)) {
    throw new Error(`Invalid 10-digit Indian mobile number: '${raw ?? ''}'`);
  }
  return ten;
}

async function recordSyncFailure(
  prisma: PrismaClient,
  branchId: bigint,
  stream: ErpNextStreamName,
  errorMessage: string,
) {
  const now = new Date();
  await prisma.syncState.upsert({
    where: { branchId_stream: { branchId, stream } },
    create: {
      branchId,
      stream,
      lastAttemptUtc: now,
      lastError: errorMessage.slice(0, 1000),
      snapshotRefreshed: false,
    },
    update: {
      lastAttemptUtc: now,
      lastError: errorMessage.slice(0, 1000),
      snapshotRefreshed: false,
      // Intentionally preserve publishedVersion, lastSuccessUtc, and CacheSnapshot
    },
  });
}

async function publishStreamSuccess(
  tx: Prisma.TransactionClient,
  branchId: bigint,
  stream: ErpNextStreamName,
  payload: unknown[],
  now: Date,
) {
  const jsonText = JSON.stringify(payload);
  const checksum = createHash('sha256').update(jsonText).digest();
  const version = `${now.toISOString()}-${checksum.toString('hex').slice(0, 12)}`;

  await tx.cacheSnapshot.create({
    data: {
      branchId,
      stream,
      version,
      fetchedAtUtc: now,
      recordCount: payload.length,
      checksum,
      payload: payload as Prisma.InputJsonValue,
    },
  });

  await tx.syncState.upsert({
    where: { branchId_stream: { branchId, stream } },
    create: {
      branchId,
      stream,
      publishedVersion: version,
      lastSuccessUtc: now,
      lastAttemptUtc: now,
      lastError: null,
      snapshotRefreshed: true,
    },
    update: {
      publishedVersion: version,
      lastSuccessUtc: now,
      lastAttemptUtc: now,
      lastError: null,
      snapshotRefreshed: true,
      snapshotWarning: null,
    },
  });
}

export async function syncErpNextStream(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    stream: ErpNextStreamName;
    client: ErpNextClient;
    actorRef: string;
    actorId: bigint | null;
    incremental?: boolean;
  },
): Promise<StreamSyncResult> {
  const { branchId, stream, client, actorRef, actorId } = input;
  const releaseLock = acquireErpNextSyncLock(branchId, stream);
  const now = new Date();

  let modifiedSince: string | undefined;
  if (input.incremental) {
    const state = await prisma.syncState.findUnique({
      where: { branchId_stream: { branchId, stream } },
      select: { lastSuccessUtc: true },
    });
    const overlapMin = Math.max(0, Number(process.env.ERPNEXT_SYNC_OVERLAP_MINUTES ?? 5));
    modifiedSince = computeOverlapModifiedSince(state?.lastSuccessUtc, overlapMin);
  }

  try {
    let recordsFetched = 0;
    let pagesFetched = 0;
    let upserted = 0;

    if (stream === 'erpnext_customers') {
      const res = await client.fetchAll<ErpNextCustomerRecord>('Customer', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;
      const activeOnly = res.records.filter(r => r.disabled === 0);

      await prisma.$transaction(async tx => {
        for (const rec of activeOnly) {
          if (!rec.name?.trim() || !rec.customer_name?.trim()) {
            throw new Error('ERPNext Customer missing required name/customer_name');
          }
          const status = rec.is_frozen === 1 ? 'Blocked' : 'Active';
          const cust = await tx.customer.upsert({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.name } },
            create: {
              branchId,
              erpnextId: rec.name,
              name: rec.customer_name.trim(),
              customerGroup: rec.customer_group ?? null,
              gstin: rec.tax_id ?? null,
              status,
              defaultAddressText: rec.primary_address ?? null,
              lastSyncedAt: now,
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              name: rec.customer_name.trim(),
              customerGroup: rec.customer_group ?? null,
              gstin: rec.tax_id ?? null,
              status,
              defaultAddressText: rec.primary_address ?? null,
              lastSyncedAt: now,
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          await tx.externalMapping.upsert({
            where: {
              branchId_provider_moduleName_externalId: {
                branchId,
                provider: 'erpnext',
                moduleName: 'Customer',
                externalId: rec.name,
              },
            },
            create: {
              branchId,
              provider: 'erpnext',
              moduleName: 'Customer',
              externalId: rec.name,
              customerId: cust.id,
            },
            update: { customerId: cust.id },
          });
          upserted += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, activeOnly, now);
      });
    } else if (stream === 'erpnext_contacts') {
      const res = await client.fetchAll<ErpNextContactRecord>('Contact', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          const customer = await tx.customer.findUnique({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.customer_id } },
            select: { id: true },
          });
          if (!customer) {
            throw new Error(`ERPNext Contact '${rec.name}' references unknown Customer '${rec.customer_id}'`);
          }
          const mobile = normalizeIndianMobile(rec.mobile_no);
          const whatsapp = rec.whatsapp_no?.trim()
            ? normalizeIndianMobile(rec.whatsapp_no)
            : mobile;
          const isPrimary = rec.is_primary_contact === 1;
          if (isPrimary) {
            await tx.contact.updateMany({
              where: { branchId, customerId: customer.id, isPrimary: true, isDeleted: false },
              data: { isPrimary: false, updatedBy: actorId },
            });
          }
          const contact = await tx.contact.upsert({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.name } },
            create: {
              branchId,
              customerId: customer.id,
              erpnextId: rec.name,
              isErpnextSynced: true,
              name: rec.full_name.trim(),
              firstName: rec.first_name ?? null,
              lastName: rec.last_name ?? null,
              phone: mobile,
              whatsapp,
              email: rec.email_id ?? null,
              designation: rec.designation ?? null,
              isPrimary,
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              customerId: customer.id,
              isErpnextSynced: true,
              name: rec.full_name.trim(),
              firstName: rec.first_name ?? null,
              lastName: rec.last_name ?? null,
              phone: mobile,
              whatsapp,
              email: rec.email_id ?? null,
              designation: rec.designation ?? null,
              isPrimary,
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          await tx.externalMapping.upsert({
            where: {
              branchId_provider_moduleName_externalId: {
                branchId,
                provider: 'erpnext',
                moduleName: 'Contact',
                externalId: rec.name,
              },
            },
            create: {
              branchId,
              provider: 'erpnext',
              moduleName: 'Contact',
              externalId: rec.name,
              contactId: contact.id,
            },
            update: { contactId: contact.id },
          });
          upserted += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      });
    } else if (stream === 'erpnext_items') {
      const res = await client.fetchAll<ErpNextItemRecord>('Item', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          await tx.erpnextItem.upsert({
            where: { branchId_itemCode: { branchId, itemCode: rec.item_code } },
            create: {
              branchId,
              itemCode: rec.item_code,
              itemName: rec.item_name,
              itemGroup: rec.item_group ?? null,
              brand: rec.brand ?? null,
              disabled: rec.disabled === 1,
              lastSyncedAt: now,
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              itemName: rec.item_name,
              itemGroup: rec.item_group ?? null,
              brand: rec.brand ?? null,
              disabled: rec.disabled === 1,
              lastSyncedAt: now,
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          upserted += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      });
    } else if (stream === 'erpnext_employees') {
      const res = await client.fetchAll<ErpNextEmployeeRecord>('Employee', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          const phone = rec.cell_number ? normalizeIndianMobile(rec.cell_number) : null;
          const eng = await tx.engineer.upsert({
            where: { branchId_erpnextEmployeeId: { branchId, erpnextEmployeeId: rec.name } },
            create: {
              branchId,
              erpnextEmployeeId: rec.name,
              displayName: rec.employee_name,
              phone,
              whatsapp: phone,
              email: rec.company_email ?? null,
              designation: rec.designation ?? null,
              status: rec.status === 'Active' ? 'Active' : 'Inactive',
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              displayName: rec.employee_name,
              phone,
              email: rec.company_email ?? null,
              designation: rec.designation ?? null,
              status: rec.status === 'Active' ? 'Active' : 'Inactive',
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          await tx.externalMapping.upsert({
            where: {
              branchId_provider_moduleName_externalId: {
                branchId,
                provider: 'erpnext',
                moduleName: 'Employee',
                externalId: rec.name,
              },
            },
            create: {
              branchId,
              provider: 'erpnext',
              moduleName: 'Employee',
              externalId: rec.name,
              engineerId: eng.id,
            },
            update: { engineerId: eng.id },
          });
          upserted += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      });
    } else if (stream === 'erpnext_holidays') {
      const res = await client.fetchAll<ErpNextHolidayRecord>('Holiday List');
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          const holidayDate = new Date(`${rec.holiday_date}T00:00:00.000Z`);
          await tx.erpnextHoliday.upsert({
            where: {
              branchId_holidayList_holidayDate: {
                branchId,
                holidayList: rec.holiday_list,
                holidayDate,
              },
            },
            create: {
              branchId,
              holidayList: rec.holiday_list,
              holidayDate,
              description: rec.description,
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              description: rec.description,
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          upserted += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      });
    }

    await prisma.integrationEvent.create({
      data: {
        branchId,
        provider: 'erpnext',
        eventType: stream,
        idempotencyKey: `${stream}:${now.toISOString()}:${Math.random().toString(36).slice(2, 8)}`,
        status: 'succeeded',
        attempts: 1,
        lastAttemptUtc: now,
      },
    });

    await recordAuditEvent(prisma, {
      branchId,
      action: `erpnext.sync.${stream}`,
      actorRef,
      subjectRef: stream,
      outcome: 'succeeded',
      metadata: { mode: client.transport.mode, recordsFetched, upserted, pagesFetched },
    });

    return { stream, status: 'succeeded', recordsFetched, upserted, pagesFetched };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'ERPNext sync failed';
    await recordSyncFailure(prisma, branchId, stream, message);
    await prisma.integrationEvent.create({
      data: {
        branchId,
        provider: 'erpnext',
        eventType: stream,
        idempotencyKey: `${stream}:err:${now.toISOString()}:${Math.random().toString(36).slice(2, 8)}`,
        status: 'failed',
        attempts: 1,
        lastErrorCode: message.slice(0, 128),
        lastAttemptUtc: now,
      },
    });
    await recordAuditEvent(prisma, {
      branchId,
      action: `erpnext.sync.${stream}`,
      actorRef,
      subjectRef: stream,
      outcome: 'failed',
      metadata: { mode: client.transport.mode, error: message },
    });
    return { stream, status: 'failed', recordsFetched: 0, upserted: 0, pagesFetched: 0, error: message };
  } finally {
    releaseLock();
  }
}

export async function syncAllErpNextMasters(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    client?: ErpNextClient;
    actorRef: string;
    actorId: bigint | null;
    incremental?: boolean;
  },
): Promise<StreamSyncResult[]> {
  const client = input.client ?? new ErpNextClient();
  const order: ErpNextStreamName[] = [
    'erpnext_customers',
    'erpnext_contacts',
    'erpnext_items',
    'erpnext_employees',
    'erpnext_holidays',
  ];
  const results: StreamSyncResult[] = [];
  for (const stream of order) {
    results.push(await syncErpNextStream(prisma, { ...input, stream, client }));
  }
  return results;
}
