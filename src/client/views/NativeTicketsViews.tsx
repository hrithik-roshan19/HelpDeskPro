import { AssignEngineerView } from '../components/AssignEngineerView.tsx';
import { Badge, ErrorState, Field, FormLabel, formatInr, Skeleton } from '../components/ui/Primitives.tsx';
import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiDownloadBlob, apiFetch, ApiError } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { detectDiagnosticIssue } from '../lib/diagnostics.ts';

type DashboardResponse = {
  totalTickets: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  slaAtRisk: number;
  slaBreached: number;
  recentActivities: Array<{
    id: string;
    activityType: string;
    note: string | null;
    actorRef: string | null;
    atUtc: string;
    ticket: { id: string; ticketNumber: string | null; localId: string; subject: string | null };
  }>;
};

const STATUS_DOT: Record<string, string> = {
  New: 'bg-sky-500',
  Acknowledged: 'bg-indigo-500',
  'In Progress': 'bg-[var(--accent)]',
  'Visit Required': 'bg-amber-500',
  'On Hold: Customer': 'bg-orange-500',
  'On Hold: Material': 'bg-orange-400',
  Resolved: 'bg-emerald-500',
  Closed: 'bg-slate-500',
  Cancelled: 'bg-rose-500',
};

export function NativeDashboardView(props: { onOpenTicket: (id: string) => void }) {
  const { branchId, reqCtx } = useAuth();
  const dashQuery = useQuery({
    queryKey: [branchId, 'native-dashboard'],
    queryFn: () => apiFetch<DashboardResponse>(reqCtx, '/api/native/dashboard'),
  });
  const homeQuery = useQuery({
    queryKey: [branchId, 'dashboard-home'],
    queryFn: () =>
      apiFetch<{
        tickets: { open: number; breached: number };
        calls: { total: number; scheduled: number; rescheduleRequired: number; completed: number };
        amc: { active: number; expiringSoon30d: number };
        engineers: { active: number; liveNow: number };
      }>(reqCtx, '/api/dashboard/home'),
  });

  if (dashQuery.isLoading) {
    return (
      <div className="hd-card p-4">
        <Skeleton lines={6} />
      </div>
    );
  }

  if (dashQuery.isError) {
    return (
      <ErrorState
        message={(dashQuery.error as Error)?.message ?? 'Unable to load dashboard metrics'}
        onRetry={() => dashQuery.refetch()}
      />
    );
  }

  const d = dashQuery.data;
  const statuses = ['New', 'Acknowledged', 'In Progress', 'Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Closed', 'Cancelled'];

  return (
    <div className="space-y-4 min-w-0">
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        <div className="hd-card p-4 flex flex-col justify-between min-h-[92px]">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Total Native Tickets</div>
          <div className="mt-1.5 text-2xl font-semibold mono">{d?.totalTickets ?? 0}</div>
        </div>
        <div className="hd-card p-4 flex flex-col justify-between min-h-[92px]">
          <div className="text-xs font-medium text-[var(--text-secondary)]">SLA At Risk (75%+)</div>
          <div className="mt-1.5 text-2xl font-semibold mono text-[var(--text-warning)]">{d?.slaAtRisk ?? 0}</div>
        </div>
        <div className="hd-card p-4 flex flex-col justify-between min-h-[92px]">
          <div className="text-xs font-medium text-[var(--text-secondary)]">SLA Breached</div>
          <div className="mt-1.5 text-2xl font-semibold mono text-[var(--text-danger)]">{d?.slaBreached ?? 0}</div>
        </div>
        <div className="hd-card p-4 flex flex-col justify-between min-h-[92px]">
          <div className="text-xs font-medium text-[var(--text-secondary)]">Priority Mix</div>
          <div className="mt-1.5 flex flex-wrap gap-x-2.5 gap-y-1 text-xs mono">
            <span>P1: <strong>{d?.byPriority?.P1 ?? 0}</strong></span>
            <span>P2: <strong>{d?.byPriority?.P2 ?? 0}</strong></span>
            <span>P3: <strong>{d?.byPriority?.P3 ?? 0}</strong></span>
            <span>P4: <strong>{d?.byPriority?.P4 ?? 0}</strong></span>
          </div>
        </div>
      </div>

      <div className="hd-card p-4">
        <h2 className="text-sm font-semibold mb-3">Operations Summary (Calls, AMC &amp; Workforce)</h2>
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
            <div className="text-[var(--text-secondary)]">Service Calls</div>
            <div className="mt-1 text-lg font-semibold mono">{homeQuery.data?.calls.total ?? 0}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">
              Scheduled: {homeQuery.data?.calls.scheduled ?? 0} | Reschedule: {homeQuery.data?.calls.rescheduleRequired ?? 0}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
            <div className="text-[var(--text-secondary)]">Completed Calls</div>
            <div className="mt-1 text-lg font-semibold mono text-[#0f6e56]">{homeQuery.data?.calls.completed ?? 0}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Open Tickets: {homeQuery.data?.tickets.open ?? 0}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
            <div className="text-[var(--text-secondary)]">AMC Contracts</div>
            <div className="mt-1 text-lg font-semibold mono">{homeQuery.data?.amc.active ?? 0}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Expiring (30d): {homeQuery.data?.amc.expiringSoon30d ?? 0}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3">
            <div className="text-[var(--text-secondary)]">Field Engineers</div>
            <div className="mt-1 text-lg font-semibold mono">{homeQuery.data?.engineers.active ?? 0}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Live Now (&le;5m): {homeQuery.data?.engineers.liveNow ?? 0}</div>
          </div>
        </div>
      </div>

      <div className="hd-card p-4">
        <h2 className="text-sm font-semibold mb-3">9-Status Breakdown</h2>
        <div className="grid gap-2 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5 text-xs">
          {statuses.map(st => (
            <div key={st} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2.5 flex items-center justify-between gap-2 min-w-0">
              <span className="flex items-center gap-2 min-w-0">
                <span className={`h-2 w-2 flex-shrink-0 rounded-full ${STATUS_DOT[st] ?? 'bg-slate-400'}`} aria-hidden="true" />
                <span className="truncate font-medium text-[var(--text-primary)]">{st}</span>
              </span>
              <span className="mono font-semibold flex-shrink-0">{d?.byStatus?.[st] ?? 0}</span>
            </div>
          ))}
        </div>
      </div>

      <div className="hd-card p-4">
        <h2 className="text-sm font-semibold mb-3">Recent Ticket Activity</h2>
        <div className="space-y-2.5 text-xs">
          {(d?.recentActivities ?? []).length === 0 && (
            <div className="text-[var(--text-secondary)]">No native ticket activity recorded yet.</div>
          )}
          {(d?.recentActivities ?? []).map(a => (
            <div key={a.id} className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-2.5 last:border-0 last:pb-0">
              <div className="min-w-0 flex-1 break-words">
                <button
                  type="button"
                  className="mono font-semibold text-[var(--accent)] hover:underline mr-2"
                  onClick={() => props.onOpenTicket(a.ticket.id)}
                >
                  {a.ticket.ticketNumber ?? a.ticket.localId}
                </button>
                <span className="font-medium text-[var(--text-primary)]">[{a.activityType}]</span>{' '}
                <span className="text-[var(--text-secondary)]">{a.note}</span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mono flex-shrink-0">
                {a.actorRef} • {a.atUtc.slice(0, 19).replace('T', ' ')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function NativeNewTicketView(props: {
  parentTicketId?: string | null;
  onCreated: (ticketId: string) => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [source, setSource] = useState('Phone');
  const [customerId, setCustomerId] = useState('');
  const [siteId, setSiteId] = useState('');
  const [contactId, setContactId] = useState('');
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [subcategoryId, setSubcategoryId] = useState('');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('P2');
  const [visitingCharge, setVisitingCharge] = useState('500');
  const [quotedCharge, setQuotedCharge] = useState('1500');
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [duplicateMsg, setDuplicateMsg] = useState<string | null>(null);
  const [ackBlocked, setAckBlocked] = useState(false);

  const customersQ = useQuery({
    queryKey: [branchId, 'native-customers'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; status: string }> }>(reqCtx, '/api/customers?pageSize=100'),
  });
  const sitesQ = useQuery({
    queryKey: [branchId, 'native-sites', customerId],
    queryFn: () => apiFetch<{ items: Array<{ id: string; siteCode: string; siteName: string }> }>(reqCtx, `/api/sites?customerId=${customerId}`),
    enabled: Boolean(customerId),
  });
  const contactsQ = useQuery({
    queryKey: [branchId, 'native-contacts', customerId],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; phone: string }> }>(reqCtx, `/api/contacts?customerId=${customerId}`),
    enabled: Boolean(customerId),
  });
  const assetsQ = useQuery({
    queryKey: [branchId, 'native-assets', siteId],
    queryFn: () => apiFetch<{ items: Array<{ id: string; assetCode: string; label: string; warrantyStatus: string | null }> }>(reqCtx, `/api/assets?siteId=${siteId}`),
    enabled: Boolean(siteId),
  });
  const categoriesQ = useQuery({
    queryKey: [branchId, 'native-categories'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; parentId: string | null; defaultPriority: string }> }>(reqCtx, '/api/ticket-categories'),
  });
  const questionsQ = useQuery({
    queryKey: [branchId, 'native-diag-questions'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; categoryId: string | null; questionText: string; answerType: string; options: string[] | null; isMandatory: boolean }> }>(reqCtx, '/api/diagnostic-questions'),
  });

  const selectedCustomer = (customersQ.data?.items ?? []).find(c => c.id === customerId);
  const topCategories = (categoriesQ.data?.items ?? []).filter(c => !c.parentId);
  const subCategories = (categoriesQ.data?.items ?? []).filter(c => c.parentId === categoryId);
  const applicableQuestions = (questionsQ.data?.items ?? []).filter(
    q => !q.categoryId || q.categoryId === categoryId || (subcategoryId && q.categoryId === subcategoryId),
  );

  const coveragePreviewQ = useQuery({
    queryKey: [branchId, 'native-cov-preview', customerId, siteId, categoryId, assetIds.join(',')],
    queryFn: () =>
      apiFetch<{ coverage: { chargeType: string; coverageReason: string } }>(reqCtx, '/api/native/tickets/coverage-preview', {
        method: 'POST',
        body: JSON.stringify({ customerId, siteId, categoryId, assetIds }),
      }),
    enabled: Boolean(customerId && siteId && categoryId),
  });

  const slaPreviewQ = useQuery({
    queryKey: [branchId, 'native-sla-preview', priority],
    queryFn: () =>
      apiFetch<{ slaPreview: null | { policyName: string; responseHrs: number; resolutionHrs: number; responseDueAt: string; resolutionDueAt: string; businessHoursOnly: boolean } }>(
        reqCtx,
        '/api/native/sla-preview',
        {
          method: 'POST',
          body: JSON.stringify({ priority }),
        },
      ),
    enabled: Boolean(branchId && priority),
  });

  useEffect(() => {
    if (!subject.trim()) return;
    const hint = detectDiagnosticIssue(subject);
    if (hint && !categoryId) {
      // Optional local EN/HI/Hinglish helper hint available
    }
  }, [subject, categoryId]);

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch<{ ticket: { id: string; ticketNumber: string } }>(reqCtx, '/api/native/tickets', {
        method: 'POST',
        body: JSON.stringify({
          source,
          customerId,
          siteId,
          contactId: contactId || null,
          assetIds,
          categoryId,
          subcategoryId: subcategoryId || null,
          subject,
          description: description || null,
          priority,
          parentTicketId: props.parentTicketId || null,
          visitingCharge: coveragePreviewQ.data?.coverage?.chargeType === 'Chargeable' ? visitingCharge : '0',
          quotedCharge: coveragePreviewQ.data?.coverage?.chargeType === 'Chargeable' ? quotedCharge : '0',
          confirmDuplicate,
          acknowledgeBlockedCustomer: ackBlocked,
          diagnosticAnswers: applicableQuestions
            .filter(q => (answers[q.id] ?? '').trim().length > 0)
            .map(q => ({ questionId: q.id, answer: answers[q.id]! })),
        }),
      }),
    onSuccess: res => {
      notify(`Created ticket ${res.ticket.ticketNumber}`, 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'native-tickets'] });
      qc.invalidateQueries({ queryKey: [branchId, 'native-dashboard'] });
      props.onCreated(res.ticket.id);
    },
    onError: err => {
      if (err instanceof ApiError && err.status === 409) {
        setDuplicateMsg(err.message);
      }
      notify(err instanceof Error ? err.message : 'Failed to create ticket', 'err');
    },
  });

  return (
    <form
      className="hd-card p-4 space-y-4 max-w-4xl"
      onSubmit={e => {
        e.preventDefault();
        createMut.mutate();
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div>
          <h2 className="text-base font-semibold">New Native Ticket (TKT-YYMM-####)</h2>
          {props.parentTicketId && (
            <div className="text-xs text-[var(--text-info)]">Linked Repeat Ticket for Parent ID: <span className="mono">{props.parentTicketId}</span></div>
          )}
        </div>
        {coveragePreviewQ.data?.coverage && (
          <span className="rounded-full bg-[var(--bg-info)] px-3 py-1 text-xs font-semibold text-[var(--text-info)]">
            {coveragePreviewQ.data.coverage.chargeType}
          </span>
        )}
      </div>

      {selectedCustomer?.status === 'Blocked' && (
        <div className="rounded-lg border border-[var(--text-danger)] bg-[var(--bg-danger)] p-3 text-xs text-[var(--text-danger)] space-y-1">
          <div className="font-semibold">Blocked Customer Warning (ERPNext): This customer is flagged Blocked.</div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={ackBlocked} onChange={e => setAckBlocked(e.target.checked)} />
            Acknowledge Blocked status and proceed
          </label>
        </div>
      )}

      {duplicateMsg && (
        <div className="rounded-lg border border-[var(--text-warning)] bg-[var(--bg-warning)] p-3 text-xs text-[var(--text-warning)] space-y-1">
          <div className="font-semibold">{duplicateMsg}</div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={confirmDuplicate} onChange={e => setConfirmDuplicate(e.target.checked)} />
            Confirm creating separate ticket despite 48h duplicate warning
          </label>
        </div>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <FormLabel required htmlFor="ticket-source" className="block text-xs font-medium mb-1">Source</FormLabel>
          <select id="ticket-source" required aria-label="Ticket Source" className="hd-select" value={source} onChange={e => setSource(e.target.value)}>
            {['Phone', 'WhatsApp', 'Email', 'Walk-in', 'Portal', 'Internal'].map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div>
          <FormLabel required htmlFor="ticket-customer" className="block text-xs font-medium mb-1">Customer</FormLabel>
          <select id="ticket-customer" aria-label="Ticket Customer" className="hd-select" required value={customerId} onChange={e => { setCustomerId(e.target.value); setSiteId(''); setContactId(''); setAssetIds([]); }}>
            <option value="">Select Customer…</option>
            {(customersQ.data?.items ?? []).map(c => <option key={c.id} value={c.id}>{c.name} ({c.status})</option>)}
          </select>
        </div>
        <div>
          <FormLabel required htmlFor="ticket-site" className="block text-xs font-medium mb-1">Site</FormLabel>
          <select id="ticket-site" aria-label="Ticket Site" className="hd-select" required value={siteId} onChange={e => { setSiteId(e.target.value); setAssetIds([]); }} disabled={!customerId}>
            <option value="">Select Site…</option>
            {(sitesQ.data?.items ?? []).map(s => <option key={s.id} value={s.id}>{s.siteCode} — {s.siteName}</option>)}
          </select>
        </div>
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        <div>
          <label className="block text-xs font-medium mb-1">Contact</label>
          <select aria-label="Ticket Contact" className="hd-select" value={contactId} onChange={e => setContactId(e.target.value)} disabled={!customerId}>
            <option value="">Select Contact…</option>
            {(contactsQ.data?.items ?? []).map(c => <option key={c.id} value={c.id}>{c.name} ({c.phone})</option>)}
          </select>
        </div>
        <div>
          <FormLabel required htmlFor="ticket-category" className="block text-xs font-medium mb-1">Category</FormLabel>
          <select id="ticket-category" aria-label="Ticket Category" className="hd-select" required value={categoryId} onChange={e => { setCategoryId(e.target.value); setSubcategoryId(''); }}>
            <option value="">Select Category…</option>
            {topCategories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <FormLabel required htmlFor="ticket-priority" className="block text-xs font-medium mb-1">Priority</FormLabel>
          <select id="ticket-priority" required aria-label="Ticket Priority" className="hd-select" value={priority} onChange={e => setPriority(e.target.value)}>
            <option value="P1">P1 (Critical — 1h/8h)</option>
            <option value="P2">P2 (High — 2h/24h)</option>
            <option value="P3">P3 (Medium — 4h/48h)</option>
            <option value="P4">P4 (Low — 8h/72h)</option>
          </select>
        </div>
      </div>

      {subCategories.length > 0 && (
        <div>
          <label className="block text-xs font-medium mb-1">Subcategory</label>
          <select aria-label="Ticket Subcategory" className="hd-select max-w-xs" value={subcategoryId} onChange={e => setSubcategoryId(e.target.value)}>
            <option value="">None</option>
            {subCategories.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
      )}

      {siteId && (
        <div>
          <label className="block text-xs font-medium mb-1">Affected Assets</label>
          <div className="flex flex-wrap gap-2">
            {(assetsQ.data?.items ?? []).map(a => {
              const checked = assetIds.includes(a.id);
              return (
                <label key={a.id} className="flex items-center gap-1.5 rounded-lg border border-[var(--border)] px-2.5 py-1.5 text-xs bg-[var(--bg-secondary)]">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={e => setAssetIds(prev => e.target.checked ? [...prev, a.id] : prev.filter(x => x !== a.id))}
                  />
                  <span className="mono">{a.assetCode}</span> {a.label} ({a.warrantyStatus ?? 'No Warranty'})
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div className="space-y-2">
        <FormLabel required htmlFor="ticket-subject" className="block text-xs font-medium">Subject (max 120 chars)</FormLabel>
        <input id="ticket-subject" className="hd-input" required maxLength={120} placeholder="Brief issue summary…" value={subject} onChange={e => setSubject(e.target.value)} />
        <label className="block text-xs font-medium">Description</label>
        <textarea className="hd-textarea" rows={3} placeholder="Detailed problem notes…" value={description} onChange={e => setDescription(e.target.value)} />
      </div>

      {slaPreviewQ.data?.slaPreview === null && <p role="status" className="text-xs">No active SLA policy for this priority.</p>}
      {slaPreviewQ.data?.slaPreview && (
        <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-3 py-2 text-xs">
          <span className="font-semibold">SLA Preview ({slaPreviewQ.data.slaPreview.policyName}):</span>{' '}
          Response due <span className="mono">{new Date(slaPreviewQ.data.slaPreview.responseDueAt).toLocaleString()}</span> ({slaPreviewQ.data.slaPreview.responseHrs}h) |{' '}
          Resolution due <span className="mono">{new Date(slaPreviewQ.data.slaPreview.resolutionDueAt).toLocaleString()}</span> ({slaPreviewQ.data.slaPreview.resolutionHrs}h){' '}
          [{slaPreviewQ.data.slaPreview.businessHoursOnly ? 'Business Hours IST' : '24x7'}]
        </div>
      )}

      {coveragePreviewQ.data?.coverage?.chargeType === 'Chargeable' && (
        <div className="grid gap-3 md:grid-cols-2 rounded-lg bg-[var(--bg-warning)] p-3 text-xs">
          <div>
            <label className="block font-medium mb-1">Visiting Charge (INR)</label>
            <input className="hd-input mono" value={visitingCharge} onChange={e => setVisitingCharge(e.target.value)} />
          </div>
          <div>
            <label className="block font-medium mb-1">Quoted Service Charge (INR)</label>
            <input className="hd-input mono" value={quotedCharge} onChange={e => setQuotedCharge(e.target.value)} />
          </div>
        </div>
      )}

      {applicableQuestions.length > 0 && (
        <div className="space-y-2 rounded-lg border border-[var(--border)] p-3 bg-[var(--bg-secondary)]">
          <div className="text-xs font-semibold">Mandatory & Category Diagnostics</div>
          {applicableQuestions.map(q => (
            <div key={q.id} className="space-y-1 text-xs">
              <FormLabel htmlFor={`diagnostic-${q.id}`} required={q.isMandatory}>{q.questionText}</FormLabel>
              {q.answerType === 'Yes-No' && (
                <select
                  className="hd-select max-w-xs"
                  id={`diagnostic-${q.id}`}
                  required={q.isMandatory} aria-required={q.isMandatory}
                  value={answers[q.id] ?? ''}
                  onChange={e => setAnswers(p => ({ ...p, [q.id]: e.target.value }))}
                >
                  <option value="">Select…</option>
                  <option value="Yes">Yes</option>
                  <option value="No">No</option>
                </select>
              )}
              {q.answerType === 'Select' && (
                <select
                  className="hd-select max-w-xs"
                  id={`diagnostic-${q.id}`}
                  required={q.isMandatory} aria-required={q.isMandatory}
                  value={answers[q.id] ?? ''}
                  onChange={e => setAnswers(p => ({ ...p, [q.id]: e.target.value }))}
                >
                  <option value="">Select…</option>
                  {(q.options ?? []).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              )}
              {q.answerType === 'Text' && (
                <input
                  className="hd-input"
                  id={`diagnostic-${q.id}`}
                  required={q.isMandatory} aria-required={q.isMandatory}
                  value={answers[q.id] ?? ''}
                  onChange={e => setAnswers(p => ({ ...p, [q.id]: e.target.value }))}
                />
              )}
            </div>
          ))}
        </div>
      )}

      <button type="submit" className="hd-btn hd-btn-primary" disabled={createMut.isPending}>
        {createMut.isPending ? 'Creating Ticket…' : 'Create Native Ticket'}
      </button>
    </form>
  );
}

export function NativeTicketsWorkspaceView(props: {
  selectedId: string | null;
  onSelectId: (id: string | null) => void;
  onCreateRepeatTicket: (parentTicketId: string) => void;
}) {
  const { branchId, reqCtx, notify, can } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [bulkAgentId, setBulkAgentId] = useState('');
  const [noteText, setNoteText] = useState('');
  const [noteType, setNoteType] = useState<'Note' | 'Call' | 'WhatsApp' | 'Email'>('Note');
  const [resType, setResType] = useState('Fixed on Site');
  const [resNotes, setResNotes] = useState('');
  const [fbRating, setFbRating] = useState('5');

  const listQ = useQuery({
    queryKey: [branchId, 'native-tickets', search, statusFilter],
    queryFn: () =>
      apiFetch<{ items: Array<{ id: string; ticketNumber: string | null; localId: string; subject: string | null; localStatus: string | null; priority: string | null; slaStatus: string | null; coverageType: string | null; customer: { name: string } | null }> }>(
        reqCtx,
        `/api/native/tickets?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`,
      ),
  });

  const usersQ = useQuery({
    queryKey: [branchId, 'bulk-assign-users'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; fullName: string | null; login: string }> }>(reqCtx, '/api/admin/users'),
    enabled: Boolean(branchId) && can('tickets:write'),
  });

  const bulkAssignMut = useMutation({
    mutationFn: () =>
      apiFetch<{ updated: number; skippedClosed: number }>(reqCtx, '/api/tickets/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({ ticketIds: selectedIds, agentUserId: bulkAgentId || null }),
      }),
    onSuccess: res => {
      notify(
        `Bulk-assigned ${res.updated} ticket(s)${res.skippedClosed ? ` (${res.skippedClosed} closed skipped)` : ''}`,
        'ok',
      );
      setSelectedIds([]);
      qc.invalidateQueries({ queryKey: [branchId, 'native-tickets'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const handleExportCsv = async () => {
    try {
      await apiDownloadBlob(
        reqCtx,
        `/api/tickets/export.csv?q=${encodeURIComponent(search)}&status=${encodeURIComponent(statusFilter)}`,
        'helpdesk-tickets.csv',
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Export failed', 'err');
    }
  };

  const detailQ = useQuery({
    queryKey: [branchId, 'native-ticket-detail', props.selectedId],
    queryFn: () =>
      apiFetch<{
        ticket: {
          id: string;
          ticketNumber: string | null;
          localId: string;
          subject: string | null;
          description: string | null;
          localStatus: string | null;
          priority: string | null;
          slaStatus: string | null;
          coverageType: string | null;
          serviceCharge: string | null;
          responseDueAt: string | null;
          resolutionDueAt: string | null;
          customer: { name: string } | null;
          serviceSite: { siteCode: string; siteName: string } | null;
          ticketAssets: Array<{ asset: { assetCode: string; label: string } }>;
          diagnosticResponses: Array<{ id: string; question: string; answer: string | null }>;
          history: Array<{ id: string; activityType: string; note: string | null; actorRef: string | null; atUtc: string }>;
          attachments: Array<{ id: string; originalName: string; fileType: string | null }>;
          feedback: Array<{ id: string; overall: string | null; resolved: string | null }>;
          parentTicket: { id: string; ticketNumber: string | null } | null;
          childTickets: Array<{ id: string; ticketNumber: string | null }>;
        };
        allowedTransitions: string[];
        isPermanentlyClosed: boolean;
        serviceCalls?: Array<{
          id: string;
          callNo: string;
          callType: string;
          status: string;
          scheduledDate: string | null;
          slotStart: string | null;
          reportId: string | null;
          reportNo: string | null;
          reportStatus: string | null;
        }>;
        closeCheck?: {
          waiting: Array<{ callId: string; callNo: string; reportNo: string | null; status: string }>;
          unverified: Array<{ callId: string; callNo: string }>;
        };
      }>(reqCtx, `/api/native/tickets/${props.selectedId}`),
    enabled: Boolean(props.selectedId),
  });

  const [closeExceptionNote, setCloseExceptionNote] = useState('');
  const [assignViewOpen, setAssignViewOpen] = useState(false);

  const transitionMut = useMutation({
    mutationFn: (payload: { toStatus: string; resolutionType?: string; resolutionNotes?: string; exceptionNote?: string }) =>
      apiFetch(reqCtx, `/api/native/tickets/${props.selectedId}/transition`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      notify('Ticket status updated', 'ok');
      setCloseExceptionNote('');
      qc.invalidateQueries({ queryKey: [branchId, 'native-ticket-detail', props.selectedId] });
      qc.invalidateQueries({ queryKey: [branchId, 'native-tickets'] });
      qc.invalidateQueries({ queryKey: [branchId, 'native-dashboard'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const activityMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/native/tickets/${props.selectedId}/activities`, {
        method: 'POST',
        body: JSON.stringify({ activityType: noteType, note: noteText, isPublic: false }),
      }),
    onSuccess: () => {
      notify('Activity added', 'ok');
      setNoteText('');
      qc.invalidateQueries({ queryKey: [branchId, 'native-ticket-detail', props.selectedId] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const feedbackMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/native/tickets/${props.selectedId}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ overall: Number(fbRating), resolved: 'Yes' }),
      }),
    onSuccess: () => {
      notify('Feedback recorded', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'native-ticket-detail', props.selectedId] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const t = detailQ.data?.ticket;
  const allowed = detailQ.data?.allowedTransitions ?? [];
  const isClosed = detailQ.data?.isPermanentlyClosed ?? false;

  if (assignViewOpen && t) return <AssignEngineerView key={t.id} ticketId={t.id} onClose={() => setAssignViewOpen(false)} />;

  return (
    <div className="space-y-4">
      <div className="hd-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex flex-wrap gap-2">
            <input className="hd-input max-w-xs" placeholder="Search ticket #, subject, customer…" value={search} onChange={e => setSearch(e.target.value)} />
            <select className="hd-select max-w-[190px]" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">All 9 Statuses</option>
              {['New', 'Acknowledged', 'In Progress', 'Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Closed', 'Cancelled'].map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            {can('tickets:write') && selectedIds.length > 0 && (
              <>
                <select aria-label="Bulk Assign Agent" className="hd-select w-44 text-xs" value={bulkAgentId} onChange={e => setBulkAgentId(e.target.value)}>
                  <option value="">Unassign Agent</option>
                  {(usersQ.data?.items ?? []).map(u => (
                    <option key={u.id} value={u.id}>{u.fullName || u.login}</option>
                  ))}
                </select>
                <button type="button" className="hd-btn hd-btn-primary text-xs" disabled={bulkAssignMut.isPending} onClick={() => bulkAssignMut.mutate()}>
                  Assign ({selectedIds.length})
                </button>
              </>
            )}
            <button type="button" className="hd-btn text-xs" onClick={() => void handleExportCsv()}>
              Export CSV
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-2 w-7">
                  <input
                    type="checkbox"
                    aria-label="Select all tickets"
                    checked={(listQ.data?.items?.length ?? 0) > 0 && selectedIds.length === (listQ.data?.items?.length ?? 0)}
                    onChange={e => setSelectedIds(e.target.checked ? (listQ.data?.items ?? []).map(r => r.id) : [])}
                  />
                </th>
                <th className="py-2 pr-3">Ticket #</th>
                <th className="py-2 pr-3">Subject / Customer</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Priority / SLA</th>
                <th className="py-2 pr-3">Coverage</th>
                <th className="py-2">Workspace</th>
              </tr>
            </thead>
            <tbody>
              {(listQ.data?.items ?? []).map(row => (
                <tr key={row.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-2">
                    <input
                      type="checkbox"
                      aria-label={`Select ${row.ticketNumber ?? row.localId}`}
                      checked={selectedIds.includes(row.id)}
                      onChange={e =>
                        setSelectedIds(prev => (e.target.checked ? [...new Set([...prev, row.id])] : prev.filter(x => x !== row.id)))
                      }
                    />
                  </td>
                  <td className="py-2 pr-3 mono font-medium">{row.ticketNumber ?? row.localId}</td>
                  <td className="py-2 pr-3 font-medium">{row.subject ?? '—'}<div className="text-[11px] text-[var(--text-secondary)]">{row.customer?.name}</div></td>
                  <td className="py-2 pr-3">{row.localStatus}</td>
                  <td className="py-2 pr-3 mono">{row.priority} • {row.slaStatus ?? '—'}</td>
                  <td className="py-2 pr-3">{row.coverageType ?? '—'}</td>
                  <td className="py-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => props.onSelectId(row.id)}>Open Workspace</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {t && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="hd-card p-4 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--border)] pb-3">
              <div>
                <div className="mono text-xs text-[var(--text-secondary)]">{t.ticketNumber ?? t.localId}</div>
                <h3 className="text-base font-semibold">{t.subject}</h3>
                <div className="text-xs text-[var(--text-secondary)]">
                  {t.customer?.name} • {t.serviceSite?.siteCode} {t.serviceSite?.siteName} • Coverage: <strong>{t.coverageType}</strong> ({formatInr(t.serviceCharge)})
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!isClosed && can('tickets:write') && (
                  <button
                    type="button"
                    data-testid="ticket-assign-engineer-btn"
                    className="hd-btn hd-btn-primary text-xs"
                    onClick={() => setAssignViewOpen(true)}
                  >
                    + Assign Engineer
                  </button>
                )}
                <span className="rounded-full bg-[var(--bg-info)] px-3 py-1 text-xs font-semibold text-[var(--text-info)]">
                  {t.localStatus}
                </span>
              </div>
            </div>

            {isClosed ? (
              <div className="rounded-lg border border-[var(--border-md)] bg-[var(--bg-secondary)] p-3 text-xs space-y-2">
                <div className="font-semibold">Closed Permanently (Revised Q12 — Reopening Disabled)</div>
                <p className="text-[var(--text-secondary)]">Closed tickets cannot be reopened by any user. Create a linked repeat ticket if the issue recurs.</p>
                <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => props.onCreateRepeatTicket(t.id)}>
                  + Create Related Repeat Ticket
                </button>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-xs font-semibold">Allowed Transitions</div>
                <div className="flex flex-wrap gap-2">
                  {allowed.filter(s => s !== 'Resolved' && s !== 'Cancelled').map(st => (
                    <button key={st} type="button" className="hd-btn text-xs" onClick={() => transitionMut.mutate({ toStatus: st })}>
                      Move to {st}
                    </button>
                  ))}
                  {allowed.includes('Resolved') && (
                    <div className="flex flex-wrap items-center gap-2 w-full pt-2 border-t border-[var(--border)]">
                      <Field label="Resolution type" required>
                        <input className="hd-input max-w-[150px]" value={resType} onChange={e => setResType(e.target.value)} placeholder="Resolution type" />
                      </Field>
                      <Field label="Resolution notes" required>
                        <input className="hd-input max-w-xs" value={resNotes} onChange={e => setResNotes(e.target.value)} placeholder="Resolution notes" />
                      </Field>
                      <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => transitionMut.mutate({ toStatus: 'Resolved', resolutionType: resType, resolutionNotes: resNotes })}>
                        Resolve Ticket
                      </button>
                    </div>
                  )}
                  {allowed.includes('Closed') && (
                    <div className="flex flex-wrap items-center gap-2 w-full pt-2 border-t border-[var(--border)]">
                      {t.feedback.length === 0 ? (
                        <>
                          <select className="hd-select max-w-[120px]" value={fbRating} onChange={e => setFbRating(e.target.value)} aria-label="Feedback Rating">
                            <option value="5">5 / 5 Stars</option>
                            <option value="4">4 / 5 Stars</option>
                            <option value="3">3 / 5 Stars</option>
                          </select>
                          <button type="button" className="hd-btn text-xs" onClick={() => feedbackMut.mutate()}>Record Feedback</button>
                        </>
                      ) : (
                        <>
                          {(detailQ.data?.closeCheck?.waiting?.length ?? 0) > 0 && (
                            <div className="w-full rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                              Verify pending Service Report(s) before closing: {detailQ.data!.closeCheck!.waiting.map(w => `${w.callNo}${w.reportNo ? ` (${w.reportNo}: ${w.status})` : ''}`).join(', ')}.
                            </div>
                          )}
                          {(detailQ.data?.closeCheck?.unverified?.length ?? 0) > 0 && (
                            <div className="w-full space-y-1">
                              <div className="text-xs text-amber-800">
                                Completed visit(s) without a Service Report: {detailQ.data!.closeCheck!.unverified.map(u => u.callNo).join(', ')}. Provide an exception note (min 10 chars) to close anyway:
                              </div>
                              <input
                                className="hd-input text-xs w-full"
                                value={closeExceptionNote}
                                onChange={e => setCloseExceptionNote(e.target.value)}
                                placeholder="Exception note explaining closure without verified service report..."
                              />
                            </div>
                          )}
                          <button
                            type="button"
                            className="hd-btn hd-btn-primary text-xs"
                            disabled={(detailQ.data?.closeCheck?.waiting?.length ?? 0) > 0}
                            onClick={() => transitionMut.mutate({ toStatus: 'Closed', ...(closeExceptionNote.trim() ? { exceptionNote: closeExceptionNote.trim() } : {}) })}
                          >
                            Close Ticket Permanently
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}

            {(detailQ.data?.serviceCalls?.length ?? 0) > 0 && (
              <div className="text-xs space-y-1.5">
                <div className="font-semibold">Service Visits &amp; Reports ({detailQ.data!.serviceCalls!.length})</div>
                {detailQ.data!.serviceCalls!.map(sc => (
                  <div key={sc.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--bg-secondary)] px-2.5 py-1.5">
                    <div>
                      <span className="font-mono font-medium">{sc.callNo}</span>
                      <span className="ml-2 text-[var(--text-secondary)]">{sc.callType}</span>
                      <span className="ml-2"><Badge tone={sc.status === 'Completed' ? 'success' : 'neutral'}>{sc.status}</Badge></span>
                    </div>
                    <div>
                      {sc.reportNo ? (
                        <Badge tone={sc.reportStatus === 'Approved' ? 'success' : sc.reportStatus === 'Submitted' ? 'info' : 'warning'}>
                          FSR {sc.reportNo}: {sc.reportStatus}
                        </Badge>
                      ) : (
                        <span className="text-[var(--text-secondary)]">No Service Report</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="text-xs space-y-1">
              <div className="font-semibold">Diagnostics ({t.diagnosticResponses.length})</div>
              {t.diagnosticResponses.map(d => (
                <div key={d.id} className="rounded bg-[var(--bg-secondary)] px-2.5 py-1.5">
                  <span className="font-medium">{d.question}</span>: {d.answer}
                </div>
              ))}
            </div>
          </div>

          <div className="hd-card p-4 space-y-3">
            <h4 className="text-sm font-semibold">Activity Timeline</h4>
            <div className="flex gap-2">
              <select className="hd-select max-w-[110px]" value={noteType} onChange={e => setNoteType(e.target.value as typeof noteType)}>
                <option value="Note">Note</option>
                <option value="Call">Call</option>
                <option value="WhatsApp">WhatsApp</option>
                <option value="Email">Email</option>
              </select>
              <Field label="Timeline entry" required>
                <input className="hd-input" placeholder="Add timeline entry…" value={noteText} onChange={e => setNoteText(e.target.value)} />
              </Field>
              <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => activityMut.mutate()} disabled={!noteText.trim()}>Add</button>
            </div>
            <div className="space-y-2 max-h-80 overflow-y-auto text-xs">
              {t.history.map(h => (
                <div key={h.id} className="border-b border-[var(--border)] pb-2 last:border-0">
                  <div className="font-medium">[{h.activityType}] {h.note}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] mono">{h.actorRef} • {h.atUtc.slice(0, 19).replace('T', ' ')}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
