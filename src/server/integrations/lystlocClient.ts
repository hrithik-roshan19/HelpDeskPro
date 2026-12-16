import { z } from 'zod';

// Upstream fa63038 is evidence for site visits only. Attendance is excluded.
const visit = z.record(z.string(), z.unknown());
const envelope = z.object({
  responseCode: z.union([z.literal(1), z.literal('1')]),
  response: z.array(z.object({
    emp_id: z.union([z.string().trim().min(1), z.number().int()]),
    logins: z.array(z.object({ checkins: z.array(visit).nullish() })).nullish(),
  })).max(10000),
});
type Point = { lystlocId: string; recordedAt: string; latitude: number; longitude: number };
export interface LystlocTransport { day(date: string): Promise<Point[]> }

export function parseSiteVisits(payload: unknown, day: string) {
  const result = envelope.safeParse(payload);
  if (!result.success) throw new Error('Invalid Lystloc response');
  const points = new Map<string, Point>();
  for (const user of result.data.response) {
    for (const login of user.logins ?? []) for (const site of login.checkins ?? []) {
      for (const side of ['in', 'out']) {
        const time = String(site[side + '_time']);
        if (!/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time) || time.slice(0, 10) !== day) continue;
        const capture = new Date(time.replace(' ', 'T') + '+05:30');
        if (!Number.isFinite(+capture) || new Date(+capture + 19800000).toISOString().slice(0,10) !== day) continue;
        const coordinate = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) ? Number(v) : NaN;
        const latitude = coordinate(site[side + '_latitude']);
        const longitude = coordinate(site[side + '_longitude']);
        if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) || (!latitude && !longitude)) continue;
        const lystlocId = String(user.emp_id);
        points.set(lystlocId + '/' + time, { lystlocId, latitude, longitude, recordedAt: capture.toISOString() });
      }
    }
  }
  return [...points.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
}

export class SimulatedLystlocTransport implements LystlocTransport {
  private payload: unknown;
  constructor(payload: unknown = { responseCode: 1, response: [] }) { this.payload = payload; }
  async day(date: string) { return parseSiteVisits(this.payload, date); }
}

// Deliberately no production factory or default network transport until tenant verification.
export class LiveLystlocHttpTransport implements LystlocTransport {
  private request: typeof fetch;
  private key: string;
  constructor(request: typeof fetch, key: string) {
    this.request = request;
    this.key = key;
  }
  async day(date: string) {
    if (!this.key.trim() || !/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('Invalid Lystloc configuration');
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await this.request('https://api.lystloc.com/v1.1/checkins/day', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ api_key: this.key, timezone: 'Asia/Kolkata', date }),
        });
      } catch { /* never propagate provider messages, request bodies or secrets */ }
      if (response?.ok) {
        const payload = await response.json().catch(() => null);
        return parseSiteVisits(payload, date);
      }
      const status = response?.status ?? 0;
      await response?.body?.cancel().catch(() => {});
      const delay = response?.headers.get('retry-after');
      const wait = delay ? (Number.isFinite(Number(delay)) ? Number(delay) * 1000 : Date.parse(delay) - Date.now()) : 0;
      if (attempt >= 2 || (status && status !== 429 && status < 500) || wait > 5000 || !Number.isFinite(wait))
        throw new Error('Lystloc request failed (' + (status || 'timeout or network') + ')');
      await new Promise(resolve => setTimeout(resolve, Math.max(wait, 250 * 2 ** attempt)));
    }
  }
}
