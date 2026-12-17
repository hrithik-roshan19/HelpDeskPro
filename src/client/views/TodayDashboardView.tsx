import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { TodayResponse } from '../lib/types.ts';

export function TodayDashboardView() {
  const { branchId, reqCtx, notify, can } = useAuth();
  const qc = useQueryClient();
  const [syncing, setSyncing] = useState(false);

  const todayQuery = useQuery({
    queryKey: [branchId, 'today'],
    queryFn: () => apiFetch<TodayResponse>(reqCtx, '/today.json'),
    enabled: Boolean(branchId),
  });

  const data = todayQuery.data;

  const handleSyncNow = async () => {
    setSyncing(true);
    try {
      const res = await apiFetch<{ success: boolean; error?: string; updated_tickets?: number }>(
        reqCtx,
        '/sync-status.json',
        { method: 'POST' },
      );
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify(
        res.error ? `Sync finished with warning: ${res.error}` : `Status sync completed (${res.updated_tickets ?? 0} updated)`,
        res.error ? 'warn' : 'ok',
      );
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Status sync failed', 'err');
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      <CommandCentrePanel />
      {can('reports:read') && <Performance />}
      <div className="hd-card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <div className="text-sm font-semibold">Today Dashboard ({data?.date ?? '...'})</div>
          <div className="text-xs text-[var(--text-secondary)]">
            {data?.fsm_sync.available
              ? data.fsm_sync.stale
                ? `Cached snapshot (stale) — last success ${data.fsm_sync.fetched_at ?? 'unknown'}`
                : `Cached snapshot up to date (${data.fsm_sync.fetched_at ?? 'ready'})`
              : 'Snapshot not synced yet — run background worker or click Sync Status Now'}
          </div>
          {data?.fsm_sync.last_error && (
            <div className="mt-1 text-xs text-[var(--text-danger)]">Last sync notice: {data.fsm_sync.last_error}</div>
          )}
        </div>
        <button type="button" disabled={syncing} onClick={handleSyncNow} className="hd-btn hd-btn-primary text-xs">
          {syncing ? 'Syncing…' : 'Sync Status Now'}
        </button>
      </div>

      {data && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
          {[
            ['New Today', data.new_today],
            ['SLA Breaching', data.counts.breaching],
            ['Due Today', data.counts.due_today],
            ['Revisits Due', data.counts.revisits],
            ['Open Blockers', data.counts.blockers],
            ['FSM Jobs Today', data.counts.fsm_jobs],
          ].map(([label, val]) => (
            <div key={String(label)} className="hd-card p-3.5">
              <div className="text-[11px] text-[var(--text-secondary)]">{label}</div>
              <div className="mt-1 text-xl font-semibold text-[var(--accent)]">{val}</div>
            </div>
          ))}
        </div>
      )}

      <div className="hd-card overflow-hidden">
        <div className="border-b border-[var(--border)] px-4 py-3 text-xs font-semibold uppercase text-[var(--text-secondary)]">
          Today's Work Orders ({data?.fsm_jobs.length ?? 0})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
              <tr>
                <th className="p-3">Work Order</th>
                <th className="p-3">Company</th>
                <th className="p-3">Summary</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Status</th>
                <th className="p-3">Technician</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(data?.fsm_jobs ?? []).map(w => (
                <tr key={w.record_id}>
                  <td className="p-3 mono font-medium text-[var(--accent)]">{w.name || w.record_id}</td>
                  <td className="p-3">{w.company}</td>
                  <td className="p-3 max-w-[260px] truncate">{w.summary}</td>
                  <td className="p-3">{w.priority}</td>
                  <td className="p-3">{w.status}</td>
                  <td className="p-3">{w.technician || '—'}</td>
                </tr>
              ))}
              {(data?.fsm_jobs ?? []).length === 0 && (
                <tr>
                  <td colSpan={6} className="p-6 text-center text-[var(--text-secondary)]">
                    No work orders for {data?.date ?? 'today'} in this branch yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

type PerformanceRow = {
  estimatedKm: number; routedKm: number; manualKm: number;
  engineer: string; category: string; previous: boolean; completed: number; perActiveDay: number;
  travel: number | null; response: number | null; onsite: number | null; firstFix: number | null;
  visits: { day: string; call: string; reason: string }[];
};

type PerformanceSettings = {
  minSample: number;
  defaultDays: 7 | 30 | 90 | 183;
  retentionDays: number;
  workingHoursOnly: boolean;
  lystlocLiveGpsEnabled: boolean;
};

function Performance() {
  const { branchId, reqCtx, notify, can } = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(30);
  const [search, setSearch] = useState('');
  const [minSampleInput, setMinSampleInput] = useState(5);
  const [defaultDaysInput, setDefaultDaysInput] = useState<7 | 30 | 90 | 183>(30);

  const settingsQuery = useQuery({
    queryKey: [branchId, 'performance-settings'],
    enabled: open && Boolean(branchId),
    queryFn: () => apiFetch<PerformanceSettings>(reqCtx, '/api/reports/performance/settings'),
  });

  useEffect(() => {
    if (settingsQuery.data) {
      setDays(settingsQuery.data.defaultDays);
      setDefaultDaysInput(settingsQuery.data.defaultDays);
      setMinSampleInput(settingsQuery.data.minSample);
    }
  }, [settingsQuery.data]);

  const saveSettingsMut = useMutation({
    mutationFn: () =>
      apiFetch<PerformanceSettings>(reqCtx, '/api/reports/performance/settings', {
        method: 'PUT',
        body: JSON.stringify({ minSample: minSampleInput, defaultDays: defaultDaysInput }),
      }),
    onSuccess: (d) => {
      notify('Performance settings updated', 'ok');
      setDays(d.defaultDays);
      void qc.invalidateQueries({ queryKey: [branchId, 'performance-settings'] });
      void qc.invalidateQueries({ queryKey: [branchId, 'performance'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const report = useQuery({
    queryKey: [branchId, 'performance', days], enabled: open && Boolean(branchId),
    queryFn: () => apiFetch<PerformanceRow[]>(reqCtx, '/api/reports/performance?days=' + days),
  });
  const minSample = settingsQuery.data?.minSample ?? 5;
  const rows = (report.data ?? []).filter(r => (r.engineer + ' ' + r.category).toLowerCase().includes(search.trim().toLowerCase()));
  const current = rows.filter(r => !r.previous);
  const total = current.reduce((n, r) => n + r.completed, 0);
  const previous = rows.filter(r => r.previous).reduce((n, r) => n + r.completed, 0);
  const today = new Date(new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'}));
  const months = Array.from({length: 6}, (_, i) => {
    const label = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 5 + i, 1)).toISOString().slice(0,7);
    return { label, count: current.reduce((n, r) => n + r.visits.filter(v => v.day.startsWith(label)).length, 0) };
  });
  const headers = ['Period', 'Engineer', 'Category', 'Completed', 'Jobs / active day', 'Travel min', 'Response min', 'On site min', 'First fix %', 'Claim km (estimated)', 'Claim km (road)', 'Claim km (manual)'];
  const fields = (r: PerformanceRow) => [r.previous ? 'Previous' : 'Current', r.engineer, r.category, r.completed, r.perActiveDay, r.travel, r.response, r.onsite, r.firstFix, r.estimatedKm, r.routedKm, r.manualKm];
  function download() {
    const csv = [headers, ...rows.map(fields)].map(row => row.map(v => {
      const cell = String(v ?? '').replace(/^[\s]*[=+@-]/, "'$&").replaceAll('"', '""');
      return '"' + cell + '"';
    }).join(',')).join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    link.download = 'engineer-performance.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  return <details className="hd-card p-4 space-y-3" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="font-semibold cursor-pointer">Engineer Performance</summary>
    <div className="flex flex-wrap gap-2">
      <select className="hd-select" aria-label="Performance period" value={days} onChange={e => setDays(Number(e.target.value))}>
        {[7,30,90,183].map(n => <option key={n} value={n}>Last {n} days vs previous {n} days</option>)}
      </select>
      <input className="hd-input" placeholder="Engineer or category" aria-label="Performance filter" value={search} onChange={e => setSearch(e.target.value)} />
      <button className="hd-btn" disabled={!rows.length} onClick={download}>Export CSV</button>
    </div>
    {rows.length > 0 && <div className="grid gap-2 sm:grid-cols-3 text-sm">
      <div className="hd-card p-3">Current completions <strong>{total}</strong></div>
      <div className="hd-card p-3">Previous completions <strong>{previous}</strong></div>
      <div className="hd-card p-3">Change <strong>{total > previous ? '+' : ''}{total - previous}</strong></div>
    </div>}
    {days === 183 && current.length > 0 && <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
      {months.map(m => <div key={m.label} className="text-xs">
        {m.label} &middot; {m.count} assignments
        <div className="h-2 rounded bg-[var(--bg-secondary)]">
          <div className="h-full rounded bg-[#0f6e56]" style={{width: (100 * m.count / Math.max(1, ...months.map(t => t.count))) + '%'}} />
        </div>
      </div>)}
    </div>}
    <p className="text-xs">
      Completed assignments by IST date. Medians and first fix rates require {minSample} valid sample(s).
      {settingsQuery.data && (
        <span className="ml-2 text-[var(--text-secondary)]">
          Retention: {settingsQuery.data.retentionDays}d | Working Hours Only: {settingsQuery.data.workingHoursOnly ? 'Yes (Mon–Sat IST)' : 'No'}
        </span>
      )}
    </p>
    {can('admin:write') && (
      <details className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 text-xs">
        <summary className="cursor-pointer font-medium">Performance Settings</summary>
        <div className="mt-2 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1">
            <span>Min samples (1–50)</span>
            <input
              type="number"
              min={1}
              max={50}
              className="hd-input w-24 text-xs"
              value={minSampleInput}
              onChange={e => setMinSampleInput(Math.max(1, Math.min(50, Number(e.target.value) || 5)))}
            />
          </label>
          <label className="flex flex-col gap-1">
            <span>Default period</span>
            <select
              className="hd-select w-32 text-xs"
              value={defaultDaysInput}
              onChange={e => setDefaultDaysInput(Number(e.target.value) as 7 | 30 | 90 | 183)}
            >
              {[7, 30, 90, 183].map(n => <option key={n} value={n}>{n} days</option>)}
            </select>
          </label>
          <button
            type="button"
            className="hd-btn hd-btn-primary text-xs"
            disabled={saveSettingsMut.isPending}
            onClick={() => saveSettingsMut.mutate()}
          >
            {saveSettingsMut.isPending ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </details>
    )}
    {report.isFetching ? 'Loading...' : report.isError ? 'Unable to load performance' : !rows.length ? 'No matching completions' :
      <div className="overflow-x-auto"><table className="text-xs w-full whitespace-nowrap">
        <thead><tr>{headers.map(h => <th className="p-2 text-left" key={h}>{h}</th>)}<th>Calls</th></tr></thead>
        <tbody>{rows.map((r,i) => <tr key={i}>{fields(r).map((v,j) => <td className="p-2" key={j}>{v ?? 'N/A'}</td>)}
          <td><details><summary>View calls</summary>{r.visits.map(v => <p key={v.call}>{v.day} &middot; {v.call} &middot; {v.reason || 'First fix'}</p>)}</details></td>
        </tr>)}</tbody>
      </table></div>}
  </details>;
}

function CommandCentrePanel() {
  const { branchId, reqCtx } = useAuth();
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [priority, setPriority] = useState('');

  const cmdQ = useQuery({
    queryKey: [branchId, 'command-centre', from, to, priority],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      if (priority) qs.set('priority', priority);
      return apiFetch<{
        range: { from: string; to: string; today: string };
        cards: Record<string, number>;
        engineers: { available: number; onSite: number; travelling: number; onLeave: number; assignedToday: number; completedToday: number };
      }>(reqCtx, `/api/dashboard/command?${qs.toString()}`);
    },
    enabled: Boolean(branchId),
  });

  const c = cmdQ.data?.cards;
  const eng = cmdQ.data?.engineers;

  return (
    <div className="hd-card p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold">Home Command Centre</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            {cmdQ.data ? `Window ${cmdQ.data.range.from} to ${cmdQ.data.range.to}` : 'Loading operational metrics...'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <input type="date" aria-label="Command From" className="hd-input w-36" value={from} onChange={e => setFrom(e.target.value)} />
          <input type="date" aria-label="Command To" className="hd-input w-36" value={to} onChange={e => setTo(e.target.value)} />
          <select aria-label="Command Priority" className="hd-select w-28" value={priority} onChange={e => setPriority(e.target.value)}>
            <option value="">All P1-P4</option>
            {['P1', 'P2', 'P3', 'P4'].map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
      </div>

      {c && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 text-xs">
          {[
            ['Total Logged', c.total],
            ['New', c.new],
            ['Open', c.open],
            ['Overdue', c.overdue],
            ['SLA Breached', c.slaBreached],
            ['Chargeable', c.chargeable],
            ['Scheduled Calls', c.scheduled],
            ['In Progress', c.inProgress],
            ['Completed Today', c.completedToday],
            ['Overdue Visits', c.overdueVisits],
            ['Pending Approval', c.pendingApproval],
            ['Pending Charges', c.pendingCharges],
          ].map(([label, val]) => (
            <div key={String(label)} className="rounded-lg bg-[var(--bg-secondary)] p-2.5">
              <div className="text-[10px] uppercase text-[var(--text-secondary)]">{label}</div>
              <div className="mt-0.5 text-base font-semibold text-[var(--accent)]">{val ?? 0}</div>
            </div>
          ))}
        </div>
      )}

      {eng && (
        <div className="flex flex-wrap gap-3 border-t border-[var(--border)] pt-2 text-xs text-[var(--text-secondary)]">
          <span>Engineers Available: <strong className="text-[var(--text-primary)]">{eng.available}</strong></span>
          <span>On Site: <strong className="text-[var(--text-primary)]">{eng.onSite}</strong></span>
          <span>Travelling: <strong className="text-[var(--text-primary)]">{eng.travelling}</strong></span>
          <span>On Leave: <strong className="text-[var(--text-primary)]">{eng.onLeave}</strong></span>
          <span>Assigned Today: <strong className="text-[var(--text-primary)]">{eng.assignedToday}</strong></span>
          <span>Completed Today: <strong className="text-[var(--text-primary)]">{eng.completedToday}</strong></span>
        </div>
      )}
    </div>
  );
}
