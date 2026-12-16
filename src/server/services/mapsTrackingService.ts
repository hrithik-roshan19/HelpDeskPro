import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { isLystlocLiveAuthorized, isLystlocLiveGpsEnabled } from '../integrations/lystlocClient.ts';
import { istDateString } from '../utils/calendar.ts';
import {
  directionsLink,
  estimateRoadDistance,
  getRoadDistance,
  isInIndia,
  metresBetween,
  round6,
  toGeoPoint,
  type GeoPoint,
} from './mapsGeoService.ts';

export const LOCATION_REQUEST_DAYS = 7;
export const MAX_DEVICE_ACCURACY_M = 150;
export const MAX_ACCURACY_FOR_LAST = 500;
export const LIVE_MINUTES = 5;
export const TRACK_LIVE_MINUTES = 10;

const r2 = (n: number) => Math.round(n * 100) / 100;
const newToken = () => randomBytes(24).toString('base64url');

function whatsappUrl(mobile: string | null | undefined, message: string): string {
  const digits = (mobile ?? '').replace(/\D/g, '');
  const wa = digits.length === 10 ? `91${digits}` : digits.length === 12 && digits.startsWith('91') ? digits : '';
  return `https://wa.me/${wa}?text=${encodeURIComponent(message)}`;
}

// ── Travel Settings ──────────────────────────────────────────────────────────

function travelSettingKey(branchId: bigint, field: 'office_label' | 'office_lat' | 'office_lng' | 'rate_per_km' | 'office_phone'): string {
  return `travel_${field}:${branchId.toString()}`;
}

export async function getTravelSettings(prisma: PrismaClient, branchId: bigint) {
  const keys = (['office_label', 'office_lat', 'office_lng', 'rate_per_km', 'office_phone'] as const).map(f =>
    travelSettingKey(branchId, f),
  );
  const rows = await prisma.appSetting.findMany({ where: { key: { in: keys } } });
  const map = new Map(rows.map(r => [r.key, r.value]));
  const lat = map.get(travelSettingKey(branchId, 'office_lat')) ?? '';
  const lng = map.get(travelSettingKey(branchId, 'office_lng')) ?? '';
  const pt = toGeoPoint(lat, lng);
  return {
    officeLabel: map.get(travelSettingKey(branchId, 'office_label')) || 'Head office',
    office: pt && isInIndia(pt) ? pt : null,
    ratePerKm: Number(map.get(travelSettingKey(branchId, 'rate_per_km')) ?? '0') || 0,
    officePhone: map.get(travelSettingKey(branchId, 'office_phone')) ?? '',
  };
}

export async function saveTravelSettings(
  prisma: PrismaClient,
  branchId: bigint,
  input: {
    officeLabel: string;
    officeLatitude: number | string;
    officeLongitude: number | string;
    ratePerKm: number | string;
    officePhone?: string;
  },
) {
  const label = input.officeLabel.trim();
  if (!label || label.length > 140) throw new BadRequestError('Office label must be 1–140 characters');
  const office = toGeoPoint(input.officeLatitude, input.officeLongitude);
  if (!office || !isInIndia(office)) throw new BadRequestError('Office coordinates must be inside India');
  const rate = Number(input.ratePerKm);
  if (!Number.isFinite(rate) || rate < 0 || rate > 1000) throw new BadRequestError('Rate per km must be between 0 and 1000');
  const phone = (input.officePhone ?? '').trim();
  if (phone && !/^[+\d][\d\s-]{7,18}$/.test(phone)) throw new BadRequestError('Invalid office phone format');

  const entries: Array<[string, string]> = [
    [travelSettingKey(branchId, 'office_label'), label],
    [travelSettingKey(branchId, 'office_lat'), String(round6(office.lat))],
    [travelSettingKey(branchId, 'office_lng'), String(round6(office.lng))],
    [travelSettingKey(branchId, 'rate_per_km'), String(r2(rate))],
    [travelSettingKey(branchId, 'office_phone'), phone],
  ];

  const pendingUpdated = await prisma.$transaction(async tx => {
    for (const [key, value] of entries) {
      await tx.appSetting.upsert({
        where: { key },
        create: { key, value },
        update: { value },
      });
    }
    const pending = await tx.travelClaim.findMany({
      where: { branchId, status: 'Pending' },
      select: { id: true, roundTripKm: true },
    });
    for (const c of pending) {
      await tx.travelClaim.update({
        where: { id: c.id },
        data: { ratePerKm: r2(rate), amount: r2(Number(c.roundTripKm) * r2(rate)) },
      });
    }
    return pending.length;
  });

  return { ...(await getTravelSettings(prisma, branchId)), pendingUpdated };
}

// ── Site Location Links & Device Capture ─────────────────────────────────────

export async function createLocationRequest(
  prisma: PrismaClient,
  branchId: bigint,
  siteId: bigint,
  userId: bigint | null,
  baseUrl: string,
) {
  const site = await prisma.site.findFirst({
    where: { id: siteId, branchId, isDeleted: false },
    include: { customer: { select: { name: true } } },
  });
  if (!site) throw new NotFoundError('Site not found');

  const primaryContact = await prisma.contact.findFirst({
    where: { branchId, customerId: site.customerId, isDeleted: false },
    orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
    select: { name: true, phone: true },
  });

  const now = new Date();
  const token = newToken();
  const expiresAt = new Date(now.getTime() + LOCATION_REQUEST_DAYS * 86_400_000);

  await prisma.$transaction(async tx => {
    await tx.locationRequest.updateMany({
      where: { branchId, siteId, usedAt: null, expiresAt: { gte: now } },
      data: { expiresAt: now },
    });
    await tx.locationRequest.create({
      data: { branchId, token, siteId, createdBy: userId, expiresAt },
    });
  });

  const url = `${baseUrl}/l/${token}`;
  const siteLabel = site.siteName || site.siteCode || `Site #${site.id.toString()}`;
  const message = `Namaste${primaryContact?.name ? ` ${primaryContact.name}` : ''}, please share the exact location for ${siteLabel} (${site.customer.name}) so our engineer can reach you: ${url} (valid ${LOCATION_REQUEST_DAYS} days)`;
  return {
    url,
    token,
    expiresAt,
    message,
    whatsappUrl: whatsappUrl(primaryContact?.phone, message),
    contactName: primaryContact?.name ?? null,
    contactMobile: primaryContact?.phone ?? null,
  };
}

export async function getPublicLocationRequest(prisma: PrismaClient, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundError('Location link not found');
  const reqRow = await prisma.locationRequest.findUnique({ where: { token } });
  if (!reqRow) throw new NotFoundError('Location link not found');
  const site = await prisma.site.findFirst({
    where: { id: reqRow.siteId, branchId: reqRow.branchId, isDeleted: false },
    include: { customer: { select: { name: true } } },
  });
  if (!site) throw new NotFoundError('Site not found');
  const status = reqRow.usedAt ? 'used' : reqRow.expiresAt.getTime() < Date.now() ? 'expired' : 'open';
  const hint =
    site.latitude !== null && site.longitude !== null
      ? { lat: Number(site.latitude), lng: Number(site.longitude) }
      : null;

  return {
    status,
    siteName: site.siteName || site.siteCode || `Site #${site.id.toString()}`,
    address: [site.address, site.city, site.state].filter(Boolean).join(', '),
    customerName: site.customer.name,
    hint,
    expiresAt: reqRow.expiresAt,
  };
}

export async function submitPublicLocation(
  prisma: PrismaClient,
  token: string,
  input: { latitude: number | string; longitude: number | string; accuracyM?: number | null; method: 'current' | 'map' },
) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundError('Location link not found');
  const pt = toGeoPoint(input.latitude, input.longitude);
  if (!pt || !isInIndia(pt)) throw new BadRequestError('Location must be inside India');
  const accuracy = input.accuracyM == null ? null : Math.round(input.accuracyM);

  const out = await prisma.$transaction(async tx => {
    const existing = await tx.locationRequest.findUnique({ where: { token } });
    if (!existing) throw new NotFoundError('Location link not found');
    const now = new Date();
    const updatedReq = await tx.locationRequest.updateMany({
      where: { id: existing.id, usedAt: null, expiresAt: { gte: now } },
      data: {
        usedAt: now,
        latitude: round6(pt.lat),
        longitude: round6(pt.lng),
        accuracyM: accuracy,
        method: input.method,
      },
    });
    if (updatedReq.count !== 1) {
      throw new ConflictError('This location link has already been used or expired.');
    }
    const site = await tx.site.update({
      where: { id: existing.siteId },
      data: {
        latitude: round6(pt.lat),
        longitude: round6(pt.lng),
        locationSource: 'Customer link',
        locationSetAt: now,
        locationAccuracyM: accuracy,
      },
    });
    return { existing, site };
  });

  if (out.existing.createdBy) {
    await prisma.appNotification.create({
      data: {
        branchId: out.existing.branchId,
        userId: out.existing.createdBy,
        kind: 'site_location',
        title: `Location received: ${out.site.siteName || out.site.siteCode || 'Site'}`,
        body: `Customer shared site location via ${input.method === 'current' ? 'GPS' : 'map pin'}${accuracy ? ` (± ${accuracy} m)` : ''}.`,
        link: '/sites',
        refModule: 'Site',
        refId: out.site.id,
      },
    }).catch(() => {});
  }

  return { ok: true, siteName: out.site.siteName || out.site.siteCode || 'Site' };
}

export async function saveSiteLocationFromDevice(
  prisma: PrismaClient,
  branchId: bigint,
  siteId: bigint,
  input: { latitude: number | string; longitude: number | string; accuracyM: number; replace?: boolean },
  ctx: { userId: bigint | null; canEditSites: boolean },
) {
  const pt = toGeoPoint(input.latitude, input.longitude);
  if (!pt || !isInIndia(pt)) throw new BadRequestError('Location is outside India');
  const accuracy = Math.round(input.accuracyM);
  if (!Number.isFinite(accuracy) || accuracy < 0 || accuracy > MAX_DEVICE_ACCURACY_M) {
    throw new BadRequestError(`GPS accuracy must be ±${MAX_DEVICE_ACCURACY_M}m or better`);
  }

  const site = await prisma.site.findFirst({ where: { id: siteId, branchId, isDeleted: false } });
  if (!site) throw new NotFoundError('Site not found');

  if (!ctx.canEditSites) {
    if (!ctx.userId) throw new ForbiddenError('Not authorized to set site location');
    const eng = await prisma.engineer.findFirst({
      where: { branchId, userId: ctx.userId, isDeleted: false },
      select: { id: true },
    });
    if (!eng) throw new ForbiddenError('Only assigned engineers or site editors can save site location');
    const call = await prisma.serviceCall.findFirst({
      where: {
        branchId,
        siteId,
        isDeleted: false,
        engineers: { some: { engineerId: eng.id } },
      },
      select: { id: true },
    });
    if (!call) throw new ForbiddenError('You do not have an assigned service call at this site');
  }

  if (site.latitude !== null && site.longitude !== null && !input.replace) {
    throw new ConflictError('Site already has coordinates; pass replace=true to overwrite');
  }

  return prisma.site.update({
    where: { id: site.id },
    data: {
      latitude: round6(pt.lat),
      longitude: round6(pt.lng),
      locationSource: 'Engineer at site',
      locationSetAt: new Date(),
      locationAccuracyM: accuracy,
      updatedBy: ctx.userId,
    },
  });
}

// ── Live Engineer Tracking & Lystloc Push ────────────────────────────────────

export type LocationPointInput = {
  latitude: number;
  longitude: number;
  accuracyM?: number | null;
  speedKmh?: number | null;
  heading?: number | null;
  recordedAt: string;
};

export async function saveEngineerPoints(
  prisma: PrismaClient,
  branchId: bigint,
  engineerId: bigint,
  points: LocationPointInput[],
  source: 'App' | 'Simulated' | 'Lystloc',
  callId: bigint | null,
): Promise<number> {
  const now = Date.now();
  const minTs = source === 'Lystloc' ? now - 7 * 86_400_000 : now - 86_400_000;
  const valid = points
    .filter(p => {
      const t = Date.parse(p.recordedAt);
      return (
        Number.isFinite(t)
        && t <= now + 120_000
        && t >= minTs
        && p.latitude >= -90
        && p.latitude <= 90
        && p.longitude >= -180
        && p.longitude <= 180
      );
    })
    .sort((a, b) => Date.parse(a.recordedAt) - Date.parse(b.recordedAt));

  if (valid.length === 0) return 0;

  return prisma.$transaction(async tx => {
    // Serialize concurrent retries for the same engineer, including app uploads.
    await tx.$queryRaw`SELECT id FROM "Engineer" WHERE id = ${engineerId} AND "branchId" = ${branchId} FOR UPDATE`;
    const existing = await tx.engineerLocation.findMany({
      where: { branchId, engineerId, source, recordedAt: { in: valid.map(p => new Date(p.recordedAt)) } },
      select: { recordedAt: true },
    });
    const seen = new Set(existing.map(p => p.recordedAt.getTime()));
    const fresh = valid.filter(p => {
      const time = Date.parse(p.recordedAt);
      if (seen.has(time)) return false;
      seen.add(time);
      return true;
    });
    if (!fresh.length) return 0;
    await tx.engineerLocation.createMany({
      data: fresh.map(p => ({
        branchId,
        engineerId,
        latitude: round6(p.latitude),
        longitude: round6(p.longitude),
        accuracyM: p.accuracyM == null ? null : Math.round(p.accuracyM),
        speedKmh: p.speedKmh == null ? null : Math.round(p.speedKmh * 10) / 10,
        heading: p.heading == null ? null : Math.round(p.heading),
        recordedAt: new Date(p.recordedAt),
        source,
        callId,
      })),
    });

    const best = source === 'Simulated' ? undefined : [...fresh].reverse().find(p => p.accuracyM == null || p.accuracyM <= MAX_ACCURACY_FOR_LAST);
    if (best) {
      const at = new Date(best.recordedAt);
      await tx.engineer.updateMany({
        where: {
          id: engineerId,
          branchId,
          OR: [{ lastSeenAt: null }, { lastSeenAt: { lt: at } }],
        },
        data: {
          lastLatitude: round6(best.latitude),
          lastLongitude: round6(best.longitude),
          lastAccuracyM: best.accuracyM == null ? null : Math.round(best.accuracyM),
          lastSpeedKmh: best.speedKmh == null ? null : Math.round(best.speedKmh * 10) / 10,
          lastSeenAt: at,
          lastSource: source,
        },
      });
    }

    return fresh.length;
  });
}

export async function recordMyLocations(
  prisma: PrismaClient,
  branchId: bigint,
  userId: bigint,
  input: { points: LocationPointInput[]; callId?: bigint | null },
) {
  const eng = await prisma.engineer.findFirst({
    where: { branchId, userId, isDeleted: false },
    select: { id: true },
  });
  if (!eng) throw new ForbiddenError('Your login is not linked to an engineer in this branch');

  let callId = input.callId ?? null;
  if (callId) {
    const assigned = await prisma.callEngineer.findUnique({
      where: { callId_engineerId: { callId, engineerId: eng.id } },
    });
    if (!assigned) callId = null;
  }

  const saved = await saveEngineerPoints(prisma, branchId, eng.id, input.points, 'App', callId);
  return { saved };
}

export async function recordLystlocPush(
  prisma: PrismaClient,
  branchId: bigint,
  providedKey: string,
  points: Array<LocationPointInput & { lystlocId: string }>,
) {
  const mode = (process.env.LYSTLOC_MODE ?? 'simulated').trim().toLowerCase();
  if (mode !== 'simulated') {
    throw new ForbiddenError('Lystloc tracking is disabled');
  }
  const expectedKey = (process.env['LYSTLOC_WEBHOOK_KEY_' + branchId]
    ?? (process.env.NODE_TEST_CONTEXT ? process.env.LYSTLOC_WEBHOOK_KEY : '') ?? '').trim();
  if (!expectedKey || !providedKey) {
    throw new ForbiddenError('Invalid Lystloc webhook key');
  }
  const a = Buffer.from(providedKey, 'utf8');
  const b = Buffer.from(expectedKey, 'utf8');
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new ForbiddenError('Invalid Lystloc webhook key');
  }

  return ingestSimulatedVisits(prisma, branchId, points);
}

export function getLystlocRetentionDays(): number {
  const n = Number(process.env.LYSTLOC_RETENTION_DAYS ?? 90);
  return Number.isFinite(n) ? Math.max(7, Math.min(730, Math.round(n))) : 90;
}

export function isWithinIstWorkingHours(date: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const weekday = parts.find(p => p.type === 'weekday')?.value ?? '';
  if (weekday === 'Sun') return false;
  const hh = Number(parts.find(p => p.type === 'hour')?.value ?? '0');
  const mm = Number(parts.find(p => p.type === 'minute')?.value ?? '0');
  const mins = hh * 60 + mm;
  // Approved Q2 working hours: Mon-Sat 09:30-18:00 IST (plus 15m grace window on either side for field arrivals)
  return mins >= 9 * 60 + 15 && mins <= 18 * 60 + 15;
}

export async function ingestLiveLystlocVisits(
  prisma: PrismaClient,
  branchId: bigint,
  points: Array<LocationPointInput & { lystlocId: string }>,
  options?: { bypassLiveGate?: boolean },
) {
  if (!options?.bypassLiveGate && !isLystlocLiveAuthorized()) {
    throw new ForbiddenError('Lystloc live-readonly synchronization is not authorized');
  }
  const enforceWorkingHours = process.env.LYSTLOC_WORKING_HOURS_ONLY !== 'false';
  const lystlocIds = [...new Set(points.map(p => p.lystlocId.trim()).filter(Boolean))];
  const engineers = lystlocIds.length
    ? await prisma.engineer.findMany({
        where: { branchId, lystlocId: { in: lystlocIds }, isDeleted: false, status: 'Active' },
        select: { id: true, lystlocId: true },
      })
    : [];
  const byLystloc = new Map(engineers.map(e => [e.lystlocId!, e.id]));
  if (byLystloc.size !== engineers.length) throw new ConflictError('Resolve duplicate Lystloc mappings first');

  let saved = 0;
  let unmatched = 0;
  let skippedOffHours = 0;

  for (const [lystId, engId] of byLystloc) {
    const mine = points.filter(p => {
      if (p.lystlocId.trim() !== lystId) return false;
      if (!enforceWorkingHours) return true;
      const dt = new Date(p.recordedAt);
      if (!Number.isFinite(dt.getTime()) || !isWithinIstWorkingHours(dt)) {
        skippedOffHours += 1;
        return false;
      }
      return true;
    });
    if (mine.length) {
      saved += await saveEngineerPoints(prisma, branchId, engId, mine, 'Lystloc', null);
    }
  }
  for (const p of points) {
    if (!byLystloc.has(p.lystlocId.trim())) unmatched += 1;
  }
  return { saved, unmatched, skippedOffHours };
}

export async function purgeExpiredLocations(
  prisma: PrismaClient,
  branchId: bigint,
  retentionDays = getLystlocRetentionDays(),
  now = new Date(),
  actorRef = 'worker:retention',
) {
  const cutoff = new Date(now.getTime() - retentionDays * 86_400_000);
  const res = await prisma.engineerLocation.deleteMany({
    where: { branchId, recordedAt: { lt: cutoff } },
  });
  if (res.count > 0) {
    await recordAuditEvent(prisma, {
      branchId,
      actorRef,
      action: 'location.retention_purge',
      subjectRef: `${res.count} rows older than ${retentionDays}d`,
      outcome: 'succeeded',
    });
  }
  return { deleted: res.count, retentionDays, cutoffIso: cutoff.toISOString() };
}

export async function ingestSimulatedVisits(prisma: PrismaClient, branchId: bigint,
  points: Array<LocationPointInput & { lystlocId: string }>) {
  if (process.env.LYSTLOC_MODE !== 'simulated') throw new ForbiddenError('Simulation disabled');
  const lystlocIds = [...new Set(points.map(p => p.lystlocId.trim()).filter(Boolean))];
  const engineers = lystlocIds.length
    ? await prisma.engineer.findMany({
        where: { branchId, lystlocId: { in: lystlocIds }, isDeleted: false, status: 'Active' },
        select: { id: true, lystlocId: true },
      })
    : [];
  const byLystloc = new Map(engineers.map(e => [e.lystlocId!, e.id]));

  if (byLystloc.size !== engineers.length) throw new ConflictError('Resolve duplicate Lystloc mappings first');
  let saved = 0;
  let unmatched = 0;
  for (const [lystId, engId] of byLystloc) {
    const mine = points.filter(p => p.lystlocId.trim() === lystId);
    saved += await saveEngineerPoints(prisma, branchId, engId, mine, 'Simulated', null);
  }
  for (const p of points) {
    if (!byLystloc.has(p.lystlocId.trim())) unmatched += 1;
  }
  return { saved, unmatched };
}

export async function getLiveMapSnapshot(prisma: PrismaClient, branchId: bigint, dateStr?: string) {
  const targetDate = dateStr || istDateString();
  const dayStart = new Date(`${targetDate}T00:00:00.000+05:30`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const nowMs = Date.now();

  const [engineers, calls, allBranchSites, attendanceRows] = await Promise.all([
    prisma.engineer.findMany({
      where: { branchId, isDeleted: false, status: 'Active' },
      orderBy: { displayName: 'asc' },
      select: {
        id: true,
        displayName: true,
        phone: true,
        designation: true,
        baseZone: true,
        baseLabel: true,
        lystlocId: true,
        lastLatitude: true,
        lastLongitude: true,
        lastAccuracyM: true,
        lastSpeedKmh: true,
        lastSeenAt: true,
        lastSource: true,
        lastAddress: true,
      },
    }),
    prisma.serviceCall.findMany({
      where: {
        branchId,
        isDeleted: false,
        scheduledDate: new Date(`${targetDate}T00:00:00.000Z`),
      },
      include: {
        engineers: true,
      },
      orderBy: [{ slotStart: 'asc' }, { id: 'asc' }],
    }),
    prisma.site.findMany({
      where: {
        branchId,
        isDeleted: false,
        latitude: { not: null },
        longitude: { not: null },
      },
      orderBy: { siteName: 'asc' },
      select: {
        id: true,
        siteCode: true,
        siteName: true,
        city: true,
        latitude: true,
        longitude: true,
        geofenceM: true,
        customerId: true,
      },
    }),
    prisma.lystlocAttendance.findMany({
      where: { branchId, day: targetDate, engineerId: { not: null } },
      select: { engineerId: true, status: true, firstIn: true, lastOut: true },
    }),
  ]);

  const siteIds = [...new Set(calls.map(c => c.siteId))];
  const customerIds = [...new Set([...calls.map(c => c.customerId), ...allBranchSites.map(s => s.customerId)])];
  const [sites, customers] = await Promise.all([
    siteIds.length ? prisma.site.findMany({ where: { id: { in: siteIds }, branchId } }) : [],
    customerIds.length ? prisma.customer.findMany({ where: { id: { in: customerIds }, branchId }, select: { id: true, name: true } }) : [],
  ]);
  const siteMap = new Map(sites.map(s => [s.id.toString(), s]));
  const custMap = new Map(customers.map(c => [c.id.toString(), c.name]));

  const recentCounts = await prisma.engineerLocation.groupBy({
    by: ['engineerId'],
    where: { branchId, source: { not: 'Simulated' }, recordedAt: { gte: dayStart, lt: dayEnd } },
    _count: { id: true },
  });
  const trailCountMap = new Map(recentCounts.map(r => [r.engineerId.toString(), r._count.id]));

  return {
    date: targetDate,
    lystlocMode: isLystlocLiveAuthorized()
      ? 'live-readonly'
      : process.env.LYSTLOC_MODE === 'live-readonly'
        ? 'blocked'
        : process.env.LYSTLOC_MODE ?? 'simulated',
    retentionDays: getLystlocRetentionDays(),
    workingHoursOnly: process.env.LYSTLOC_WORKING_HOURS_ONLY !== 'false',
    liveGpsEnabled: isLystlocLiveGpsEnabled(),
    liveGpsStatus: isLystlocLiveGpsEnabled()
      ? 'Live GPS Enabled'
      : 'Live GPS API access pending from Lystloc.',
    engineers: engineers.map(e => {
      const ageMin = e.lastSeenAt ? Math.round((nowMs - e.lastSeenAt.getTime()) / 60_000) : null;
      const att = attendanceRows.find(a => a.engineerId === e.id);
      return {
        ...e,
        lastLatitude: e.lastLatitude !== null ? Number(e.lastLatitude) : null,
        lastLongitude: e.lastLongitude !== null ? Number(e.lastLongitude) : null,
        lastSpeedKmh: e.lastSpeedKmh !== null ? Number(e.lastSpeedKmh) : null,
        isLive: Boolean(e.lastSeenAt && e.lastSource !== 'Simulated' && nowMs - e.lastSeenAt.getTime() <= LIVE_MINUTES * 60_000),
        ageMinutes: ageMin,
        trailPointsToday: trailCountMap.get(e.id.toString()) ?? 0,
        attendance: att ? { status: att.status, firstIn: att.firstIn, lastOut: att.lastOut } : null,
      };
    }),
    sites: allBranchSites.map(s => ({
      id: s.id,
      siteCode: s.siteCode,
      siteName: s.siteName || s.siteCode,
      city: s.city,
      customerName: custMap.get(s.customerId.toString()) ?? '',
      latitude: Number(s.latitude),
      longitude: Number(s.longitude),
      geofenceM: s.geofenceM ?? 200,
    })),
    calls: calls.map(c => {
      const site = siteMap.get(c.siteId.toString());
      const sitePoint = site?.latitude != null && site?.longitude != null
        ? { lat: Number(site.latitude), lng: Number(site.longitude) }
        : null;
      return {
        id: c.id,
        callNo: c.callNo,
        subject: c.subject,
        status: c.status,
        slotStart: c.slotStart,
        slotEnd: c.slotEnd,
        customerName: custMap.get(c.customerId.toString()) ?? '',
        siteId: c.siteId,
        siteName: site?.siteName || site?.siteCode || '',
        sitePoint,
        siteGeofenceM: site?.geofenceM ?? 200,
        directionsUrl: sitePoint ? directionsLink(sitePoint) : null,
        engineerIds: c.engineers.map(ce => ce.engineerId),
      };
    }),
  };
}

export async function getEngineerTrail(prisma: PrismaClient, branchId: bigint, engineerId: bigint, dateStr?: string) {
  const targetDate = dateStr || istDateString();
  const dayStart = new Date(`${targetDate}T00:00:00.000+05:30`);
  const dayEnd = new Date(dayStart.getTime() + 86_400_000);
  const points = await prisma.engineerLocation.findMany({
    where: { branchId, engineerId, source: { not: 'Simulated' }, recordedAt: { gte: dayStart, lt: dayEnd } },
    orderBy: { recordedAt: 'asc' },
    take: 2000,
  });
  return {
    date: targetDate,
    engineerId,
    points: points.map(p => ({
      id: p.id,
      latitude: Number(p.latitude),
      longitude: Number(p.longitude),
      accuracyM: p.accuracyM,
      speedKmh: p.speedKmh !== null ? Number(p.speedKmh) : null,
      heading: p.heading,
      recordedAt: p.recordedAt,
      source: p.source,
      callId: p.callId,
    })),
  };
}

// ── Trip Workflow & Travel Allowance ─────────────────────────────────────────

export async function ensureTravelClaim(
  prisma: PrismaClient,
  branchId: bigint,
  callId: bigint,
  engineerId: bigint,
  options?: { reachedAt?: Date | null; reachedDistanceM?: number | null },
) {
  const [call, eng, settings] = await Promise.all([
    prisma.serviceCall.findFirst({ where: { id: callId, branchId, isDeleted: false } }),
    prisma.engineer.findFirst({ where: { id: engineerId, branchId, isDeleted: false } }),
    getTravelSettings(prisma, branchId),
  ]);
  if (!call || !eng) throw new NotFoundError('Service call or engineer not found');

  const visitDate = call.scheduledDate ?? new Date(`${istDateString()}T00:00:00.000Z`);
  const existing = await prisma.travelClaim.findUnique({
    where: { callId_engineerId_visitDate: { callId, engineerId, visitDate } },
  });
  if (existing) {
    if (options?.reachedAt && !existing.reachedAt) {
      return prisma.travelClaim.update({
        where: { id: existing.id },
        data: { reachedAt: options.reachedAt, reachedDistanceM: options.reachedDistanceM ?? existing.reachedDistanceM },
      });
    }
    return existing;
  }

  const site = await prisma.site.findFirst({ where: { id: call.siteId, branchId } });
  const basePoint: { label: string; point: GeoPoint } | null =
    eng.baseLatitude !== null && eng.baseLongitude !== null
      ? { label: eng.baseLabel || 'Engineer base', point: { lat: Number(eng.baseLatitude), lng: Number(eng.baseLongitude) } }
      : settings.office
        ? { label: settings.officeLabel, point: settings.office }
        : null;
  const sitePoint =
    site?.latitude != null && site?.longitude != null
      ? { lat: Number(site.latitude), lng: Number(site.longitude) }
      : null;

  let oneWayKm = 0;
  let method: 'road' | 'estimated' | 'manual' = 'manual';
  let fromLabel = basePoint?.label ?? '';
  if (basePoint && sitePoint) {
    const dist = await getRoadDistance(prisma, basePoint.point, sitePoint);
    oneWayKm = dist.km;
    method = dist.method;
  }
  const roundTripKm = r2(oneWayKm * 2);
  const amount = r2(roundTripKm * settings.ratePerKm);

  return prisma.travelClaim.create({
    data: {
      branchId,
      callId,
      engineerId,
      siteId: call.siteId,
      visitDate,
      fromLabel,
      oneWayKm,
      roundTripKm,
      method,
      ratePerKm: settings.ratePerKm,
      amount,
      reachedAt: options?.reachedAt ?? null,
      reachedDistanceM: options?.reachedDistanceM ?? null,
      status: 'Pending',
    },
  });
}

export async function markCallOnTheWay(prisma: PrismaClient, branchId: bigint, callId: bigint, userId: bigint) {
  const eng = await prisma.engineer.findFirst({ where: { branchId, userId, isDeleted: false }, select: { id: true } });
  if (!eng) throw new ForbiddenError('Your login is not linked to an engineer');
  const assignment = await prisma.callEngineer.findUnique({ where: { callId_engineerId: { callId, engineerId: eng.id } } });
  if (!assignment) throw new ForbiddenError('You are not assigned to this service call');

  const now = assignment.onTheWayAt ?? new Date();
  await prisma.callEngineer.update({
    where: { callId_engineerId: { callId, engineerId: eng.id } },
    data: { onTheWayAt: now },
  });
  return { ok: true, onTheWayAt: now };
}

export async function markCallReached(
  prisma: PrismaClient,
  branchId: bigint,
  callId: bigint,
  userId: bigint,
  coords?: { latitude: number; longitude: number },
) {
  const eng = await prisma.engineer.findFirst({ where: { branchId, userId, isDeleted: false } });
  if (!eng) throw new ForbiddenError('Your login is not linked to an engineer');
  const assignment = await prisma.callEngineer.findUnique({ where: { callId_engineerId: { callId, engineerId: eng.id } } });
  if (!assignment) throw new ForbiddenError('You are not assigned to this service call');

  const call = await prisma.serviceCall.findFirst({ where: { id: callId, branchId, isDeleted: false } });
  if (!call) throw new NotFoundError('Service call not found');
  const site = await prisma.site.findFirst({ where: { id: call.siteId, branchId } });

  let reachedDistanceM: number | null = null;
  const pt = coords ? toGeoPoint(coords.latitude, coords.longitude) : (
    eng.lastLatitude !== null && eng.lastLongitude !== null
      ? { lat: Number(eng.lastLatitude), lng: Number(eng.lastLongitude) }
      : null
  );
  if (pt && site?.latitude != null && site?.longitude != null) {
    reachedDistanceM = Math.round(metresBetween(pt, { lat: Number(site.latitude), lng: Number(site.longitude) }));
  }

  const now = assignment.reachedAt ?? new Date();
  await prisma.callEngineer.update({
    where: { callId_engineerId: { callId, engineerId: eng.id } },
    data: {
      onTheWayAt: assignment.onTheWayAt ?? now,
      reachedAt: now,
      reachedDistanceM,
    },
  });

  const claim = await ensureTravelClaim(prisma, branchId, callId, eng.id, { reachedAt: now, reachedDistanceM });
  return { ok: true, reachedAt: now, reachedDistanceM, claimId: claim.id };
}

export async function createCallTrackLink(prisma: PrismaClient, branchId: bigint, callId: bigint, baseUrl: string) {
  const call = await prisma.serviceCall.findFirst({ where: { id: callId, branchId, isDeleted: false } });
  if (!call) throw new NotFoundError('Service call not found');
  const token = call.trackToken || newToken();
  if (!call.trackToken) {
    await prisma.serviceCall.update({ where: { id: call.id }, data: { trackToken: token } });
  }
  return { token, url: `${baseUrl}/t/${token}` };
}

export async function publicTrackCall(prisma: PrismaClient, token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw new NotFoundError('Tracking link not found');
  const call = await prisma.serviceCall.findFirst({
    where: { trackToken: token, isDeleted: false },
    include: { engineers: true },
  });
  if (!call) throw new NotFoundError('Tracking link not found');

  const doneAt = call.status === 'Completed' ? call.completedAt : call.status === 'Cancelled' ? call.updatedAt : null;
  if (doneAt && Date.now() - doneAt.getTime() > 86_400_000) {
    throw new ConflictError('This tracking link has expired.');
  }

  const [site, customer, settings] = await Promise.all([
    prisma.site.findFirst({ where: { id: call.siteId, branchId: call.branchId } }),
    prisma.customer.findFirst({ where: { id: call.customerId, branchId: call.branchId }, select: { name: true } }),
    getTravelSettings(prisma, call.branchId),
  ]);
  const engIds = call.engineers.map(e => e.engineerId);
  const engRows = engIds.length
    ? await prisma.engineer.findMany({ where: { id: { in: engIds }, branchId: call.branchId, isDeleted: false, status: 'Active' } })
    : [];
  const engMap = new Map(engRows.map(e => [e.id.toString(), e]));

  const anyReached = call.engineers.some(e => e.reachedAt !== null);
  const moving = call.engineers.find(e => e.onTheWayAt !== null && e.reachedAt === null) ?? null;

  let stage: string = call.scheduledDate ? 'Scheduled' : 'Booked';
  if (call.status === 'Cancelled') stage = 'Cancelled';
  else if (call.status === 'Completed') stage = 'Completed';
  else if (['In Progress', 'Awaiting Material', 'Awaiting Approval'].includes(call.status) && call.startedAt) stage = 'Work in progress';
  else if (anyReached) stage = 'Reached';
  else if (moving) stage = 'On the way';

  const sitePoint =
    site?.latitude != null && site?.longitude != null
      ? { lat: Number(site.latitude), lng: Number(site.longitude) }
      : null;

  let live: { lat: number; lng: number; updatedAt: Date; km: number | null; etaMinutes: number | null; distanceKind: 'estimated' | 'routing' } | null = null;
  if (stage === 'On the way' && moving) {
    const movingEng = engMap.get(moving.engineerId.toString());
    if (
      movingEng?.lastLatitude != null
      && movingEng?.lastLongitude != null
      && movingEng.lastSource === 'App'
      && movingEng.lastSeenAt
      && movingEng.lastSeenAt.getTime() <= Date.now()
      && Date.now() - movingEng.lastSeenAt.getTime() <= TRACK_LIVE_MINUTES * 60_000
    ) {
      const pos = { lat: Number(movingEng.lastLatitude), lng: Number(movingEng.lastLongitude) };
      let km: number | null = null;
      let etaMinutes: number | null = null;
      if (sitePoint) {
        const est = estimateRoadDistance(pos, sitePoint);
        km = est.km;
        etaMinutes = est.minutes;
      }
      live = { lat: pos.lat, lng: pos.lng, updatedAt: movingEng.lastSeenAt, km, etaMinutes, distanceKind: 'estimated' };
    }
  }

  return {
    callNo: call.callNo,
    customerName: customer?.name ?? '',
    site: site ? { name: site.siteName || site.siteCode || '', address: [site.address, site.city].filter(Boolean).join(', '), point: sitePoint } : null,
    scheduledDate: call.scheduledDate,
    slot: call.slotStart ? `${call.slotStart}-${call.slotEnd}` : null,
    stage,
    live,
    officePhone: settings.officePhone,
  };
}

export async function listTravelClaims(
  prisma: PrismaClient,
  branchId: bigint,
  q: { status?: string; engineerId?: bigint; from?: string; to?: string },
) {
  const rows = await prisma.travelClaim.findMany({
    where: {
      branchId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.engineerId ? { engineerId: q.engineerId } : {}),
      ...(q.from || q.to
        ? {
            visitDate: {
              ...(q.from ? { gte: new Date(`${q.from}T00:00:00.000Z`) } : {}),
              ...(q.to ? { lte: new Date(`${q.to}T00:00:00.000Z`) } : {}),
            },
          }
        : {}),
    },
    orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
    take: 200,
  });

  const callIds = [...new Set(rows.map(r => r.callId))];
  const engIds = [...new Set(rows.map(r => r.engineerId))];
  const siteIds = [...new Set(rows.map(r => r.siteId))];
  const [calls, engs, sites] = await Promise.all([
    callIds.length ? prisma.serviceCall.findMany({ where: { id: { in: callIds }, branchId }, select: { id: true, callNo: true } }) : [],
    engIds.length ? prisma.engineer.findMany({ where: { id: { in: engIds }, branchId }, select: { id: true, displayName: true } }) : [],
    siteIds.length ? prisma.site.findMany({ where: { id: { in: siteIds }, branchId }, select: { id: true, siteName: true, siteCode: true, city: true } }) : [],
  ]);
  const callMap = new Map(calls.map(c => [c.id.toString(), c.callNo]));
  const engMap = new Map(engs.map(e => [e.id.toString(), e.displayName]));
  const siteMap = new Map(sites.map(s => [s.id.toString(), s]));

  return {
    items: rows.map(r => {
      const s = siteMap.get(r.siteId.toString());
      return {
        ...r,
        oneWayKm: Number(r.oneWayKm),
        roundTripKm: Number(r.roundTripKm),
        ratePerKm: Number(r.ratePerKm),
        amount: Number(r.amount),
        callNo: callMap.get(r.callId.toString()) ?? '',
        engineerName: engMap.get(r.engineerId.toString()) ?? '',
        siteName: s?.siteName || s?.siteCode || '',
        city: s?.city ?? '',
      };
    }),
  };
}

export async function adjustTravelClaim(
  prisma: PrismaClient,
  branchId: bigint,
  id: bigint,
  input: { oneWayKm: number; reason: string },
) {
  const claim = await prisma.travelClaim.findFirst({ where: { id, branchId } });
  if (!claim) throw new NotFoundError('Travel claim not found');
  if (claim.status !== 'Pending') throw new ConflictError('Only Pending claims can be adjusted');
  if (!Number.isFinite(input.oneWayKm) || input.oneWayKm < 0 || input.oneWayKm > 2000) {
    throw new BadRequestError('One-way km must be between 0 and 2000');
  }
  if (input.reason.trim().length < 5) throw new BadRequestError('Adjustment reason must be at least 5 characters');
  const roundTripKm = r2(r2(input.oneWayKm) * 2);
  const amount = r2(roundTripKm * Number(claim.ratePerKm));

  return prisma.travelClaim.update({
    where: { id: claim.id },
    data: {
      oneWayKm: r2(input.oneWayKm),
      roundTripKm,
      method: 'manual',
      amount,
      adjustReason: input.reason.trim(),
    },
  });
}

const CLAIM_MOVES: Record<string, string[]> = {
  Pending: ['Approved', 'Rejected'],
  Approved: ['Paid', 'Pending'],
  Rejected: ['Pending'],
  Paid: [],
};

export async function decideTravelClaims(
  prisma: PrismaClient,
  branchId: bigint,
  input: { ids: bigint[]; status: 'Pending' | 'Approved' | 'Rejected' | 'Paid'; note?: string },
  userId: bigint,
) {
  const note = (input.note ?? '').trim();
  if (input.status === 'Rejected' && note.length < 5) {
    throw new BadRequestError('Rejection note must be at least 5 characters');
  }

  return prisma.$transaction(async tx => {
    const rows = await tx.travelClaim.findMany({ where: { branchId, id: { in: input.ids } } });
    if (rows.length !== new Set(input.ids.map(String)).size) throw new NotFoundError('Travel claim not found');
    const bad = rows.filter(r => !(CLAIM_MOVES[r.status] ?? []).includes(input.status));
    if (bad.length > 0) throw new ConflictError(`Cannot move ${bad.length} claim(s) to ${input.status}`);

    await tx.travelClaim.updateMany({
      where: { branchId, id: { in: input.ids } },
      data: {
        status: input.status,
        decidedBy: input.status === 'Pending' ? null : userId,
        decidedAt: input.status === 'Pending' ? null : new Date(),
        decisionNote: note,
      },
    });
    return { updated: rows.length };
  });
}

export function travelClaimsToCsv(items: Awaited<ReturnType<typeof listTravelClaims>>['items']): string {
  const esc = (v: unknown) => {
    const s = v === null || v === undefined ? '' : String(v);
    const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const header = ['Visit Date', 'Engineer', 'Call', 'Site', 'City', 'From', 'One Way km', 'Round Trip km', 'Method', 'Rate (INR/km)', 'Amount (INR)', 'Status', 'Adjustment Reason'];
  const rows = items.map(c =>
    [c.visitDate.toISOString().slice(0, 10), c.engineerName, c.callNo, c.siteName, c.city, c.fromLabel, c.oneWayKm, c.roundTripKm, c.method, c.ratePerKm, c.amount, c.status, c.adjustReason]
      .map(esc)
      .join(','),
  );
  return `\uFEFF${[header.join(','), ...rows].join('\r\n')}\r\n`;
}
