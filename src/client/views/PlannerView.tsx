import { Field } from '../components/ui/Primitives.tsx';
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDownloadBlob, apiFetch, todayIstDate } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { AgentRow, CallPlanRow, FsmDataResponse, PendingCallRow } from '../lib/types.ts';

const PLANNER_VISIBILITY_KEY = 'helpdesk_planner_visible';

export function PlannerView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const [planDate, setPlanDate] = useState(() => todayIstDate());
  const [plannerVisible, setPlannerVisible] = useState<boolean>(
    () => localStorage.getItem(PLANNER_VISIBILITY_KEY) !== '0',
  );

  const [summary, setSummary] = useState('');
  const [companyId, setCompanyId] = useState('');
  const [contactId, setContactId] = useState('');
  const [engineer, setEngineer] = useState('');
  const [timeFrom, setTimeFrom] = useState('10:00');
  const [timeTo, setTimeTo] = useState('12:00');
  const [notes, setNotes] = useState('');
  const [serviceForCall, setServiceForCall] = useState('');
  const [scheduleHint, setScheduleHint] = useState<string | null>(null);

  const plannerQuery = useQuery({
    queryKey: [branchId, 'planner', planDate],
    queryFn: () =>
      apiFetch<{ success: boolean; rows: CallPlanRow[] }>(reqCtx, `/planner.json?date=${encodeURIComponent(planDate)}`),
    enabled: Boolean(branchId),
  });

  const pendingQuery = useQuery({
    queryKey: [branchId, 'pending-calls'],
    queryFn: () =>
      apiFetch<{ success: boolean; pending: PendingCallRow[] }>(reqCtx, '/pending-calls.json'),
    enabled: Boolean(branchId),
  });

  const agentsQuery = useQuery({
    queryKey: [branchId, 'agents'],
    queryFn: () => apiFetch<AgentRow[]>(reqCtx, '/agents.json'),
    enabled: Boolean(branchId),
  });

  const fsmQuery = useQuery({
    queryKey: [branchId, 'fsm-data'],
    queryFn: () => apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json'),
    enabled: Boolean(branchId),
  });

  const togglePlanner = () => {
    const next = !plannerVisible;
    localStorage.setItem(PLANNER_VISIBILITY_KEY, next ? '1' : '0');
    setPlannerVisible(next);
  };

  const checkEngineerSchedule = async (name: string) => {
    if (!name) {
      setScheduleHint(null);
      return;
    }
    try {
      const sched = await apiFetch<{
        suggested?: { from: string; to: string };
        busy?: Array<{ from: string; to: string; summary: string }>;
      }>(
        reqCtx,
        `/engineer-schedule.json?names=${encodeURIComponent(name)}&date=${encodeURIComponent(planDate)}`,
      );
      if (sched.suggested) {
        setScheduleHint(
          `Next free slot for ${name}: ${sched.suggested.from}–${sched.suggested.to} (${sched.busy?.length ?? 0} busy slot(s))`,
        );
      }
    } catch {
      setScheduleHint(null);
    }
  };

  const handleAddPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!summary.trim()) {
      notify('Enter visit summary first.', 'warn');
      return;
    }
    const comp = fsmQuery.data?.companies.find(c => c.id === companyId);
    const cont = fsmQuery.data?.contacts.find(c => c.id === contactId);
    try {
      await apiFetch(reqCtx, '/planner.json', {
        method: 'POST',
        body: JSON.stringify({
          plan_date: planDate,
          summary: summary.trim(),
          company_id: companyId,
          company_name: comp?.name ?? '',
          contact_id: contactId,
          contact_name: cont?.name ?? '',
          address_id: comp?.service_address_id ?? '',
          address_text: comp?.address_text ?? '',
          engineers: engineer ? [engineer] : [],
          time_from: timeFrom,
          time_to: timeTo,
          notes,
        }),
      });
      setSummary('');
      setNotes('');
      await qc.invalidateQueries({ queryKey: [branchId, 'planner'] });
      await checkEngineerSchedule(engineer);
      notify('Scheduled call added to planner');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to save plan', 'err');
    }
  };

  const handleDeletePlan = async (id: number) => {
    try {
      await apiFetch(reqCtx, `/planner.json?id=${id}`, { method: 'DELETE' });
      await qc.invalidateQueries({ queryKey: [branchId, 'planner'] });
      notify('Removed plan row');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Delete failed', 'err');
    }
  };

  const handleConvertToCall = async (id: number) => {
    try {
      const svcId = serviceForCall || fsmQuery.data?.services[0]?.id || '';
      const res = await apiFetch<{ success: boolean; ticket_no?: string; created_locally?: boolean; error?: string }>(
        reqCtx,
        '/plan-to-call',
        {
          method: 'POST',
          body: JSON.stringify({ plan_id: id, service_id: svcId }),
        },
      );
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify(res.created_locally ? `Converted plan to ${res.ticket_no}` : res.error ?? 'Conversion note');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not convert plan', 'err');
    }
  };

  const contactsForCompany = (fsmQuery.data?.contacts ?? []).filter(c => !companyId || c.company_id === companyId);

  return (
    <div className="space-y-4">
      <div className="hd-card flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="planner-date" className="text-xs font-medium text-[var(--text-secondary)]">
            Plan Date (IST):
          </label>
          <input
            id="planner-date"
            type="date"
            className="hd-input w-auto"
            value={planDate}
            onChange={e => setPlanDate(e.target.value)}
          />
          <button type="button" onClick={togglePlanner} className="hd-btn text-xs">
            {plannerVisible ? 'Hide Call Planner' : 'Show Call Planner'}
          </button>
        </div>

        <button
          type="button"
          onClick={() => void apiDownloadBlob(reqCtx, '/export.csv?type=planner', `planner_${planDate}.csv`)}
          className="hd-btn text-xs"
        >
          Export Planner CSV
        </button>
      </div>

      {plannerVisible && (
        <>
          <form onSubmit={handleAddPlan} className="hd-card p-4 space-y-3">
            <h2 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Add Planned Visit</h2>
            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-4">
              <Field label="Visit summary" required>
                <input type="text"
                  className="hd-input md:col-span-2"
                  placeholder="Visit summary"
                  value={summary}
                  onChange={e => setSummary(e.target.value)}
                />
              </Field>
              <select
                aria-label="Plan company"
                className="hd-select"
                value={companyId}
                onChange={e => {
                  setCompanyId(e.target.value);
                  setContactId('');
                }}
              >
                <option value="">Company (optional)</option>
                {(fsmQuery.data?.companies ?? []).map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                aria-label="Plan contact"
                className="hd-select"
                value={contactId}
                onChange={e => setContactId(e.target.value)}
              >
                <option value="">Contact (optional)</option>
                {contactsForCompany.map(c => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 gap-2.5 md:grid-cols-5">
              <select
                aria-label="Plan engineer"
                className="hd-select"
                value={engineer}
                onChange={e => {
                  setEngineer(e.target.value);
                  void checkEngineerSchedule(e.target.value);
                }}
              >
                <option value="">Engineer</option>
                {(agentsQuery.data ?? []).map(a => (
                  <option key={a.name} value={a.name}>{a.name}</option>
                ))}
              </select>
              <input type="time" aria-label="Time from" className="hd-input" value={timeFrom} onChange={e => setTimeFrom(e.target.value)} />
              <input type="time" aria-label="Time to" className="hd-input" value={timeTo} onChange={e => setTimeTo(e.target.value)} />
              <input type="text" className="hd-input" placeholder="Notes" value={notes} onChange={e => setNotes(e.target.value)} />
              <button type="submit" className="hd-btn hd-btn-primary">
                Add to Plan
              </button>
            </div>

            {scheduleHint && <p className="text-xs text-[var(--text-info)]">{scheduleHint}</p>}
          </form>

          <div className="hd-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
              <span className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                Scheduled Visits ({plannerQuery.data?.rows.length ?? 0})
              </span>
              <select
                aria-label="Service used when converting plan"
                className="hd-select w-auto text-xs"
                value={serviceForCall}
                onChange={e => setServiceForCall(e.target.value)}
              >
                <option value="">Default Service for Convert</option>
                {(fsmQuery.data?.services ?? []).map(s => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[700px] text-left text-xs">
                <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
                  <tr>
                    <th className="p-3">Time</th>
                    <th className="p-3">Summary</th>
                    <th className="p-3">Company</th>
                    <th className="p-3">Engineers</th>
                    <th className="p-3">Carry</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {(plannerQuery.data?.rows ?? []).map(r => (
                    <tr key={r.id}>
                      <td className="p-3 mono">{r.time_from || '—'}–{r.time_to || '—'}</td>
                      <td className="p-3 font-medium">{r.summary}</td>
                      <td className="p-3">{r.company_name || '—'}</td>
                      <td className="p-3">{r.engineers.join(', ') || 'Unassigned'}</td>
                      <td className="p-3">{r.carry_count}</td>
                      <td className="p-3 space-x-2">
                        {!r.ticket_id && (
                          <button
                            type="button"
                            onClick={() => void handleConvertToCall(r.id)}
                            className="text-[var(--accent)] font-medium hover:underline"
                          >
                            Convert to Call
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void handleDeletePlan(r.id)}
                          className="text-[var(--text-danger)] hover:underline"
                        >
                          Remove
                        </button>
                      </td>
                    </tr>
                  ))}
                  {(plannerQuery.data?.rows ?? []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-[var(--text-secondary)]">
                        No planned calls for {planDate}.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      <div className="hd-card p-4">
        <h2 className="text-xs font-semibold uppercase text-[var(--text-secondary)] mb-2">
          Pending Unfinished Calls ({pendingQuery.data?.pending.length ?? 0})
        </h2>
        <div className="space-y-1.5 text-xs">
          {(pendingQuery.data?.pending ?? []).slice(0, 10).map(p => (
            <div key={p.local_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] px-3 py-2">
              <span>
                <strong className="mono text-[var(--accent)]">{p.ticket_no}</strong> · {p.company_name} — {p.summary}
              </span>
              <span className="text-[var(--text-secondary)]">{p.local_status} · {p.agent || 'Unassigned'}</span>
            </div>
          ))}
          {(pendingQuery.data?.pending ?? []).length === 0 && (
            <p className="text-[var(--text-secondary)]">No pending unclosed calls.</p>
          )}
        </div>
      </div>
    </div>
  );
}
