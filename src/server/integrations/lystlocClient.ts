import { z } from 'zod';

// Upstream fa63038 is evidence for site visits only. Attendance is excluded.
const visit = z.record(z.string(), z.unknown());
const envelope = z.object({
  responseCode: z.union([z.literal(1), z.literal('1')]),
  responseMessage: z.unknown().optional(),
  response: z.array(z.object({
    emp_id: z.union([z.string().trim().min(1), z.number().int()]),
    name: z.unknown().optional(),
    logins: z.array(z.object({ checkins: z.array(visit).nullish() })).nullish(),
  })).max(10000),
});

export type LystlocPoint = { lystlocId: string; recordedAt: string; latitude: number; longitude: number };
export type LystlocEmployeeSummary = { empId: string; name: string; checkinCount: number };
export type LystlocDayResult = { points: LystlocPoint[]; employees: LystlocEmployeeSummary[] };
export interface LystlocTransport { day(date: string): Promise<LystlocPoint[]> }

export const DEFAULT_LYSTLOC_CHECKINS_URL = 'https://api.lystloc.com/v1.1/checkins/day';

export function isLystlocLiveAuthorized(): boolean {
  return (
    process.env.LYSTLOC_MODE === 'live-readonly'
    && process.env.LYSTLOC_LIVE_AUTHORIZED === 'true'
    && Boolean(process.env.LYSTLOC_API_KEY?.trim())
  );
}

export function resolveLystlocCheckinsUrl(): string {
  const explicit = (process.env.LYSTLOC_API_URL ?? '').trim();
  return explicit || DEFAULT_LYSTLOC_CHECKINS_URL;
}

export function parseSiteVisitsDetailed(payload: unknown, day: string): LystlocDayResult {
  const result = envelope.safeParse(payload);
  if (!result.success) throw new Error('Invalid Lystloc response');
  const points = new Map<string, LystlocPoint>();
  const employees: LystlocEmployeeSummary[] = [];

  for (const user of result.data.response) {
    const empId = String(user.emp_id).trim();
    const name = typeof user.name === 'string' ? user.name.trim() : empId;
    let checkinCount = 0;

    for (const login of user.logins ?? []) {
      for (const site of login.checkins ?? []) {
        checkinCount += 1;
        for (const side of ['in', 'out'] as const) {
          const time = String(site[side + '_time'] ?? '');
          if (!/^\d{4}-\d\d-\d\d ([01]\d|2[0-3]):[0-5]\d:[0-5]\d$/.test(time) || time.slice(0, 10) !== day) continue;
          const capture = new Date(time.replace(' ', 'T') + '+05:30');
          if (!Number.isFinite(+capture) || new Date(+capture + 19800000).toISOString().slice(0, 10) !== day) continue;
          const coordinate = (v: unknown) =>
            typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) ? Number(v) : NaN;
          const latitude = coordinate(site[side + '_latitude']);
          const longitude = coordinate(site[side + '_longitude']);
          if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) || (!latitude && !longitude)) continue;
          points.set(`${empId}/${time}`, {
            lystlocId: empId,
            latitude,
            longitude,
            recordedAt: capture.toISOString(),
          });
        }
      }
    }

    employees.push({ empId, name, checkinCount });
  }

  return {
    points: [...points.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
    employees,
  };
}

export function parseSiteVisits(payload: unknown, day: string): LystlocPoint[] {
  return parseSiteVisitsDetailed(payload, day).points;
}

export class SimulatedLystlocTransport implements LystlocTransport {
  private payload: unknown;
  constructor(payload: unknown = { responseCode: 1, response: [] }) { this.payload = payload; }
  async day(date: string) { return parseSiteVisits(this.payload, date); }
}

export class LiveLystlocHttpTransport implements LystlocTransport {
  private request: typeof fetch;
  private key: string;
  private url: string;

  constructor(request: typeof fetch = globalThis.fetch, key = process.env.LYSTLOC_API_KEY ?? '', url = resolveLystlocCheckinsUrl()) {
    this.request = request;
    this.key = key;
    this.url = url;
  }

  async dayRaw(date: string): Promise<LystlocDayResult> {
    if (!this.key.trim() || !/^\d{4}-\d\d-\d\d$/.test(date)) throw new Error('Invalid Lystloc configuration');
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await this.request(this.url, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ api_key: this.key.trim(), timezone: 'Asia/Kolkata', date }),
        });
      } catch {
        // never propagate provider messages, request bodies or secrets
      }
      if (response?.ok) {
        const payload = await response.json().catch(() => null);
        return parseSiteVisitsDetailed(payload, date);
      }
      const status = response?.status ?? 0;
      await response?.body?.cancel().catch(() => {});
      const delay = response?.headers.get('retry-after');
      const wait = delay ? (Number.isFinite(Number(delay)) ? Number(delay) * 1000 : Date.parse(delay) - Date.now()) : 0;
      if (attempt >= 2 || (status && status !== 429 && status < 500) || wait > 5000 || !Number.isFinite(wait)) {
        throw new Error('Lystloc request failed (' + (status || 'timeout or network') + ')');
      }
      await new Promise(resolve => setTimeout(resolve, Math.max(wait, 250 * 2 ** attempt)));
    }
  }

  async day(date: string): Promise<LystlocPoint[]> {
    return (await this.dayRaw(date)).points;
  }
}
