import type { PrismaClient } from '../../generated/prisma/client.ts';
import { istDateString } from '../utils/calendar.ts';
import { metresBetween } from './mapsGeoService.ts';
import { ConflictError, ForbiddenError } from '../errors.ts';
import { recordAuditEvent } from '../authorize.ts';

import { isLystlocLiveAuthorized } from '../integrations/lystlocClient.ts';

// Keep simulated check-ins and live Lystloc check-ins separated from operational App GPS & arrival claims.
export async function visitReview(prisma: PrismaClient, branchId: bigint, sourceOverride?: 'Lystloc' | 'Simulated') {
  const source: 'Lystloc' | 'Simulated' = sourceOverride
    ?? (isLystlocLiveAuthorized() ? 'Lystloc' : process.env.LYSTLOC_MODE === 'simulated' ? 'Simulated' : (() => {
      throw new ForbiddenError('Lystloc visit review is disabled');
    })());
  const points = await prisma.engineerLocation.findMany({
    where: { branchId, source }, orderBy: { recordedAt: 'desc' }, take: 100,
  });
  if (!points.length) return [];
  const dates = [...new Set(points.map(p => istDateString(p.recordedAt)))].map(d => new Date(d));
  const [engineers, calls] = await Promise.all([
    prisma.engineer.findMany({ where: { branchId, isDeleted: false, id: { in: points.map(p => p.engineerId) } },
      select: { id: true, displayName: true } }),
    prisma.serviceCall.findMany({ where: { branchId, isDeleted: false, status: { not: 'Cancelled' }, scheduledDate: { in: dates } },
      select: { id: true, siteId: true, callNo: true, scheduledDate: true, slotStart: true, slotEnd: true,
        engineers: { select: { engineerId: true } } } }),
  ]);
  const sites = await prisma.site.findMany({
    where: { branchId, isDeleted: false, id: { in: calls.map(c => c.siteId) } },
    select: { id: true, latitude: true, longitude: true, geofenceM: true },
  });
  const names = new Map(engineers.map(e => [e.id, e.displayName]));
  const bySite = new Map(sites.map(s => [s.id, s]));
  return points.filter(p => names.has(p.engineerId)).map(p => {
    const date = istDateString(p.recordedAt);
    const candidates = calls.filter(c => c.scheduledDate?.toISOString().slice(0,10) === date
      && c.engineers.some(e => e.engineerId === p.engineerId)).map(c => {
      const site = bySite.get(c.siteId);
      const distance = site?.latitude != null && site.longitude != null ? metresBetween(
        { lat: Number(p.latitude), lng: Number(p.longitude) },
        { lat: Number(site.latitude), lng: Number(site.longitude) }) : null;
      const time = (slot: string) => Date.parse(date + 'T' + slot + ':00+05:30');
      const window = 3 * 3600000;
      const inWindow = (!c.slotStart || +p.recordedAt >= time(c.slotStart) - window)
        && (!c.slotEnd || +p.recordedAt <= time(c.slotEnd) + window);
      return { id: c.id, call: c.callNo, inWindow, metres: distance === null ? null : Math.round(distance),
        inside: distance === null ? null : distance <= (site?.geofenceM ?? 200) };
    });
    const probable = candidates.filter(c => c.inWindow && c.inside);
    const chosen = p.callId ? candidates.find(c => c.id === p.callId)
      : probable.length === 1 ? probable[0] : candidates.length === 1 && candidates[0]!.inWindow ? candidates[0] : undefined;
    const status = !chosen ? (candidates.length ? 'Needs review' : 'Unmatched')
      : chosen.inside == null ? 'Unverified' : chosen.inside ? 'Verified' : 'Flagged';
    return { id: p.id, engineer: names.get(p.engineerId), at: p.recordedAt, status, candidates,
      reviewed: Boolean(p.callId), call: chosen?.call, metres: chosen?.metres };
  });
}

export async function reviewVisit(
  prisma: PrismaClient,
  branchId: bigint,
  pointId: bigint,
  callId: bigint,
  actorRef: string,
  sourceOverride?: 'Lystloc' | 'Simulated',
) {
  const source: 'Lystloc' | 'Simulated' = sourceOverride ?? (isLystlocLiveAuthorized() ? 'Lystloc' : 'Simulated');
  await prisma.$transaction(async tx => {
    const db = tx as unknown as PrismaClient;
    const event = (await visitReview(db, branchId, source)).find(p => p.id === pointId);
    if (!event?.candidates.some(c => c.id === callId)) throw new ConflictError('No matching assignment for this day');
    const result = await tx.engineerLocation.updateMany({
      where: { id: pointId, branchId, source, callId: null }, data: { callId },
    });
    if (!result.count) throw new ConflictError('Visit already reviewed');
    await recordAuditEvent(db, {
      branchId,
      actorRef,
      action: source === 'Lystloc' ? 'lystloc.live.review' : 'lystloc.simulation.review',
      subjectRef: 'point:' + pointId + '/call:' + callId,
      outcome: 'succeeded',
    });
  });
}
