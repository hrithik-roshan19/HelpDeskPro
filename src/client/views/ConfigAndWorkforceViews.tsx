import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Field } from '../components/ui/Primitives.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function EngineersSkillsView() {
  const { branchId, reqCtx } = useAuth();
  const [search, setSearch] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [canLeadOnly, setCanLeadOnly] = React.useState(false);

  const engQuery = useQuery({
    queryKey: [branchId, 'stageb-engineers', search, statusFilter, canLeadOnly],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (canLeadOnly) qs.set('canLead', 'true');
      return apiFetch<{ items: Array<{ id: string; displayName: string; erpnextEmployeeId: string | null; baseZone: string | null; maxJobsPerDay: number; canLead: boolean; status: string; engineerSkills: Array<{ level: number; skill: { skillName: string } }> }> }>(reqCtx, `/api/engineers?${qs.toString()}`);
    },
  });

  return (
    <div className="hd-card p-4 overflow-x-auto space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold">Engineers & Skill Matrix (Levels 1-3)</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input
            type="search"
            className="hd-input w-48"
            placeholder="Search name, ID, mobile..."
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
          <select className="hd-select w-32" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">All statuses</option>
            <option value="Active">Active</option>
            <option value="On Leave">On Leave</option>
            <option value="Left">Left</option>
          </select>
          <label className="flex items-center gap-1 cursor-pointer">
            <input type="checkbox" checked={canLeadOnly} onChange={e => setCanLeadOnly(e.target.checked)} />
            Lead Only
          </label>
        </div>
      </div>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
            <th className="py-2 pr-3">Engineer</th>
            <th className="py-2 pr-3">ERPNext Employee ID</th>
            <th className="py-2 pr-3">Base Zone</th>
            <th className="py-2 pr-3">Max Jobs/Day</th>
            <th className="py-2">Skills</th>
          </tr>
        </thead>
        <tbody>
          {(engQuery.data?.items ?? []).map(e => (
            <tr key={e.id} className="border-b border-[var(--border)] last:border-0">
              <td className="py-2 pr-3 font-medium">{e.displayName} {e.canLead && <span className="text-[var(--text-info)]">(Lead)</span>}</td>
              <td className="py-2 pr-3 mono">{e.erpnextEmployeeId ?? '-'}</td>
              <td className="py-2 pr-3">{e.baseZone ?? 'Unassigned'}</td>
              <td className="py-2 pr-3 mono">{e.maxJobsPerDay}</td>
              <td className="py-2">{e.engineerSkills.map(s => `${s.skill.skillName} (L${s.level})`).join(', ') || 'None assigned'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type ServiceZoneRow = {
  id: string;
  zoneName: string;
  state: string | null;
  cities: string[];
  sortOrder: number;
  isActive: boolean;
  siteCount?: number;
  engineerCount?: number;
};

export function ServiceZonesView() {
  const { branchId, reqCtx, can, notify } = useAuth();
  const qc = useQueryClient();
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [zoneName, setZoneName] = React.useState('');
  const [state, setState] = React.useState('');
  const [citiesText, setCitiesText] = React.useState('');
  const [isActive, setIsActive] = React.useState(true);

  const zonesQuery = useQuery({
    queryKey: [branchId, 'stageb-zones'],
    queryFn: () => apiFetch<{ items: ServiceZoneRow[] }>(reqCtx, '/api/service-zones'),
  });

  const resetForm = () => {
    setEditingId(null);
    setZoneName('');
    setState('');
    setCitiesText('');
    setIsActive(true);
  };

  const saveMut = useMutation({
    mutationFn: () => {
      const payload = { zoneName, state: state.trim() || null, cities: citiesText, isActive };
      return editingId
        ? apiFetch(reqCtx, `/api/service-zones/${editingId}`, { method: 'PUT', body: JSON.stringify(payload) })
        : apiFetch(reqCtx, '/api/service-zones', { method: 'POST', body: JSON.stringify(payload) });
    },
    onSuccess: () => {
      notify(editingId ? 'Service zone updated' : 'Service zone created', 'ok');
      resetForm();
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-zones'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(reqCtx, `/api/service-zones/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      notify('Service zone deleted', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-zones'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="space-y-4">
      {can('admin:write') && (
        <form
          className="hd-card p-4 space-y-3"
          onSubmit={e => {
            e.preventDefault();
            saveMut.mutate();
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold">{editingId ? 'Edit Service Zone' : 'New Service Zone'}</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Map each service zone to a state and the cities/areas it covers for automatic site zone selection.
              </p>
            </div>
            <div className="flex gap-2">
              {editingId && (
                <button type="button" className="hd-btn text-xs" onClick={resetForm}>
                  Cancel
                </button>
              )}
              <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={saveMut.isPending}>
                {saveMut.isPending ? 'Saving...' : editingId ? 'Save Zone' : 'Add Zone'}
              </button>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Zone name" required>
              <input
                className="hd-input text-xs"
                value={zoneName}
                onChange={e => setZoneName(e.target.value)}
                placeholder="e.g. Garhwal North"
              />
            </Field>
            <Field label="State (blank = across states)">
              <input
                className="hd-input text-xs"
                value={state}
                onChange={e => setState(e.target.value)}
                placeholder="e.g. Uttarakhand"
              />
            </Field>
            <Field label="Cities / Areas (comma-separated)">
              <input
                className="hd-input text-xs"
                value={citiesText}
                onChange={e => setCitiesText(e.target.value)}
                placeholder="Dehradun, Mussoorie, Rishikesh"
              />
            </Field>
          </div>
          {editingId && (
            <label className="inline-flex items-center gap-2 text-xs">
              <input type="checkbox" checked={isActive} onChange={e => setIsActive(e.target.checked)} />
              Active (available for new sites and engineers)
            </label>
          )}
        </form>
      )}

      <div className="hd-card p-4 overflow-x-auto">
        <h3 className="text-sm font-semibold mb-3">Service Zones ({zonesQuery.data?.items.length ?? 0})</h3>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Zone</th>
              <th className="py-2 pr-3">State</th>
              <th className="py-2 pr-3">Cities / Areas</th>
              <th className="py-2 pr-3">Sites / Engineers</th>
              <th className="py-2 pr-3">Status</th>
              {can('admin:write') && <th className="py-2">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {(zonesQuery.data?.items ?? []).map(z => {
              const inUse = (z.siteCount ?? 0) + (z.engineerCount ?? 0) > 0;
              return (
                <tr key={z.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 font-medium">{z.zoneName}</td>
                  <td className="py-2 pr-3">{z.state || 'Across states'}</td>
                  <td className="py-2 pr-3 max-w-xs truncate" title={(z.cities ?? []).join(', ')}>
                    {(z.cities ?? []).length > 0 ? z.cities.join(', ') : '-'}
                  </td>
                  <td className="py-2 pr-3 mono">{z.siteCount ?? 0} / {z.engineerCount ?? 0}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={z.isActive ? 'success' : 'neutral'}>{z.isActive ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  {can('admin:write') && (
                    <td className="py-2">
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          className="hd-btn text-[11px]"
                          onClick={() => {
                            setEditingId(z.id);
                            setZoneName(z.zoneName);
                            setState(z.state ?? '');
                            setCitiesText((z.cities ?? []).join(', '));
                            setIsActive(z.isActive);
                          }}
                        >
                          Edit
                        </button>
                        {!inUse && (
                          <button
                            type="button"
                            className="hd-btn text-[11px] text-[var(--text-danger)]"
                            onClick={() => deleteMut.mutate(z.id)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function TicketCategoriesView() {
  const { branchId, reqCtx } = useAuth();
  const catQuery = useQuery({
    queryKey: [branchId, 'stageb-categories'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; defaultPriority: string; estHours: string | null; isActive: boolean; parent: { name: string } | null }> }>(reqCtx, '/api/ticket-categories'),
  });

  return (
    <div className="hd-card p-4 overflow-x-auto">
      <h2 className="text-base font-semibold mb-3">Ticket & Equipment Categories</h2>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
            <th className="py-2 pr-3">Category</th>
            <th className="py-2 pr-3">Parent</th>
            <th className="py-2 pr-3">Default Priority</th>
            <th className="py-2">Est. Hours</th>
          </tr>
        </thead>
        <tbody>
          {(catQuery.data?.items ?? []).map(c => (
            <tr key={c.id} className="border-b border-[var(--border)] last:border-0">
              <td className="py-2 pr-3 font-medium">{c.name}</td>
              <td className="py-2 pr-3">{c.parent?.name ?? 'Top-Level'}</td>
              <td className="py-2 pr-3 mono">{c.defaultPriority}</td>
              <td className="py-2 mono">{c.estHours ?? '-'}h</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function SlaAndBusinessHoursView() {
  const { branchId, reqCtx } = useAuth();
  const slaQuery = useQuery({
    queryKey: [branchId, 'stageb-sla-policies'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; policyName: string; priority: string; responseHrs: string; resolutionHrs: string; businessHoursOnly: boolean; l1ThresholdPct: number; l2ThresholdPct: number }> }>(reqCtx, '/api/sla-policies'),
  });
  const bhQuery = useQuery({
    queryKey: [branchId, 'stageb-bh'],
    queryFn: () => apiFetch<{ timezone: string; hours: Array<{ dayOfWeek: number; startTime: string; endTime: string; isWorking: boolean }>; holidays: Array<{ holidayDate: string; description: string | null; holidayList: string }> }>(reqCtx, '/api/business-hours'),
  });

  const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  return (
    <div className="space-y-4">
      <div className="hd-card p-4 overflow-x-auto">
        <h2 className="text-base font-semibold mb-3">SLA Policies (Prototype Targets)</h2>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Policy</th>
              <th className="py-2 pr-3">Priority</th>
              <th className="py-2 pr-3">Response</th>
              <th className="py-2 pr-3">Resolution</th>
              <th className="py-2 pr-3">Calendar</th>
              <th className="py-2">Escalation L1 / L2</th>
            </tr>
          </thead>
          <tbody>
            {(slaQuery.data?.items ?? []).map(s => (
              <tr key={s.id} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 font-medium">{s.policyName}</td>
                <td className="py-2 pr-3 mono font-semibold">{s.priority}</td>
                <td className="py-2 pr-3 mono">{s.responseHrs}h</td>
                <td className="py-2 pr-3 mono">{s.resolutionHrs}h</td>
                <td className="py-2 pr-3">{s.businessHoursOnly ? 'Business Hours (IST)' : '24×7 Configurable'}</td>
                <td className="py-2 mono">{s.l1ThresholdPct}% / {s.l2ThresholdPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="hd-card p-4">
          <h3 className="text-sm font-semibold mb-2">Business Hours ({bhQuery.data?.timezone ?? 'Asia/Kolkata'})</h3>
          <div className="space-y-1 text-xs">
            {(bhQuery.data?.hours ?? []).map(h => (
              <div key={h.dayOfWeek} className="flex justify-between border-b border-[var(--border)] py-1 last:border-0">
                <span>{dayNames[h.dayOfWeek]}</span>
                <span className="mono">{h.isWorking ? `${h.startTime} - ${h.endTime}` : 'Closed'}</span>
              </div>
            ))}
          </div>
        </div>
        <div className="hd-card p-4">
          <h3 className="text-sm font-semibold mb-2">Synced ERPNext Holidays (Simulated)</h3>
          <div className="space-y-1 text-xs">
            {(bhQuery.data?.holidays ?? []).map((h, i) => (
              <div key={i} className="flex justify-between border-b border-[var(--border)] py-1 last:border-0">
                <span>{h.description ?? 'Holiday'}</span>
                <span className="mono">{String(h.holidayDate).slice(0, 10)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function DiagnosticQuestionsView() {
  const { branchId, reqCtx } = useAuth();
  const qQuery = useQuery({
    queryKey: [branchId, 'stageb-diag-questions'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; questionText: string; answerType: string; isMandatory: boolean; sortOrder: number; category: { name: string } | null }> }>(reqCtx, '/api/diagnostic-questions'),
  });

  return (
    <div className="hd-card p-4 overflow-x-auto">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <h2 className="text-base font-semibold">Diagnostic Questions (DB-Driven)</h2>
          <p className="text-xs text-[var(--text-secondary)]">Preserves English, Hindi & Hinglish local diagnostic helper compatibility.</p>
        </div>
      </div>
      <table className="w-full text-left text-xs">
        <thead>
          <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
            <th className="py-2 pr-3">Order</th>
            <th className="py-2 pr-3">Scope</th>
            <th className="py-2 pr-3">Question</th>
            <th className="py-2 pr-3">Type</th>
            <th className="py-2">Mandatory</th>
          </tr>
        </thead>
        <tbody>
          {(qQuery.data?.items ?? []).map(q => (
            <tr key={q.id} className="border-b border-[var(--border)] last:border-0">
              <td className="py-2 pr-3 mono">{q.sortOrder}</td>
              <td className="py-2 pr-3">{q.category?.name ?? 'Universal'}</td>
              <td className="py-2 pr-3 font-medium">{q.questionText}</td>
              <td className="py-2 pr-3">{q.answerType}</td>
              <td className="py-2">{q.isMandatory ? 'Yes' : 'No'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

type SyncLogItem = {
  id: string;
  entity: string;
  label: string;
  mode: string;
  status: string;
  trigger: string;
  triggeredByName: string | null;
  recordsFetched: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  message: string;
  startedAt: string;
  finishedAt: string | null;
  seconds: number | null;
  canRetry: boolean;
};

type SyncSummaryItem = {
  entity: string;
  label: string;
  latest: SyncLogItem | null;
  running: boolean;
  lastSuccessAt: string | null;
  consecutiveFailures: number;
};

export function IntegrationsStatusView() {
  const { branchId, reqCtx, notify, can } = useAuth();
  const qc = useQueryClient();
  const [showHistory, setShowHistory] = React.useState(true);
  const [entityFilter, setEntityFilter] = React.useState('');
  const [statusFilter, setStatusFilter] = React.useState('');
  const [connResult, setConnResult] = React.useState<{
    ok: boolean;
    mode: string;
    message: string;
    statusCode?: number;
    category?: string;
  } | null>(null);

  const statusQuery = useQuery({
    queryKey: [branchId, 'stageb-integrations'],
    queryFn: () => apiFetch<{
      simulatedLabel: string;
      mode: Record<string, string | boolean>;
      lystlocStatus?: {
        scheduled: boolean; intervalMinutes: number; retentionDays?: number; workingHoursOnly?: boolean; liveAuthorized?: boolean;
        liveGpsEnabled?: boolean; liveGpsStatus?: string;
        history: Array<{ id: string; status: string; scheduledAtUtc: string; finishedAtUtc: string | null; lastFailureCode: string | null }>;
        configured: boolean; mapped: number; unmapped: number; locations: number; stale: number;
        engineers: Array<{ id: string; displayName: string; lystlocId: string | null }>;
      };
      erpnextConfig?: {
        urlConfigured: boolean;
        urlHost: string | null;
        credentialsConfigured: boolean;
        overlapMinutes: number;
        pageSize: number;
        liveAuthorized: boolean;
      };
      cachedItemCount: number;
      syncStates: Array<{ stream: string; lastSuccessUtc: string | null; lastAttemptUtc: string | null; lastError: string | null; snapshotRefreshed: boolean | null }>;
      syncSummary?: SyncSummaryItem[];
    }>(reqCtx, '/api/integrations/status'),
  });

  const logsQuery = useQuery({
    queryKey: [branchId, 'erpnext-sync-logs', entityFilter, statusFilter],
    enabled: showHistory,
    queryFn: () => {
      const qs = new URLSearchParams();
      if (entityFilter) qs.set('entity', entityFilter);
      if (statusFilter) qs.set('status', statusFilter);
      return apiFetch<{ total: number; items: SyncLogItem[] }>(reqCtx, `/api/integrations/erpnext/sync-logs?${qs.toString()}`);
    },
  });

  const testConnMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; mode: string; message: string; statusCode?: number; category?: string }>(
        reqCtx,
        '/api/integrations/erpnext/test',
        { method: 'POST' },
      ),
    onSuccess: data => {
      setConnResult(data);
      notify(data.message, data.ok ? 'ok' : 'warn');
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const syncMutation = useMutation({
    mutationFn: (args: { stream?: string; incremental?: boolean }) =>
      apiFetch<{
        simulated: boolean;
        mode: string;
        results: Array<{ stream: string; status: string; error?: string }>;
      }>(reqCtx, '/api/integrations/erpnext/sync', {
        method: 'POST',
        body: JSON.stringify({ stream: args.stream ?? 'all', incremental: Boolean(args.incremental) }),
      }),
    onSuccess: data => {
      const failed = data.results.filter(r => r.status === 'failed');
      if (failed.length > 0) {
        notify(`ERPNext sync completed with ${failed.length} failed stream(s)`, 'warn');
      } else {
        notify('ERPNext synchronization run completed', 'ok');
      }
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-integrations'] });
      qc.invalidateQueries({ queryKey: [branchId, 'erpnext-sync-logs'] });
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-customers'] });
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-sites'] });
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] });
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-customer-context'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const retryMutation = useMutation({
    mutationFn: (logId: string) =>
      apiFetch<{ result: { status: string; error?: string } }>(reqCtx, `/api/integrations/erpnext/sync-logs/${logId}/retry`, {
        method: 'POST',
      }),
    onSuccess: data => {
      notify(
        data.result.status === 'succeeded' ? 'Retry succeeded' : `Retry failed: ${data.result.error ?? 'error'}`,
        data.result.status === 'succeeded' ? 'ok' : 'warn',
      );
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-integrations'] });
      qc.invalidateQueries({ queryKey: [branchId, 'erpnext-sync-logs'] });
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-customers'] });
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-sites'] });
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] });
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-customer-context'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const isAnySyncRunning = syncMutation.isPending || retryMutation.isPending || (statusQuery.data?.syncSummary ?? []).some(s => s.running);
  const cfg = statusQuery.data?.erpnextConfig;
  const tracking = statusQuery.data?.lystlocStatus;
  const lystlocMode = String(statusQuery.data?.mode.lystloc ?? 'simulated');
  const lystlocActive = lystlocMode === 'live-readonly' || lystlocMode === 'simulated';
  const [loadDir, setLoadDir] = React.useState(false);
  const lystlocDir = useQuery({
    queryKey: [branchId, 'lystloc-employees'],
    enabled: Boolean(branchId && loadDir && lystlocMode === 'live-readonly' && can('masters:write')),
    queryFn: () => apiFetch<{ liveAuthorized: boolean; employees: Array<{ empId: string; name: string }> }>(reqCtx, '/api/integrations/lystloc/employees'),
  });
  const visits = useQuery({
    queryKey: [branchId, 'lystloc-visits', lystlocMode],
    enabled: Boolean(branchId && lystlocActive && can('reports:read')),
    queryFn: () => apiFetch<Array<{ id: string; at: string; status: string; engineer: string; call?: string;
      reviewed: boolean; metres?: number; candidates: Array<{id: string; call: string; metres: number | null}> }>>(reqCtx, '/api/integrations/lystloc/visits'),
  });
  const review = useMutation({
    mutationFn: ({id, callId}: {id: string; callId: string}) => apiFetch(reqCtx, '/api/integrations/lystloc/visits/' + id,
      { method: 'PUT', body: JSON.stringify({ callId }) }),
    onSuccess: () => { void visits.refetch(); notify('Visit verification match saved', 'ok'); },
    onError: (err: Error) => notify(err.message, 'err'),
  });
  const simulation = useMutation({
    mutationFn: (action: string) => apiFetch<{ message: string }>(reqCtx, '/api/integrations/lystloc/action', {
      method: 'POST', body: JSON.stringify({ action }),
    }),
    onSuccess: result => { notify(result.message, 'ok'); void statusQuery.refetch(); },
    onError: (error: Error) => notify(error.message, 'err'),
  });
  const mapping = useMutation({
    mutationFn: ({ id, previous, externalId }: { id: string; previous: string | null; externalId: string | null }) =>
      apiFetch(reqCtx, '/api/integrations/lystloc/mapping/' + id, {
        method: 'PUT', body: JSON.stringify({ previous, externalId }),
      }),
    onSuccess: () => { notify('Engineer mapping saved', 'ok'); void statusQuery.refetch(); },
    onError: (error: Error) => notify(error.message, 'err'),
  });

  return (
    <div className="space-y-4">
      {tracking && <section className="hd-card p-4 space-y-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-semibold">Lystloc Field Tracking &amp; Visit Check-ins</h2>
          <Badge tone={lystlocMode === 'live-readonly' ? 'success' : lystlocMode === 'blocked' ? 'danger' : 'warning'}>
            {lystlocMode === 'live-readonly' ? 'Live Read-Only Authorized' : lystlocMode === 'blocked' ? 'Live Blocked' : 'Simulated Mode'}
          </Badge>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">
          Mode <span className="mono font-medium">{lystlocMode}</span> &middot; API key {tracking.configured ? 'configured' : 'missing'} &middot; Retention {tracking.retentionDays ?? 90}d &middot; {tracking.workingHoursOnly !== false ? 'Working hours Mon–Sat IST' : 'All hours'}
        </p>
        {lystlocMode === 'live-readonly' ? (
          <div className="space-y-1">
            <p className="text-xs text-emerald-700">Live read-only site check-in adapter verified (`POST checkins/day`). Attendance and historical site visits are active for mapped engineers.</p>
            {!tracking.liveGpsEnabled && (
              <p className="text-xs text-amber-800 font-medium">{tracking.liveGpsStatus ?? 'Live GPS API access pending from Lystloc.'}</p>
            )}
          </div>
        ) : (
          <p className="text-xs text-[var(--text-secondary)]">Simulated or gated mode active. Provider check-ins remain isolated from operational GPS until live-readonly is authorized.</p>
        )}
        <p className="text-xs">{tracking.mapped} mapped &middot; {tracking.unmapped} unmapped &middot; {tracking.locations} last known locations &middot; {tracking.stale} stale</p>
        <div className="flex gap-2 flex-wrap">
          <button className="hd-btn text-xs" disabled={statusQuery.isFetching} onClick={() => { void statusQuery.refetch(); if (visits.data) void visits.refetch(); }}>Refresh status</button>
          {lystlocActive && can('integrations:sync') && <>
            <button className="hd-btn text-xs" disabled={simulation.isPending} onClick={() => simulation.mutate('test')}>
              {lystlocMode === 'live-readonly' ? 'Test Lystloc connection' : 'Test simulation'}
            </button>
            <button className="hd-btn hd-btn-primary text-xs" disabled={simulation.isPending} onClick={() => simulation.mutate('sync')}>
              {lystlocMode === 'live-readonly' ? 'Sync Lystloc now' : 'Sync now (simulation)'}
            </button>
            {tracking.history.some(h => h.status === 'dead_letter') && (
              <button className="hd-btn text-xs" disabled={simulation.isPending} onClick={() => simulation.mutate('retry')}>Retry failed sync</button>
            )}
          </>}
        </div>
        {lystlocActive && <>
          <p className="text-xs text-[var(--text-secondary)]">Last successful sync {tracking.history.find(h => h.status === 'completed')?.finishedAtUtc ?? 'none'} &middot; Next interval {tracking.scheduled
            ? new Date((Math.floor(Date.now() / (tracking.intervalMinutes * 60000)) + 1) * tracking.intervalMinutes * 60000).toLocaleString() : 'off'}</p>
          {can('reports:read') && <details><summary className="cursor-pointer text-xs font-medium">Review {lystlocMode === 'live-readonly' ? 'Lystloc' : 'simulated'} site visits</summary>
            {visits.isError ? 'Unable to load visits' : visits.isLoading ? 'Loading...' : !visits.data?.length ? 'No site visits recorded yet' :
              visits.data.map(v => <div key={v.id} className="border-b py-2 text-xs">
                <p>{v.engineer} &middot; {new Date(v.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST &middot; {v.status} {v.call} {v.metres != null && v.metres + ' m'}</p>
                {!v.reviewed && can('integrations:sync') && v.candidates.map(c => <button key={c.id} className="hd-btn mr-2 mt-1 text-xs" disabled={review.isPending}
                  onClick={() => { if (window.confirm('Confirm visit match for ' + c.call + '?')) review.mutate({id: v.id, callId: c.id}); }}>
                  Match {c.call} {c.metres != null && c.metres + ' m'}
                </button>)}
              </div>)}
          </details>}
        </>}
        <details><summary className="cursor-pointer text-xs font-medium">View sync history</summary>
          {!tracking.history.length && <p className="text-xs text-[var(--text-secondary)]">No runs recorded.</p>}
          {tracking.history.map(h => <p key={h.id} className="text-xs">{new Date(h.scheduledAtUtc).toLocaleString()} &middot; {h.status} {h.lastFailureCode}</p>)}
        </details>
        {!!tracking.engineers.length && <details>
          <summary className="cursor-pointer text-xs font-semibold">Manage engineer mapping</summary>
          <div className="my-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>Confirm the employee ID in Lystloc. Clear the field to remove a mapping.</span>
            {lystlocMode === 'live-readonly' && (
              <button type="button" className="hd-btn text-xs" onClick={() => setLoadDir(true)}>
                {lystlocDir.isFetching ? 'Loading Lystloc Directory...' : 'Load Lystloc Directory'}
              </button>
            )}
          </div>
          {lystlocDir.data?.employees?.length ? (
            <div className="mb-2 rounded border border-[var(--border)] bg-[var(--bg-secondary)] p-2 text-[11px]">
              <strong>Lystloc Directory ({lystlocDir.data.employees.length}):</strong>{' '}
              {lystlocDir.data.employees.map(emp => `${emp.empId} (${emp.name})`).join(', ')}
            </div>
          ) : null}
          {tracking.engineers.map(e => <form key={branchId + ':' + e.id + ':' + e.lystlocId}
            className="flex flex-wrap gap-2 items-center py-2 text-xs" onSubmit={event => {
              event.preventDefault();
              const externalId = String(new FormData(event.currentTarget).get('externalId') ?? '').trim() || null;
              if (externalId !== e.lystlocId && window.confirm('Update the Lystloc mapping for ' + e.displayName + '?'))
                mapping.mutate({ id: e.id, previous: e.lystlocId, externalId });
            }}>
            <label className="flex-1 min-w-0">{e.displayName}
              <input className="hd-input text-xs" name="externalId" maxLength={191} defaultValue={e.lystlocId ?? ''} placeholder="Lystloc employee ID (e.g. 0020)" />
            </label>
            <button className="hd-btn text-xs" disabled={mapping.isPending}>Save mapping</button>
          </form>)}
        </details>}
      </section>}
      <div className="hd-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">ERPNext Integration &amp; Sync Log</h2>
            <p className="text-xs text-[var(--text-warning)] font-medium">
              {statusQuery.data?.simulatedLabel ?? 'Simulated Prototype Adapter - Zero Live External API Calls'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="hd-btn text-xs"
              onClick={() => testConnMutation.mutate()}
              disabled={testConnMutation.isPending}
            >
              {testConnMutation.isPending ? 'Testing...' : 'Test Connection'}
            </button>
            <button
              type="button"
              className="hd-btn text-xs"
              onClick={() => syncMutation.mutate({ stream: 'all', incremental: true })}
              disabled={isAnySyncRunning}
            >
              {isAnySyncRunning ? 'Syncing...' : 'Incremental Sync'}
            </button>
            <button
              type="button"
              className="hd-btn hd-btn-primary text-xs"
              onClick={() => syncMutation.mutate({ stream: 'all', incremental: false })}
              disabled={isAnySyncRunning}
            >
              {isAnySyncRunning ? 'Syncing...' : 'Sync Now'}
            </button>
            <button
              type="button"
              className="hd-btn text-xs"
              onClick={() => setShowHistory(v => !v)}
            >
              {showHistory ? 'Hide Sync History' : 'View Sync History'}
            </button>
          </div>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5">
            <div className="text-[11px] text-[var(--text-secondary)]">Integration Mode</div>
            <div className="mt-0.5 font-semibold mono">{String(statusQuery.data?.mode?.erpnext ?? 'simulated')}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5">
            <div className="text-[11px] text-[var(--text-secondary)]">ERPNext Host</div>
            <div className="mt-0.5 font-semibold mono truncate">{cfg?.urlHost ?? 'Not configured'}</div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5">
            <div className="text-[11px] text-[var(--text-secondary)]">Authentication</div>
            <div className="mt-0.5 font-semibold">
              {cfg?.credentialsConfigured ? 'Credentials Configured (Redacted)' : 'Missing Credentials'}
            </div>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5">
            <div className="text-[11px] text-[var(--text-secondary)]">Connection Status</div>
            <div className="mt-0.5 font-semibold">
              {connResult ? (connResult.ok ? 'Reachable' : `Failed (${connResult.category ?? 'error'})`) : (cfg?.liveAuthorized ? 'Live Read-Only' : 'Simulated')}
            </div>
          </div>
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/70 p-2.5">
            <div className="text-[11px] text-emerald-800">Pricing Source</div>
            <div className="mt-0.5 font-semibold text-emerald-900">Local Pricing Enabled</div>
            <div className="text-[10px] text-emerald-700">Rate Card &amp; Price Book (ERPNext pricing sync off)</div>
          </div>
        </div>

        {connResult && (
          <div className={`rounded-lg border px-3 py-2 text-xs ${connResult.ok ? 'border-[var(--accent)] bg-[var(--bg-info)] text-[var(--accent-dark)]' : 'border-[var(--text-danger)] bg-[var(--bg-danger)] text-[var(--text-danger)]'}`}>
            {connResult.message}
          </div>
        )}

        {(statusQuery.data?.syncSummary ?? []).length > 0 && (
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
            {statusQuery.data!.syncSummary!.map(item => (
              <div key={item.entity} className="rounded-lg border border-[var(--border)] p-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="font-semibold">{item.label}</span>
                  <Badge tone={item.running ? 'info' : item.latest?.status === 'failed' ? 'danger' : item.latest?.status === 'success' ? 'success' : 'neutral'}>
                    {item.running ? 'Running' : item.latest?.status ?? 'Never'}
                  </Badge>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)]">
                  Fetched: <span className="mono">{item.latest?.recordsFetched ?? 0}</span> | +
                  <span className="mono">{item.latest?.createdCount ?? 0}</span> / ~
                  <span className="mono">{item.latest?.updatedCount ?? 0}</span> / skip{' '}
                  <span className="mono">{item.latest?.skippedCount ?? 0}</span>
                </div>
                <div className="text-[10px] text-[var(--text-secondary)] truncate">
                  Last OK: {item.lastSuccessAt ? new Date(item.lastSuccessAt).toLocaleString() : 'Never'}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Stream</th>
                <th className="py-2 pr-3">Last Success</th>
                <th className="py-2 pr-3">Last Attempt</th>
                <th className="py-2 pr-3">Snapshot</th>
                <th className="py-2 pr-3">Last Error</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {(statusQuery.data?.syncStates ?? []).map(s => (
                <tr key={s.stream} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 mono font-medium">{s.stream}</td>
                  <td className="py-2 pr-3 mono">{s.lastSuccessUtc ?? 'Never'}</td>
                  <td className="py-2 pr-3 mono">{s.lastAttemptUtc ?? 'Never'}</td>
                  <td className="py-2 pr-3">{s.snapshotRefreshed ? 'Refreshed' : 'Preserved'}</td>
                  <td className="py-2 pr-3 text-[var(--text-danger)]">{s.lastError ?? '-'}</td>
                  <td className="py-2">
                    {s.stream.startsWith('erpnext_') && (
                      <button type="button" className="hd-btn text-[11px]" onClick={() => syncMutation.mutate({ stream: s.stream, incremental: false })} disabled={isAnySyncRunning}>
                        {s.lastError ? 'Retry' : 'Sync'}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showHistory && (
        <div className="hd-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">Sync Run History ({logsQuery.data?.total ?? 0})</h3>
            <div className="flex flex-wrap gap-2 text-xs">
              <select className="hd-select w-40" value={entityFilter} onChange={e => setEntityFilter(e.target.value)} aria-label="Filter sync entity">
                <option value="">All Streams</option>
                <option value="erpnext_customers">Customers</option>
                <option value="erpnext_addresses">Addresses</option>
                <option value="erpnext_contacts">Contacts</option>
                <option value="erpnext_items">Items</option>
                <option value="erpnext_employees">Employees</option>
                <option value="erpnext_holidays">Holidays</option>
              </select>
              <select className="hd-select w-32" value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter sync status">
                <option value="">All Statuses</option>
                <option value="success">Success</option>
                <option value="failed">Failed</option>
                <option value="running">Running</option>
              </select>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Run #</th>
                  <th className="py-2 pr-3">Stream</th>
                  <th className="py-2 pr-3">Mode / Trigger</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Fetched / + / ~ / Skip / Fail</th>
                  <th className="py-2 pr-3">Started By</th>
                  <th className="py-2 pr-3">Notes / Error</th>
                  <th className="py-2">Action</th>
                </tr>
              </thead>
              <tbody>
                {(logsQuery.data?.items ?? []).map(row => (
                  <tr key={row.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2 pr-3 mono">#{row.id}</td>
                    <td className="py-2 pr-3 font-medium">{row.label}</td>
                    <td className="py-2 pr-3">{row.mode} / {row.trigger}</td>
                    <td className="py-2 pr-3">
                      <Badge tone={row.status === 'success' ? 'success' : row.status === 'failed' ? 'danger' : 'info'}>
                        {row.status}
                      </Badge>
                    </td>
                    <td className="py-2 pr-3 mono">
                      {row.recordsFetched} / {row.createdCount} / {row.updatedCount} / {row.skippedCount} / {row.failedCount}
                    </td>
                    <td className="py-2 pr-3">{row.triggeredByName ?? 'Scheduled'}</td>
                    <td className="py-2 pr-3 max-w-xs truncate text-[var(--text-secondary)]" title={row.message}>
                      {row.message || '-'}
                    </td>
                    <td className="py-2">
                      {row.canRetry && (
                        <button
                          type="button"
                          className="hd-btn text-[11px]"
                          onClick={() => retryMutation.mutate(row.id)}
                          disabled={isAnySyncRunning}
                        >
                          Retry Failed Sync
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

type AdminOptionItem = {
  id: string;
  listKey: string;
  value: string;
  sortOrder: number;
  isHidden: boolean;
  isLocked: boolean;
  lockReason: string | null;
  usedCount: number;
};

type AdminOptionList = {
  listKey: string;
  label: string;
  module: string;
  help: string;
  maxLength: number;
  items: AdminOptionItem[];
};

export function DropdownOptionsView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [selectedList, setSelectedList] = React.useState('ticketSources');
  const [newValue, setNewValue] = React.useState('');
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editingVal, setEditingVal] = React.useState('');

  const optionsQ = useQuery({
    queryKey: [branchId, 'admin-dropdown-options'],
    queryFn: () =>
      apiFetch<{
        lists: AdminOptionList[];
        fixed: Array<{ key: string; label: string; module: string; values: string[]; reason: string }>;
      }>(reqCtx, '/api/admin/options'),
  });

  const addMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/admin/options/${selectedList}`, {
        method: 'POST',
        body: JSON.stringify({ value: newValue }),
      }),
    onSuccess: () => {
      setNewValue('');
      notify('Dropdown option added', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-dropdown-options'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const patchMut = useMutation({
    mutationFn: (args: { id: string; value?: string; isHidden?: boolean }) =>
      apiFetch(reqCtx, `/api/admin/options/${args.id}`, {
        method: 'PUT',
        body: JSON.stringify({ value: args.value, isHidden: args.isHidden }),
      }),
    onSuccess: () => {
      setEditingId(null);
      notify('Dropdown option updated', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-dropdown-options'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const reorderMut = useMutation({
    mutationFn: (args: { listKey: string; ids: string[] }) =>
      apiFetch(reqCtx, `/api/admin/options/${args.listKey}/reorder`, {
        method: 'POST',
        body: JSON.stringify({ ids: args.ids }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [branchId, 'admin-dropdown-options'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const deleteMut = useMutation({
    mutationFn: (id: string) => apiFetch(reqCtx, `/api/admin/options/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      notify('Dropdown option deleted', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-dropdown-options'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const lists = optionsQ.data?.lists ?? [];
  const activeList = lists.find(l => l.listKey === selectedList) ?? lists[0];

  const moveItem = (idx: number, delta: number) => {
    if (!activeList) return;
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= activeList.items.length) return;
    const ids = activeList.items.map(i => i.id);
    const [moved] = ids.splice(idx, 1);
    ids.splice(nextIdx, 0, moved);
    reorderMut.mutate({ listKey: activeList.listKey, ids });
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <div className="hd-card p-3 space-y-1">
          <div className="px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Editable Lists
          </div>
          {lists.map(l => (
            <button
              key={l.listKey}
              type="button"
              onClick={() => {
                setSelectedList(l.listKey);
                setEditingId(null);
              }}
              className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs ${
                activeList?.listKey === l.listKey
                  ? 'bg-[var(--bg-info)] text-[var(--accent)] font-semibold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)]'
              }`}
            >
              <span>{l.label}</span>
              <span className="mono text-[10px]">{l.items.length}</span>
            </button>
          ))}
        </div>

        <div className="hd-card p-4 space-y-3">
          {activeList && (
            <>
              <div>
                <h2 className="text-base font-semibold">{activeList.label}</h2>
                <p className="text-xs text-[var(--text-secondary)]">
                  {activeList.module} — {activeList.help} (max {activeList.maxLength} chars)
                </p>
              </div>

              <form
                className="flex flex-wrap items-end gap-2"
                onSubmit={e => {
                  e.preventDefault();
                  addMut.mutate();
                }}
              >
                <div className="flex-1 min-w-[200px]">
                  <Field label="New option value" required>
                    <input
                      className="hd-input text-xs"
                      maxLength={activeList.maxLength}
                      value={newValue}
                      onChange={e => setNewValue(e.target.value)}
                      placeholder={`Add ${activeList.label.toLowerCase()}...`}
                    />
                  </Field>
                </div>
                <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={addMut.isPending}>
                  {addMut.isPending ? 'Adding...' : 'Add Option'}
                </button>
              </form>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                      <th className="py-2 pr-3">Value</th>
                      <th className="py-2 pr-3">Used In</th>
                      <th className="py-2 pr-3">State</th>
                      <th className="py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {activeList.items.map((item, idx) => (
                      <tr key={item.id} className="border-b border-[var(--border)] last:border-0">
                        <td className="py-2 pr-3 font-medium">
                          {editingId === item.id ? (
                            <div className="flex items-center gap-1.5">
                              <input
                                className="hd-input text-xs w-44"
                                value={editingVal}
                                onChange={e => setEditingVal(e.target.value)}
                                maxLength={activeList.maxLength}
                              />
                              <button
                                type="button"
                                className="hd-btn hd-btn-primary text-[11px]"
                                onClick={() => patchMut.mutate({ id: item.id, value: editingVal })}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="hd-btn text-[11px]"
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <span>{item.value}</span>
                          )}
                        </td>
                        <td className="py-2 pr-3 mono">{item.usedCount}</td>
                        <td className="py-2 pr-3">
                          <div className="flex flex-wrap gap-1">
                            {item.isLocked && (
                              <span title={item.lockReason ?? 'Locked by business rules'}>
                                <Badge tone="warning">Locked</Badge>
                              </span>
                            )}
                            {item.isHidden ? (
                              <Badge tone="neutral">Hidden</Badge>
                            ) : (
                              <Badge tone="success">Visible</Badge>
                            )}
                          </div>
                        </td>
                        <td className="py-2">
                          <div className="flex flex-wrap gap-1">
                            <button type="button" className="hd-btn text-[11px]" onClick={() => moveItem(idx, -1)} disabled={idx === 0}>
                              Up
                            </button>
                            <button type="button" className="hd-btn text-[11px]" onClick={() => moveItem(idx, 1)} disabled={idx === activeList.items.length - 1}>
                              Down
                            </button>
                            {!item.isLocked && (
                              <>
                                <button
                                  type="button"
                                  className="hd-btn text-[11px]"
                                  onClick={() => {
                                    setEditingId(item.id);
                                    setEditingVal(item.value);
                                  }}
                                >
                                  Rename
                                </button>
                                <button
                                  type="button"
                                  className="hd-btn text-[11px]"
                                  onClick={() => patchMut.mutate({ id: item.id, isHidden: !item.isHidden })}
                                >
                                  {item.isHidden ? 'Show' : 'Hide'}
                                </button>
                                {item.usedCount === 0 && (
                                  <button
                                    type="button"
                                    className="hd-btn text-[11px] text-[var(--text-danger)]"
                                    onClick={() => deleteMut.mutate(item.id)}
                                  >
                                    Delete
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      <div className="hd-card p-4 space-y-2">
        <h3 className="text-sm font-semibold">Fixed Workflow Lists (Read-Only)</h3>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          {(optionsQ.data?.fixed ?? []).map(f => (
            <div key={f.key} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 space-y-1">
              <div className="font-semibold">{f.label}</div>
              <div className="text-[11px] text-[var(--text-secondary)]">{f.reason}</div>
              <div className="text-[11px] mono">{f.values.join(', ')}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
