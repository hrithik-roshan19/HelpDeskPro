export type ErpNextDocType = 'Customer' | 'Contact' | 'Address' | 'Item' | 'Employee' | 'Holiday List';

export type ErpNextAddressRecord = {
  name: string; // erpnext_address_id
  address_title?: string;
  address_type?: string;
  address_line1?: string;
  address_line2?: string;
  city?: string;
  state?: string;
  pincode?: string;
  country?: string;
  is_primary_address?: 0 | 1;
  is_shipping_address?: 0 | 1;
  disabled?: 0 | 1;
  customer_id: string;
  modified: string;
};

export type ErpNextCustomerRecord = {
  name: string; // erpnext_id
  customer_name: string;
  customer_group?: string;
  tax_id?: string;
  disabled: 0 | 1;
  is_frozen?: 0 | 1;
  primary_address?: string;
  modified: string;
};

export type ErpNextContactRecord = {
  name: string; // erpnext_id
  full_name: string;
  first_name?: string;
  last_name?: string;
  mobile_no: string;
  whatsapp_no?: string;
  email_id?: string;
  designation?: string;
  is_primary_contact?: 0 | 1;
  customer_id: string;
  modified: string;
};

export type ErpNextItemRecord = {
  item_code: string;
  item_name: string;
  item_group?: string;
  brand?: string;
  disabled: 0 | 1;
  modified: string;
};

export type ErpNextEmployeeRecord = {
  name: string; // erpnext_employee_id
  employee_name: string;
  cell_number?: string;
  company_email?: string;
  designation?: string;
  status: 'Active' | 'Inactive' | 'Left';
  modified: string;
};

export type ErpNextHolidayRecord = {
  holiday_list: string;
  holiday_date: string; // YYYY-MM-DD
  description: string;
};

export type ErpNextPageRequest = {
  docType: ErpNextDocType;
  limitStart: number;
  limitPageLength: number;
  modifiedSince?: string;
};

export type ErpNextPageResponse<T> = {
  data: T[];
  hasMore?: boolean;
};

export class ErpNextHttpError extends Error {
  readonly status: number;
  readonly retryable: boolean;
  readonly category: 'auth' | 'permission' | 'not_found' | 'rate_limit' | 'server' | 'network' | 'config' | 'parse';

  constructor(
    status: number,
    message: string,
    category?: 'auth' | 'permission' | 'not_found' | 'rate_limit' | 'server' | 'network' | 'config' | 'parse',
  ) {
    super(message);
    this.status = status;
    this.retryable = status === 429 || status >= 500 || status === 0;
    this.category =
      category
      ?? (status === 401
        ? 'auth'
        : status === 403
          ? 'permission'
          : status === 404
            ? 'not_found'
            : status === 429
              ? 'rate_limit'
              : status >= 500
                ? 'server'
                : status === 0
                  ? 'network'
                  : 'config');
  }
}

export function cleanErpNextAddress(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value).trim();
  if (!text) return '';
  return text
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .split('\n')
    .map(l => l.trim())
    .filter(Boolean)
    .join('\n');
}

export interface ErpNextTransport {
  readonly mode: 'simulated' | 'live-readonly';
  fetchPage<T>(req: ErpNextPageRequest): Promise<ErpNextPageResponse<T>>;
}

export const DEFAULT_SIMULATED_ERPNEXT_DATA: {
  customers: ErpNextCustomerRecord[];
  contacts: ErpNextContactRecord[];
  items: ErpNextItemRecord[];
  employees: ErpNextEmployeeRecord[];
  holidays: ErpNextHolidayRecord[];
  addresses?: ErpNextAddressRecord[];
} = {
  customers: [
    {
      name: 'ERP-CUST-001',
      customer_name: 'Himalaya Security & Infra Pvt Ltd',
      customer_group: 'Enterprise',
      tax_id: '05AABCH1234F1Z5',
      disabled: 0,
      is_frozen: 0,
      primary_address: '14 Rajpur Road, Dehradun, Uttarakhand 248001',
      modified: '2026-12-01T10:00:00Z',
    },
    {
      name: 'ERP-CUST-002',
      customer_name: 'Ganga Valley Resorts',
      customer_group: 'Hospitality',
      tax_id: '05AABCG5678K1Z2',
      disabled: 0,
      is_frozen: 0,
      primary_address: 'Tapovan, Rishikesh, Uttarakhand 249192',
      modified: '2026-12-02T11:30:00Z',
    },
    {
      name: 'ERP-CUST-003',
      customer_name: 'Metro Logistics Park NCR',
      customer_group: 'Industrial',
      tax_id: '07AABCM9012L1Z9',
      disabled: 0,
      is_frozen: 1,
      primary_address: 'Plot 42, Sector 18, Gurugram, Haryana 122015',
      modified: '2026-12-03T09:15:00Z',
    },
  ],
  contacts: [
    {
      name: 'ERP-CONT-001',
      full_name: 'Rajesh Sharma',
      first_name: 'Rajesh',
      last_name: 'Sharma',
      mobile_no: '9876543210',
      email_id: 'rajesh.sharma@himalayasecurity.example',
      designation: 'Facility Manager',
      is_primary_contact: 1,
      customer_id: 'ERP-CUST-001',
      modified: '2026-12-01T10:05:00Z',
    },
    {
      name: 'ERP-CONT-002',
      full_name: 'Anita Verma',
      first_name: 'Anita',
      last_name: 'Verma',
      mobile_no: '9811223344',
      whatsapp_no: '9811223355',
      email_id: 'anita.verma@gangavalley.example',
      designation: 'Operations Head',
      is_primary_contact: 1,
      customer_id: 'ERP-CUST-002',
      modified: '2026-12-02T11:35:00Z',
    },
    {
      name: 'ERP-CONT-003',
      full_name: 'Vikram Singh',
      first_name: 'Vikram',
      last_name: 'Singh',
      mobile_no: '9910099100',
      email_id: 'vikram@metrologistics.example',
      designation: 'Site Supervisor',
      is_primary_contact: 1,
      customer_id: 'ERP-CUST-003',
      modified: '2026-12-03T09:20:00Z',
    },
  ],
  items: [
    {
      item_code: 'ITEM-CAM-4MP-DOME',
      item_name: '4MP IP Dome Camera',
      item_group: 'CCTV',
      brand: 'Hikvision',
      disabled: 0,
      modified: '2026-12-01T08:00:00Z',
    },
    {
      item_code: 'ITEM-NVR-16CH',
      item_name: '16-Channel 4K NVR',
      item_group: 'CCTV',
      brand: 'Hikvision',
      disabled: 0,
      modified: '2026-12-01T08:05:00Z',
    },
    {
      item_code: 'ITEM-FA-PANEL-4Z',
      item_name: 'Addressable Fire Alarm Panel',
      item_group: 'Fire Alarm',
      brand: 'Honeywell',
      disabled: 0,
      modified: '2026-12-01T08:10:00Z',
    },
  ],
  employees: [
    {
      name: 'EMP-001',
      employee_name: 'Amit Rawat',
      cell_number: '9897011223',
      company_email: 'amit.rawat@dreamzcraft.example',
      designation: 'Senior Field Engineer',
      status: 'Active',
      modified: '2026-12-01T09:00:00Z',
    },
    {
      name: 'EMP-002',
      employee_name: 'Suresh Negi',
      cell_number: '9897044556',
      company_email: 'suresh.negi@dreamzcraft.example',
      designation: 'Field Engineer',
      status: 'Active',
      modified: '2026-12-01T09:05:00Z',
    },
  ],
  addresses: [
    {
      name: 'ERP-CUST-1-Billing',
      address_title: 'Doon Precision HQ',
      address_type: 'Billing',
      address_line1: '14 Rajpur Road',
      address_line2: 'Clock Tower',
      city: 'Dehradun',
      state: 'Uttarakhand',
      pincode: '248001',
      country: 'India',
      is_primary_address: 1,
      is_shipping_address: 0,
      disabled: 0,
      customer_id: 'ERP-CUST-1',
      modified: '2026-12-01T10:00:00Z',
    },
    {
      name: 'ERP-CUST-1-Shipping',
      address_title: 'Doon Precision Plant 2',
      address_type: 'Shipping',
      address_line1: 'Plot 7, Selaqui Industrial Area',
      address_line2: 'Phase II',
      city: 'Dehradun',
      state: 'Uttarakhand',
      pincode: '248197',
      country: 'India',
      is_primary_address: 0,
      is_shipping_address: 1,
      disabled: 0,
      customer_id: 'ERP-CUST-1',
      modified: '2026-12-01T10:05:00Z',
    },
    {
      name: 'ERP-CUST-2-Billing',
      address_title: 'Rishikesh Campus',
      address_type: 'Billing',
      address_line1: 'Tapovan Road',
      city: 'Rishikesh',
      state: 'Uttarakhand',
      pincode: '249192',
      country: 'India',
      is_primary_address: 1,
      is_shipping_address: 1,
      disabled: 0,
      customer_id: 'ERP-CUST-2',
      modified: '2026-12-02T11:30:00Z',
    },
  ],
  holidays: [
    { holiday_list: 'Dreamzcraft-2026', holiday_date: '2026-01-26', description: 'Republic Day' },
    { holiday_list: 'Dreamzcraft-2026', holiday_date: '2026-08-15', description: 'Independence Day' },
    { holiday_list: 'Dreamzcraft-2026', holiday_date: '2026-10-02', description: 'Gandhi Jayanti' },
    { holiday_list: 'Dreamzcraft-2026', holiday_date: '2026-12-25', description: 'Christmas Day' },
  ],
};

export class SimulatedErpNextTransport implements ErpNextTransport {
  readonly mode = 'simulated' as const;
  calls: ErpNextPageRequest[] = [];
  private dataset: typeof DEFAULT_SIMULATED_ERPNEXT_DATA;
  private failOnDocType?: ErpNextDocType;
  private failOnOffset?: number;
  private failOnceDocType?: ErpNextDocType;

  constructor(options?: {
    dataset?: typeof DEFAULT_SIMULATED_ERPNEXT_DATA;
    failOnDocType?: ErpNextDocType;
    failOnOffset?: number;
    failOnceDocType?: ErpNextDocType;
  }) {
    this.dataset = options?.dataset ?? structuredClone(DEFAULT_SIMULATED_ERPNEXT_DATA);
    this.failOnDocType = options?.failOnDocType;
    this.failOnOffset = options?.failOnOffset;
    this.failOnceDocType = options?.failOnceDocType;
  }

  async fetchPage<T>(req: ErpNextPageRequest): Promise<ErpNextPageResponse<T>> {
    this.calls.push(req);
    if (this.failOnceDocType === req.docType) {
      this.failOnceDocType = undefined;
      throw new Error(`Simulated transient ERPNext error for ${req.docType}`);
    }
    if (
      this.failOnDocType === req.docType
      && (this.failOnOffset === undefined || req.limitStart >= this.failOnOffset)
    ) {
      throw new Error(`Simulated ERPNext pagination failure for ${req.docType} at offset ${req.limitStart}`);
    }

    let source: unknown[] = [];
    switch (req.docType) {
      case 'Customer':
        source = this.dataset.customers;
        break;
      case 'Contact':
        source = this.dataset.contacts;
        break;
      case 'Address':
        source = this.dataset.addresses ?? [];
        break;
      case 'Item':
        source = this.dataset.items;
        break;
      case 'Employee':
        source = this.dataset.employees;
        break;
      case 'Holiday List':
        source = this.dataset.holidays;
        break;
    }

    if (req.modifiedSince && req.docType !== 'Holiday List') {
      source = source.filter(r => {
        const mod = (r as { modified?: string }).modified;
        return !mod || mod >= req.modifiedSince!;
      });
    }

    const slice = source.slice(req.limitStart, req.limitStart + req.limitPageLength);
    return { data: slice as T[] };
  }
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

const DOCTYPE_FIELDS: Record<Exclude<ErpNextDocType, 'Holiday List'>, string[]> = {
  Customer: ['name', 'customer_name', 'customer_group', 'tax_id', 'primary_address', 'disabled', 'is_frozen', 'modified'],
  Contact: [
    'name',
    'full_name',
    'first_name',
    'last_name',
    'mobile_no',
    'phone',
    'email_id',
    'designation',
    'is_primary_contact',
    'modified',
  ],
  Address: [
    'name',
    'address_title',
    'address_type',
    'address_line1',
    'address_line2',
    'city',
    'state',
    'pincode',
    'country',
    'is_primary_address',
    'is_shipping_address',
    'disabled',
    'modified',
    '`tabDynamic Link`.link_name',
  ],
  Item: ['item_code', 'item_name', 'item_group', 'brand', 'disabled', 'modified'],
  Employee: ['name', 'employee_name', 'cell_number', 'company_email', 'designation', 'status', 'modified'],
};

function formatErpNextModifiedSince(iso: string, timeZone = 'Asia/Kolkata'): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(d)
      .map(p => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second}`;
}

export class LiveErpNextHttpTransport implements ErpNextTransport {
  readonly mode = 'live-readonly' as const;
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly timeoutMs: number;
  private readonly timeZone: string;
  private readonly fetchFn: FetchLike;

  constructor(options?: {
    baseUrl?: string;
    apiKey?: string;
    apiSecret?: string;
    timeoutMs?: number;
    timeZone?: string;
    fetchFn?: FetchLike;
  }) {
    this.baseUrl = (options?.baseUrl ?? process.env.ERPNEXT_URL ?? process.env.ERPNEXT_BASE_URL ?? '').trim().replace(/\/+$/, '');
    this.apiKey = (options?.apiKey ?? process.env.ERPNEXT_API_KEY ?? '').trim();
    this.apiSecret = (options?.apiSecret ?? process.env.ERPNEXT_API_SECRET ?? '').trim();
    this.timeoutMs = Math.max(1000, options?.timeoutMs ?? Number(process.env.ERPNEXT_TIMEOUT_MS ?? 15000));
    this.timeZone = (options?.timeZone ?? process.env.ERPNEXT_TIMEZONE ?? 'Asia/Kolkata').trim();
    this.fetchFn = options?.fetchFn ?? ((u, init) => globalThis.fetch(u, init));
  }

  isConfigured(): boolean {
    return Boolean(this.baseUrl && this.apiKey && this.apiSecret);
  }

  private async requestJson(pathWithQuery: string, docType: string): Promise<unknown> {
    if (!this.isConfigured()) {
      throw new ErpNextHttpError(400, 'ERPNext live-readonly mode requires ERPNEXT_URL, ERPNEXT_API_KEY, and ERPNEXT_API_SECRET.', 'config');
    }
    const url = `${this.baseUrl}${pathWithQuery}`;
    let res: Response;
    try {
      res = await this.fetchFn(url, {
        method: 'GET',
        headers: {
          Authorization: `token ${this.apiKey}:${this.apiSecret}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error';
      throw new ErpNextHttpError(0, `ERPNext unreachable (${docType}): ${msg}`, 'network');
    }

    if (res.status === 401) {
      throw new ErpNextHttpError(401, `ERPNext authentication failed (HTTP 401) for ${docType}: check API key/secret.`, 'auth');
    }
    if (res.status === 403) {
      throw new ErpNextHttpError(403, `ERPNext permission denied (HTTP 403) for ${docType}: API user lacks read access.`, 'permission');
    }
    if (res.status === 404) {
      throw new ErpNextHttpError(404, `ERPNext resource not found (HTTP 404) for ${docType}.`, 'not_found');
    }
    if (res.status === 429) {
      throw new ErpNextHttpError(429, `ERPNext rate limited (HTTP 429) for ${docType}.`, 'rate_limit');
    }
    if (res.status >= 500) {
      throw new ErpNextHttpError(res.status, `ERPNext server error (HTTP ${res.status}) for ${docType}.`, 'server');
    }
    if (!res.ok) {
      throw new ErpNextHttpError(res.status, `ERPNext returned HTTP ${res.status} for ${docType}.`, 'config');
    }

    try {
      return await res.json();
    } catch {
      throw new ErpNextHttpError(502, `ERPNext returned invalid JSON for ${docType}.`, 'parse');
    }
  }

  async fetchPage<T>(req: ErpNextPageRequest): Promise<ErpNextPageResponse<T>> {
    if (req.docType === 'Holiday List') {
      const params = new URLSearchParams({
        fields: JSON.stringify(['name', 'holiday_list_name', 'from_date', 'to_date']),
        filters: JSON.stringify([]),
        order_by: 'name asc',
        limit_start: String(req.limitStart),
        limit_page_length: String(req.limitPageLength),
      });
      const listBody = (await this.requestJson(`/api/resource/Holiday%20List?${params}`, 'Holiday List')) as {
        data?: Array<{ name?: string }>;
      };
      const lists = Array.isArray(listBody?.data) ? listBody.data : [];
      const out: ErpNextHolidayRecord[] = [];
      for (const hl of lists) {
        if (!hl.name) continue;
        const docBody = (await this.requestJson(
          `/api/resource/Holiday%20List/${encodeURIComponent(hl.name)}`,
          'Holiday List',
        )) as { data?: { holidays?: Array<{ holiday_date?: string; description?: string }> } };
        const rows = Array.isArray(docBody?.data?.holidays) ? docBody.data.holidays : [];
        for (const h of rows) {
          if (!h.holiday_date) continue;
          out.push({
            holiday_list: hl.name,
            holiday_date: String(h.holiday_date).slice(0, 10),
            description: String(h.description ?? '').trim() || 'Holiday',
          });
        }
      }
      return { data: out as unknown as T[], hasMore: lists.length >= req.limitPageLength };
    }

    const fields = DOCTYPE_FIELDS[req.docType];
    const filters: unknown[] = [];
    if (req.docType === 'Contact' || req.docType === 'Address') {
      filters.push(['Dynamic Link', 'link_doctype', '=', 'Customer']);
    }
    if (req.modifiedSince) {
      filters.push([req.docType, 'modified', '>=', formatErpNextModifiedSince(req.modifiedSince, this.timeZone)]);
    }
    const params = new URLSearchParams({
      fields: JSON.stringify(fields),
      filters: JSON.stringify(filters),
      order_by: 'modified asc',
      limit_start: String(req.limitStart),
      limit_page_length: String(req.limitPageLength),
    });
    const body = (await this.requestJson(
      `/api/resource/${encodeURIComponent(req.docType)}?${params}`,
      req.docType,
    )) as { data?: Array<Record<string, unknown>> };

    const rows = Array.isArray(body?.data) ? body.data : [];
    if (req.docType === 'Address') {
      const normalized: Array<Record<string, unknown>> = [];
      for (const r of rows) {
        let customerId = String(r.link_name ?? r['`tabDynamic Link`.link_name'] ?? r.customer_id ?? '').trim();
        if (!customerId && r.name) {
          try {
            const docBody = (await this.requestJson(
              `/api/resource/Address/${encodeURIComponent(String(r.name))}`,
              'Address',
            )) as { data?: { links?: Array<{ link_doctype?: string; link_name?: string }> } };
            const custLink = (docBody?.data?.links ?? []).find(l => l.link_doctype === 'Customer' && l.link_name);
            if (custLink?.link_name) customerId = String(custLink.link_name).trim();
          } catch {
            // Skip unresolvable link without aborting batch
          }
        }
        normalized.push({
          ...r,
          customer_id: customerId,
        });
      }
      return { data: normalized as unknown as T[], hasMore: rows.length >= req.limitPageLength };
    }

    if (req.docType === 'Contact') {
      const normalized: Array<Record<string, unknown>> = [];
      const batchSize = 20;
      for (let i = 0; i < rows.length; i += batchSize) {
        const batch = rows.slice(i, i + batchSize);
        const enriched = await Promise.all(
          batch.map(async r => {
            let customerId = String(r.link_name ?? r['`tabDynamic Link`.link_name'] ?? r.customer_id ?? '').trim();
            let mobileNo = String(r.mobile_no ?? r.phone ?? '').trim();
            if (!customerId && r.name) {
              try {
                const docBody = (await this.requestJson(
                  `/api/resource/Contact/${encodeURIComponent(String(r.name))}`,
                  'Contact',
                )) as {
                  data?: {
                    links?: Array<{ link_doctype?: string; link_name?: string }>;
                    phone_nos?: Array<{ phone?: string }>;
                  };
                };
                const custLink = (docBody?.data?.links ?? []).find(l => l.link_doctype === 'Customer' && l.link_name);
                if (custLink?.link_name) customerId = String(custLink.link_name).trim();
                if (!mobileNo && docBody?.data?.phone_nos?.[0]?.phone) {
                  mobileNo = String(docBody.data.phone_nos[0].phone).trim();
                }
              } catch {
                // Leave customerId empty so sync skips unlinked contact without aborting batch
              }
            }
            return {
              ...r,
              customer_id: customerId,
              mobile_no: mobileNo,
              full_name:
                String(r.full_name ?? '').trim()
                || [r.first_name, r.last_name].filter(Boolean).map(String).join(' ').trim()
                || String(r.name ?? ''),
            };
          }),
        );
        normalized.push(...enriched);
      }
      return { data: normalized as unknown as T[] };
    }
    return { data: rows as unknown as T[] };
  }
}

export function isErpNextLiveAuthorized(envSource: Record<string, string | undefined> = process.env): boolean {
  if ((envSource.NODE_ENV ?? '').trim().toLowerCase() === 'test' && envSource.ERPNEXT_ALLOW_LIVE_IN_TEST !== 'true') {
    return false;
  }
  const mode = (envSource.ERPNEXT_MODE ?? 'simulated').trim().toLowerCase();
  const authFlag = (envSource.ERPNEXT_LIVE_AUTHORIZED ?? '').trim().toLowerCase();
  return mode === 'live-readonly' && (authFlag === 'true' || authFlag === '1');
}

export function createErpNextClientFromEnv(modeOverride?: string): ErpNextClient {
  const mode = (modeOverride ?? process.env.ERPNEXT_MODE ?? 'simulated').trim().toLowerCase();
  if (mode === 'live-readonly' && isErpNextLiveAuthorized()) {
    return new ErpNextClient({ transport: new LiveErpNextHttpTransport() });
  }
  return new ErpNextClient({ transport: new SimulatedErpNextTransport() });
}

export class ErpNextClient {
  readonly transport: ErpNextTransport;
  readonly pageSize: number;
  readonly maxRetries: number;
  readonly retryBaseMs: number;
  private readonly sleepFn: (ms: number) => Promise<void>;

  constructor(options?: {
    transport?: ErpNextTransport;
    pageSize?: number;
    maxRetries?: number;
    retryBaseMs?: number;
    sleepFn?: (ms: number) => Promise<void>;
  }) {
    this.transport = options?.transport ?? new SimulatedErpNextTransport();
    this.pageSize = options?.pageSize ?? Math.max(1, Number(process.env.ERPNEXT_PAGE_SIZE ?? 200));
    this.maxRetries = options?.maxRetries ?? 3;
    this.retryBaseMs = options?.retryBaseMs ?? 20;
    this.sleepFn = options?.sleepFn ?? (ms => new Promise(resolve => setTimeout(resolve, ms)));
  }

  async verifyConnection(): Promise<{ ok: boolean; mode: ErpNextTransport['mode']; sampleCount: number }> {
    const page = await this.fetchPageWithRetry<ErpNextCustomerRecord>({
      docType: 'Customer',
      limitStart: 0,
      limitPageLength: 1,
    });
    return { ok: true, mode: this.transport.mode, sampleCount: page.data.length };
  }

  async fetchAll<T>(docType: ErpNextDocType, modifiedSince?: string): Promise<{ records: T[]; pagesFetched: number }> {
    const records: T[] = [];
    let limitStart = 0;
    let pagesFetched = 0;

    while (true) {
      const page = await this.fetchPageWithRetry<T>({
        docType,
        limitStart,
        limitPageLength: this.pageSize,
        modifiedSince,
      });
      pagesFetched += 1;
      if (!page.data.length) break;
      records.push(...page.data);
      if (page.hasMore === false) break;
      if (page.hasMore === undefined && page.data.length < this.pageSize) break;
      limitStart += this.pageSize;
      if (pagesFetched > 500) {
        throw new Error(`ERPNext pagination safety guard triggered for ${docType}`);
      }
    }

    return { records, pagesFetched };
  }

  private async fetchPageWithRetry<T>(req: ErpNextPageRequest): Promise<ErpNextPageResponse<T>> {
    let lastErr: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (attempt > 0 && this.retryBaseMs > 0) {
        await this.sleepFn(this.retryBaseMs * 2 ** (attempt - 1));
      }
      try {
        return await this.transport.fetchPage<T>(req);
      } catch (err) {
        lastErr = err;
        if (err instanceof ErpNextHttpError && !err.retryable) {
          throw err;
        }
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error('ERPNext fetch failed');
  }
}
