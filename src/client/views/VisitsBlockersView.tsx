import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDownloadBlob, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { BlockerRow } from '../lib/types.ts';

export function VisitsBlockersView(props: { onSelectTicket: (localId: string) => void }) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'blockers' | 'visits'>('blockers');
  const [notes, setNotes] = useState<Record<number, string>>({});

  const blockersQuery = useQuery({
    queryKey: [branchId, 'blockers'],
    queryFn: () =>
      apiFetch<{
        success: boolean;
        open: BlockerRow[];
        stats: { open: number; cleared: number };
      }>(reqCtx, '/blockers.json'),
    enabled: Boolean(branchId),
  });

  const visitsQuery = useQuery({
    queryKey: [branchId, 'visits'],
    queryFn: () =>
      apiFetch<{
        success: boolean;
        kpis: {
          tickets_with_visits: number;
          total_visits: number;
          closed: number;
          first_time_fixed: number;
          ftfr: number | null;
          repeat_tickets: number;
          wasted_visits: number;
          wasted_cost: number;
          avg_visits: number;
        };
        watchlist: Array<{
          local_id: string;
          visits: number;
          last_visit: string;
          next_visit: string | null;
          ticket_no: string;
          company_name: string;
          summary: string;
          agent: string;
          priority: string;
        }>;
      }>(reqCtx, '/visits.json'),
    enabled: Boolean(branchId),
  });

  const handleResolve = async (id: number) => {
    try {
      await apiFetch(reqCtx, '/blocker-resolve', {
        method: 'POST',
        body: JSON.stringify({ id, note: notes[id] ?? 'Resolved' }),
      });
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify('Blocker resolved');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to resolve blocker', 'err');
    }
  };

  const kpis = visitsQuery.data?.kpis;

  return (
    <div className="space-y-4">
      <div className="hd-card flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('blockers')}
            className={['hd-btn text-xs', tab === 'blockers' ? 'hd-btn-primary' : ''].join(' ')}
          >
            Open Blockers ({blockersQuery.data?.open.length ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('visits')}
            className={['hd-btn text-xs', tab === 'visits' ? 'hd-btn-primary' : ''].join(' ')}
          >
            Visit Analytics ({kpis?.total_visits ?? 0})
          </button>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void apiDownloadBlob(reqCtx, '/export.csv?type=blockers', 'blockers.csv')}
            className="hd-btn text-xs"
          >
            Export Blockers CSV
          </button>
          <button
            type="button"
            onClick={() => void apiDownloadBlob(reqCtx, '/export.csv?type=visits', 'visits.csv')}
            className="hd-btn text-xs"
          >
            Export Visits CSV
          </button>
        </div>
      </div>

      {tab === 'blockers' && (
        <div className="hd-card p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
              Open Blockers ({blockersQuery.data?.open.length ?? 0})
            </h2>
            <span className="text-xs text-[var(--text-success)]">
              Cleared total: {blockersQuery.data?.stats.cleared ?? 0}
            </span>
          </div>

          {(blockersQuery.data?.open ?? []).map(b => (
            <div key={b.id} className="rounded-xl border border-[var(--border)] p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => props.onSelectTicket(b.local_id)}
                    className="mono font-semibold text-[var(--accent)] hover:underline"
                  >
                    {b.ticket_no || b.local_id}
                  </button>
                  <span className="font-medium">{b.company_name}</span>
                </div>
                <span className="rounded-full bg-[var(--bg-danger)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-danger)]">
                  {b.reason_label}
                </span>
              </div>
              {b.details && <p className="text-[var(--text-secondary)]">{b.details}</p>}
              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="text"
                  className="hd-input flex-1 text-xs"
                  placeholder="Resolution note..."
                  value={notes[b.id] ?? ''}
                  onChange={e => setNotes(prev => ({ ...prev, [b.id]: e.target.value }))}
                />
                <button type="button" onClick={() => void handleResolve(b.id)} className="hd-btn hd-btn-primary text-xs">
                  Resolve Blocker
                </button>
              </div>
            </div>
          ))}
          {(blockersQuery.data?.open ?? []).length === 0 && (
            <p className="text-xs text-[var(--text-secondary)]">No open blockers.</p>
          )}
        </div>
      )}

      {tab === 'visits' && (
        <div className="space-y-3">
          {kpis && (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
              {[
                ['Total Visits', kpis.total_visits],
                ['First-Time Fixed', kpis.first_time_fixed],
                ['Repeat Tickets', kpis.repeat_tickets],
                ['Wasted Visits', kpis.wasted_visits],
                ['FTF Rate', kpis.ftfr !== null ? `${kpis.ftfr}%` : '—'],
              ].map(([l, v]) => (
                <div key={String(l)} className="hd-card p-3.5">
                  <div className="text-[11px] text-[var(--text-secondary)]">{l}</div>
                  <div className="mt-1 text-lg font-semibold text-[var(--accent)]">{v}</div>
                </div>
              ))}
            </div>
          )}

          <div className="hd-card overflow-hidden">
            <div className="border-b border-[var(--border)] px-4 py-3 text-xs font-semibold uppercase text-[var(--text-secondary)]">
              Multi-Visit Watchlist ({visitsQuery.data?.watchlist.length ?? 0})
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Ticket</th>
                    <th className="p-3">Company</th>
                    <th className="p-3">Visits</th>
                    <th className="p-3">Last Visit</th>
                    <th className="p-3">Engineer</th>
                    <th className="p-3">Summary</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {(visitsQuery.data?.watchlist ?? []).map(v => (
                    <tr key={v.local_id}>
                      <td className="p-3">
                        <button
                          type="button"
                          onClick={() => props.onSelectTicket(v.local_id)}
                          className="mono font-medium text-[var(--accent)] hover:underline"
                        >
                          {v.ticket_no || v.local_id}
                        </button>
                      </td>
                      <td className="p-3">{v.company_name}</td>
                      <td className="p-3 font-semibold">{v.visits}</td>
                      <td className="p-3 mono">{v.last_visit}</td>
                      <td className="p-3">{v.agent || '—'}</td>
                      <td className="p-3 max-w-[260px] truncate">{v.summary}</td>
                    </tr>
                  ))}
                  {(visitsQuery.data?.watchlist ?? []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--text-secondary)]">
                        No open multi-visit tickets right now.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
