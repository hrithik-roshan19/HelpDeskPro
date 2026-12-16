import type { PrismaClient } from '../../generated/prisma/client.ts';
import { istDateString } from '../utils/calendar.ts';

export function median(values: number[]) {
  const sorted = values.filter(n => Number.isFinite(n) && n >= 0).sort((a,b) => a-b);
  const n = sorted.length;
  if (n < 5) return null;
  return Math.round((sorted[Math.floor((n-1)/2)]! + sorted[Math.floor(n/2)]!) * 5) / 10;
}

export async function engineerPerformance(db: PrismaClient, branchId: bigint, days: number, now = new Date()) {
  const end = new Date(istDateString(now) + 'T00:00:00+05:30').getTime() + 86400000;
  const start = end - days * 86400000;
  const from = new Date(start - days * 86400000);
  const [calls, staff, categories, claims] = await Promise.all([
    db.serviceCall.findMany({
      where: { branchId, isDeleted: false, status: 'Completed', completedAt: { gte: from, lte: now } },
      select: { id: true, ticketId: true, callNo: true, categoryId: true, completedAt: true,
        engineers: true, visitDays: { where: { branchId }, select: { reachedAt: true, leftAt: true } },
        reschedules: { where: { branchId, requestedBy: 'Engineer' }, select: { id: true } } },
      orderBy: { completedAt: 'desc' },
    }),
    db.engineer.findMany({ where: { branchId, isDeleted: false }, select: { id: true, displayName: true } }),
    db.ticketCategory.findMany({ where: { branchId }, select: { id: true, name: true } }),
    db.travelClaim.findMany({
      where: { branchId, visitDate: { gte: new Date(istDateString(from)) }, status: { not: 'Rejected' } },
      select: { engineerId: true, callId: true, method: true, roundTripKm: true },
    }),
  ]);
  const kilometres = new Map<string, {road: number; estimated: number; manual: number}>();
  for (const c of claims) {
    const key = c.callId + '/' + c.engineerId;
    const totals = kilometres.get(key) ?? {road: 0, estimated: 0, manual: 0};
    if (c.method === 'road' || c.method === 'estimated' || c.method === 'manual') totals[c.method] += Number(c.roundTripKm);
    kilometres.set(key, totals);
  }
  const names = new Map(staff.map(e => [e.id, e.displayName]));
  const labels = new Map(categories.map(c => [c.id, c.name]));
  const follow = await db.serviceCall.findMany({
    where: { branchId, isDeleted: false, status: { not: 'Cancelled' }, createdAt: { gte: from },
      OR: [{ parentCallId: { not: null } }, { ticketId: { not: null } }] },
    select: { parentCallId: true, ticketId: true, createdAt: true },
  });
  const parents = new Set(follow.map(f => f.parentCallId));
  const latest = new Map<bigint, number>();
  for (const f of follow) if (f.ticketId) latest.set(f.ticketId, Math.max(latest.get(f.ticketId) ?? 0, +f.createdAt));
  const minutes = (a: Date | null, b: Date | null) => a && b && b >= a ? (+b - +a)/60000 : NaN;
  const visits = calls.flatMap(c => c.engineers.filter(e => names.has(e.engineerId)).map(e => {
    const completed = c.completedAt!;
    const repeat = parents.has(c.id) || (c.ticketId && (latest.get(c.ticketId) ?? 0) > +completed);
    const reason = c.visitDays.length ? 'Left pending' : c.reschedules.length ? 'Engineer reschedule' : repeat ? 'Follow-up' : '';
    const previous = +completed < start;
    return {
      key: [e.engineerId, c.categoryId, previous].join('/'), previous,
      engineer: names.get(e.engineerId)!, category: labels.get(c.categoryId) ?? 'Unknown',
      km: kilometres.get(c.id + '/' + e.engineerId),
      call: c.callNo, day: istDateString(completed), reason,
      response: minutes(e.assignedAt, e.reachedAt), travel: minutes(e.onTheWayAt, e.reachedAt),
      onsite: c.visitDays.reduce((sum, d) => sum + minutes(d.reachedAt, d.leftAt), minutes(e.reachedAt, completed)),
    };
  }));
  const groups = new Map<string, typeof visits>();
  for (const v of visits) {
    if (!groups.has(v.key)) groups.set(v.key, []);
    groups.get(v.key)!.push(v);
  }
  return [...groups.values()].map(rows => {
    const first = rows[0]!;
    const distance = (method: 'estimated' | 'road' | 'manual') =>
      Number(rows.reduce((n, r) => n + (r.km?.[method] ?? 0), 0).toFixed(2));
    return { estimatedKm: distance('estimated'), routedKm: distance('road'), manualKm: distance('manual'),
      engineer: first.engineer, category: first.category, previous: first.previous,
      completed: rows.length, perActiveDay: Number((rows.length / new Set(rows.map(r => r.day)).size).toFixed(2)),
      travel: median(rows.map(r => r.travel)), response: median(rows.map(r => r.response)), onsite: median(rows.map(r => r.onsite)),
      firstFix: rows.length < 5 ? null : Math.round(100 * rows.filter(r => !r.reason).length / rows.length),
      visits: rows.map(({call, day, reason}) => ({call, day, reason})),
    };
  });
}
