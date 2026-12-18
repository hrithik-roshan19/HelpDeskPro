import React, { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, todayIstDate } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { Badge, Field } from './ui/Primitives.tsx';

type AssignViewData = {
  ticket: {
    id: string;
    ticketNo: string;
    subject: string;
    description: string;
    priority: string;
    status: string;
    coverage: string;
    customerName: string;
    siteName: string;
    city: string;
    address: string;
    zoneName: string;
    category: string;
    siteId: string | null;
    hasLocation: boolean;
    geofenceM: number;
    fromErpnext: boolean;
  };
  closed: boolean;
  call: {
    id: string;
    callNo: string;
    status: string;
    callType: string;
    scheduledDate: string | null;
    slotStart: string | null;
    slotEnd: string | null;
    engineers: Array<{ id: string; name: string; isLead: boolean }>;
  } | null;
  date: string;
  engineers: Array<{
    id: string;
    name: string;
    designation: string;
    zone: string;
    status: string;
    canLead: boolean;
    maxJobsPerDay: number;
    jobs: number;
    full: boolean;
    zoneMatch: boolean;
    skillLevel: number;
    slots: { start: string | null; end: string | null }[];
    skills: string[];
  }>;
};

const SLOTS = [
  { label: 'Whole day', start: '', end: '' },
  { label: 'Morning 09:30–13:00', start: '09:30', end: '13:00' },
  { label: 'Afternoon 14:00–18:00', start: '14:00', end: '18:00' },
];

export function AssignEngineerView(props: {
  ticketId: string;
  onClose: () => void;
  onAssigned?: (callNo: string) => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [date, setDate] = useState(() => todayIstDate());
  const [slotStart, setSlotStart] = useState('');
  const [slotEnd, setSlotEnd] = useState('');
  const [team, setTeam] = useState<string[]>([]);
  const [leadId, setLeadId] = useState<string | null>(null);
  const [callType, setCallType] = useState('Complaint');
  const [requestedBy, setRequestedBy] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [allowOverbook, setAllowOverbook] = useState(false);
  const [overbookReason, setOverbookReason] = useState('');
  const [confirmSlotClash, setConfirmSlotClash] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [initializedFor, setInitializedFor] = useState<string | null>(null);

  const viewQ = useQuery({
    queryKey: [branchId, 'ticket-assign-view', props.ticketId, date],
    queryFn: () =>
      apiFetch<AssignViewData>(reqCtx, `/api/native/tickets/${props.ticketId}/assign?date=${encodeURIComponent(date)}`),
    enabled: Boolean(date),
  });

  useEffect(() => {
    const v = viewQ.data;
    if (v && initializedFor !== props.ticketId) {
      setInitializedFor(props.ticketId);
      setDate(v.call?.scheduledDate ?? v.date ?? todayIstDate());
      setSlotStart(v.call?.slotStart ?? '');
      setSlotEnd(v.call?.slotEnd ?? '');
      setTeam(v.call?.engineers.map(e => e.id) ?? []);
      setLeadId(v.call?.engineers.find(e => e.isLead)?.id ?? v.call?.engineers[0]?.id ?? null);
      if (v.call?.callType) setCallType(v.call.callType);
    }
  }, [props.ticketId, viewQ.data, initializedFor]);



  const v = viewQ.data;
  const moved = v?.call?.status === 'Reschedule Required' || (v?.call?.scheduledDate &&
    (v.call.scheduledDate !== date || (v.call.slotStart ?? '') !== slotStart || (v.call.slotEnd ?? '') !== slotEnd));
  const slot = SLOTS.find(option => option.start === slotStart && option.end === slotEnd);
  const today = todayIstDate();
  const dates: string[] = [];
  const day = new Date(today + 'T00:00:00Z');
  while (dates.length < 3) {
    if (day.getUTCDay() !== 0) dates.push(day.toISOString().slice(0, 10));
    day.setUTCDate(day.getUTCDate() + 1);
  }
  const effectiveLead = leadId && team.includes(leadId) ? leadId : (team[0] ?? null);
  const byId = new Map((v?.engineers ?? []).map(e => [e.id, e]));
  const available = (v?.engineers ?? []).filter(
    e =>
      !team.includes(e.id) &&
      e.status !== 'Left' &&
      (!search.trim() || `${e.name} ${e.zone} ${e.designation}`.toLowerCase().includes(search.toLowerCase())),
  );
  const shown = showAll || search.trim() ? available : available.slice(0, 6);

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!team.length) {
      setError('Assign at least one engineer.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await apiFetch<{ call: { callNo: string } }>(
        reqCtx,
        `/api/native/tickets/${props.ticketId}/assign-engineer`,
        {
          method: 'POST',
          body: JSON.stringify({
            engineerIds: team,
            leadEngineerId: effectiveLead,
            scheduledDate: date,
            slotStart: slotStart || null,
            slotEnd: slotEnd || null,
            callType,
            ...(moved ? { requestedBy, reason } : {}),
            note,
            allowOverbook,
            overbookReason,
            confirmSlotClash,
          }),
        },
      );
      notify(`Assigned to visit ${res.call.callNo} (${date})`, 'ok');
      await Promise.all([
        qc.invalidateQueries({ queryKey: [branchId, 'native-ticket-detail', props.ticketId] }),
        qc.invalidateQueries({ queryKey: [branchId, 'native-tickets'] }),
        ...['ticket-assign-view', 'phase2-dispatch', 'phase2-dispatch-timeline', 'phase2-calendar',
          'phase2-kanban', 'phase2-call-detail', 'phase2-my-jobs', 'phase2-notifications',
          'fsr-eligible-calls'].map(key => qc.invalidateQueries({ queryKey: [branchId, key] })),
        qc.invalidateQueries({ queryKey: [branchId, 'phase2-calls'] }),
      ]);
      props.onAssigned?.(res.call.callNo);
      props.onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to assign engineers.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="space-y-4 pb-8"
      role="region"
      aria-label="Assign Engineer"
    >
      <div className="w-full space-y-4">
        <div className="flex items-start justify-between gap-3 border-b border-[var(--border)] pb-3">
          <div>
            <h2 className="text-lg font-bold">Assign Engineer</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Select lead &amp; helper engineers, visit date, and slot. Engineers with linked accounts see the visit in My Jobs.
            </p>
          </div>
          <button type="button" className="hd-btn text-xs" onClick={props.onClose}>Back</button>
        </div>

        {viewQ.isLoading && <div className="text-xs text-[var(--text-secondary)] py-6">Loading assignment view…</div>}
        {viewQ.isError && <div className="alert alert-error text-xs">{(viewQ.error as Error).message}</div>}

        {v && (
          <form onSubmit={handleAssign} className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2.35fr)]">
            <section className="hd-card p-3.5 space-y-2.5 text-xs bg-[var(--bg-secondary)]/50">
              <div className="mono text-[var(--text-secondary)]">{v.ticket.ticketNo}</div>
              <div className="text-sm font-semibold">{v.ticket.subject}</div>
              <div className="flex flex-wrap gap-1.5">
                <Badge tone="neutral">{v.ticket.priority}</Badge>
                <Badge tone="info">{v.ticket.status}</Badge>
                <Badge tone="neutral">{v.ticket.coverage}</Badge>
              </div>
              <dl className="space-y-1.5 pt-1">
                <div>
                  <dt className="text-[var(--text-secondary)]">Customer</dt>
                  <dd className="font-medium">{v.ticket.customerName}</dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Site</dt>
                  <dd className="font-medium">
                    {v.ticket.siteName}
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {[v.ticket.address, v.ticket.city].filter(Boolean).join(', ')}
                    </div>
                    <div className="text-[11px] mt-0.5">
                      {v.ticket.hasLocation ? (
                        <span className="text-emerald-700">GPS set · geofence {v.ticket.geofenceM}m</span>
                      ) : (
                        <span className="text-amber-700">No GPS location configured</span>
                      )}
                    </div>
                  </dd>
                </div>
                <div>
                  <dt className="text-[var(--text-secondary)]">Zone &amp; Category</dt>
                  <dd>{v.ticket.zoneName || '—'} · {v.ticket.category || '—'}</dd>
                </div>
              </dl>
              {v.ticket.description && <p className="whitespace-pre-wrap break-words">{v.ticket.description}</p>}
              {v.call && (
                <div className="rounded border border-[var(--border)] bg-white p-2 text-[11px]">
                  Active Visit: <span className="mono font-semibold text-[#0f6e56]">{v.call.callNo}</span> ({v.call.status})
                </div>
              )}
            </section>

            <section className="hd-card min-w-0 p-5 space-y-3 text-sm">
              {v.closed ? (
                <div className="alert alert-warning">This ticket is {v.ticket.status}. Closed tickets cannot be assigned.</div>
              ) : (
                <>
                  <div>
                    <div className="font-semibold mb-1.5">Assigned Engineers ({team.length})</div>
                    <div className="flex flex-wrap gap-1.5">
                      {team.length === 0 ? (
                        <span className="text-[var(--text-secondary)]">None selected yet — click + Assign below.</span>
                      ) : (
                        team.map(id => {
                          const info = byId.get(id);
                          const name = info?.name ?? v.call?.engineers.find(x => x.id === id)?.name ?? `#${id}`;
                          const isLead = id === effectiveLead;
                          return (
                            <span
                              key={id}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 ${
                                isLead ? 'border-[#0f6e56] bg-[#e1f5ee] text-[#085041] font-semibold' : 'border-[var(--border)] bg-white'
                              }`}
                            >
                              <button
                                type="button"
                                title={isLead ? 'Lead engineer' : 'Make lead'}
                                onClick={() => setLeadId(id)}
                                className="text-amber-600 font-bold"
                              >
                                {isLead ? '★' : '☆'}
                              </button>
                              <span>{name} ({isLead ? 'Lead' : 'Helper'})</span>
                              <button
                                type="button"
                                aria-label={`Remove ${name}`}
                                onClick={() => setTeam(prev => prev.filter(x => x !== id))}
                                className="text-[var(--text-secondary)] hover:text-red-600 font-bold"
                              >
                                ×
                              </button>
                            </span>
                          );
                        })
                      )}
                    </div>
                  </div>

                  <div className="grid gap-2 sm:grid-cols-3">
                    <div>
                      <Field label="Visit Date" required>
                        <input type="date" min={today} className="hd-input" value={date} onChange={e => setDate(e.target.value)} required />
                      </Field>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {dates.map(d => (
                          <button key={d} type="button" onClick={() => setDate(d)}
                            className={`hd-btn text-[11px] px-2 py-1 ${date === d ? 'hd-btn-primary' : ''}`}>
                            {d === today ? 'Today' : new Date(d).toLocaleDateString('en-GB', {
                              weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC',
                            })}
                          </button>
                        ))}
                      </div>
                    </div>
                    <div>
                      <Field label="Time">
                        <select className="hd-select" value={slot?.label ?? 'custom'} onChange={e => {
                          const option = SLOTS.find(item => item.label === e.target.value);
                          setSlotStart(option?.start ?? '10:00');
                          setSlotEnd(option?.end ?? '12:00');
                        }}>
                          {SLOTS.map(item => <option key={item.label}>{item.label}</option>)}
                          <option value="custom">Set a time...</option>
                        </select>
                      </Field>
                      {!slot && <div className="mt-2 flex flex-wrap gap-1">
                        <input aria-label="Slot start" type="time" className="hd-input" required value={slotStart} onChange={e => setSlotStart(e.target.value)} />
                        <input aria-label="Slot end" type="time" className="hd-input" required value={slotEnd} onChange={e => setSlotEnd(e.target.value)} />
                      </div>}
                    </div>
                    <Field label="Visit type">
                      <select className="hd-select" disabled={Boolean(v.call)} value={callType} onChange={e => setCallType(e.target.value)}>
                        <option value="Complaint">Complaint</option>
                        <option value="AMC Visit">AMC Visit</option>
                        <option value="Warranty">Warranty</option>
                        <option value="Installation">Installation</option>
                        <option value="Inspection">Inspection</option>
                        <option value="Preventive Maintenance">Preventive Maintenance</option>
                      </select>
                    </Field>
                  </div>

                  <Field label="Instructions / Note for Engineer">
                    <input className="hd-input" value={note} onChange={e => setNote(e.target.value)} placeholder="Optional visit note..." />
                  </Field>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">Available Engineers (Ranked by Skill, Zone &amp; Load)</span>
                      <input
                        type="search"
                        className="hd-input max-w-[180px] text-xs"
                        placeholder="Filter engineer..."
                        value={search}
                        onChange={e => setSearch(e.target.value)}
                      />
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-[var(--border)] rounded border border-[var(--border)]">
                      {shown.length === 0 ? (
                        <div className="p-2.5 text-[var(--text-secondary)]">No matching engineers available.</div>
                      ) : (
                        shown.map(eng => (
                          <div key={eng.id} className="flex items-center justify-between gap-2 px-2.5 py-2">
                            <div className="min-w-0">
                              <div className="font-medium truncate">
                                {eng.name}
                                {eng.status !== 'Active' && <Badge tone="warning">{eng.status}</Badge>}{' '}
                                {eng.zoneMatch && <Badge tone="success">Zone match</Badge>}
                                {eng.full && <Badge tone="warning">Full ({eng.jobs}/{eng.maxJobsPerDay})</Badge>}
                              </div>
                              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                                {eng.designation} · {eng.zone || 'No zone'} · {eng.jobs}/{eng.maxJobsPerDay} jobs
                                {'  / Skill '}{eng.skillLevel}
                                {eng.slots.length > 0 && ' (' + eng.slots.map(s => s.start ? s.start + ' - ' + s.end : 'all day').join(', ') + ')'}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="hd-btn text-[11px] py-1 px-2.5 shrink-0"
                              disabled={eng.status !== 'Active' || saving}
                              onClick={() => setTeam(prev => [...prev, eng.id])}
                            >
                              + Assign
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                    {!showAll && available.length > 6 && (
                      <button type="button" className="text-[#0f6e56] hover:underline text-[11px]" onClick={() => setShowAll(true)}>
                        Show all {available.length} engineers
                      </button>
                    )}
                  </div>

                  <div className="flex flex-wrap gap-3 pt-1">
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={allowOverbook} onChange={e => setAllowOverbook(e.target.checked)} />
                      <span>Allow overbook</span>
                    </label>
                    <label className="flex items-center gap-1.5">
                      <input type="checkbox" checked={confirmSlotClash} onChange={e => setConfirmSlotClash(e.target.checked)} />
                      <span>Confirm slot clash</span>
                    </label>
                  </div>
                  {allowOverbook && (
                    <Field label="Overbook Reason" required>
                      <input className="hd-input" value={overbookReason} onChange={e => setOverbookReason(e.target.value)} placeholder="Urgent customer escalation" />
                    </Field>
                  )}

                  {moved && (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <Field label="Who requested the change?" required>
                        <select className="hd-select" value={requestedBy} required onChange={e => setRequestedBy(e.target.value)}>
                          <option value="">Select requester</option>
                          {['Customer', 'Engineer', 'Office'].map(name => <option key={name}>{name}</option>)}
                        </select>
                      </Field>
                      <Field label="Reason for rescheduling" required>
                        <input className="hd-input" value={reason} minLength={5} maxLength={500}
                          required onChange={e => setReason(e.target.value)} />
                      </Field>
                    </div>
                  )}


                  {error && <div className="alert alert-error">{error}</div>}

                  <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border)]">
                    <button type="button" className="hd-btn" onClick={props.onClose}>Cancel</button>
                    <button type="submit" className="hd-btn hd-btn-primary" disabled={saving || !date || team.length === 0}>
                      {saving ? 'Assigning…' : 'Assign & Schedule'}
                    </button>
                  </div>
                </>
              )}
            </section>
          </form>
        )}
      </div>
    </div>
  );
}
