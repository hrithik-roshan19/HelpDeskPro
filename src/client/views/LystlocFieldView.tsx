import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Field, MetricCard } from '../components/ui/Primitives.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type AttendancePlace = { at: string | null; lat: number | null; lng: number | null; address: string };
type AttendanceSession = { in: AttendancePlace; out: AttendancePlace; minutes: number; open: boolean };
type AttendanceVisit = AttendanceSession & {
  externalId: string;
  customerId: string;
  customerName: string;
  notes: { field: string; value: string }[];
};
type AttendancePerson = {
  engineerId: string | null;
  engineerName: string;
  phone: string;
  linked: boolean;
  empId: string;
  empName: string;
  status: 'Present' | 'Checked out' | 'Absent';
  lystlocStatus: string;
  firstIn: string | null;
  lastOut: string | null;
  missedCheckout: boolean;
  workedMin: number;
  visitMin: number;
  sessions: AttendanceSession[];
  visits: AttendanceVisit[];
  syncedAt: string | null;
  raw?: Record<string, unknown> | null;
};

type AttendanceResponse = {
  day: string;
  isToday: boolean;
  lastSync: string | null;
  configured: boolean;
  liveAuthorized: boolean;
  counts: { present: number; checkedOut: number; absent: number; visits: number; visitMin: number };
  people: AttendancePerson[];
};

type StaffResponse = {
  liveAuthorized: boolean;
  canWrite: boolean;
  unmappedCount: number;
  staff: Array<{
    empId: string;
    name: string;
    lastSeenAt: string | null;
    address: string;
    engineerId: string | null;
    engineerName: string | null;
  }>;
  engineers: Array<{
    id: string;
    name: string;
    lystlocId: string;
    erpnextEmployeeId: string;
    status: string;
  }>;
};

type MappingHistoryResponse = {
  items: Array<{
    id: string;
    actorRef: string;
    subjectRef: string;
    metadata: { engineerName?: string; before?: string | null; after?: string | null } | null;
    occurredAt: string;
  }>;
};

type LystlocCustomersResponse = {
  items: Array<{
    id: string;
    customerId: string;
    customerCode: string;
    customerName: string;
    address: string;
    latitude: string | null;
    longitude: string | null;
    addedOn: string;
    contactsCount: number;
    empName: string;
    siteId: string | null;
    siteName: string | null;
    siteCode: string | null;
  }>;
  total: number;
  page: number;
  pages: number;
  lastSync: string | null;
  configured: boolean;
  liveAuthorized: boolean;
  canSync: boolean;
  canLink: boolean;
};

function fmtTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
}

function fmtMins(m: number): string {
  if (!m) return '0m';
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return h > 0 ? `${h}h ${rem}m` : `${rem}m`;
}

function statusBadgeTone(status: 'Present' | 'Checked out' | 'Absent') {
  if (status === 'Present') return 'success' as const;
  if (status === 'Checked out') return 'warning' as const;
  return 'neutral' as const;
}

export function LystlocFieldView() {
  const { branchId, reqCtx } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'attendance' | 'staff' | 'customers'>('attendance');
  const [day, setDay] = useState(() => new Date().toISOString().slice(0, 10));
  const [expandedEmp, setExpandedEmp] = useState<string | null>(null);
  const [showRawFor, setShowRawFor] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);

  // Staff mapping state
  const [staffSearch, setStaffSearch] = useState('');
  const [loadLiveDir, setLoadLiveDir] = useState(false);
  const [pendingMap, setPendingMap] = useState<{
    empId: string;
    empName: string;
    engineerId: string;
    engineerName: string;
    previousLystlocId: string;
  } | null>(null);

  // Customers state
  const [custSearch, setCustSearch] = useState('');
  const [custLinked, setCustLinked] = useState<'' | 'yes' | 'no'>('');
  const [custPage, setCustPage] = useState(1);
  const [expandedCustId, setExpandedCustId] = useState<string | null>(null);
  const [linkingCust, setLinkingCust] = useState<{ id: string; customerName: string; siteId: string; usePin: boolean } | null>(null);

  const attendanceQ = useQuery({
    queryKey: ['lystloc-attendance', branchId, day],
    queryFn: () => apiFetch<AttendanceResponse>(reqCtx, `/api/lystloc/attendance?date=${encodeURIComponent(day)}`),
    enabled: tab === 'attendance',
  });

  const staffQ = useQuery({
    queryKey: ['lystloc-staff', branchId, loadLiveDir],
    queryFn: () => apiFetch<StaffResponse>(reqCtx, `/api/lystloc/staff${loadLiveDir ? '?refresh=1' : ''}`),
    enabled: tab === 'staff',
  });

  const historyQ = useQuery({
    queryKey: ['lystloc-mapping-history', branchId],
    queryFn: () => apiFetch<MappingHistoryResponse>(reqCtx, '/api/lystloc/mapping-history'),
    enabled: tab === 'staff',
  });

  const customersQ = useQuery({
    queryKey: ['lystloc-customers', branchId, custSearch, custLinked, custPage],
    queryFn: () =>
      apiFetch<LystlocCustomersResponse>(
        reqCtx,
        `/api/lystloc/customers?search=${encodeURIComponent(custSearch)}&linked=${encodeURIComponent(custLinked)}&page=${custPage}`,
      ),
    enabled: tab === 'customers',
  });

  const sitesQ = useQuery({
    queryKey: ['lystloc-sites', branchId],
    queryFn: () => apiFetch<{ items: Array<{ id: string; siteName: string; siteCode: string }> }>(reqCtx, '/api/sites'),
    enabled: tab === 'customers' && Boolean(linkingCust),
  });

  const contactsQ = useQuery({
    queryKey: ['lystloc-customer-contacts', branchId, expandedCustId],
    queryFn: () =>
      apiFetch<{ contacts: Array<{ id: string; name: string; phone: string; email: string; address: string }> }>(
        reqCtx,
        `/api/lystloc/customers/${expandedCustId}/contacts`,
      ),
    enabled: tab === 'customers' && Boolean(expandedCustId),
  });

  const refreshAttendanceMut = useMutation({
    mutationFn: () =>
      apiFetch<{ day: string; employees: number; visitsIngested: number }>(
        reqCtx,
        '/api/lystloc/attendance/refresh',
        { method: 'POST', body: JSON.stringify({ date: day }) },
      ),
    onSuccess: (d) => {
      setStatusMsg({
        kind: 'ok',
        text: `Attendance refreshed for ${d.day}: ${d.employees} employee record(s) fetched, ${d.visitsIngested} site visit coordinate(s) ingested.`,
      });
      void qc.invalidateQueries({ queryKey: ['lystloc-attendance', branchId] });
      void qc.invalidateQueries({ queryKey: ['maps-live', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const refreshLiveMut = useMutation({
    mutationFn: () =>
      apiFetch<{ ok: boolean; employees: number; moved: number; blockedReason?: string | null }>(
        reqCtx,
        '/api/lystloc/live/refresh',
        { method: 'POST', body: JSON.stringify({}) },
      ),
    onSuccess: (d) => {
      if (!d.ok) {
        setStatusMsg({
          kind: 'warn',
          text: d.blockedReason || 'Live GPS tracking (v1.0/get/lt_record) is unavailable for the current API key. Verified site check-ins remain active.',
        });
      } else {
        setStatusMsg({ kind: 'ok', text: `Synced live GPS for ${d.employees} staff (${d.moved} position updates).` });
        void qc.invalidateQueries({ queryKey: ['maps-live', branchId] });
      }
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const saveLinkMut = useMutation({
    mutationFn: (payload: { empId: string; engineerId: string | null }) =>
      apiFetch(reqCtx, `/api/lystloc/staff/${encodeURIComponent(payload.empId)}`, {
        method: 'PUT',
        body: JSON.stringify({ engineerId: payload.engineerId ? Number(payload.engineerId) : null }),
      }),
    onSuccess: () => {
      setStatusMsg({ kind: 'ok', text: 'Engineer Lystloc mapping saved and recorded in audit history.' });
      setPendingMap(null);
      void qc.invalidateQueries({ queryKey: ['lystloc-staff', branchId] });
      void qc.invalidateQueries({ queryKey: ['lystloc-mapping-history', branchId] });
      void qc.invalidateQueries({ queryKey: ['lystloc-attendance', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const refreshCustomersMut = useMutation({
    mutationFn: () => apiFetch<{ customers: number; added: number }>(reqCtx, '/api/lystloc/customers/refresh', { method: 'POST', body: JSON.stringify({}) }),
    onSuccess: (d) => {
      setStatusMsg({ kind: 'ok', text: `Synchronized ${d.customers} Lystloc customer(s) (${d.added} new).` });
      void qc.invalidateQueries({ queryKey: ['lystloc-customers', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const linkSiteMut = useMutation({
    mutationFn: (payload: { id: string; siteId: string | null; usePin: boolean }) =>
      apiFetch(reqCtx, `/api/lystloc/customers/${payload.id}/site`, {
        method: 'PUT',
        body: JSON.stringify({ siteId: payload.siteId ? Number(payload.siteId) : null, usePin: payload.usePin }),
      }),
    onSuccess: () => {
      setStatusMsg({ kind: 'ok', text: 'Lystloc customer linked to site.' });
      setLinkingCust(null);
      void qc.invalidateQueries({ queryKey: ['lystloc-customers', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const filteredStaff = useMemo(() => {
    const q = staffSearch.trim().toLowerCase();
    const list = staffQ.data?.staff ?? [];
    if (!q) return list;
    return list.filter(
      (s) =>
        s.name.toLowerCase().includes(q)
        || s.empId.toLowerCase().includes(q)
        || (s.engineerName ?? '').toLowerCase().includes(q),
    );
  }, [staffQ.data, staffSearch]);

  const unmappedLocalEngineers = useMemo(
    () => (staffQ.data?.engineers ?? []).filter((e) => !e.lystlocId),
    [staffQ.data],
  );

  return (
    <div className="space-y-4">
      <div className="hd-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Field Attendance, Staff Mapping &amp; Lystloc</h2>
          <p className="text-xs text-slate-500">
            Verified site check-ins (`v1.1/checkins/day`) are active. Historical check-ins are kept separate from real-time GPS (`v1.0/get/lt_record`).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(['attendance', 'staff', 'customers'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setTab(t);
                setStatusMsg(null);
              }}
              className={`px-3 py-1.5 rounded text-xs font-medium border ${
                tab === t
                  ? 'bg-[#0f6e56] text-white border-[#0f6e56]'
                  : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}
            >
              {t === 'attendance' ? 'Attendance & Site Visits' : t === 'staff' ? 'Staff & Engineer Mapping' : 'Lystloc Customers'}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded border text-xs flex items-center justify-between gap-2 ${
            statusMsg.kind === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : statusMsg.kind === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          <span>{statusMsg.text}</span>
          <button type="button" className="underline text-xs" onClick={() => setStatusMsg(null)}>
            Dismiss
          </button>
        </div>
      )}

      {tab === 'attendance' && (
        <div className="space-y-4">
          <div className="hd-card p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Attendance Date (IST)">
                <input
                  type="date"
                  className="hd-input text-sm"
                  value={day}
                  onChange={(e) => setDay(e.target.value)}
                />
              </Field>
              <button
                type="button"
                className="hd-btn hd-btn-primary text-xs"
                disabled={refreshAttendanceMut.isPending}
                onClick={() => refreshAttendanceMut.mutate()}
              >
                {refreshAttendanceMut.isPending ? 'Refreshing...' : 'Refresh Attendance (v1.1/checkins/day)'}
              </button>
              <button
                type="button"
                className="hd-btn text-xs border border-slate-300"
                disabled={refreshLiveMut.isPending}
                onClick={() => refreshLiveMut.mutate()}
              >
                {refreshLiveMut.isPending ? 'Syncing GPS...' : 'Sync Live GPS (v1.0/get/lt_record)'}
              </button>
            </div>
            {attendanceQ.data?.lastSync && (
              <span className="text-xs text-slate-500">Last synced: {fmtTime(attendanceQ.data.lastSync)} IST</span>
            )}
          </div>

          {attendanceQ.data && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <MetricCard label="Present" value={String(attendanceQ.data.counts.present)} />
              <MetricCard label="Checked Out" value={String(attendanceQ.data.counts.checkedOut)} />
              <MetricCard label="Absent" value={String(attendanceQ.data.counts.absent)} />
              <MetricCard label="Site Visits" value={String(attendanceQ.data.counts.visits)} />
              <MetricCard label="Visit Time" value={fmtMins(attendanceQ.data.counts.visitMin)} />
            </div>
          )}

          <div className="hd-card overflow-x-auto">
            {attendanceQ.isLoading ? (
              <div className="p-6 text-sm text-slate-500">Loading attendance board...</div>
            ) : attendanceQ.isError ? (
              <div className="p-4 text-sm text-red-700">{(attendanceQ.error as Error).message}</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-600">
                  <tr>
                    <th className="p-3">Engineer / Staff</th>
                    <th className="p-3">Status</th>
                    <th className="p-3">First In</th>
                    <th className="p-3">Last Out</th>
                    <th className="p-3">Worked</th>
                    <th className="p-3">Site Visits</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(attendanceQ.data?.people ?? []).map((p) => {
                    const key = `${p.engineerId ?? 'u'}-${p.empId || p.engineerName}`;
                    const isOpen = expandedEmp === key;
                    return (
                      <React.Fragment key={key}>
                        <tr className="hover:bg-slate-50">
                          <td className="p-3">
                            <div className="font-medium text-slate-900">{p.engineerName}</div>
                            <div className="text-xs text-slate-500">
                              {p.empId ? `Lystloc ID: ${p.empId}` : 'Unmapped local engineer'}
                              {p.lystlocStatus ? ` | Provider: ${p.lystlocStatus}` : ''}
                            </div>
                          </td>
                          <td className="p-3">
                            <Badge tone={statusBadgeTone(p.status)}>{p.status}</Badge>
                          </td>
                          <td className="p-3 text-xs">{fmtTime(p.firstIn)}</td>
                          <td className="p-3 text-xs">{p.missedCheckout ? 'Missed check-out' : fmtTime(p.lastOut)}</td>
                          <td className="p-3 text-xs">{fmtMins(p.workedMin)}</td>
                          <td className="p-3 text-xs">
                            {p.visits.length} ({fmtMins(p.visitMin)})
                          </td>
                          <td className="p-3 text-xs flex gap-2">
                            <button
                              type="button"
                              className="text-[#0f6e56] hover:underline"
                              onClick={() => setExpandedEmp(isOpen ? null : key)}
                            >
                              {isOpen ? 'Hide details' : 'Details'}
                            </button>
                            {p.raw && (
                              <button
                                type="button"
                                className="text-slate-600 hover:underline"
                                onClick={() => setShowRawFor(showRawFor === key ? null : key)}
                              >
                                {showRawFor === key ? 'Hide raw' : 'Raw'}
                              </button>
                            )}
                          </td>
                        </tr>
                        {isOpen && (
                          <tr className="bg-slate-50">
                            <td colSpan={7} className="p-3 text-xs space-y-2">
                              <div>
                                <strong>Sessions ({p.sessions.length}):</strong>{' '}
                                {p.sessions.length === 0
                                  ? 'No check-in sessions recorded.'
                                  : p.sessions
                                      .map((s) => `${fmtTime(s.in.at)} -> ${s.open ? 'Open' : fmtTime(s.out.at)} (${fmtMins(s.minutes)})`)
                                      .join(' | ')}
                              </div>
                              <div>
                                <strong>Site Visits ({p.visits.length}):</strong>
                                {p.visits.length === 0 ? (
                                  <span className="ml-1 text-slate-500">None</span>
                                ) : (
                                  <ul className="mt-1 space-y-1 list-disc list-inside">
                                    {p.visits.map((v, idx) => (
                                      <li key={`${v.externalId}-${idx}`}>
                                        {fmtTime(v.in.at)} - {v.open ? 'Open' : fmtTime(v.out.at)} ({fmtMins(v.minutes)})
                                        {v.customerName ? ` | ${v.customerName}` : ''}
                                        {v.in.address ? ` | ${v.in.address}` : ''}
                                        {v.notes.length > 0 && ` | Notes: ${v.notes.map((n) => `${n.field}: ${n.value}`).join('; ')}`}
                                      </li>
                                    ))}
                                  </ul>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                        {showRawFor === key && p.raw && (
                          <tr className="bg-slate-900 text-slate-100">
                            <td colSpan={7} className="p-3">
                              <pre className="text-[11px] overflow-x-auto max-h-60">{JSON.stringify(p.raw, null, 2)}</pre>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {tab === 'staff' && (
        <div className="space-y-4">
          <div className="hd-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Unmapped Local Engineers ({unmappedLocalEngineers.length})</h3>
                <p className="text-xs text-slate-500">
                  Automatic matching by approximate name is disabled. Select a Lystloc staff account below, preview the change, and confirm manually.
                </p>
              </div>
              <button
                type="button"
                className="hd-btn hd-btn-primary text-xs"
                onClick={() => setLoadLiveDir(true)}
              >
                {loadLiveDir ? 'Reload Lystloc Directory' : 'Load Live Lystloc Directory'}
              </button>
            </div>
            {unmappedLocalEngineers.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {unmappedLocalEngineers.map((e) => (
                  <span key={e.id} className="px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {e.name} (Unmapped)
                  </span>
                ))}
              </div>
            ) : (
              <div className="text-xs text-emerald-700">All active local engineers are mapped.</div>
            )}
          </div>

          {pendingMap && (
            <div className="hd-card p-4 border-2 border-[#0f6e56] bg-emerald-50/40 space-y-3">
              <h4 className="text-sm font-semibold text-slate-900">Preview &amp; Confirm Mapping</h4>
              <p className="text-xs text-slate-700">
                Lystloc Account: <strong>{pendingMap.empName || pendingMap.empId}</strong> (<code>{pendingMap.empId}</code>)
                {' -> '}Local Engineer: <strong>{pendingMap.engineerId ? pendingMap.engineerName : 'Unlink / Remove Mapping'}</strong>
                {pendingMap.previousLystlocId ? ` (replaces previous Lystloc ID: ${pendingMap.previousLystlocId})` : ''}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className="hd-btn hd-btn-primary text-xs"
                  disabled={saveLinkMut.isPending}
                  onClick={() =>
                    saveLinkMut.mutate({
                      empId: pendingMap.empId,
                      engineerId: pendingMap.engineerId || null,
                    })
                  }
                >
                  {saveLinkMut.isPending ? 'Saving...' : 'Confirm & Save Mapping'}
                </button>
                <button type="button" className="hd-btn text-xs border border-slate-300" onClick={() => setPendingMap(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="hd-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Field label="Search Lystloc Staff Directory">
                <input
                  type="text"
                  className="hd-input text-sm w-64"
                  placeholder="Filter by Lystloc name, ID, or engineer..."
                  value={staffSearch}
                  onChange={(e) => setStaffSearch(e.target.value)}
                />
              </Field>
            </div>
            {staffQ.isLoading ? (
              <div className="text-sm text-slate-500">Loading staff directory...</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-600">
                  <tr>
                    <th className="p-2.5">Lystloc Emp ID</th>
                    <th className="p-2.5">Lystloc Name</th>
                    <th className="p-2.5">Mapped Local Engineer</th>
                    <th className="p-2.5">Assign / Preview</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredStaff.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="p-4 text-center text-xs text-slate-500">
                        No Lystloc staff loaded yet. Click &quot;Load Live Lystloc Directory&quot; or refresh attendance first.
                      </td>
                    </tr>
                  ) : (
                    filteredStaff.map((s) => (
                      <tr key={s.empId}>
                        <td className="p-2.5 font-mono text-xs">{s.empId}</td>
                        <td className="p-2.5">{s.name || '—'}</td>
                        <td className="p-2.5 text-xs">
                          {s.engineerName ? <Badge tone="success">{s.engineerName}</Badge> : <Badge tone="neutral">Not mapped</Badge>}
                        </td>
                        <td className="p-2.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Select engineer for ${s.name || s.empId}`}
                              className="hd-input text-xs"
                              value={s.engineerId ?? ''}
                              onChange={(e) => {
                                const nextId = e.target.value;
                                const eng = (staffQ.data?.engineers ?? []).find((x) => x.id === nextId);
                                setPendingMap({
                                  empId: s.empId,
                                  empName: s.name,
                                  engineerId: nextId,
                                  engineerName: eng?.name ?? '',
                                  previousLystlocId: eng?.lystlocId ?? '',
                                });
                              }}
                              disabled={!staffQ.data?.canWrite}
                            >
                              <option value="">-- Unmapped --</option>
                              {(staffQ.data?.engineers ?? []).map((eng) => (
                                <option key={eng.id} value={eng.id}>
                                  {eng.name}
                                  {eng.lystlocId && eng.lystlocId !== s.empId ? ` (mapped: ${eng.lystlocId})` : ''}
                                </option>
                              ))}
                            </select>
                            {s.engineerId && staffQ.data?.canWrite && (
                              <button
                                type="button"
                                className="text-xs text-red-700 hover:underline"
                                onClick={() =>
                                  setPendingMap({
                                    empId: s.empId,
                                    empName: s.name,
                                    engineerId: '',
                                    engineerName: '',
                                    previousLystlocId: s.empId,
                                  })
                                }
                              >
                                Remove
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>

          <div className="hd-card p-4 space-y-2">
            <h3 className="text-sm font-semibold text-slate-900">Recent Mapping Audit History</h3>
            {(historyQ.data?.items ?? []).length === 0 ? (
              <p className="text-xs text-slate-500">No engineer mapping changes recorded yet.</p>
            ) : (
              <ul className="text-xs divide-y divide-slate-100">
                {(historyQ.data?.items ?? []).map((h) => (
                  <li key={h.id} className="py-1.5 flex flex-wrap justify-between gap-2">
                    <span>
                      <strong>{h.metadata?.engineerName ?? h.subjectRef}</strong>: {h.metadata?.before ?? 'unmapped'} -&gt;{' '}
                      {h.metadata?.after ?? 'unmapped'}
                    </span>
                    <span className="text-slate-500">
                      {h.actorRef} | {new Date(h.occurredAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}

      {tab === 'customers' && (
        <div className="space-y-4">
          <div className="hd-card p-4 flex flex-wrap items-end justify-between gap-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Search Lystloc Customers">
                <input
                  type="text"
                  className="hd-input text-sm w-64"
                  placeholder="Name, code, address, or staff..."
                  value={custSearch}
                  onChange={(e) => {
                    setCustSearch(e.target.value);
                    setCustPage(1);
                  }}
                />
              </Field>
              <Field label="Site Link Status">
                <select
                  className="hd-input text-sm"
                  value={custLinked}
                  onChange={(e) => {
                    setCustLinked(e.target.value as '' | 'yes' | 'no');
                    setCustPage(1);
                  }}
                >
                  <option value="">All</option>
                  <option value="yes">Linked to Site</option>
                  <option value="no">Unlinked</option>
                </select>
              </Field>
            </div>
            {customersQ.data?.canSync && (
              <button
                type="button"
                className="hd-btn hd-btn-primary text-xs"
                disabled={refreshCustomersMut.isPending}
                onClick={() => refreshCustomersMut.mutate()}
              >
                {refreshCustomersMut.isPending ? 'Refreshing...' : 'Refresh Lystloc Customers'}
              </button>
            )}
          </div>

          {linkingCust && (
            <div className="hd-card p-4 border-2 border-[#0f6e56] space-y-3">
              <h4 className="text-sm font-semibold">Link &quot;{linkingCust.customerName}&quot; to HelpDesk Site</h4>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="Target Site">
                  <select
                    className="hd-input text-sm"
                    value={linkingCust.siteId}
                    onChange={(e) => setLinkingCust({ ...linkingCust, siteId: e.target.value })}
                  >
                    <option value="">-- Unlink site --</option>
                    {(sitesQ.data?.items ?? []).map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.siteName} ({st.siteCode})
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-center gap-2 text-xs text-slate-700 pb-2">
                  <input
                    type="checkbox"
                    checked={linkingCust.usePin}
                    onChange={(e) => setLinkingCust({ ...linkingCust, usePin: e.target.checked })}
                  />
                  Copy Lystloc GPS pin if site has no location
                </label>
                <button
                  type="button"
                  className="hd-btn hd-btn-primary text-xs"
                  disabled={linkSiteMut.isPending}
                  onClick={() =>
                    linkSiteMut.mutate({
                      id: linkingCust.id,
                      siteId: linkingCust.siteId || null,
                      usePin: linkingCust.usePin,
                    })
                  }
                >
                  {linkSiteMut.isPending ? 'Saving...' : 'Save Site Link'}
                </button>
                <button type="button" className="hd-btn text-xs border border-slate-300" onClick={() => setLinkingCust(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="hd-card overflow-x-auto">
            {customersQ.isLoading ? (
              <div className="p-6 text-sm text-slate-500">Loading Lystloc customers...</div>
            ) : (
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs text-slate-600">
                  <tr>
                    <th className="p-3">Customer</th>
                    <th className="p-3">Address &amp; Pin</th>
                    <th className="p-3">Added By</th>
                    <th className="p-3">Linked Site</th>
                    <th className="p-3">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(customersQ.data?.items ?? []).length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-xs text-slate-500">
                        No Lystloc customers stored in this branch. Click &quot;Refresh Lystloc Customers&quot; once authorized by Lystloc.
                      </td>
                    </tr>
                  ) : (
                    (customersQ.data?.items ?? []).map((c) => (
                      <React.Fragment key={c.id}>
                        <tr>
                          <td className="p-3">
                            <div className="font-medium">{c.customerName}</div>
                            <div className="text-xs text-slate-500">{c.customerCode || c.customerId}</div>
                          </td>
                          <td className="p-3 text-xs">
                            <div>{c.address || '—'}</div>
                            {c.latitude && c.longitude && (
                              <div className="text-slate-500 font-mono">
                                {c.latitude}, {c.longitude}
                              </div>
                            )}
                          </td>
                          <td className="p-3 text-xs">{c.empName || '—'}</td>
                          <td className="p-3 text-xs">
                            {c.siteName ? <Badge tone="success">{c.siteName}</Badge> : <Badge tone="neutral">Unlinked</Badge>}
                          </td>
                          <td className="p-3 text-xs flex gap-2">
                            <button
                              type="button"
                              className="text-[#0f6e56] hover:underline"
                              onClick={() => setExpandedCustId(expandedCustId === c.id ? null : c.id)}
                            >
                              Contacts ({c.contactsCount})
                            </button>
                            {customersQ.data?.canLink && (
                              <button
                                type="button"
                                className="text-slate-700 hover:underline"
                                onClick={() =>
                                  setLinkingCust({
                                    id: c.id,
                                    customerName: c.customerName,
                                    siteId: c.siteId ?? '',
                                    usePin: false,
                                  })
                                }
                              >
                                Link Site
                              </button>
                            )}
                          </td>
                        </tr>
                        {expandedCustId === c.id && (
                          <tr className="bg-slate-50">
                            <td colSpan={5} className="p-3 text-xs">
                              {contactsQ.isLoading ? (
                                'Loading contacts...'
                              ) : (contactsQ.data?.contacts ?? []).length === 0 ? (
                                'No contacts recorded.'
                              ) : (
                                <ul className="space-y-1">
                                  {(contactsQ.data?.contacts ?? []).map((ct) => (
                                    <li key={ct.id}>
                                      <strong>{ct.name}</strong> {ct.phone ? `| ${ct.phone}` : ''} {ct.email ? `| ${ct.email}` : ''}
                                    </li>
                                  ))}
                                </ul>
                              )}
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
