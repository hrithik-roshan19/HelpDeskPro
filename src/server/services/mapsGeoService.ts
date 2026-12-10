import type { PrismaClient } from '../../generated/prisma/client.ts';

export type GeoPoint = { lat: number; lng: number };

export function metresBetween(a: GeoPoint, b: GeoPoint): number {
  const R = 6_371_000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function isInIndia(p: GeoPoint): boolean {
  return p.lat >= 6 && p.lat <= 38 && p.lng >= 68 && p.lng <= 98;
}

export const round6 = (n: number) => Math.round(n * 1e6) / 1e6;
const r5 = (n: number) => Math.round(n * 1e5) / 1e5;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function toGeoPoint(lat: unknown, lng: unknown): GeoPoint | null {
  const a = typeof lat === 'string' ? Number(lat.trim()) : lat;
  const b = typeof lng === 'string' ? Number(lng.trim()) : lng;
  if (typeof a !== 'number' || typeof b !== 'number' || !Number.isFinite(a) || !Number.isFinite(b)) return null;
  return { lat: a, lng: b };
}

export function parseLocationText(text: string): GeoPoint | null {
  let t = text.trim();
  try {
    t = decodeURIComponent(t);
  } catch {
    // Keep raw text if not valid URI encoding
  }
  const pick = (re: RegExp) => {
    const m = t.match(re);
    return m ? toGeoPoint(m[1], m[2]) : null;
  };
  const found =
    pick(/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/)
    ?? pick(/[?&](?:q|query|ll|destination|daddr|center)=(?:loc:)?(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/)
    ?? pick(/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/)
    ?? pick(/^(-?\d{1,2}\.\d+)\s*[, ]\s*(-?\d{1,3}\.\d+)$/);
  return found && isInIndia(found) ? { lat: round6(found.lat), lng: round6(found.lng) } : null;
}

export function directionsLink(to: GeoPoint, from?: GeoPoint): string {
  return `https://www.google.com/maps/dir/?api=1${from ? `&origin=${from.lat},${from.lng}` : ''}&destination=${to.lat},${to.lng}&travelmode=driving`;
}

export type RoadDistanceResult = {
  km: number;
  minutes: number;
  method: 'road' | 'estimated';
  note?: string;
};

export function estimateRoadDistance(from: GeoPoint, to: GeoPoint, roadFactor = 1.35): RoadDistanceResult {
  const km = r2((metresBetween(from, to) / 1000) * roadFactor);
  return { km, minutes: Math.max(1, Math.round((km / 30) * 60)), method: 'estimated' };
}

export type RoutingFetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const CACHE_DAYS = 180;

export async function getRoadDistance(
  prisma: PrismaClient,
  from: GeoPoint,
  to: GeoPoint,
  options?: { roadFactor?: number; routingUrl?: string; fetchFn?: RoutingFetchFn },
): Promise<RoadDistanceResult> {
  const roadFactor = options?.roadFactor ?? 1.35;
  const key = {
    fromLat: r5(from.lat),
    fromLng: r5(from.lng),
    toLat: r5(to.lat),
    toLng: r5(to.lng),
  };

  const hit = await prisma.routeCache.findUnique({
    where: {
      fromLat_fromLng_toLat_toLng: {
        fromLat: key.fromLat,
        fromLng: key.fromLng,
        toLat: key.toLat,
        toLng: key.toLng,
      },
    },
  });
  if (hit && Date.now() - hit.fetchedAt.getTime() < CACHE_DAYS * 86_400_000) {
    return { km: Number(hit.distanceKm), minutes: hit.minutes, method: 'road' };
  }

  const routingEnabled = (process.env.MAPS_ROUTING_ENABLED ?? 'false').trim().toLowerCase() === 'true';
  const routingUrl = (options?.routingUrl ?? process.env.MAPS_ROUTING_URL ?? '').trim().replace(/\/+$/, '');
  if (!routingEnabled && !options?.fetchFn) {
    return estimateRoadDistance(from, to, roadFactor);
  }
  if (!routingUrl && !options?.fetchFn) {
    return estimateRoadDistance(from, to, roadFactor);
  }

  try {
    const fetchFn = options?.fetchFn ?? ((u, init) => globalThis.fetch(u, init));
    const url = `${routingUrl || 'https://router.project-osrm.org'}/route/v1/driving/${from.lng},${from.lat};${to.lng},${to.lat}?overview=false&alternatives=false`;
    const res = await fetchFn(url, {
      signal: AbortSignal.timeout(5000),
      headers: { 'User-Agent': 'HelpDeskPro/1.0' },
    });
    if (!res.ok) throw new Error(`Routing HTTP ${res.status}`);
    const body = (await res.json()) as {
      code?: string;
      routes?: Array<{ distance: number; duration: number }>;
    };
    const route = body.routes?.[0];
    if (body.code !== 'Ok' || !route) throw new Error(`Routing returned ${body.code ?? 'empty'}`);
    const km = r2(route.distance / 1000);
    const minutes = Math.max(1, Math.round(route.duration / 60));

    await prisma.routeCache.upsert({
      where: {
        fromLat_fromLng_toLat_toLng: {
          fromLat: key.fromLat,
          fromLng: key.fromLng,
          toLat: key.toLat,
          toLng: key.toLng,
        },
      },
      create: { ...key, distanceKm: km, minutes, fetchedAt: new Date() },
      update: { distanceKm: km, minutes, fetchedAt: new Date() },
    });
    return { km, minutes, method: 'road' };
  } catch (err) {
    return {
      ...estimateRoadDistance(from, to, roadFactor),
      note: err instanceof Error ? err.message : 'Routing unavailable',
    };
  }
}
