import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import {
  isLystlocLiveAuthorized,
  isLystlocLiveGpsEnabled,
  LystlocProviderError,
  parseLystlocLocalTime,
  parseSiteVisitsDetailed,
  visitsOfEmployee,
  type LystlocLiveRecord,
  type LystlocRawUser,
  type LystlocTransport,
} from '../integrations/lystlocClient.ts';
import { recordAuditEvent } from '../authorize.ts';
import { ingestLiveLystlocVisits, saveEngineerPoints } from './mapsTrackingService.ts';
import { istDateString } from '../utils/calendar.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';

export type LystlocPlace = { at: string | null; lat: number | null; lng: number | null; address: string };
export type LystlocSession = { in: LystlocPlace; out: LystlocPlace; minutes: number; open: boolean };
export type LystlocVisit = LystlocSession & {
  externalId: string;
  customerId: string;
  customerName: string;
  notes: { field: string; value: string }[];
};

const coord = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n !== 0 && Math.abs(n) <= 180 ? n : null;
};

const str = (v: unknown, max = 300): string => (v === null || v === undefined ? '' : String(v)).trim().slice(0, max);

function buildPlace(day: string, o: Record<string, unknown>, side: 'in' | 'out'): LystlocPlace {
  const lt = parseLystlocLocalTime(o[`${side}_time`], day);
  const lat = coord(o[`${side}_latitude`]);
  const lng = coord(o[`${side}_longitude`]);
  const gps = lat !== null && lng !== null && Math.abs(lat) <= 90;
  return {
    at: lt ? new Date(`${lt.day}T${lt.time}+05:30`).toISOString() : null,
    lat: gps ? lat : null,
    lng: gps ? lng : null,
    address: str(o[`${side}_location`] ?? o[`${side}_location_area`] ?? o[`${side}_address`]),
  };
}

function spanMinutes(p: { in: LystlocPlace; out: LystlocPlace }, nowMs: number, isToday: boolean) {
  if (!p.in.at) return { minutes: 0, open: false };
  const a = Date.parse(p.in.at);
  const b = p.out.at ? Date.parse(p.out.at) : isToday ? nowMs : null;
  return { minutes: b === null ? 0 : Math.max(0, Math.round((b - a) / 60_000)), open: !p.out.at };
}

function notesOf(v: unknown): { field: string; value: string }[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((n) =>
      n && typeof n === 'object'
        ? {
            field: str((n as Record<string, unknown>).field_name, 100),
            value: str((n as Record<string, unknown>).field_value, 500),
          }
        : null,
    )
    .filter((n): n is { field: string; value: string } => Boolean(n && n.value))
    .slice(0, 20);
}

/** Strip personal phone numbers before persisting any raw Lystloc snapshot (privacy guard). */
export function sanitizeRawAttendanceUser(emp: LystlocRawUser): Record<string, unknown> {
  const clone: Record<string, unknown> = { ...emp };
  delete clone.phone_number;
  delete clone.phone;
  delete clone.mobile;
  return clone;
}

export function buildAttendanceDay(
  emp: LystlocRawUser,
  day: string,
  customerNames: Map<string, string>,
  nowMs = Date.now(),
) {
  const empId = str(emp.emp_id, 140);
  const isToday = day === istDateString(new Date(nowMs));
  const sessions: LystlocSession[] = [];
  const visits: LystlocVisit[] = [];

  for (const login of emp.logins ?? []) {
    const s = { in: buildPlace(day, login, 'in'), out: buildPlace(day, login, 'out') };
    if (s.in.at) sessions.push({ ...s, ...spanMinutes(s, nowMs, isToday) });
  }

  for (const c of visitsOfEmployee(emp)) {
    const v = { in: buildPlace(day, c, 'in'), out: buildPlace(day, c, 'out') };
    if (!v.in.at) continue;
    const inTime = parseLystlocLocalTime(c.in_time, day);
    const customerId =
      c.customer_id === null || c.customer_id === undefined || c.customer_id === 0 || c.customer_id === '0'
        ? ''
        : str(c.customer_id, 60);
    visits.push({
      ...v,
      ...spanMinutes(v, nowMs, isToday),
      externalId: `site|${empId}|in|${inTime ? `${inTime.day} ${inTime.time}` : ''}`.slice(0, 140),
      customerId,
      customerName: customerId ? customerNames.get(customerId) ?? '' : '',
      notes: [...notesOf(c.in_meeting_notes), ...notesOf(c.out_meeting_notes)],
    });
  }

  sessions.sort((a, b) => Date.parse(a.in.at!) - Date.parse(b.in.at!));
  visits.sort((a, b) => Date.parse(a.in.at!) - Date.parse(b.in.at!));

  const lystlocStatus = str(emp.attendance, 60);
  const open = sessions.some((s) => s.open);
  // Upstream 98f9eb2: support Lystloc attendance codes (P = present, HD = half day, A = absent)
  const saysPresent =
    (/present|half|late|on ?duty|working|logged ?in/i.test(lystlocStatus) || /^(p|hd|h|pr)$/i.test(lystlocStatus))
    && !/absent|^a$/i.test(lystlocStatus);
  const status: 'Present' | 'Checked out' | 'Absent' = !sessions.length
    ? saysPresent || visits.length
      ? isToday
        ? 'Present'
        : 'Checked out'
      : 'Absent'
    : open && isToday
      ? 'Present'
      : 'Checked out';

  const outs = sessions.map((s) => s.out.at).filter((x): x is string => Boolean(x));
  return {
    empId,
    empName: str(emp.name, 140),
    day,
    status,
    lystlocStatus,
    firstIn: sessions[0]?.in.at ? new Date(sessions[0].in.at) : null,
    lastOut: !open && outs.length ? new Date(outs.sort().at(-1)!) : null,
    workedMin: sessions.reduce((n, s) => n + s.minutes, 0),
    visitCount: visits.length,
    visitMin: visits.reduce((n, v) => n + v.minutes, 0),
    sessions,
    visits,
    raw: sanitizeRawAttendanceUser(emp),
  };
}

async function resolveEngineerIdMap(prisma: PrismaClient, branchId: bigint, empIds: string[]) {
  const keys = [...new Set(empIds.map((x) => x.trim().toLowerCase()).filter(Boolean))];
  if (!keys.length) return new Map<string, bigint>();
  const engs = await prisma.engineer.findMany({
    where: { branchId, isDeleted: false, status: { not: 'Left' } },
    select: { id: true, lystlocId: true, erpnextEmployeeId: true },
  });
  const map = new Map<string, bigint>();
  for (const e of engs) {
    if (e.lystlocId) {
      const k = e.lystlocId.trim().toLowerCase();
      if (keys.includes(k)) map.set(k, e.id);
    }
    if (e.erpnextEmployeeId) {
      const k = e.erpnextEmployeeId.trim().toLowerCase();
      if (keys.includes(k) && !map.has(k)) map.set(k, e.id);
    }
  }
  return map;
}

export async function saveAttendanceRows(
  prisma: PrismaClient,
  branchId: bigint,
  rawUsers: LystlocRawUser[],
  day: string,
) {
  const custIds = [
    ...new Set(
      rawUsers
        .flatMap((e) => visitsOfEmployee(e).map((c) => str(c.customer_id, 60)))
        .filter((x) => x && x !== '0'),
    ),
  ];
  const customerNames = new Map<string, string>();
  if (custIds.length) {
    const custRows = await prisma.lystlocCustomer.findMany({
      where: { branchId, customerId: { in: custIds } },
      select: { customerId: true, customerName: true },
    });
    for (const c of custRows) customerNames.set(c.customerId, c.customerName);
  }

  const empMap = await resolveEngineerIdMap(
    prisma,
    branchId,
    rawUsers.map((e) => str(e.emp_id, 140)),
  );
  const now = new Date();
  let saved = 0;

  for (const emp of rawUsers) {
    const d = buildAttendanceDay(emp, day, customerNames, now.getTime());
    if (!d.empId) continue;
    const engineerId = empMap.get(d.empId.toLowerCase()) ?? null;
    await prisma.lystlocAttendance.upsert({
      where: { branchId_empId_day: { branchId, empId: d.empId, day } },
      create: {
        branchId,
        empId: d.empId,
        empName: d.empName,
        engineerId,
        day,
        status: d.status,
        lystlocStatus: d.lystlocStatus,
        firstIn: d.firstIn,
        lastOut: d.lastOut,
        workedMin: d.workedMin,
        visitCount: d.visitCount,
        visitMin: d.visitMin,
        sessions: d.sessions as unknown as Prisma.InputJsonValue,
        visits: d.visits as unknown as Prisma.InputJsonValue,
        raw: d.raw as unknown as Prisma.InputJsonValue,
        syncedAt: now,
      },
      update: {
        empName: d.empName,
        engineerId,
        status: d.status,
        lystlocStatus: d.lystlocStatus,
        firstIn: d.firstIn,
        lastOut: d.lastOut,
        workedMin: d.workedMin,
        visitCount: d.visitCount,
        visitMin: d.visitMin,
        sessions: d.sessions as unknown as Prisma.InputJsonValue,
        visits: d.visits as unknown as Prisma.InputJsonValue,
        raw: d.raw as unknown as Prisma.InputJsonValue,
        syncedAt: now,
      },
    });
    saved += 1;
  }
  return saved;
}

export async function refreshLystlocAttendance(
  prisma: PrismaClient,
  branchId: bigint,
  transport: LystlocTransport,
  day?: string,
  options?: { bypassLiveGate?: boolean },
) {
  const today = istDateString();
  const targetDay = day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today;
  if (targetDay > today) throw new BadRequestError('Attendance date cannot be in the future');

  if (!options?.bypassLiveGate && !isLystlocLiveAuthorized() && process.env.LYSTLOC_MODE !== 'simulated') {
    throw new ForbiddenError('Lystloc live-readonly synchronization is not authorized');
  }

  let rawUsers: LystlocRawUser[] = [];
  if (transport.dayUsersRaw) {
    rawUsers = await transport.dayUsersRaw(targetDay);
  } else {
    const pts = await transport.day(targetDay);
    const byEmp = new Map<string, LystlocRawUser>();
    for (const pt of pts) {
      if (!byEmp.has(pt.lystlocId)) {
        byEmp.set(pt.lystlocId, { emp_id: pt.lystlocId, name: pt.lystlocId, logins: [] });
      }
    }
    rawUsers = [...byEmp.values()];
  }

  const saved = await saveAttendanceRows(prisma, branchId, rawUsers, targetDay);
  const parsed = parseSiteVisitsDetailed({ responseCode: 1, response: rawUsers }, targetDay);
  const visitsIngested =
    parsed.points.length && (options?.bypassLiveGate || isLystlocLiveAuthorized())
      ? await ingestLiveLystlocVisits(prisma, branchId, parsed.points, { bypassLiveGate: true })
      : { saved: 0, skippedUnmapped: 0, skippedOffHours: 0, rejectedInvalid: 0 };

  return { day: targetDay, employees: saved, visitsIngested: visitsIngested.saved };
}

export async function getAttendanceBoard(prisma: PrismaClient, branchId: bigint, dayRaw?: string, isAdmin = false) {
  const today = istDateString();
  const day = dayRaw && /^\d{4}-\d{2}-\d{2}$/.test(dayRaw) ? dayRaw : today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new BadRequestError('Invalid date format (expected YYYY-MM-DD)');

  const [rows, engs] = await Promise.all([
    prisma.lystlocAttendance.findMany({ where: { branchId, day } }),
    prisma.engineer.findMany({
      where: { branchId, isDeleted: false, status: { not: 'Left' } },
      orderBy: { displayName: 'asc' },
      select: { id: true, displayName: true, phone: true, lystlocId: true, erpnextEmployeeId: true, status: true },
    }),
  ]);

  const nowMs = Date.now();
  const isToday = day === today;
  const fixSpan = <T extends LystlocSession>(x: T): T =>
    isToday && x.open && x.in.at
      ? { ...x, minutes: Math.max(0, Math.round((nowMs - Date.parse(x.in.at)) / 60_000)) }
      : x;

  const shapeRow = (r: (typeof rows)[number]) => {
    const rawSessions = Array.isArray(r.sessions) ? (r.sessions as unknown as LystlocSession[]) : [];
    const rawVisits = Array.isArray(r.visits) ? (r.visits as unknown as LystlocVisit[]) : [];
    const sessions = rawSessions.map(fixSpan);
    const visits = rawVisits.map(fixSpan);
    return {
      empId: r.empId,
      empName: r.empName,
      status: r.status as 'Present' | 'Checked out' | 'Absent',
      lystlocStatus: r.lystlocStatus,
      firstIn: r.firstIn,
      lastOut: r.lastOut,
      missedCheckout: r.status === 'Checked out' && sessions.some((s) => s.open),
      workedMin: sessions.reduce((n, s) => n + s.minutes, 0),
      visitMin: visits.reduce((n, v) => n + v.minutes, 0),
      sessions,
      visits,
      syncedAt: r.syncedAt,
      ...(isAdmin ? { raw: r.raw ?? null } : {}),
    };
  };

  const byEng = new Map(rows.filter((r) => r.engineerId !== null).map((r) => [r.engineerId!, r]));
  const linkedPeople = engs.map((e) => {
    const r = byEng.get(e.id);
    return {
      engineerId: e.id,
      engineerName: e.displayName,
      phone: e.phone ?? '',
      linked: Boolean(e.lystlocId || e.erpnextEmployeeId),
      ...(r
        ? shapeRow(r)
        : {
            empId: e.lystlocId ?? '',
            empName: '',
            status: 'Absent' as const,
            lystlocStatus: '',
            firstIn: null,
            lastOut: null,
            missedCheckout: false,
            workedMin: 0,
            visitMin: 0,
            sessions: [] as LystlocSession[],
            visits: [] as LystlocVisit[],
            syncedAt: null,
            ...(isAdmin ? { raw: null } : {}),
          }),
    };
  });

  const unlinkedPeople = rows
    .filter((r) => r.engineerId === null)
    .map((r) => ({
      engineerId: null as bigint | null,
      engineerName: r.empName || r.empId,
      phone: '',
      linked: false,
      ...shapeRow(r),
    }));

  const people = [...linkedPeople, ...unlinkedPeople];
  const lastSync = rows.reduce<Date | null>((m, r) => (!m || r.syncedAt > m ? r.syncedAt : m), null);

  return {
    day,
    isToday,
    lastSync,
    counts: {
      present: people.filter((p) => p.status === 'Present').length,
      checkedOut: people.filter((p) => p.status === 'Checked out').length,
      absent: people.filter((p) => p.status === 'Absent').length,
      visits: people.reduce((n, p) => n + p.visits.length, 0),
      visitMin: people.reduce((n, p) => n + p.visitMin, 0),
    },
    people,
  };
}

/** Sync live GPS coordinates via v1.0/get/lt_record with per-employee fallback on Invalid Input (03e668e). */
export async function syncLystlocLiveTracking(
  prisma: PrismaClient,
  branchId: bigint,
  transport: LystlocTransport,
  options?: { bypassLiveGate?: boolean },
) {
  if (!options?.bypassLiveGate && !isLystlocLiveGpsEnabled()) {
    return {
      ok: false,
      employees: 0,
      moved: 0,
      unknownEmployeeIds: [] as string[],
      perEmployee: false,
      blockedReason: 'Live GPS API access pending from Lystloc.',
    };
  }
  if (!transport.liveTracking) {
    throw new BadRequestError('Live tracking transport is unavailable');
  }

  let list: LystlocLiveRecord[] = [];
  let perEmployee = false;
  let blockedReason: string | null = null;

  try {
    list = await transport.liveTracking('');
  } catch (err) {
    if (err instanceof LystlocProviderError && /invalid input/i.test(err.providerMessage)) {
      perEmployee = true;
      const [engs, att] = await Promise.all([
        prisma.engineer.findMany({
          where: { branchId, isDeleted: false, status: { not: 'Left' } },
          select: { lystlocId: true, erpnextEmployeeId: true },
        }),
        prisma.lystlocAttendance.findMany({
          where: { branchId },
          distinct: ['empId'],
          select: { empId: true },
        }),
      ]);
      // Use real Lystloc IDs from attendance first, then engineer Lystloc IDs, then ERPNext IDs; skip demo-* IDs (da19089).
      const knownIds = [
        ...new Set([
          ...att.map((a) => a.empId),
          ...engs.map((e) => e.lystlocId ?? ''),
          ...engs.map((e) => (!e.lystlocId ? e.erpnextEmployeeId ?? '' : '')),
        ].map((x) => x.trim()).filter((x) => Boolean(x) && !/^demo-/i.test(x))),
      ].slice(0, 200);

      if (!knownIds.length) {
        return {
          ok: false,
          employees: 0,
          moved: 0,
          unknownEmployeeIds: [] as string[],
          perEmployee: true,
          blockedReason: 'Lystloc v1.0/get/lt_record rejected blank emp_id ("Invalid Input") and no mapped/known Lystloc employee IDs exist yet.',
        };
      }

      const errors: string[] = [];
      for (const id of knownIds) {
        try {
          list.push(...(await transport.liveTracking(id)));
        } catch (innerErr) {
          errors.push(innerErr instanceof Error ? innerErr.message : String(innerErr));
        }
      }
      if (!list.length && errors.length) {
        blockedReason = `Lystloc v1.0/get/lt_record returned "${errors[0]}" for all ${knownIds.length} employee IDs.`;
        return { ok: false, employees: 0, moved: 0, unknownEmployeeIds: [] as string[], perEmployee: true, blockedReason };
      }
    } else {
      blockedReason = err instanceof Error ? err.message : 'Lystloc live tracking failed';
      return { ok: false, employees: 0, moved: 0, unknownEmployeeIds: [] as string[], perEmployee, blockedReason };
    }
  }

  const empMap = await resolveEngineerIdMap(prisma, branchId, list.map((x) => x.empId));
  let moved = 0;
  const unknown: string[] = [];
  const now = new Date();

  for (const x of list) {
    await prisma.lystlocEmployee.upsert({
      where: { branchId_empId: { branchId, empId: x.empId.slice(0, 140) } },
      create: {
        branchId,
        empId: x.empId.slice(0, 140),
        name: x.name.slice(0, 140),
        latitude: x.latitude,
        longitude: x.longitude,
        lastSeenAt: x.lastSeenAt,
        shortAddress: x.shortAddress,
        longAddress: x.longAddress,
        syncedAt: now,
      },
      update: {
        name: x.name.slice(0, 140),
        latitude: x.latitude,
        longitude: x.longitude,
        lastSeenAt: x.lastSeenAt,
        shortAddress: x.shortAddress,
        longAddress: x.longAddress,
        syncedAt: now,
      },
    });

    const engineerId = empMap.get(x.empId.toLowerCase());
    if (!engineerId) {
      unknown.push(x.empId);
      continue;
    }
    if (x.latitude === null || x.longitude === null || !x.lastSeenAt) continue;

    const dup = await prisma.engineerLocation.findFirst({
      where: { branchId, engineerId, source: 'Lystloc', recordedAt: x.lastSeenAt },
      select: { id: true },
    });
    if (dup) continue;

    const saved = await saveEngineerPoints(
      prisma,
      branchId,
      engineerId,
      [{ latitude: x.latitude, longitude: x.longitude, recordedAt: x.lastSeenAt.toISOString() }],
      'Lystloc',
      null,
    );
    if (saved > 0) {
      moved += 1;
      await prisma.engineer.updateMany({
        where: { id: engineerId, branchId, lastSource: 'Lystloc', lastSeenAt: x.lastSeenAt },
        data: { lastAddress: (x.shortAddress || x.longAddress).slice(0, 300) },
      });
    }
  }

  return { ok: true, employees: list.length, moved, unknownEmployeeIds: unknown, perEmployee, blockedReason };
}

export async function getLystlocStaffDirectory(
  prisma: PrismaClient,
  branchId: bigint,
  liveEmployees?: Array<{ empId: string; name: string }>,
) {
  const [liveRows, attRows, engs] = await Promise.all([
    prisma.lystlocEmployee.findMany({ where: { branchId }, orderBy: { name: 'asc' } }),
    prisma.lystlocAttendance.findMany({
      where: { branchId },
      orderBy: [{ empId: 'asc' }, { day: 'desc' }],
      distinct: ['empId'],
      select: { empId: true, empName: true },
    }),
    prisma.engineer.findMany({
      where: { branchId, isDeleted: false, status: { not: 'Left' } },
      orderBy: { displayName: 'asc' },
      select: { id: true, displayName: true, lystlocId: true, erpnextEmployeeId: true, status: true },
    }),
  ]);

  const staffMap = new Map<string, { empId: string; name: string; lastSeenAt: Date | null; address: string }>();
  for (const a of attRows) staffMap.set(a.empId, { empId: a.empId, name: a.empName, lastSeenAt: null, address: '' });
  for (const l of liveRows) {
    staffMap.set(l.empId, {
      empId: l.empId,
      name: l.name || staffMap.get(l.empId)?.name || '',
      lastSeenAt: l.lastSeenAt,
      address: l.shortAddress,
    });
  }
  for (const dir of liveEmployees ?? []) {
    if (!staffMap.has(dir.empId)) {
      staffMap.set(dir.empId, { empId: dir.empId, name: dir.name, lastSeenAt: null, address: '' });
    }
  }

  const staff = [...staffMap.values()].map((s) => {
    const linked =
      engs.find((e) => (e.lystlocId ?? '').toLowerCase() === s.empId.toLowerCase())
      ?? engs.find((e) => (e.erpnextEmployeeId ?? '').toLowerCase() === s.empId.toLowerCase())
      ?? null;
    return {
      ...s,
      engineerId: linked?.id ?? null,
      engineerName: linked?.displayName ?? null,
    };
  });

  return {
    staff,
    engineers: engs.map((e) => ({
      id: e.id,
      name: e.displayName,
      lystlocId: e.lystlocId ?? '',
      erpnextEmployeeId: e.erpnextEmployeeId ?? '',
      status: e.status,
    })),
    unmappedCount: engs.filter((e) => !e.lystlocId).length,
  };
}

export async function linkLystlocStaff(
  prisma: PrismaClient,
  branchId: bigint,
  empIdRaw: string,
  engineerId: bigint | null,
  actorRef: string,
) {
  const empId = empIdRaw.trim().slice(0, 60);
  if (!empId) throw new BadRequestError('Missing Lystloc employee ID');

  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Branch" WHERE id = ${branchId} FOR UPDATE`;
    const holder = await tx.engineer.findFirst({
      where: {
        branchId,
        isDeleted: false,
        lystlocId: { equals: empId, mode: 'insensitive' },
      },
      select: { id: true, displayName: true, lystlocId: true },
    });

    if (engineerId === null) {
      if (holder) {
        await tx.engineer.update({ where: { id: holder.id }, data: { lystlocId: null } });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          actorRef,
          action: 'engineer.lystloc_mapping_updated',
          subjectRef: `engineer:${holder.id}`,
          outcome: 'succeeded',
          metadata: { engineerName: holder.displayName, before: holder.lystlocId, after: null },
        });
      }
      await tx.lystlocAttendance.updateMany({
        where: { branchId, empId },
        data: { engineerId: null },
      });
      return { empId, engineerId: null };
    }

    const eng = await tx.engineer.findFirst({
      where: { id: engineerId, branchId, isDeleted: false },
      select: { id: true, displayName: true, lystlocId: true },
    });
    if (!eng) throw new NotFoundError('Engineer not found in this branch');
    if (holder && holder.id !== eng.id) {
      throw new ConflictError(`Lystloc ID ${empId} is already mapped to ${holder.displayName}`);
    }

    await tx.engineer.update({ where: { id: eng.id }, data: { lystlocId: empId } });
    await tx.lystlocAttendance.updateMany({ where: { branchId, empId }, data: { engineerId: eng.id } });
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId,
      actorRef,
      action: 'engineer.lystloc_mapping_updated',
      subjectRef: `engineer:${eng.id}`,
      outcome: 'succeeded',
      metadata: { engineerName: eng.displayName, before: eng.lystlocId, after: empId },
    });
    return { empId, engineerId: eng.id };
  });
}

export async function getLystlocMappingHistory(prisma: PrismaClient, branchId: bigint) {
  return prisma.auditEvent.findMany({
    where: { branchId, action: 'engineer.lystloc_mapping_updated' },
    orderBy: { id: 'desc' },
    take: 30,
    select: { id: true, actorRef: true, subjectRef: true, metadata: true, occurredAt: true },
  });
}

export async function syncLystlocCustomers(
  prisma: PrismaClient,
  branchId: bigint,
  transport: LystlocTransport,
  options?: { bypassLiveGate?: boolean },
) {
  if (!options?.bypassLiveGate && !isLystlocLiveAuthorized() && process.env.LYSTLOC_MODE !== 'simulated') {
    throw new ForbiddenError('Lystloc live-readonly synchronization is not authorized');
  }
  if (!transport.customers) throw new BadRequestError('Lystloc customer transport unavailable');

  const all = new Map<string, Awaited<ReturnType<NonNullable<LystlocTransport['customers']>>>['customers'][number]>();
  let page = 1;
  let pages = 1;
  do {
    const res = await transport.customers(page);
    for (const c of res.customers) all.set(c.customerId, c);
    pages = res.pages;
    page += 1;
  } while (page <= pages);

  const now = new Date();
  let added = 0;
  for (const c of all.values()) {
    const existing = await prisma.lystlocCustomer.findUnique({
      where: { branchId_customerId: { branchId, customerId: c.customerId } },
      select: { id: true },
    });
    await prisma.lystlocCustomer.upsert({
      where: { branchId_customerId: { branchId, customerId: c.customerId } },
      create: {
        branchId,
        customerId: c.customerId,
        customerCode: c.customerCode,
        customerName: c.customerName,
        address: c.address,
        latitude: c.latitude,
        longitude: c.longitude,
        addedOn: c.addedOn,
        contactsCount: c.contactsCount,
        empId: c.empId,
        empName: c.empName,
        syncedAt: now,
      },
      update: {
        customerCode: c.customerCode,
        customerName: c.customerName,
        address: c.address,
        latitude: c.latitude,
        longitude: c.longitude,
        addedOn: c.addedOn,
        contactsCount: c.contactsCount,
        empId: c.empId,
        empName: c.empName,
        syncedAt: now,
      },
    });
    if (!existing) added += 1;
  }
  return { customers: all.size, added, pages };
}

export async function listLystlocCustomers(
  prisma: PrismaClient,
  branchId: bigint,
  q: { search?: string; linked?: string; page?: number },
) {
  const size = 50;
  const page = Math.max(1, q.page ?? 1);
  const s = (q.search ?? '').trim().slice(0, 100);
  const where: Prisma.LystlocCustomerWhereInput = {
    branchId,
    ...(s
      ? {
          OR: [
            { customerName: { contains: s, mode: 'insensitive' } },
            { customerCode: { contains: s, mode: 'insensitive' } },
            { address: { contains: s, mode: 'insensitive' } },
            { empName: { contains: s, mode: 'insensitive' } },
          ],
        }
      : {}),
    ...(q.linked === 'yes' ? { siteId: { not: null } } : q.linked === 'no' ? { siteId: null } : {}),
  };

  const [total, rows, last] = await Promise.all([
    prisma.lystlocCustomer.count({ where }),
    prisma.lystlocCustomer.findMany({
      where,
      orderBy: { customerName: 'asc' },
      take: size,
      skip: (page - 1) * size,
    }),
    prisma.lystlocCustomer.aggregate({ where: { branchId }, _max: { syncedAt: true } }),
  ]);

  const siteIds = [...new Set(rows.map((r) => r.siteId).filter((x): x is bigint => x !== null))];
  const sites = siteIds.length
    ? await prisma.site.findMany({ where: { branchId, id: { in: siteIds } }, select: { id: true, siteName: true, siteCode: true } })
    : [];
  const siteMap = new Map(sites.map((st) => [st.id, st]));

  return {
    items: rows.map((r) => {
      const site = r.siteId ? siteMap.get(r.siteId) : undefined;
      return {
        ...r,
        siteName: site?.siteName ?? null,
        siteCode: site?.siteCode ?? null,
      };
    }),
    total,
    page,
    pages: Math.max(1, Math.ceil(total / size)),
    lastSync: last._max.syncedAt ?? null,
  };
}

export async function getLystlocCustomerContacts(
  prisma: PrismaClient,
  branchId: bigint,
  transport: LystlocTransport,
  id: bigint,
  refresh: boolean,
) {
  const c = await prisma.lystlocCustomer.findFirst({ where: { id, branchId } });
  if (!c) throw new NotFoundError('Lystloc customer not found');

  if ((refresh || !c.contactsSyncedAt) && transport.customerContacts) {
    const allContacts: Awaited<ReturnType<NonNullable<LystlocTransport['customerContacts']>>>['contacts'] = [];
    let page = 1;
    let pages = 1;
    do {
      const res = await transport.customerContacts(c.customerId, page);
      allContacts.push(...res.contacts);
      pages = res.pages;
      page += 1;
    } while (page <= pages);

    await prisma.$transaction(async (tx) => {
      await tx.lystlocCustomerContact.deleteMany({ where: { branchId, lystlocCustomerId: id } });
      if (allContacts.length) {
        await tx.lystlocCustomerContact.createMany({
          data: allContacts.map((x) => ({
            branchId,
            lystlocCustomerId: id,
            addedOn: x.addedOn,
            name: x.name,
            phone: x.phone,
            email: x.email,
            address: x.address,
            website: x.website,
            cardImage: x.cardImage,
          })),
        });
      }
      await tx.lystlocCustomer.update({
        where: { id },
        data: { contactsSyncedAt: new Date(), contactsCount: allContacts.length },
      });
    });
  }

  const [contacts, fresh] = await Promise.all([
    prisma.lystlocCustomerContact.findMany({ where: { branchId, lystlocCustomerId: id }, orderBy: { name: 'asc' } }),
    prisma.lystlocCustomer.findUnique({ where: { id }, select: { contactsSyncedAt: true } }),
  ]);

  return {
    customerId: c.customerId,
    customerName: c.customerName,
    contactsSyncedAt: fresh?.contactsSyncedAt ?? null,
    contacts,
  };
}

export async function linkLystlocCustomerToSite(
  prisma: PrismaClient,
  branchId: bigint,
  id: bigint,
  siteId: bigint | null,
  usePin: boolean,
  actorRef: string,
) {
  const c = await prisma.lystlocCustomer.findFirst({ where: { id, branchId } });
  if (!c) throw new NotFoundError('Lystloc customer not found');

  let pinCopied = false;
  if (siteId !== null) {
    const site = await prisma.site.findFirst({ where: { id: siteId, branchId, isDeleted: false } });
    if (!site) throw new NotFoundError('Site not found');
    if (usePin) {
      if (site.latitude !== null) {
        throw new BadRequestError('This site already has a location; it was not changed');
      }
      const lat = c.latitude !== null ? Number(c.latitude) : null;
      const lng = c.longitude !== null ? Number(c.longitude) : null;
      if (lat === null || lng === null || lat < 6 || lat > 38 || lng < 68 || lng > 98) {
        throw new BadRequestError('This Lystloc customer has no usable India GPS location');
      }
      await prisma.site.update({
        where: { id: site.id },
        data: {
          latitude: lat,
          longitude: lng,
          locationSource: 'Lystloc customer',
          locationSetAt: new Date(),
          locationAccuracyM: null,
        },
      });
      pinCopied = true;
    }
  }

  await prisma.lystlocCustomer.update({ where: { id }, data: { siteId } });
  await recordAuditEvent(prisma, {
    branchId,
    actorRef,
    action: 'lystloc.customer_site_linked',
    subjectRef: `lystloc_customer:${id}`,
    outcome: 'succeeded',
    metadata: { customerId: c.customerId, siteId: siteId ? String(siteId) : null, pinCopied },
  });
  return { id, siteId, pinCopied };
}
