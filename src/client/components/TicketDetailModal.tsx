import { Field, formatInr } from './ui/Primitives.tsx';
import { RecordSidebar } from './RecordSidebar.tsx';
import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDownloadBlob, apiFetch, todayIstDate } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { AgentRow, ChargesResponse, FsmDataResponse, TicketDetailResponse } from '../lib/types.ts';

export function TicketDetailModal(props: {
  localId: string | null;
  onClose: () => void;
  onDeleted: () => void;
  onEditDraft?: () => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const detailQuery = useQuery({
    queryKey: [branchId, 'ticket-detail', props.localId],
    queryFn: () =>
      apiFetch<TicketDetailResponse>(reqCtx, `/ticket-detail.json?id=${encodeURIComponent(props.localId!)}`),
    enabled: Boolean(branchId && props.localId),
  });

  const agentsQuery = useQuery({
    queryKey: [branchId, 'agents'],
    queryFn: () => apiFetch<AgentRow[]>(reqCtx, '/agents.json'),
    enabled: Boolean(branchId && props.localId),
  });

  const fsmQuery = useQuery({
    queryKey: [branchId, 'fsm-data'],
    queryFn: () => apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json'),
    enabled: Boolean(branchId && props.localId),
  });

  const chargesQuery = useQuery({
    queryKey: [branchId, 'charges', props.localId],
    queryFn: () =>
      apiFetch<ChargesResponse>(reqCtx, `/charges.json?id=${encodeURIComponent(props.localId!)}`),
    enabled: Boolean(branchId && props.localId),
  });

  const detail = detailQuery.data?.ticket;
  const isDraft = detail?.zoho?.status === 'draft';

  const [nextStatus, setNextStatus] = useState('open');
  const [statusNote, setStatusNote] = useState('');
  const [assignEng, setAssignEng] = useState('');
  const [assignDate, setAssignDate] = useState(() => todayIstDate());
  const [assignFrom, setAssignFrom] = useState('10:00');
  const [assignTo, setAssignTo] = useState('12:00');
  const [pushFsm, setPushFsm] = useState(true);

  const [visitOutcome, setVisitOutcome] = useState<'completed' | 'partial' | 'not_started' | 'cancelled'>('completed');
  const [visitReason, setVisitReason] = useState('power_unavailable');
  const [visitNotes, setVisitNotes] = useState('');
  const [blockerNotes, setBlockerNotes] = useState<Record<number, string>>({});

  const [generatedLink, setGeneratedLink] = useState<string | null>(null);
  const [phoneRating, setPhoneRating] = useState(5);
  const [phoneEngRating, setPhoneEngRating] = useState(5);
  const [phoneResolved, setPhoneResolved] = useState<'yes' | 'partly' | 'no'>('yes');
  const [phoneComments, setPhoneComments] = useState('');
  const [alsoFsmDel, setAlsoFsmDel] = useState(false);

  useEffect(() => {
    if (detail) {
      setNextStatus(detail.local_status || 'open');
      setAssignEng(detail.ticket.assigned_agent || '');
      setGeneratedLink(null);
    }
  }, [detail]);

  if (!props.localId) return null;

  const refreshAll = async () => {
    await qc.invalidateQueries({ queryKey: [branchId] });
  };

  const handleStatusChange = async () => {
    try {
      const res = await apiFetch<{ success: boolean; error?: string; needs_feedback?: boolean }>(
        reqCtx,
        '/ticket-status',
        {
          method: 'POST',
          body: JSON.stringify({ local_id: props.localId, status: nextStatus, note: statusNote }),
        },
      );
      if (!res.success) {
        notify(res.error ?? 'Could not update status', 'warn');
        return;
      }
      setStatusNote('');
      await refreshAll();
      notify(`Updated status to ${nextStatus}`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Status update failed', 'err');
    }
  };

  const handleAssign = async () => {
    if (!assignEng) {
      notify('Select an engineer first.', 'warn');
      return;
    }
    try {
      const res = await apiFetch<{ success: boolean; fsm_pushed?: boolean; error?: string }>(
        reqCtx,
        '/assign-engineer',
        {
          method: 'POST',
          body: JSON.stringify({
            local_id: props.localId,
            engineers: [assignEng],
            push_fsm: pushFsm,
            date: assignDate,
            time_from: assignFrom,
            time_to: assignTo,
          }),
        },
      );
      await refreshAll();
      notify(`Assigned ${assignEng}`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Assignment failed', 'err');
    }
  };

  const handleVisitLog = async () => {
    try {
      const res = await apiFetch<{ success: boolean; error?: string; needs_feedback?: boolean }>(
        reqCtx,
        '/visit-outcome',
        {
          method: 'POST',
          body: JSON.stringify({
            local_id: props.localId,
            outcome: visitOutcome,
            reason_code: visitOutcome === 'completed' || visitOutcome === 'cancelled' ? '' : visitReason,
            notes: visitNotes,
            engineer: assignEng || detail?.ticket.assigned_agent || '',
            visit_date: todayIstDate(),
          }),
        },
      );
      if (!res.success) {
        notify(res.error ?? 'Visit update rejected', 'warn');
        return;
      }
      setVisitNotes('');
      await refreshAll();
      notify(res.needs_feedback ? 'Visit completed — feedback recommended before closing.' : 'Visit logged');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Could not log visit', 'err');
    }
  };

  const handleResolveBlocker = async (id: number) => {
    try {
      const note = blockerNotes[id] ?? 'Resolved';
      await apiFetch(reqCtx, '/blocker-resolve', {
        method: 'POST',
        body: JSON.stringify({ id, note }),
      });
      await refreshAll();
      notify('Blocker resolved');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to resolve blocker', 'err');
    }
  };

  const handleGenerateFeedbackLink = async () => {
    try {
      const res = await apiFetch<{ success: boolean; url?: string; token?: string }>(
        reqCtx,
        '/feedback.json',
        {
          method: 'POST',
          body: JSON.stringify({ local_id: props.localId }),
        },
      );
      if (res.token) {
        setGeneratedLink(`${window.location.origin}/feedback?t=${encodeURIComponent(res.token)}`);
        await refreshAll();
        notify('Feedback link generated');
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to generate link', 'err');
    }
  };

  const handlePhoneFeedback = async () => {
    try {
      const res = await apiFetch<{ success: boolean; error?: string }>(reqCtx, '/feedback-record', {
        method: 'POST',
        body: JSON.stringify({
          local_id: props.localId,
          overall: phoneRating,
          engineer: phoneEngRating,
          resolved: phoneResolved,
          comments: phoneComments,
          engineer_name: detail?.ticket.assigned_agent ?? '',
        }),
      });
      if (!res.success) {
        notify(res.error ?? 'Could not record feedback', 'warn');
        return;
      }
      setPhoneComments('');
      await refreshAll();
      notify('Recorded phone feedback');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to record feedback', 'err');
    }
  };

  const handleDelete = async () => {
    try {
      await apiFetch(reqCtx, '/ticket-delete', {
        method: 'POST',
        body: JSON.stringify({ local_id: props.localId, also_fsm: alsoFsmDel }),
      });
      await refreshAll();
      notify('Ticket deleted & archived');
      props.onDeleted();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Delete failed', 'err');
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Ticket Details"
      className="fixed inset-0 z-50 flex items-start justify-end bg-black/45 p-0 md:p-4 overflow-y-auto"
    >
      <div className="w-full max-w-3xl bg-[var(--bg-primary)] md:rounded-2xl shadow-2xl border border-[var(--border)] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-3.5 bg-[var(--bg-secondary)]">
          <div>
            <div className="flex items-center gap-2">
              <span className="mono font-semibold text-sm text-[var(--accent)]">
                {detail?.ticket.ticket_id ?? props.localId}
              </span>
              {detail && (
                <span className="rounded-full bg-[var(--bg-info)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent-dark)]">
                  {isDraft ? 'Draft' : detail.local_status}
                </span>
              )}
              {detail?.zoho?.record_uid && (
                <span className="mono rounded bg-white px-2 py-0.5 text-[11px] border border-[var(--border)]">
                  WO {detail.zoho.record_uid}
                </span>
              )}
            </div>
            <div className="text-xs text-[var(--text-secondary)]">
              {detail?.ticket.company} · {detail?.ticket.full_name}{' '}
              {detail?.ticket.phone ? `(${detail.ticket.phone})` : ''}
            </div>
          </div>
          <button type="button" onClick={props.onClose} className="hd-btn text-xs py-1">
            Close
          </button>
        </div>

        {detailQuery.isLoading && <div className="p-6 text-sm text-[var(--text-secondary)]">Loading ticket…</div>}

        {detail && (
          <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
            <div className="rounded-xl bg-[var(--bg-secondary)] p-3 text-xs space-y-1">
              <div className="font-medium text-[var(--text-primary)] whitespace-pre-wrap">{detail.ticket.summary}</div>
              <div className="text-[var(--text-secondary)] flex flex-wrap gap-3 pt-1">
                <span>Priority: {detail.ticket.priority}</span>
                <span>Service: {detail.ticket.service || 'N/A'}</span>
                <span>Agent: {detail.ticket.assigned_agent || 'Unassigned'}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Status &amp; Gate</h3>
                <select
                  aria-label="Ticket status"
                  className="hd-select text-xs"
                  value={nextStatus}
                  onChange={e => setNextStatus(e.target.value)}
                >
                  <option value="open">Open</option>
                  <option value="in_progress">In Progress</option>
                  <option value="pending">Pending</option>
                  <option value="completed">Completed</option>
                  <option value="cancelled">Cancelled</option>
                  <option value="closed">Closed</option>
                </select>
                <Field label="Status note" required={nextStatus === 'closed' && !detail.feedback?.submitted_at}>
                  <input
                    type="text"
                    className="hd-input text-xs"
                    value={statusNote}
                    onChange={e => setStatusNote(e.target.value)}
                    placeholder="Note (required >= 10 chars when closing without feedback)"
                  />
                </Field>
                <button type="button" onClick={handleStatusChange} className="hd-btn hd-btn-primary w-full text-xs">
                  Save Status
                </button>
              </div>

              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Engineer Assignment</h3>
                <Field label="Engineer" required>
                  <select
                    aria-label="Assign engineer"
                    className="hd-select text-xs"
                    value={assignEng}
                    onChange={e => setAssignEng(e.target.value)}
                  >
                    <option value="">Select engineer</option>
                    {(agentsQuery.data ?? []).map(a => (
                      <option key={a.name} value={a.name}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-3 gap-1.5">
                  <input type="date" className="hd-input text-xs" value={assignDate} onChange={e => setAssignDate(e.target.value)} />
                  <input type="time" className="hd-input text-xs" value={assignFrom} onChange={e => setAssignFrom(e.target.value)} />
                  <input type="time" className="hd-input text-xs" value={assignTo} onChange={e => setAssignTo(e.target.value)} />
                </div>
                <label className="flex items-center gap-2 text-xs">
                  <input type="checkbox" checked={pushFsm} onChange={e => setPushFsm(e.target.checked)} />
                  Book appointment slot
                </label>
                <button type="button" onClick={handleAssign} className="hd-btn hd-btn-primary w-full text-xs">
                  Assign Engineer
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Log Visit ({detail.visits.length})
                </h3>
                <Field label="Visit outcome" required>
                  <select
                    aria-label="Visit outcome"
                    className="hd-select text-xs"
                    value={visitOutcome}
                    onChange={e => setVisitOutcome(e.target.value as 'completed' | 'partial' | 'not_started' | 'cancelled')}
                  >
                    <option value="completed">Completed</option>
                    <option value="partial">Partial (Opens Blocker)</option>
                    <option value="not_started">Could Not Start (Opens Blocker)</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </Field>
                {(visitOutcome === 'partial' || visitOutcome === 'not_started') && (
                  <Field label="Reason" required>
                    <select className="hd-select text-xs" value={visitReason} onChange={e => setVisitReason(e.target.value)}>
                      <option value="power_unavailable">Power unavailable</option>
                      <option value="material_unavailable">Material / parts unavailable</option>
                      <option value="contact_absent">Contact absent</option>
                      <option value="access_denied">Access denied</option>
                      <option value="customer_postponed">Customer postponed</option>
                      <option value="other">Other</option>
                    </select>
                  </Field>
                )}
                <Field label="Visit notes" required={visitOutcome === 'partial' || visitOutcome === 'not_started'}>
                  <textarea
                    className="hd-textarea text-xs min-h-[54px]"
                    value={visitNotes}
                    onChange={e => setVisitNotes(e.target.value)}
                    placeholder="Visit notes (at least 5 characters for partial or blocked visits)"
                  />
                </Field>
                <button type="button" onClick={handleVisitLog} className="hd-btn hd-btn-primary w-full text-xs">
                  Record Visit
                </button>
              </div>

              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">
                  Blockers ({detail.blockers.length})
                </h3>
                {detail.blockers.length === 0 && (
                  <p className="text-xs text-[var(--text-secondary)]">No blockers recorded for this ticket.</p>
                )}
                {detail.blockers.map(b => (
                  <div key={b.id} className="rounded-lg border border-[var(--border)] p-2 text-xs space-y-1.5">
                    <div className="flex justify-between font-medium">
                      <span>{b.reason_label}</span>
                      <span className={b.status === 'open' ? 'text-[var(--text-danger)]' : 'text-[var(--text-success)]'}>
                        {b.status}
                      </span>
                    </div>
                    {b.details && <p className="text-[var(--text-secondary)]">{b.details}</p>}
                    {b.status === 'open' && (
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          className="hd-input text-xs"
                          placeholder="Resolution note"
                          value={blockerNotes[b.id] ?? ''}
                          onChange={e => setBlockerNotes(p => ({ ...p, [b.id]: e.target.value }))}
                        />
                        <button type="button" onClick={() => void handleResolveBlocker(b.id)} className="hd-btn text-xs py-1">
                          Resolve
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Customer Feedback</h3>
                {detail.feedback?.submitted_at ? (
                  <div className="rounded-lg bg-[var(--bg-info)] p-2.5 text-xs space-y-1">
                    <div className="font-semibold">
                      Overall: {detail.feedback.overall}/5 · Resolved: {detail.feedback.resolved || 'n/a'}
                    </div>
                    {detail.feedback.comments && <p>{detail.feedback.comments}</p>}
                  </div>
                ) : (
                  <>
                    <button type="button" onClick={handleGenerateFeedbackLink} className="hd-btn w-full text-xs">
                      Generate Shareable Feedback Link
                    </button>
                    {generatedLink && (
                      <input type="text" readOnly className="hd-input mono text-[11px]" value={generatedLink} />
                    )}
                    <div className="border-t border-[var(--border)] pt-2 space-y-1.5">
                      <div className="text-[11px] font-medium text-[var(--text-secondary)]">Or record phone feedback</div>
                      <div className="grid grid-cols-3 gap-1.5">
                        <select className="hd-select text-xs" value={phoneRating} onChange={e => setPhoneRating(Number(e.target.value))}>
                          {[5, 4, 3, 2, 1].map(n => (
                            <option key={n} value={n}>Overall {n}★</option>
                          ))}
                        </select>
                        <select className="hd-select text-xs" value={phoneEngRating} onChange={e => setPhoneEngRating(Number(e.target.value))}>
                          {[5, 4, 3, 2, 1].map(n => (
                            <option key={n} value={n}>Eng {n}★</option>
                          ))}
                        </select>
                        <select className="hd-select text-xs" value={phoneResolved} onChange={e => setPhoneResolved(e.target.value as 'yes' | 'partly' | 'no')}>
                          <option value="yes">Resolved</option>
                          <option value="partly">Partly</option>
                          <option value="no">No</option>
                        </select>
                      </div>
                      <input
                        type="text"
                        className="hd-input text-xs"
                        placeholder="Phone feedback comment"
                        value={phoneComments}
                        onChange={e => setPhoneComments(e.target.value)}
                      />
                      <button type="button" onClick={handlePhoneFeedback} className="hd-btn hd-btn-primary w-full text-xs">
                        Save Phone Feedback
                      </button>
                    </div>
                  </>
                )}
              </div>

              <div className="hd-card p-3.5 space-y-2.5">
                <h3 className="text-xs font-semibold uppercase text-[var(--text-secondary)]">Charges &amp; Attachments</h3>
                {chargesQuery.data && (
                  <div className="rounded-lg bg-[var(--bg-secondary)] p-2.5 text-xs space-y-1">
                    <div className="flex justify-between">
                      <span>Subtotal</span>
                      <span className="mono">{formatInr(chargesQuery.data.totals.sub_total)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Tax</span>
                      <span className="mono">{formatInr(chargesQuery.data.totals.tax_amount)}</span>
                    </div>
                    <div className="flex justify-between font-semibold border-t border-[var(--border)] pt-1">
                      <span>Grand Total</span>
                      <span className="mono">{formatInr(chargesQuery.data.totals.grand_total)}</span>
                    </div>
                  </div>
                )}
                {detail.attachments.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {detail.attachments.map(att => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => void apiDownloadBlob(reqCtx, att.url, att.original_name)}
                        className="hd-btn text-xs py-1 text-[var(--accent)]"
                      >
                        {att.original_name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {props.localId && <RecordSidebar recordKey="ticket" recordId={props.localId} />}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
              <div className="flex items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5">
                  <input type="checkbox" checked={alsoFsmDel} onChange={e => setAlsoFsmDel(e.target.checked)} />
                  Also archive linked work orders
                </label>
              </div>
              <div className="flex gap-2">
                {isDraft && props.onEditDraft && (
                  <button type="button" onClick={props.onEditDraft} className="hd-btn text-xs">
                    Resume Draft in New Call
                  </button>
                )}
                <button type="button" onClick={handleDelete} className="hd-btn hd-btn-danger text-xs">
                  Delete &amp; Archive
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
