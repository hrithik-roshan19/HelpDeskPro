import { Field } from '../components/ui/Primitives.tsx';
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { AmcContract, FeedbackResponse, FsmDataResponse, FsmFeedbackResponse } from '../lib/types.ts';

export function AmcView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const [companyId, setCompanyId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contractRef, setContractRef] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [coveredProducts, setCoveredProducts] = useState('');
  const [visitsIncluded, setVisitsIncluded] = useState(4);
  const [reportId, setReportId] = useState<string | null>(null);

  const amcQuery = useQuery({
    queryKey: [branchId, 'amc-all'],
    queryFn: () => apiFetch<{ success: boolean; amc: AmcContract[] }>(reqCtx, '/amc.json'),
    enabled: Boolean(branchId),
  });

  const fsmQuery = useQuery({
    queryKey: [branchId, 'fsm-data'],
    queryFn: () => apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json'),
    enabled: Boolean(branchId),
  });

  const reportQuery = useQuery({
    queryKey: [branchId, 'amc-report', reportId],
    queryFn: () =>
      apiFetch<{
        success: boolean;
        contract: AmcContract;
        summary: { total: number; closed: number; open: number };
      }>(reqCtx, `/amc.json?report=${encodeURIComponent(reportId!)}`),
    enabled: Boolean(branchId && reportId),
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const comp = fsmQuery.data?.companies.find(c => c.id === companyId);
    const name = companyName.trim() || comp?.name || '';
    if (!name || !startDate || !endDate) {
      notify('Company name, start date, and end date are required.', 'warn');
      return;
    }
    try {
      await apiFetch(reqCtx, '/amc.json', {
        method: 'POST',
        body: JSON.stringify({
          company_id: companyId,
          company_name: name,
          contract_ref: contractRef,
          start_date: startDate,
          end_date: endDate,
          covered_products: coveredProducts,
          visits_included: visitsIncluded,
        }),
      });
      setContractRef('');
      setCoveredProducts('');
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify('AMC contract saved');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to save AMC contract', 'err');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(reqCtx, `/amc.json?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
      if (reportId === id) setReportId(null);
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify('AMC contract removed');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Delete failed', 'err');
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSave} className="hd-card p-4 space-y-3">
        <h2 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Add AMC Contract</h2>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
          <select
            aria-label="AMC company"
            className="hd-select"
            value={companyId}
            onChange={e => {
              setCompanyId(e.target.value);
              const c = fsmQuery.data?.companies.find(x => x.id === e.target.value);
              if (c) setCompanyName(c.name);
            }}
          >
            <option value="">Select company (or type below)</option>
            {(fsmQuery.data?.companies ?? []).map(c => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <Field label="Company name" required={!companyId}>
            <input type="text"
              className="hd-input"
              placeholder="Company name"
              value={companyName}
              onChange={e => setCompanyName(e.target.value)}
            />
          </Field>
          <input
            type="text"
            className="hd-input"
            placeholder="Contract Ref (e.g. AMC-2026-01)"
            value={contractRef}
            onChange={e => setContractRef(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
          <Field label="Start date" required>
            <input type="date" aria-label="Start date" className="hd-input" value={startDate} onChange={e => setStartDate(e.target.value)} />
          </Field>
          <Field label="End date" required>
            <input type="date" aria-label="End date" className="hd-input" value={endDate} onChange={e => setEndDate(e.target.value)} />
          </Field>
          <input
            type="text"
            className="hd-input md:col-span-2"
            placeholder="Covered products (e.g. Printers, CCTV)"
            value={coveredProducts}
            onChange={e => setCoveredProducts(e.target.value)}
          />
          <input
            type="number"
            min={0}
            aria-label="Included visits"
            className="hd-input"
            value={visitsIncluded}
            onChange={e => setVisitsIncluded(Number(e.target.value) || 0)}
          />
        </div>
        <button type="submit" className="hd-btn hd-btn-primary text-xs">
          Save AMC Contract
        </button>
      </form>

      <div className="hd-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
              <tr>
                <th className="p-3">Ref</th>
                <th className="p-3">Company</th>
                <th className="p-3">Term</th>
                <th className="p-3">Products</th>
                <th className="p-3">Usage</th>
                <th className="p-3">Status</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {(amcQuery.data?.amc ?? []).map(a => (
                <tr key={a.id}>
                  <td className="p-3 mono font-medium">{a.contract_ref || `AMC-${a.id}`}</td>
                  <td className="p-3">{a.company_name}</td>
                  <td className="p-3 mono">{a.start_date} → {a.end_date}</td>
                  <td className="p-3">{a.covered_products || '—'}</td>
                  <td className="p-3">{a.used_calls ?? 0} / {a.visits_included ?? 0}</td>
                  <td className="p-3 font-medium">{a.status}</td>
                  <td className="p-3 space-x-2">
                    <button type="button" onClick={() => setReportId(a.id)} className="text-[var(--accent)] hover:underline">
                      Report
                    </button>
                    <button type="button" onClick={() => void handleDelete(a.id)} className="text-[var(--text-danger)] hover:underline">
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
              {(amcQuery.data?.amc ?? []).length === 0 && (
                <tr>
                  <td colSpan={7} className="p-6 text-center text-[var(--text-secondary)]">
                    No AMC contracts yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {reportQuery.data && (
        <div className="hd-card p-4 text-xs space-y-2">
          <div className="flex items-center justify-between">
            <strong>Utilization Report: {reportQuery.data.contract.company_name}</strong>
            <button type="button" onClick={() => setReportId(null)} className="hd-btn text-xs py-1">
              Dismiss
            </button>
          </div>
          <p>
            Total calls: {reportQuery.data.summary.total} · Closed: {reportQuery.data.summary.closed} · Open:{' '}
            {reportQuery.data.summary.open}
          </p>
        </div>
      )}
    </div>
  );
}

export function FeedbackView(props: { onSelectTicket: (localId: string) => void }) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'ours' | 'fsm'>('ours');

  const fbQuery = useQuery({
    queryKey: [branchId, 'feedback'],
    queryFn: () => apiFetch<FeedbackResponse>(reqCtx, '/feedback.json'),
    enabled: Boolean(branchId),
  });

  const fsmFbQuery = useQuery({
    queryKey: [branchId, 'fsm-feedback'],
    queryFn: () => apiFetch<FsmFeedbackResponse>(reqCtx, '/fsm-feedback.json'),
    enabled: Boolean(branchId),
  });

  const handlePullFsmFeedback = async () => {
    try {
      const res = await apiFetch<{ success: boolean; stored?: number; error?: string }>(
        reqCtx,
        '/fsm-feedback.json',
        { method: 'POST' },
      );
      await qc.invalidateQueries({ queryKey: [branchId, 'fsm-feedback'] });
      notify(res.success ? `Refreshed ${res.stored ?? 0} service report rating(s)` : res.error ?? 'Failed', res.success ? 'ok' : 'err');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Sync failed', 'err');
    }
  };

  const stats = fbQuery.data?.stats;

  return (
    <div className="space-y-4">
      <div className="hd-card flex flex-wrap items-center justify-between gap-2 p-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('ours')}
            className={['hd-btn text-xs', tab === 'ours' ? 'hd-btn-primary' : ''].join(' ')}
          >
            Our Feedback ({stats?.responses ?? 0})
          </button>
          <button
            type="button"
            onClick={() => setTab('fsm')}
            className={['hd-btn text-xs', tab === 'fsm' ? 'hd-btn-primary' : ''].join(' ')}
          >
            FSM Comparison ({fsmFbQuery.data?.comparison.length ?? 0})
          </button>
        </div>
        {tab === 'fsm' && (
          <button type="button" onClick={handlePullFsmFeedback} className="hd-btn hd-btn-primary text-xs">
            Refresh Service Ratings
          </button>
        )}
      </div>

      {tab === 'ours' && stats && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[
              ['Responses', `${stats.responses} / ${stats.sent}`],
              ['Response Rate', `${stats.response_rate}%`],
              ['Avg Rating', stats.avg_overall ?? '—'],
              ['CSAT (4-5★)', stats.csat !== null ? `${stats.csat}%` : '—'],
            ].map(([l, v]) => (
              <div key={String(l)} className="hd-card p-3.5">
                <div className="text-[11px] text-[var(--text-secondary)]">{l}</div>
                <div className="mt-1 text-lg font-semibold text-[var(--accent)]">{v}</div>
              </div>
            ))}
          </div>

          <div className="hd-card p-4 space-y-2 text-xs">
            <h2 className="font-semibold uppercase text-[var(--text-secondary)]">Received Responses</h2>
            {(fbQuery.data?.received ?? []).map(r => (
              <div key={r.id} className="rounded-lg border border-[var(--border)] p-2.5 flex flex-wrap justify-between gap-2">
                <div>
                  <button
                    type="button"
                    onClick={() => props.onSelectTicket(r.local_id)}
                    className="mono font-semibold text-[var(--accent)] hover:underline"
                  >
                    {r.ticket_no || r.local_id}
                  </button>
                  {' · '}
                  <strong>{r.company_name}</strong>
                  {r.comments && <div className="text-[var(--text-secondary)] mt-0.5">{r.comments}</div>}
                </div>
                <div className="text-right">
                  <div className="font-semibold">{r.overall}★</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{r.source || 'link'}</div>
                </div>
              </div>
            ))}
            {(fbQuery.data?.received ?? []).length === 0 && (
              <p className="text-[var(--text-secondary)]">No feedback responses yet.</p>
            )}
          </div>
        </div>
      )}

      {tab === 'fsm' && (
        <div className="hd-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
                <tr>
                  <th className="p-3">Ticket</th>
                  <th className="p-3">Company</th>
                  <th className="p-3">Ours</th>
                  <th className="p-3">Service Report</th>
                  <th className="p-3">Mismatch</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {(fsmFbQuery.data?.comparison ?? []).map(c => (
                  <tr key={c.local_id}>
                    <td className="p-3 mono text-[var(--accent)]">{c.ticket_no || c.local_id}</td>
                    <td className="p-3">{c.company_name}</td>
                    <td className="p-3">{c.our_rating ? `${c.our_rating}★` : '—'}</td>
                    <td className="p-3">{c.fsm_rating ? `${c.fsm_rating}★` : '—'}</td>
                    <td className="p-3">
                      {c.mismatch ? (
                        <span className="rounded bg-[var(--bg-danger)] px-2 py-0.5 text-[10px] font-semibold text-[var(--text-danger)]">
                          Gap {c.gap}
                        </span>
                      ) : (
                        'Aligned'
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
