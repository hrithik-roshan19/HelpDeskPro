import { createHash } from 'node:crypto';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import {
  cleanErpNextAddress,
  createErpNextClientFromEnv,
  ErpNextClient,
  ErpNextHttpError,
  type ErpNextAddressRecord,
  type ErpNextContactRecord,
  type ErpNextCustomerRecord,
  type ErpNextEmployeeRecord,
  type ErpNextHolidayRecord,
  type ErpNextItemRecord,
} from '../integrations/erpnextClient.ts';
import { ConflictError } from '../errors.ts';
import {
  finishSyncLogRun,
  startSyncLogRun,
  type SyncTrigger,
} from './erpnextSyncLogService.ts';
import { resolveServiceZoneName } from './zoneResolver.ts';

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
  | 'erpnext_addresses'
  | 'erpnext_contacts'
  | 'erpnext_items'
  | 'erpnext_employees'
  | 'erpnext_holidays';

export type StreamSyncResult = {
  stream: ErpNextStreamName;
  status: 'succeeded' | 'failed';
  recordsFetched: number;
  upserted: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  pagesFetched: number;
  syncLogId?: string;
  error?: string;
};

export async function testErpNextConnection(client?: ErpNextClient): Promise<{
  ok: boolean;
  mode: 'simulated' | 'live-readonly';
  sampleCount?: number;
  statusCode?: number;
  category?: string;
  message: string;
}> {
  const c = client ?? createErpNextClientFromEnv();
  try {
    const res = await c.verifyConnection();
    return {
      ok: res.ok,
      mode: res.mode,
      sampleCount: res.sampleCount,
      message:
        res.mode === 'live-readonly'
          ? `Connected to live ERPNext (read-only). Sample check returned ${res.sampleCount} record(s).`
          : `Simulated ERPNext connection healthy (${res.sampleCount} sample record).`,
    };
  } catch (err) {
    if (err instanceof ErpNextHttpError) {
      return {
        ok: false,
        mode: c.transport.mode,
        statusCode: err.status,
        category: err.category,
        message: err.message,
      };
    }
    return {
      ok: false,
      mode: c.transport.mode,
      category: 'unknown',
      message: err instanceof Error ? err.message : 'ERPNext connection test failed',
    };
  }
}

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
    trigger?: SyncTrigger;
    retryOfId?: bigint | null;
  },
): Promise<StreamSyncResult> {
  const { branchId, stream, client, actorRef, actorId } = input;
  const releaseLock = acquireErpNextSyncLock(branchId, stream);
  const now = new Date();
  let logRow: { id: bigint } | null = null;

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
    logRow = await startSyncLogRun(prisma, {
      branchId,
      entity: stream,
      mode: modifiedSince ? 'incremental' : 'full',
      trigger: input.trigger ?? 'manual',
      triggeredBy: actorId,
      retryOfId: input.retryOfId ?? null,
    });

    let recordsFetched = 0;
    let pagesFetched = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    const notes: string[] = [];
    const addNote = (msg: string) => {
      if (notes.length < 30) notes.push(msg);
    };

    if (stream === 'erpnext_customers') {
      const res = await client.fetchAll<ErpNextCustomerRecord>('Customer', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;
      const syncedPayload: ErpNextCustomerRecord[] = [];

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          if (!rec.name?.trim() || !rec.customer_name?.trim()) {
            skippedCount += 1;
            addNote('Skipped customer row missing name/customer_name.');
            continue;
          }
          const existing = await tx.customer.findUnique({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.name } },
            select: { id: true },
          });
          if (rec.disabled === 1 && !existing) {
            skippedCount += 1;
            continue;
          }
          const status = rec.disabled === 1 || rec.is_frozen === 1 ? 'Blocked' : 'Active';
          const normalizedAddress = cleanErpNextAddress(rec.primary_address) || null;
          const cust = await tx.customer.upsert({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.name } },
            create: {
              branchId,
              erpnextId: rec.name,
              name: rec.customer_name.trim(),
              customerGroup: rec.customer_group ?? null,
              gstin: rec.tax_id ?? null,
              status,
              defaultAddressText: normalizedAddress,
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
              ...(normalizedAddress !== null ? { defaultAddressText: normalizedAddress } : {}),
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
          if (existing) updatedCount += 1;
          else createdCount += 1;
          syncedPayload.push(rec);
        }
        await publishStreamSuccess(tx, branchId, stream, syncedPayload, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    } else if (stream === 'erpnext_contacts') {
      const res = await client.fetchAll<ErpNextContactRecord>('Contact', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;
      const syncedPayload: ErpNextContactRecord[] = [];
      const seenContacts = new Map<string, ErpNextContactRecord>();
      for (const rec of res.records) {
        if (rec.name?.trim() && !seenContacts.has(rec.name.trim())) {
          seenContacts.set(rec.name.trim(), rec);
        }
      }

      await prisma.$transaction(async tx => {
        for (const rec of seenContacts.values()) {
          if (!rec.name?.trim() || !rec.customer_id?.trim()) {
            skippedCount += 1;
            addNote(`Skipped contact '${rec.name ?? 'unknown'}' with no customer link.`);
            continue;
          }
          const customer = await tx.customer.findUnique({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.customer_id } },
            select: { id: true },
          });
          if (!customer) {
            skippedCount += 1;
            addNote(`Skipped contact '${rec.name}': customer '${rec.customer_id}' not found locally.`);
            continue;
          }
          let mobile: string;
          try {
            mobile = normalizeIndianMobile(rec.mobile_no);
          } catch {
            skippedCount += 1;
            addNote(`Skipped contact '${rec.name}': invalid 10-digit mobile.`);
            continue;
          }
          let whatsapp = mobile;
          if (rec.whatsapp_no?.trim()) {
            try {
              whatsapp = normalizeIndianMobile(rec.whatsapp_no);
            } catch {
              whatsapp = mobile;
            }
          }
          const existing = await tx.contact.findUnique({
            where: { branchId_erpnextId: { branchId, erpnextId: rec.name } },
            select: { id: true },
          });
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
              name: (rec.full_name || rec.name).trim(),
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
              name: (rec.full_name || rec.name).trim(),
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
          if (existing) updatedCount += 1;
          else createdCount += 1;
          syncedPayload.push(rec);
        }
        await publishStreamSuccess(tx, branchId, stream, syncedPayload, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    } else if (stream === 'erpnext_items') {
      const res = await client.fetchAll<ErpNextItemRecord>('Item', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          if (!rec.item_code?.trim()) {
            skippedCount += 1;
            continue;
          }
          const existing = await tx.erpnextItem.findUnique({
            where: { branchId_itemCode: { branchId, itemCode: rec.item_code } },
            select: { id: true },
          });
          await tx.erpnextItem.upsert({
            where: { branchId_itemCode: { branchId, itemCode: rec.item_code } },
            create: {
              branchId,
              itemCode: rec.item_code,
              itemName: rec.item_name || rec.item_code,
              itemGroup: rec.item_group ?? null,
              brand: rec.brand ?? null,
              disabled: rec.disabled === 1,
              lastSyncedAt: now,
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              itemName: rec.item_name || rec.item_code,
              itemGroup: rec.item_group ?? null,
              brand: rec.brand ?? null,
              disabled: rec.disabled === 1,
              lastSyncedAt: now,
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          if (existing) updatedCount += 1;
          else createdCount += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    } else if (stream === 'erpnext_employees') {
      const res = await client.fetchAll<ErpNextEmployeeRecord>('Employee', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          if (!rec.name?.trim() || !rec.employee_name?.trim()) {
            skippedCount += 1;
            continue;
          }
          let phone: string | null = null;
          if (rec.cell_number) {
            try {
              phone = normalizeIndianMobile(rec.cell_number);
            } catch {
              phone = null;
            }
          }
          const existing = await tx.engineer.findUnique({
            where: { branchId_erpnextEmployeeId: { branchId, erpnextEmployeeId: rec.name } },
            select: { id: true },
          });
          const eng = await tx.engineer.upsert({
            where: { branchId_erpnextEmployeeId: { branchId, erpnextEmployeeId: rec.name } },
            create: {
              branchId,
              erpnextEmployeeId: rec.name,
              displayName: rec.employee_name.trim(),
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
              displayName: rec.employee_name.trim(),
              ...(phone !== null ? { phone } : {}),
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
          if (existing) updatedCount += 1;
          else createdCount += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    } else if (stream === 'erpnext_holidays') {
      const res = await client.fetchAll<ErpNextHolidayRecord>('Holiday List');
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        for (const rec of res.records) {
          if (!rec.holiday_list?.trim() || !rec.holiday_date?.trim()) {
            skippedCount += 1;
            continue;
          }
          const holidayDate = new Date(`${rec.holiday_date}T00:00:00.000Z`);
          if (Number.isNaN(holidayDate.getTime())) {
            skippedCount += 1;
            continue;
          }
          const existing = await tx.erpnextHoliday.findUnique({
            where: {
              branchId_holidayList_holidayDate: {
                branchId,
                holidayList: rec.holiday_list,
                holidayDate,
              },
            },
            select: { id: true },
          });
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
              description: rec.description || 'Holiday',
              createdBy: actorId,
              updatedBy: actorId,
              isDeleted: false,
            },
            update: {
              description: rec.description || 'Holiday',
              updatedBy: actorId,
              isDeleted: false,
            },
          });
          if (existing) updatedCount += 1;
          else createdCount += 1;
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    } else if (stream === 'erpnext_addresses') {
      const res = await client.fetchAll<ErpNextAddressRecord>('Address', modifiedSince);
      recordsFetched = res.records.length;
      pagesFetched = res.pagesFetched;

      await prisma.$transaction(async tx => {
        const [customers, zones] = await Promise.all([
          tx.customer.findMany({
            where: { branchId, isDeleted: false, erpnextId: { not: null } },
            select: { id: true, name: true, erpnextId: true, defaultAddressText: true, defaultBillingAddressId: true, defaultServiceAddressId: true },
          }),
          tx.serviceZone.findMany({
            where: { branchId, isActive: true },
            select: { id: true, zoneName: true, state: true, cities: true },
          }),
        ]);
        const custByErp = new Map(customers.map(c => [c.erpnextId!, { ...c }]));
        const resolveZoneName = (city: string, state: string): string | null =>
          resolveServiceZoneName(zones, city, state);

        const seenKeys = new Set<string>();
        for (const rec of res.records) {
          const erpAddrId = cleanErpNextAddress(rec.name).slice(0, 255);
          const customerErp = cleanErpNextAddress(rec.customer_id);
          if (!erpAddrId || !customerErp) {
            skippedCount += 1;
            continue;
          }
          const dedupKey = `${customerErp}::${erpAddrId}`;
          if (seenKeys.has(dedupKey)) {
            skippedCount += 1;
            continue;
          }
          seenKeys.add(dedupKey);

          const customer = custByErp.get(customerErp);
          if (!customer) {
            skippedCount += 1;
            continue;
          }

          const line1 = cleanErpNextAddress(rec.address_line1);
          const line2 = cleanErpNextAddress(rec.address_line2);
          const city = cleanErpNextAddress(rec.city).slice(0, 120);
          const state = cleanErpNextAddress(rec.state).slice(0, 120);
          const pincode = cleanErpNextAddress(rec.pincode).replace(/\s+/g, '').slice(0, 24);
          const country = cleanErpNextAddress(rec.country || 'India').slice(0, 80);
          const addressType = cleanErpNextAddress(rec.address_type).slice(0, 40);
          const addressTitle = cleanErpNextAddress(rec.address_title).slice(0, 255);
          const isPrimary = Boolean(rec.is_primary_address);
          const isShipping = Boolean(rec.is_shipping_address);
          const disabled = Boolean(rec.disabled);

          const cityStatePin = [city, state, pincode].filter(Boolean).join(', ');
          const formattedAddress = [line1, line2, cityStatePin, country].filter(Boolean).join('\n');

          const existingAddr = await tx.customerAddress.findUnique({
            where: {
              branchId_customerId_erpnextAddressId: {
                branchId,
                customerId: customer.id,
                erpnextAddressId: erpAddrId,
              },
            },
            select: { id: true },
          });

          await tx.customerAddress.upsert({
            where: {
              branchId_customerId_erpnextAddressId: {
                branchId,
                customerId: customer.id,
                erpnextAddressId: erpAddrId,
              },
            },
            create: {
              branchId,
              customerId: customer.id,
              erpnextAddressId: erpAddrId,
              addressTitle,
              addressType,
              addressLine1: line1,
              addressLine2: line2,
              city,
              state,
              pincode,
              country,
              formattedAddress,
              isPrimary,
              isShipping,
              disabled,
              lastSyncedAt: now,
            },
            update: {
              addressTitle,
              addressType,
              addressLine1: line1,
              addressLine2: line2,
              city,
              state,
              pincode,
              country,
              formattedAddress,
              isPrimary,
              isShipping,
              disabled,
              lastSyncedAt: now,
            },
          });
          if (existingAddr) updatedCount += 1;
          else createdCount += 1;

          // Backfill Customer defaults when missing without overwriting existing local overrides
          if (!disabled && formattedAddress) {
            const custUpdates: Prisma.CustomerUpdateInput = {};
            if (!customer.defaultAddressText || isPrimary) {
              if (!customer.defaultAddressText) {
                custUpdates.defaultAddressText = formattedAddress;
                customer.defaultAddressText = formattedAddress;
              }
            }
            if (!customer.defaultBillingAddressId && (addressType.toLowerCase() === 'billing' || isPrimary)) {
              custUpdates.defaultBillingAddressId = erpAddrId;
              customer.defaultBillingAddressId = erpAddrId;
            }
            if (!customer.defaultServiceAddressId && (isShipping || addressType.toLowerCase() === 'shipping' || addressType.toLowerCase() === 'site')) {
              custUpdates.defaultServiceAddressId = erpAddrId;
              customer.defaultServiceAddressId = erpAddrId;
            }
            if (Object.keys(custUpdates).length > 0) {
              await tx.customer.update({ where: { id: customer.id }, data: custUpdates });
            }
          }

          // Upstream bd82e08: sync valid Indian-PIN + zoned addresses into Site without fabricating GPS
          const siteAddressText = [line1, line2].filter(Boolean).join(', ');
          if (siteAddressText && /^[1-9]\d{5}$/.test(pincode)) {
            const zoneName = resolveZoneName(city, state);
            const rawSiteName = addressTitle && addressTitle.toLowerCase() !== customer.name.toLowerCase()
              ? addressTitle
              : [addressType || 'Address', city || state].filter(Boolean).join(' - ');
            const siteName = (rawSiteName || erpAddrId).slice(0, 191);
            const siteStatus = disabled ? 'Inactive' : 'Active';

            const existingSite = await tx.site.findUnique({
              where: {
                branchId_customerId_erpnextAddressId: {
                  branchId,
                  customerId: customer.id,
                  erpnextAddressId: erpAddrId,
                },
              },
              select: { id: true, zone: true },
            });
            if (existingSite) {
              await tx.site.update({
                where: { id: existingSite.id },
                data: {
                  address: siteAddressText,
                  street1: line1 || null,
                  street2: line2 || null,
                  city: city || null,
                  state: state || null,
                  zipCode: pincode,
                  addressType,
                  status: siteStatus,
                  ...(existingSite.zone ? {} : zoneName ? { zone: zoneName } : {}),
                  lastSyncedAt: now,
                  isDeleted: false,
                },
              });
            } else if (zoneName && !disabled) {
              const sameNameSite = await tx.site.findFirst({
                where: {
                  branchId,
                  customerId: customer.id,
                  isDeleted: false,
                  erpnextAddressId: null,
                  siteName: { equals: siteName, mode: 'insensitive' },
                },
                select: { id: true },
              });
              if (sameNameSite) {
                await tx.site.update({
                  where: { id: sameNameSite.id },
                  data: {
                    erpnextAddressId: erpAddrId,
                    address: siteAddressText,
                    street1: line1 || null,
                    street2: line2 || null,
                    city: city || null,
                    state: state || null,
                    zipCode: pincode,
                    addressType,
                    zone: zoneName,
                    lastSyncedAt: now,
                  },
                });
              } else {
                const siteCode = `ERP-${customer.id}-${createHash('sha1').update(erpAddrId).digest('hex').slice(0, 8)}`.slice(0, 32);
                await tx.site.upsert({
                  where: { branchId_siteCode: { branchId, siteCode } },
                  create: {
                    branchId,
                    customerId: customer.id,
                    erpnextAddressId: erpAddrId,
                    siteCode,
                    siteName,
                    kind: addressType === 'Billing' ? 'Office' : 'Site',
                    address: siteAddressText,
                    street1: line1 || null,
                    street2: line2 || null,
                    city: city || null,
                    state: state || null,
                    zipCode: pincode,
                    addressType,
                    zone: zoneName,
                    status: siteStatus,
                    lastSyncedAt: now,
                    createdBy: actorId,
                    updatedBy: actorId,
                  },
                  update: {
                    erpnextAddressId: erpAddrId,
                    siteName,
                    address: siteAddressText,
                    street1: line1 || null,
                    street2: line2 || null,
                    city: city || null,
                    state: state || null,
                    zipCode: pincode,
                    addressType,
                    zone: zoneName,
                    status: siteStatus,
                    lastSyncedAt: now,
                    updatedBy: actorId,
                    isDeleted: false,
                  },
                });
              }
            }
          }
        }
        await publishStreamSuccess(tx, branchId, stream, res.records, now);
      }, { timeout: 120_000, maxWait: 10_000 });
    }

    const upserted = createdCount + updatedCount;
    await finishSyncLogRun(prisma, {
      logId: logRow.id,
      status: 'success',
      recordsFetched,
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      message: notes.join('\n'),
    });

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
      metadata: {
        mode: client.transport.mode,
        recordsFetched,
        upserted,
        createdCount,
        updatedCount,
        skippedCount,
        pagesFetched,
      },
    });

    return {
      stream,
      status: 'succeeded',
      recordsFetched,
      upserted,
      createdCount,
      updatedCount,
      skippedCount,
      failedCount,
      pagesFetched,
      syncLogId: logRow.id.toString(),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'ERPNext sync failed';
    if (logRow) {
      await finishSyncLogRun(prisma, {
        logId: logRow.id,
        status: 'failed',
        recordsFetched: 0,
        createdCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        failedCount: 1,
        message,
      });
    }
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
      metadata: { mode: client?.transport?.mode ?? 'unknown', error: message },
    });
    return {
      stream,
      status: 'failed',
      recordsFetched: 0,
      upserted: 0,
      createdCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      failedCount: 1,
      pagesFetched: 0,
      syncLogId: logRow?.id.toString(),
      error: message,
    };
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
    trigger?: SyncTrigger;
  },
): Promise<StreamSyncResult[]> {
  const client = input.client ?? createErpNextClientFromEnv();
  const order: ErpNextStreamName[] = [
    'erpnext_customers',
    'erpnext_addresses',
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
