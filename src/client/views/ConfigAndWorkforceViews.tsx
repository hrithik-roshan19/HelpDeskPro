import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
              <td className="py-2 pr-3 mono">{e.erpnextEmployeeId ?? 'â€”'}</td>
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

export function ServiceZonesView() {
  const { branchId, reqCtx } = useAuth();
  const zonesQuery = useQuery({
    queryKey: [branchId, 'stageb-zones'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; zoneName: string; sortOrder: number; isActive: boolean }> }>(reqCtx, '/api/service-zones'),
  });

  return (
    <div className="hd-card p-4">
      <h2 className="text-base font-semibold mb-3">Service Zones</h2>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
        {(zonesQuery.data?.items ?? []).map(z => (
          <div key={z.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 flex items-center justify-between">
            <span className="font-medium">{z.zoneName}</span>
            <span className="rounded-full bg-[var(--bg-success)] px-2 py-0.5 text-[11px] text-[var(--text-success)]">
              {z.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
        ))}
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
              <td className="py-2 mono">{c.estHours ?? 'â€”'}h</td>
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
                <td className="py-2 pr-3">{s.businessHoursOnly ? 'Business Hours (IST)' : '24Ã—7 Configurable'}</td>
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
                <span className="mono">{h.isWorking ? `${h.startTime} â€“ ${h.endTime}` : 'Closed'}</span>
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

export function IntegrationsStatusView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const statusQuery = useQuery({
    queryKey: [branchId, 'stageb-integrations'],
    queryFn: () => apiFetch<{
      simulatedLabel: string;
      mode: Record<string, string | boolean>;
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
      recentEvents?: Array<{ id: string; eventType: string; status: string; attempts: number; lastErrorCode: string | null; createdAt: string }>;
    }>(reqCtx, '/api/integrations/status'),
  });

  const syncMutation = useMutation({
    mutationFn: (args: { stream?: string; incremental?: boolean }) =>
      apiFetch(reqCtx, '/api/integrations/erpnext/sync', {
        method: 'POST',
        body: JSON.stringify({ stream: args.stream ?? 'all', incremental: Boolean(args.incremental) }),
      }),
    onSuccess: () => {
      notify('ERPNext synchronization run completed', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'stageb-integrations'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="space-y-4">
      <div className="hd-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">Integration Status</h2>
            <p className="text-xs text-[var(--text-warning)] font-medium">
              {statusQuery.data?.simulatedLabel ?? 'Simulated Prototype Adapter â€” Zero Live External API Calls'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="hd-btn text-xs" onClick={() => syncMutation.mutate({ stream: 'all', incremental: true })} disabled={syncMutation.isPending}>
              {syncMutation.isPending ? 'Syncing...' : 'Incremental Sync'}
            </button>
            <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => syncMutation.mutate({ stream: 'all', incremental: false })} disabled={syncMutation.isPending}>
              {syncMutation.isPending ? 'Syncing...' : 'Run Full Simulated Sync'}
            </button>
          </div>
        </div>
        {statusQuery.data?.erpnextConfig && (
          <p className="mt-2 text-[11px] text-[var(--text-secondary)]">
            ERPNext Host: <span className="mono">{statusQuery.data.erpnextConfig.urlHost ?? 'Not configured'}</span> | Credentials:{' '}
            {statusQuery.data.erpnextConfig.credentialsConfigured ? 'Configured (redacted)' : 'Missing'} | Live Mode:{' '}
            {statusQuery.data.erpnextConfig.liveAuthorized ? 'Enabled' : 'Disabled (Simulated)'}
          </p>
        )}

        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Stream</th>
                <th className="py-2 pr-3">Last Success</th>
                <th className="py-2 pr-3">Snapshot</th>
                <th className="py-2">Last Error</th>
              </tr>
            </thead>
            <tbody>
              {(statusQuery.data?.syncStates ?? []).map(s => (
                <tr key={s.stream} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 mono font-medium">{s.stream}</td>
                  <td className="py-2 pr-3 mono">{s.lastSuccessUtc ?? 'Never'}</td>
                  <td className="py-2 pr-3">{s.snapshotRefreshed ? 'Refreshed' : 'Preserved'}</td>
                  <td className="py-2 pr-3 text-[var(--text-danger)]">{s.lastError ?? '-'}</td>
                  <td className="py-2">
                    <button type="button" className="hd-btn text-[11px]" onClick={() => syncMutation.mutate({ stream: s.stream, incremental: false })} disabled={syncMutation.isPending}>
                      {s.lastError ? 'Retry' : 'Sync'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
