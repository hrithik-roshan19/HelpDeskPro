export type BranchSummary = {
  branchId: string;
  tenantId?: string;
  branchCode: string;
  branchName?: string;
  role?: string;
  roleCode?: string;
  permissions: string[];
};

export type AuthUser = {
  userId: string;
  login: string;
  fullName?: string | null;
  mustChangePassword?: boolean;
  employeeCode?: string | null;
  designation?: string | null;
  department?: string | null;
  lastLoginAt?: string | null;
  grants: BranchSummary[];
};

export type FsmCompany = {
  id: string;
  name: string;
  service_address_id?: string | null;
  billing_address_id?: string | null;
  address_text?: string;
};

export type FsmContact = {
  id: string;
  name: string;
  phone?: string;
  email?: string;
  company_id?: string;
};

export type FsmService = {
  id: string;
  name: string;
  price?: number;
};

export type FsmTerritory = {
  id: string;
  name: string;
};

export type FsmDataResponse = {
  configured?: boolean;
  companies: FsmCompany[];
  contacts: FsmContact[];
  services: FsmService[];
  territories: FsmTerritory[];
  fetched_at?: string | null;
  warning?: string | null;
  error?: string | null;
};

export type AmcContract = {
  id: string;
  company_id?: string;
  company_name: string;
  contract_ref?: string;
  start_date: string;
  end_date: string;
  covered_products?: string;
  notes?: string;
  visits_included?: number;
  status?: 'active' | 'expired' | 'upcoming' | 'expiring_soon';
  days_left?: number;
  used_calls?: number;
};

export type TicketAttachment = {
  id: number;
  original_name: string;
  mime_type?: string;
  size_bytes?: number | null;
  kind?: string;
  url: string;
};

export type VisitRow = {
  id: number;
  local_id: string;
  visit_no: number;
  visit_date: string;
  engineer: string;
  outcome: string;
  blocker_id: number | null;
  notes: string;
  next_visit_on: string | null;
  logged_at: string | null;
};

export type BlockerRow = {
  id: number;
  local_id: string;
  ticket_no?: string;
  company_name?: string;
  summary?: string;
  reason_code: string;
  reason_label: string;
  responsible?: string;
  severity?: string;
  details: string;
  status: string;
  reported_at?: string | null;
  resolved_at?: string | null;
  resolution_note?: string | null;
  days_open?: number;
  overdue?: boolean;
};

export type TicketEntry = {
  local_id: string;
  saved_at: string;
  local_status: string;
  visit_count?: number;
  next_visit?: string | null;
  fsm_status?: string | null;
  is_closed?: number;
  imported?: boolean;
  fsm_technician?: string;
  charge_lines?: string;
  company_id?: string;
  contact_id?: string;
  amc_id?: string;
  batch_id?: string;
  ticket: {
    ticket_id: string | null;
    company: string | null;
    full_name: string | null;
    first_name?: string | null;
    phone?: string | null;
    email?: string | null;
    service?: string | null;
    territory?: string | null;
    address?: string | null;
    summary: string | null;
    description?: string | null;
    priority: string | null;
    category?: string | null;
    assigned_agent: string | null;
    diagnostics?: string | null;
  };
  zoho?: {
    attempted?: boolean;
    synced?: boolean;
    status?: string | null;
    record_id?: string | null;
    record_uid?: string | null;
    error?: string | null;
  };
};

export type TicketDetailResponse = {
  success: boolean;
  ticket: TicketEntry & {
    attachments: TicketAttachment[];
    visits: VisitRow[];
    blockers: BlockerRow[];
    feedback: {
      id: number;
      submitted_at: string | null;
      overall: number | null;
      engineer: number | null;
      resolved: string | null;
      comments: string | null;
      source: string | null;
    } | null;
    fsm_url?: string;
  };
};

export type ChargeLine = {
  id?: string;
  service_id: string;
  service_name?: string;
  quantity: number;
  unit?: string;
  list_price: number;
  discount?: number;
  amount?: number;
};

export type ChargesResponse = {
  success: boolean;
  has_wo: boolean;
  work_order_id: string;
  work_order_name: string;
  status: string;
  billing_status: string;
  lines: ChargeLine[];
  totals: {
    sub_total: number;
    tax_amount: number;
    grand_total: number;
  };
  tax: { id: string; name: string; pct: number };
};

export type CallPlanRow = {
  id: number;
  ticket_id: string;
  plan_date: string;
  original_date: string | null;
  carry_count: number;
  company_id: string;
  company_name: string;
  contact_id: string;
  contact_name: string;
  phone: string;
  email: string;
  address_id: string;
  address_text: string;
  summary: string;
  priority: string;
  engineers: string[];
  time_from: string;
  time_to: string;
  notes: string;
  created_at: string;
};

export type PendingCallRow = {
  local_id: string;
  ticket_no: string;
  company_name: string;
  summary: string;
  priority: string;
  local_status: string;
  agent: string;
  next_visit: string | null;
  job_status?: string;
};

export type AgentRow = {
  name: string;
  role: string;
  phone: string;
  email: string;
  notes: string;
  fsm_id?: string | null;
  fsm_role?: string | null;
  source?: string | null;
};

export type FeedbackResponse = {
  success: boolean;
  stats: {
    responses: number;
    sent: number;
    response_rate: number;
    avg_overall: number | null;
    avg_engineer: number | null;
    csat: number | null;
    resolved: Record<string, number>;
    distribution: Record<number, number>;
    by_engineer: Array<{ name: string; avg: number; count: number }>;
  };
  received: Array<{
    id: number;
    local_id: string;
    submitted_at: string | null;
    overall: number | null;
    engineer: number | null;
    resolved: string | null;
    comments: string | null;
    engineer_name: string | null;
    source: string | null;
    recorded_by: string | null;
    ticket_no: string | null;
    company_name: string | null;
    summary: string | null;
    agent: string | null;
  }>;
  pending: Array<{
    local_id: string;
    sent_at: string | null;
    expires_at: string;
    ticket_no: string | null;
    company_name: string | null;
    contact_name: string | null;
    phone: string | null;
    summary: string | null;
  }>;
};

export type FsmFeedbackResponse = {
  success: boolean;
  stats: { responses: number; avg: number | null; unmatched: number };
  comparison: Array<{
    local_id: string;
    ticket_no: string | null;
    company_name: string | null;
    summary: string | null;
    agent: string | null;
    our_rating: number | null;
    our_comments: string | null;
    our_source: string | null;
    fsm_rating: number | null;
    fsm_comments: string | null;
    signed_by: string | null;
    appointment_name: string | null;
    gap: number | null;
    mismatch: boolean;
    only_fsm: boolean;
    only_ours: boolean;
  }>;
};

export type TodayResponse = {
  date: string;
  is_today: boolean;
  fsm_jobs: Array<{
    record_id: string;
    name: string;
    company: string;
    summary: string;
    status: string;
    priority: string;
    created: string;
    technician: string;
    local: boolean;
  }>;
  fsm_sync: {
    available: boolean;
    stale: boolean;
    fetched_at: string | null;
    last_attempt_at: string | null;
    last_error: string | null;
    warning: string | null;
  };
  new_today: number;
  counts: {
    breaching: number;
    due_today: number;
    revisits: number;
    blockers: number;
    sync_failed: number;
    fsm_jobs: number;
  };
};
