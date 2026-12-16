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
export type LystlocRawUser = Record<string, unknown> & {
  emp_id?: string | number;
  name?: unknown;
  attendance?: unknown;
  logins?: Array<Record<string, unknown> & { checkins?: Record<string, unknown>[] | null }> | null;
  checkins?: Record<string, unknown>[] | null;
};
export type LystlocDayResult = { points: LystlocPoint[]; employees: LystlocEmployeeSummary[]; rawUsers?: LystlocRawUser[] };
export type LystlocLiveRecord = {
  empId: string;
  name: string;
  latitude: number | null;
  longitude: number | null;
  lastSeenAt: Date | null;
  shortAddress: string;
  longAddress: string;
};
export type LystlocCustomerRecord = {
  customerId: string;
  customerCode: string;
  customerName: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
  addedOn: string;
  contactsCount: number;
  empId: string;
  empName: string;
};
export type LystlocCustomerContactRecord = {
  addedOn: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  website: string;
  cardImage: string;
};
export interface LystlocTransport {
  day(date: string): Promise<LystlocPoint[]>;
  dayUsersRaw?(date: string): Promise<LystlocRawUser[]>;
  liveTracking?(empId?: string): Promise<LystlocLiveRecord[]>;
  customers?(page?: number): Promise<{ customers: LystlocCustomerRecord[]; pages: number }>;
  customerContacts?(customerId: string, page?: number): Promise<{ contacts: LystlocCustomerContactRecord[]; pages: number }>;
}

export class LystlocProviderError extends Error {
  readonly providerMessage: string;
  constructor(message: string, providerMessage = message) {
    super(message);
    this.name = 'LystlocProviderError';
    this.providerMessage = providerMessage;
  }
}

export const DEFAULT_LYSTLOC_CHECKINS_URL = 'https://api.lystloc.com/v1.1/checkins/day';
export const DEFAULT_LYSTLOC_BASE_URL = 'https://api.lystloc.com';

export function isLystlocLiveAuthorized(): boolean {
  return (
    process.env.LYSTLOC_MODE === 'live-readonly'
    && process.env.LYSTLOC_LIVE_AUTHORIZED === 'true'
    && Boolean(process.env.LYSTLOC_API_KEY?.trim())
  );
}

/** Live GPS (v1.0/get/lt_record) stays disabled until Lystloc grants & verifies live GPS API access. */
export function isLystlocLiveGpsEnabled(): boolean {
  return (
    isLystlocLiveAuthorized()
    && process.env.LYSTLOC_LIVE_GPS_ENABLED === 'true'
  );
}

export function resolveLystlocLiveApiKey(): string {
  return (process.env.LYSTLOC_LIVE_API_KEY ?? process.env.LYSTLOC_API_KEY ?? '').trim();
}

export function resolveLystlocCustomerApiKey(): string {
  return (process.env.LYSTLOC_CUSTOMER_API_KEY ?? process.env.LYSTLOC_API_KEY ?? '').trim();
}

export function resolveLystlocCheckinsUrl(): string {
  const explicit = (process.env.LYSTLOC_API_URL ?? '').trim();
  return explicit || DEFAULT_LYSTLOC_CHECKINS_URL;
}

export function resolveLystlocBaseUrl(): string {
  const explicit = (process.env.LYSTLOC_API_URL ?? '').trim();
  if (!explicit) return DEFAULT_LYSTLOC_BASE_URL;
  return explicit.replace(/\/v\d+(?:\.\d+)?\/.*$/, '').replace(/\/+$/, '') || DEFAULT_LYSTLOC_BASE_URL;
}

/** Parse Lystloc local time formats: YYYY-MM-DD HH:mm[:ss], DD-MM-YYYY hh:mm AM/PM, or time-only HH:mm[:ss] [AM|PM]. */
export function parseLystlocLocalTime(v: unknown, fallbackDay: string): { day: string; time: string } | null {
  if (v === null || v === undefined) return null;
  const t = String(v).trim();
  if (!t) return null;
  const hms = (h: string, m: string, sec: string | undefined, ap: string | undefined) => {
    let hh = Number(h);
    if (ap) {
      const pm = /p/i.test(ap);
      if (hh === 12) hh = pm ? 12 : 0;
      else if (pm) hh += 12;
    }
    if (hh > 23 || Number(m) > 59 || Number(sec ?? 0) > 59) return null;
    return `${String(hh).padStart(2, '0')}:${m.padStart(2, '0')}:${(sec ?? '00').padStart(2, '0')}`;
  };
  const T = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([AaPp][Mm])?`;
  let m = t.match(new RegExp(String.raw`^(\d{4})-(\d{2})-(\d{2})(?:[ T]${T})?`));
  if (m) {
    const time = m[4] ? hms(m[4], m[5]!, m[6], m[7]) : null;
    return time ? { day: `${m[1]}-${m[2]}-${m[3]}`, time } : null;
  }
  m = t.match(new RegExp(String.raw`^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})[ T,]+${T}`));
  if (m) {
    const time = hms(m[4]!, m[5]!, m[6], m[7]);
    return time ? { day: `${m[3]}-${m[2]!.padStart(2, '0')}-${m[1]!.padStart(2, '0')}`, time } : null;
  }
  m = t.match(new RegExp(String.raw`^${T}$`));
  if (m) {
    const time = hms(m[1]!, m[2]!, m[3], m[4]);
    return time ? { day: fallbackDay, time } : null;
  }
  return null;
}

/** Parse UTC timestamps returned by v1.0/get/lt_record ("2026-12-16 04:30:00", ISO, or epoch sec/ms). */
export function parseLystlocUtcTime(v: unknown): Date | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number' || /^\d{10,13}$/.test(String(v).trim())) {
    const n = Number(v);
    const d = new Date(n < 1e12 ? n * 1000 : n);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const t = String(v).trim();
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(t) ? t.replace(' ', 'T') : `${t.replace(' ', 'T')}Z`;
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Deduplicated site visits of one employee: nested in logins[].checkins[] or top-level checkins[] (50d67d0). */
export function visitsOfEmployee(emp: LystlocRawUser): Record<string, unknown>[] {
  const nested = (emp.logins ?? []).flatMap((l) => (Array.isArray(l.checkins) ? l.checkins : []));
  const top = Array.isArray(emp.checkins) ? emp.checkins : [];
  const seen = new Set<string>();
  return [...nested, ...top].filter((c) => {
    const k = `${String(c.in_time ?? '')}|${String(c.out_time ?? '')}|${String(c.in_latitude ?? '')}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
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

    for (const site of visitsOfEmployee(user as LystlocRawUser)) {
      checkinCount += 1;
      for (const side of ['in', 'out'] as const) {
        const lt = parseLystlocLocalTime(site[side + '_time'], day);
        if (!lt || lt.day !== day) continue;
        const capture = new Date(`${lt.day}T${lt.time}+05:30`);
        if (!Number.isFinite(+capture) || new Date(+capture + 19800000).toISOString().slice(0, 10) !== day) continue;
        const coordinate = (v: unknown) =>
          typeof v === 'number' || (typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim())) ? Number(v) : NaN;
        const latitude = coordinate(site[side + '_latitude']);
        const longitude = coordinate(site[side + '_longitude']);
        if (!(Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) || (!latitude && !longitude)) continue;
        points.set(`${empId}/${lt.day} ${lt.time}`, {
          lystlocId: empId,
          latitude,
          longitude,
          recordedAt: capture.toISOString(),
        });
      }
    }

    employees.push({ empId, name, checkinCount });
  }

  return {
    points: [...points.values()].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt)),
    employees,
    rawUsers: result.data.response as LystlocRawUser[],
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

  async dayUsersRaw(date: string): Promise<LystlocRawUser[]> {
    return (await this.dayRaw(date)).rawUsers ?? [];
  }

  private async postEndpoint(path: string, params: Record<string, string>, opts: { noTimezone?: boolean } = {}): Promise<{ response: unknown; meta: unknown }> {
    if (!this.key.trim()) throw new LystlocProviderError('Invalid Lystloc configuration');
    const baseUrl = resolveLystlocBaseUrl();
    const targetUrl = `${baseUrl}/${path.replace(/^\/+/, '')}`;
    const payload = { api_key: this.key.trim(), ...(opts.noTimezone ? {} : { timezone: 'Asia/Kolkata' }), ...params };
    for (let attempt = 0; ; attempt++) {
      let response: Response | undefined;
      try {
        response = await this.request(targetUrl, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(10000),
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload),
        });
      } catch {
        // never propagate provider messages, request bodies or secrets
      }
      if (response?.ok) {
        const body = (await response.json().catch(() => null)) as { responseCode?: unknown; responseMessage?: unknown; response?: unknown; meta?: unknown } | null;
        if (!body || (body.responseCode !== 1 && body.responseCode !== '1')) {
          const msg = String(body?.responseMessage ?? 'Lystloc returned an error').slice(0, 180);
          if (/no data|not found|no checkins|no record/i.test(msg)) {
            return { response: [], meta: body?.meta ?? null };
          }
          throw new LystlocProviderError(msg, msg);
        }
        return { response: body.response ?? [], meta: body.meta ?? null };
      }
      const status = response?.status ?? 0;
      await response?.body?.cancel().catch(() => {});
      const delay = response?.headers.get('retry-after');
      const wait = delay ? (Number.isFinite(Number(delay)) ? Number(delay) * 1000 : Date.parse(delay) - Date.now()) : 0;
      if (attempt >= 2 || (status && status !== 429 && status < 500) || wait > 5000 || !Number.isFinite(wait)) {
        throw new LystlocProviderError('Lystloc request failed (' + (status || 'timeout or network') + ')');
      }
      await new Promise(resolve => setTimeout(resolve, Math.max(wait, 250 * 2 ** attempt)));
    }
  }

  /** v1.0/get/lt_record: try supported emp_id / timezone shapes cleanly (a210c72). */
  async liveTracking(empId?: string): Promise<LystlocLiveRecord[]> {
    const variants: Array<{ label: string; params: Record<string, string>; noTimezone?: boolean }> = empId
      ? [
          { label: `emp_id ${empId}`, params: { emp_id: empId } },
          { label: `emp_id ${empId}, no timezone`, params: { emp_id: empId }, noTimezone: true },
        ]
      : [
          { label: 'emp_id blank', params: { emp_id: '' } },
          { label: 'no emp_id', params: {} },
          { label: 'emp_id blank, no timezone', params: { emp_id: '' }, noTimezone: true },
          { label: 'no emp_id, no timezone', params: {}, noTimezone: true },
        ];
    let r: { response: unknown; meta: unknown } | null = null;
    const problems: string[] = [];
    for (const v of variants) {
      try {
        r = await this.postEndpoint('v1.0/get/lt_record', v.params, { noTimezone: v.noTimezone });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        problems.push(`${v.label}: ${msg}`);
        if (/api key/i.test(msg)) break;
      }
    }
    if (!r) {
      throw new LystlocProviderError(problems[0] ?? 'Invalid Input', problems.join('; '));
    }
    const list = Array.isArray(r.response)
      ? (r.response as Record<string, unknown>[])
      : r.response && typeof r.response === 'object'
        ? [r.response as Record<string, unknown>]
        : [];
    const coord = (v: unknown) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n !== 0 && Math.abs(n) <= 180 ? n : null;
    };
    return list
      .map(x => {
        const lat = coord(x.latitude);
        const lng = coord(x.longitude);
        const valid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
        return {
          empId: String(x.emp_id ?? '').trim(),
          name: String(x.name ?? '').trim(),
          latitude: valid ? lat : null,
          longitude: valid ? lng : null,
          lastSeenAt: parseLystlocUtcTime(x.last_seen_utc),
          shortAddress: String(x.short_address ?? '').slice(0, 300),
          longAddress: String(x.long_address ?? '').slice(0, 1000),
        };
      })
      .filter(x => x.empId);
  }

  /** v1.1/get/customer_details: always send emp_id, date, page (03e668e). */
  async customers(page = 1): Promise<{ customers: LystlocCustomerRecord[]; pages: number }> {
    const r = await this.postEndpoint('v1.1/get/customer_details', { emp_id: '', date: '', page: String(page) });
    const list = Array.isArray(r.response) ? (r.response as Record<string, unknown>[]) : [];
    const coord = (v: unknown) => {
      if (v === null || v === undefined || v === '') return null;
      const n = Number(v);
      return Number.isFinite(n) && n !== 0 && Math.abs(n) <= 180 ? n : null;
    };
    const out: LystlocCustomerRecord[] = [];
    for (const emp of list) {
      const details = Array.isArray(emp.customer_details) ? (emp.customer_details as Record<string, unknown>[]) : [];
      for (const c of details) {
        const id = String(c.customer_id ?? '').trim();
        if (!id) continue;
        const lat = coord(c.latitude);
        const lng = coord(c.longitude);
        const valid = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
        out.push({
          customerId: id.slice(0, 60),
          customerCode: String(c.customer_code ?? '').slice(0, 60),
          customerName: String(c.customer_name ?? '').trim().slice(0, 200) || `Customer ${id}`,
          address: String(c.customer_address ?? '').slice(0, 1000),
          latitude: valid ? lat : null,
          longitude: valid ? lng : null,
          addedOn: String(c.date ?? '').slice(0, 30),
          contactsCount: Number(c.no_of_contacts) || 0,
          empId: String(emp.emp_id ?? '').slice(0, 140),
          empName: String(emp.name ?? '').slice(0, 140),
        });
      }
    }
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    return { customers: out, pages: Math.min(Number(meta.total_pages) || 1, 100) };
  }

  /** v1.1/get/customer_contact_details (4753d79). */
  async customerContacts(customerId: string, page = 1): Promise<{ contacts: LystlocCustomerContactRecord[]; pages: number }> {
    const r = await this.postEndpoint('v1.1/get/customer_contact_details', { customer_id: customerId, page: String(page) });
    const list = Array.isArray(r.response) ? (r.response as Record<string, unknown>[]) : [];
    const contacts: LystlocCustomerContactRecord[] = list.map(c => ({
      addedOn: String(c.date ?? '').slice(0, 30),
      name: String(c.contact_name ?? '').slice(0, 200),
      phone: String(c.contact_phone ?? '').slice(0, 40),
      email: String(c.contact_email ?? '').slice(0, 200),
      address: String(c.contact_address ?? '').slice(0, 1000),
      website: String(c.contact_website ?? '').slice(0, 300),
      cardImage: /^https?:\/\//.test(String(c.business_card_img ?? '')) ? String(c.business_card_img).slice(0, 500) : '',
    }));
    const meta = (r.meta ?? {}) as Record<string, unknown>;
    return { contacts, pages: Math.min(Number(meta.total_pages) || 1, 20) };
  }
}
