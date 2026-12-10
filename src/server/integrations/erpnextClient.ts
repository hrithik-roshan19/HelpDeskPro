export type ErpNextDocType = 'Customer' | 'Contact' | 'Item' | 'Employee' | 'Holiday List';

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
};

export class ErpNextHttpError extends Error {
  readonly status: number;
  readonly retryable: boolean;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.retryable = status === 429 || status >= 500;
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
      if (page.data.length < this.pageSize) break;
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
