export type ZohoHttpResponse = {
  httpCode: number;
  body: Record<string, unknown> | null;
  raw: string | null;
  error: string | null;
};

export type ZohoHttpRequest = {
  url: string;
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  headers: Record<string, string>;
  body?: string;
  timeoutMs: number;
};

export interface ZohoTransport {
  request(req: ZohoHttpRequest): Promise<ZohoHttpResponse>;
}

export class FetchZohoTransport implements ZohoTransport {
  async request(req: ZohoHttpRequest): Promise<ZohoHttpResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), req.timeoutMs);
    try {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal: controller.signal,
        redirect: 'manual',
      });
      const raw = await res.text();
      let body: Record<string, unknown> | null = null;
      if (raw) {
        try {
          body = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          body = null;
        }
      }
      return { httpCode: res.status, body, raw, error: null };
    } catch (err) {
      return {
        httpCode: 0,
        body: null,
        raw: null,
        error: err instanceof Error ? err.message : 'Network error',
      };
    } finally {
      clearTimeout(timer);
    }
  }
}

export type ZohoFsmConfig = {
  region: string;
  accountsUrl: string;
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  workOrderType: string;
  taxId: string;
  taxName: string;
  taxPercentage: number;
  recordUrlTemplate: string;
  autoPrice: boolean;
  statusCompleted: string;
  statusCancelled: string;
  dispatchStatus: string;
  defaultServiceId: string;
  defaultTerritoryId: string;
  dayStart: string;
  dayEnd: string;
  allowOverlap: boolean;
  bookUnassigned: boolean;
  timeoutMs: number;
};

export function loadZohoConfigFromEnv(env: Record<string, string | undefined> = process.env): ZohoFsmConfig {
  const region = (env.ZOHO_REGION || 'com').toLowerCase();
  const accountsByRegion: Record<string, string> = {
    in: 'https://accounts.zoho.in',
    com: 'https://accounts.zoho.com',
    us: 'https://accounts.zoho.com',
    eu: 'https://accounts.zoho.eu',
    au: 'https://accounts.zoho.com.au',
  };
  const fsmByRegion: Record<string, string> = {
    in: 'https://fsm.zoho.in',
    com: 'https://fsm.zoho.com',
    us: 'https://fsm.zoho.com',
    eu: 'https://fsm.zoho.eu',
    au: 'https://fsm.zoho.com.au',
  };
  return {
    region,
    accountsUrl: (env.ZOHO_ACCOUNTS_URL || accountsByRegion[region] || 'https://accounts.zoho.com').replace(/\/$/, ''),
    baseUrl: (env.ZOHO_FSM_BASE_URL || fsmByRegion[region] || 'https://fsm.zoho.com').replace(/\/$/, ''),
    clientId: (env.ZOHO_CLIENT_ID || '').trim(),
    clientSecret: (env.ZOHO_CLIENT_SECRET || '').trim(),
    refreshToken: (env.ZOHO_REFRESH_TOKEN || '').trim(),
    workOrderType: (env.ZOHO_FSM_WORK_ORDER_TYPE || 'Service').trim(),
    taxId: (env.ZOHO_FSM_TAX_ID || '').trim(),
    taxName: (env.ZOHO_FSM_TAX_NAME || 'GST18').trim(),
    taxPercentage: Number(env.ZOHO_FSM_TAX_PERCENTAGE || '18') || 18,
    recordUrlTemplate: (env.ZOHO_FSM_RECORD_URL || '').trim(),
    autoPrice: ['1', 'true', 'yes'].includes((env.ZOHO_FSM_AUTO_PRICE || '0').toLowerCase()),
    statusCompleted: (env.ZOHO_FSM_STATUS_COMPLETED || 'Completed').trim(),
    statusCancelled: (env.ZOHO_FSM_STATUS_CANCELLED || 'Cancelled').trim(),
    dispatchStatus: (env.ZOHO_FSM_DISPATCH_STATUS || 'Dispatched').trim(),
    defaultServiceId: (env.ZOHO_FSM_SERVICE_ID || '').trim(),
    defaultTerritoryId: (env.ZOHO_FSM_TERRITORY_ID || '').trim(),
    dayStart: (env.ZOHO_FSM_DAY_START || '09:00').trim(),
    dayEnd: (env.ZOHO_FSM_DAY_END || '18:00').trim(),
    allowOverlap: !['0', 'false', 'no'].includes((env.ZOHO_FSM_ALLOW_OVERLAP || '1').toLowerCase()),
    bookUnassigned: !['0', 'false', 'no'].includes((env.ZOHO_FSM_BOOK_UNASSIGNED || '1').toLowerCase()),
    timeoutMs: Math.max(5000, Number(env.ZOHO_HTTP_TIMEOUT_SECONDS || '25') * 1000),
  };
}

export function missingZohoConfigKeys(cfg: ZohoFsmConfig): string[] {
  const missing: string[] = [];
  if (!cfg.clientId) missing.push('ZOHO_CLIENT_ID');
  if (!cfg.clientSecret) missing.push('ZOHO_CLIENT_SECRET');
  if (!cfg.refreshToken) missing.push('ZOHO_REFRESH_TOKEN');
  return missing;
}

type TokenCache = {
  accessToken: string;
  expiresAtMs: number;
};

export class ZohoTokenManager {
  private readonly cfg: ZohoFsmConfig;
  private readonly transport: ZohoTransport;
  private cached: TokenCache | null = null;
  private inflightRefresh: Promise<string> | null = null;

  constructor(cfg: ZohoFsmConfig, transport: ZohoTransport = new FetchZohoTransport()) {
    this.cfg = cfg;
    this.transport = transport;
  }

  async getAccessToken(forceRefresh = false): Promise<string> {
    if (!forceRefresh && this.cached && this.cached.expiresAtMs - Date.now() > 300_000) {
      return this.cached.accessToken;
    }
    if (!this.inflightRefresh) {
      this.inflightRefresh = this.refreshAccessToken().finally(() => {
        this.inflightRefresh = null;
      });
    }
    return this.inflightRefresh;
  }

  private async refreshAccessToken(): Promise<string> {
    const missing = missingZohoConfigKeys(this.cfg);
    if (missing.length) {
      throw new Error(`Zoho not configured. Missing: ${missing.join(', ')}`);
    }

    const params = new URLSearchParams({
      refresh_token: this.cfg.refreshToken,
      client_id: this.cfg.clientId,
      client_secret: this.cfg.clientSecret,
      grant_type: 'refresh_token',
    });

    let lastError = 'OAuth refresh failed';
    for (let attempt = 1; attempt <= 3; attempt++) {
      const res = await this.transport.request({
        url: `${this.cfg.accountsUrl}/oauth/v2/token`,
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body: params.toString(),
        timeoutMs: this.cfg.timeoutMs,
      });

      const token = typeof res.body?.access_token === 'string' ? res.body.access_token : '';
      if (res.httpCode >= 200 && res.httpCode < 300 && token) {
        const expiresInSec = Number(res.body?.expires_in ?? 3600) || 3600;
        this.cached = {
          accessToken: token,
          expiresAtMs: Date.now() + expiresInSec * 1000,
        };
        return token;
      }

      const errCode = typeof res.body?.error === 'string' ? res.body.error : `HTTP_${res.httpCode}`;
      lastError = `Zoho OAuth error (${errCode})`;
      const retryable = res.httpCode === 0 || res.httpCode === 429 || res.httpCode >= 500;
      if (!retryable || attempt === 3) break;
      await new Promise(r => setTimeout(r, 150 * attempt));
    }

    throw new Error(lastError);
  }

  async withAuthorizedRequest(fn: (token: string) => Promise<ZohoHttpResponse>): Promise<ZohoHttpResponse> {
    const token = await this.getAccessToken(false);
    const first = await fn(token);
    if (first.httpCode !== 401) {
      return first;
    }
    const fresh = await this.getAccessToken(true);
    return fn(fresh);
  }
}

export function fsmRecords(res: ZohoHttpResponse, moduleName: string): Record<string, unknown>[] {
  if (res.httpCode === 204) return [];
  const body = res.body;
  if (!body || typeof body !== 'object') {
    throw new Error(`${moduleName}: FSM returned an invalid response body.`);
  }
  if (body.error || (typeof body.status === 'string' && body.status.toLowerCase() === 'error')) {
    throw new Error(`${moduleName}: FSM returned an API error.`);
  }
  const data = body.data;
  if (!data || typeof data !== 'object') {
    throw new Error(`${moduleName}: FSM response did not contain a data list.`);
  }
  if (!Array.isArray(data) && moduleName in (data as Record<string, unknown>)) {
    const list = (data as Record<string, unknown>)[moduleName];
    if (!Array.isArray(list)) {
      throw new Error(`${moduleName}: FSM returned an invalid record list.`);
    }
    return list as Record<string, unknown>[];
  }
  if (Array.isArray(data)) {
    return data as Record<string, unknown>[];
  }
  throw new Error(`${moduleName}: FSM response did not contain the expected record list.`);
}

export function fsmPageHasMoreRecords(res: ZohoHttpResponse, records: Record<string, unknown>[]): boolean {
  const info = res.body?.info as Record<string, unknown> | undefined;
  const more = info?.more_records;
  if (more === true || more === 'true') return true;
  if (more === false || more === 'false') return false;
  return records.length >= 100;
}

export function fsmStatusIsClosed(status: string): boolean {
  const s = status.trim().toLowerCase();
  return ['completed', 'closed', 'cancelled', 'canceled', 'terminated'].some(needle => s.includes(needle));
}

export function fsmStatusToLocal(status: string): string | null {
  const s = status.trim().toLowerCase();
  if (!s) return null;
  if (s.includes('progress') || s.includes('dispatch') || s.includes('assign')) return 'in_progress';
  if (s.includes('hold') || s.includes('pending') || s.includes('schedul')) return 'pending';
  if (s.includes('complet') || s.includes('closed') || s.includes('cancel')) return 'completed';
  if (s.includes('new')) return 'open';
  return null;
}

export function fsmNormalizePriority(priority: string): string {
  switch (priority.trim().toLowerCase()) {
    case 'low':
      return 'Low';
    case 'high':
    case 'critical':
      return 'High';
    default:
      return 'Medium';
  }
}

export class ZohoFsmClient {
  readonly cfg: ZohoFsmConfig;
  private readonly transport: ZohoTransport;
  private readonly tokens: ZohoTokenManager;

  constructor(cfg: ZohoFsmConfig = loadZohoConfigFromEnv(), transport: ZohoTransport = new FetchZohoTransport()) {
    this.cfg = cfg;
    this.transport = transport;
    this.tokens = new ZohoTokenManager(cfg, transport);
  }

  isConfigured(): boolean {
    return missingZohoConfigKeys(this.cfg).length === 0;
  }

  async requestJson(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    modulePath: string,
    payload?: unknown,
  ): Promise<ZohoHttpResponse> {
    return this.tokens.withAuthorizedRequest(token =>
      this.transport.request({
        url: `${this.cfg.baseUrl}/fsm/v1/${modulePath}`,
        method,
        headers: {
          Authorization: `Zoho-oauthtoken ${token}`,
          Accept: 'application/json',
          ...(payload !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: payload !== undefined ? JSON.stringify(payload) : undefined,
        timeoutMs: this.cfg.timeoutMs,
      }),
    );
  }

  async getModule(module: string, query?: Record<string, string | number>): Promise<ZohoHttpResponse> {
    const qs = query
      ? '?' + new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])).toString()
      : '';
    return this.requestJson('GET', `${module}${qs}`);
  }

  async fetchAllPages(module: string, maxPages = 20): Promise<Record<string, unknown>[]> {
    const all: Record<string, unknown>[] = [];
    for (let page = 1; page <= maxPages; page++) {
      const res = await this.getModule(module, { per_page: 100, page });
      if (res.httpCode === 204) break;
      if (res.httpCode < 200 || res.httpCode >= 300) {
        throw new Error(`${module}: HTTP ${res.httpCode}.`);
      }
      const records = fsmRecords(res, module);
      if (!records.length) {
        if (fsmPageHasMoreRecords(res, records)) {
          throw new Error(`${module}: FSM reported more records after an empty page.`);
        }
        break;
      }
      all.push(...records);
      if (!fsmPageHasMoreRecords(res, records)) break;
      if (page === maxPages) {
        throw new Error(`${module}: FSM pagination limit reached before all records were fetched.`);
      }
    }
    return all;
  }

  async createWorkOrder(ticket: {
    ticket_no?: string | null;
    company_id?: string | null;
    contact_id?: string | null;
    service_id?: string | null;
    service_address_id?: string | null;
    billing_address_id?: string | null;
    territory_id?: string | null;
    summary?: string | null;
    description?: string | null;
    priority?: string | null;
    category?: string | null;
    subcategory?: string | null;
    sla?: string | null;
    agent?: string | null;
    device?: string | null;
    affected?: string | null;
    phone?: string | null;
    email?: string | null;
    alt_contact_name?: string | null;
    alt_contact_phone?: string | null;
    warranty?: string | null;
    charge_lines?: string | null;
  }) {
    const missing = missingZohoConfigKeys(this.cfg);
    if (missing.length) {
      return {
        attempted: false,
        synced: false,
        status: 'skipped',
        record_id: null as string | null,
        record_uid: null as string | null,
        http_code: null as number | null,
        message: null as string | null,
        error: `Zoho not configured. Missing: ${missing.join(', ')}`,
      };
    }

    const requiredPairs: Array<[string, string | null | undefined]> = [
      ['Company', ticket.company_id],
      ['Contact', ticket.contact_id],
      ['Service', ticket.service_id],
      ['Service address', ticket.service_address_id],
    ];
    for (const [label, val] of requiredPairs) {
      if (!val || !val.trim()) {
        return {
          attempted: false,
          synced: false,
          status: 'skipped',
          record_id: null,
          record_uid: null,
          http_code: null,
          message: null,
          error: `${label} was not selected on the form.`,
        };
      }
    }

    if (!this.cfg.taxId) {
      return {
        attempted: false,
        synced: false,
        status: 'skipped',
        record_id: null,
        record_uid: null,
        http_code: null,
        message: null,
        error: 'ZOHO_FSM_TAX_ID is not set. This org is GST-registered and requires tax on work order line items.',
      };
    }

    const taxObj = {
      Tax_Id: this.cfg.taxId,
      Tax_Name: this.cfg.taxName,
      Tax_Percentage: this.cfg.taxPercentage,
    };

    const lineItems: Array<Record<string, unknown>> = [];
    if (ticket.charge_lines) {
      try {
        const parsed = JSON.parse(ticket.charge_lines) as Array<Record<string, unknown>>;
        if (Array.isArray(parsed)) {
          let seq = 1;
          for (const l of parsed) {
            const sid = String(l.service_id ?? '').trim();
            if (!sid) continue;
            const q = Math.max(0, Number(l.quantity ?? 1) || 1);
            const p = Math.max(0, Number(l.list_price ?? 0) || 0);
            const disc = Math.max(0, Number(l.discount ?? 0) || 0);
            lineItems.push({
              Service: sid,
              Quantity: q,
              Sequence: seq++,
              Unit: String(l.unit || 'Each'),
              List_Price: p,
              Amount: Math.round((q * p - disc) * 100) / 100,
              Discount: disc,
              Discount_Type: 'Currency',
              Tax: taxObj,
            });
          }
        }
      } catch {
        // Ignore malformed charge lines and fall back to default line item
      }
    }
    if (!lineItems.length) {
      lineItems.push({
        Service: String(ticket.service_id),
        Quantity: 1,
        Sequence: 1,
        Unit: 'Each',
        List_Price: 0,
        Amount: 0,
        Discount: 0,
        Discount_Type: 'Currency',
        Tax: taxObj,
      });
    }

    const descLines: string[] = [];
    const pairs: Array<[string, string | null | undefined]> = [
      ['Local ticket', ticket.ticket_no],
      ['Category', ticket.category],
      ['Sub-category', ticket.subcategory],
      ['SLA', ticket.sla],
      ['Assigned agent', ticket.agent],
      ['Device', ticket.device],
      ['Users affected', ticket.affected],
      ['Caller phone', ticket.phone],
      ['Caller email', ticket.email],
      ['Other contact', `${ticket.alt_contact_name ?? ''} ${ticket.alt_contact_phone ?? ''}`.trim()],
      ['Warranty', ticket.warranty],
    ];
    for (const [label, value] of pairs) {
      if (value && value.trim()) descLines.push(`${label}: ${value.trim()}`);
    }
    if (ticket.description?.trim()) {
      descLines.push('', 'Details:', ticket.description.trim());
    }

    const workOrder: Record<string, unknown> = {
      Currency: 'INR',
      Exchange_Rate: 1,
      Discount: 0,
      Adjustment: 0,
      Summary: (ticket.summary || 'Service call').trim(),
      Type: this.cfg.workOrderType,
      Priority: fsmNormalizePriority(ticket.priority || 'Medium'),
      Company: String(ticket.company_id),
      Contact: String(ticket.contact_id),
      Description: descLines.join('\n'),
      Service_Address: { id: String(ticket.service_address_id) },
      Billing_Address: { id: String(ticket.billing_address_id || ticket.service_address_id) },
      Service_Line_Items: lineItems,
    };
    if (ticket.territory_id?.trim()) workOrder.Territory = ticket.territory_id.trim();
    if (ticket.email?.trim()) workOrder.Email = ticket.email.trim();
    if (ticket.phone?.trim()) workOrder.Phone = ticket.phone.trim();

    try {
      const res = await this.requestJson('POST', 'Work_Orders', { data: [workOrder] });
      if (res.error) {
        return {
          attempted: true,
          synced: false,
          status: 'failed',
          record_id: null,
          record_uid: null,
          http_code: res.httpCode,
          message: null,
          error: `Network error: ${res.error}`,
        };
      }
      const data = res.body?.data as Record<string, unknown> | Array<Record<string, unknown>> | undefined;
      const list = Array.isArray(data)
        ? data
        : (data?.Work_Orders as Array<Record<string, unknown>> | undefined) ?? [];
      const record = list[0] ?? (data && !Array.isArray(data) && 'id' in data ? data : undefined);
      const recordId = record?.id ?? (record?.details as Record<string, unknown> | undefined)?.id;
      if (recordId && res.httpCode >= 200 && res.httpCode < 300) {
        return {
          attempted: true,
          synced: true,
          status: 'success',
          record_id: String(recordId),
          record_uid: typeof record?.UID === 'string' ? record.UID : typeof record?.Name === 'string' ? record.Name : null,
          http_code: res.httpCode,
          message: 'Work order created in Zoho FSM',
          error: null,
        };
      }
      const why =
        (typeof res.body?.message === 'string' && res.body.message) ||
        (typeof record?.message === 'string' && record.message) ||
        `HTTP ${res.httpCode}`;
      return {
        attempted: true,
        synced: false,
        status: 'failed',
        record_id: null,
        record_uid: null,
        http_code: res.httpCode,
        message: null,
        error: why,
      };
    } catch (err) {
      return {
        attempted: true,
        synced: false,
        status: 'failed',
        record_id: null,
        record_uid: null,
        http_code: null,
        message: null,
        error: err instanceof Error ? err.message : 'Zoho FSM request failed',
      };
    }
  }

  async updateWorkOrderStatus(recordId: string, status: string): Promise<{ ok: boolean; status?: string; error?: string }> {
    if (!this.isConfigured()) return { ok: false, error: 'Zoho is not configured.' };
    if (!recordId.trim()) return { ok: false, error: 'This ticket has no FSM work order.' };
    try {
      const res = await this.requestJson('PUT', `Work_Orders/${encodeURIComponent(recordId)}`, {
        data: [{ Status: status }],
      });
      if (res.error) return { ok: false, error: `Network error: ${res.error}` };
      if (res.httpCode >= 200 && res.httpCode < 300) return { ok: true, status };
      const msg = typeof res.body?.message === 'string' ? res.body.message : `HTTP ${res.httpCode}`;
      return { ok: false, error: msg };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Status update failed' };
    }
  }
}
