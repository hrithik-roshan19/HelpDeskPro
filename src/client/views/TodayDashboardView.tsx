import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { TodayResponse } from '../lib/types.ts';

export function TodayDashboardView() {
  const { branchId, reqCtx, notify } = useAuth();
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
          Cached Zoho FSM Work Orders ({data?.fsm_jobs.length ?? 0})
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
                    No cached Zoho work orders for {data?.date ?? 'today'} in this branch yet.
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
