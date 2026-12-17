import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Field, MetricCard } from '../components/ui/Primitives.tsx';
import { SearchableCombobox } from '../components/SearchableCombobox.tsx';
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
  summary: {
    totalStaff: number;
    mapped: number;
    unmapped: number;
    conflicts: number;
    notFieldEngineers: number;
  };
  duplicateReview: Array<{
    displayName: string;
    count: number;
    profiles: Array<{
      id: string;
      branchCode: string;
      displayName: string;
      status: string;
      userId: string | null;
      userLogin: string | null;
      accountStatus: string;
      erpnextEmployeeId: string;
      lystlocId: string;
      assignmentCount: number;
      reportCount: number;
      attendanceCount: number;
    }>;
  }>;
  staff: Array<{
    empId: string;
    name: string;
    lastSeenAt: string | null;
    address: string;
    branchCode: string;
    classification: string;
    email: string;
    mobile: string;
    erpnextEmployeeId: string;
    engineerId: string | null;
    engineerName: string | null;
    engineerUserId: string | null;
    userLogin: string | null;
    accountStatus: string;
    mappingStatus: 'mapped' | 'unmapped' | 'conflict' | 'not_field_engineer';
    conflictReason: string | null;
    suggestion: { engineerId: string; engineerName: string; reason: string } | null;
  }>;
  engineers: Array<{
    id: string;
    name: string;
    lystlocId: string;
    erpnextEmployeeId: string;
    status: string;
    designation: string;
    email: string;
    phone: string;
    userId: string | null;
    userLogin: string;
    accountStatus: string;
    employeeCode: string;
    branchCode: string;
    assignmentCount: number;
    reportCount: number;
    attendanceCount: number;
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
  const [staffMappingFilter, setStaffMappingFilter] = useState('');
  const [staffPage, setStaffPage] = useState(1);
  const [loadLiveDir, setLoadLiveDir] = useState(false);
  const [selectedBulkEmpIds, setSelectedBulkEmpIds] = useState<string[]>([]);
  const [createdInviteLink, setCreatedInviteLink] = useState<string | null>(null);
  const [pendingMap, setPendingMap] = useState<{
    empId: string;
    empName: string;
    empEmail: string;
    empErpId: string;
    engineerId: string;
    engineerName: string;
    engineerMeta: string;
    previousLystlocId: string;
  } | null>(null);
  const [createEngModal, setCreateEngModal] = useState<{
    empId: string;
    displayName: string;
    erpnextEmployeeId: string;
    email: string;
    phone: string;
    designation: string;
    baseZone: string;
    createInvite: boolean;
    loginEmail: string;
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

  const createEngMut = useMutation({
    mutationFn: (payload: NonNullable<typeof createEngModal>) =>
      apiFetch<{ empId: string; engineerId: string; engineerName: string; inviteUrl: string | null }>(
        reqCtx,
        `/api/lystloc/staff/${encodeURIComponent(payload.empId)}/create-engineer`,
        {
          method: 'POST',
          body: JSON.stringify({
            displayName: payload.displayName,
            erpnextEmployeeId: payload.erpnextEmployeeId || null,
            email: payload.email || null,
            phone: payload.phone || null,
            designation: payload.designation || null,
            baseZone: payload.baseZone || null,
            createInvite: payload.createInvite,
            loginEmail: payload.createInvite ? payload.loginEmail : null,
          }),
        },
      ),
    onSuccess: (res) => {
      setCreateEngModal(null);
      setCreatedInviteLink(res.inviteUrl ? `${window.location.origin}${res.inviteUrl}` : null);
      setStatusMsg({
        kind: 'ok',
        text: `Created & linked native Engineer ${res.engineerName} (#${res.engineerId}) to Lystloc ID ${res.empId}.`,
      });
      void qc.invalidateQueries({ queryKey: ['lystloc-staff', branchId] });
      void qc.invalidateQueries({ queryKey: ['lystloc-mapping-history', branchId] });
      void qc.invalidateQueries({ queryKey: ['lystloc-attendance', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const classifyMut = useMutation({
    mutationFn: (payload: { empId: string; classification: 'unclassified' | 'field_engineer' | 'not_field_engineer' }) =>
      apiFetch(reqCtx, `/api/lystloc/staff/${encodeURIComponent(payload.empId)}/classify`, {
        method: 'PUT',
        body: JSON.stringify({ classification: payload.classification }),
      }),
    onSuccess: () => {
      setStatusMsg({ kind: 'ok', text: 'Employee classification updated.' });
      void qc.invalidateQueries({ queryKey: ['lystloc-staff', branchId] });
      void qc.invalidateQueries({ queryKey: ['lystloc-mapping-history', branchId] });
    },
    onError: (e: Error) => setStatusMsg({ kind: 'err', text: e.message }),
  });

  const bulkLinkMut = useMutation({
    mutationFn: (mappings: Array<{ empId: string; engineerId: string }>) =>
      apiFetch<{ count: number }>(reqCtx, '/api/lystloc/staff/bulk-link', {
        method: 'POST',
        body: JSON.stringify({ mappings }),
      }),
    onSuccess: (res) => {
      setSelectedBulkEmpIds([]);
      setStatusMsg({ kind: 'ok', text: `Confirmed ${res.count} verified employee mapping(s).` });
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
    return list.filter((s) => {
      if (staffMappingFilter && s.mappingStatus !== staffMappingFilter) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q)
        || s.empId.toLowerCase().includes(q)
        || (s.engineerName ?? '').toLowerCase().includes(q)
        || (s.erpnextEmployeeId ?? '').toLowerCase().includes(q)
        || (s.email ?? '').toLowerCase().includes(q)
        || (s.mobile ?? '').toLowerCase().includes(q)
      );
    });
  }, [staffQ.data, staffSearch, staffMappingFilter]);

  const STAFF_PAGE_SIZE = 10;
  const staffTotalPages = Math.max(1, Math.ceil(filteredStaff.length / STAFF_PAGE_SIZE));
  const pagedStaff = useMemo(
    () => filteredStaff.slice((staffPage - 1) * STAFF_PAGE_SIZE, staffPage * STAFF_PAGE_SIZE),
    [filteredStaff, staffPage],
  );

  const engineerOptions = useMemo(
    () =>
      (staffQ.data?.engineers ?? [])
        .filter((e) => e.status === 'Active')
        .map((e) => ({
          value: e.id,
          label: `${e.name} (#${e.id})${e.lystlocId ? ` [Lystloc: ${e.lystlocId}]` : ' [Unmapped]'}`,
          meta: [
            e.branchCode ? `Branch: ${e.branchCode}` : '',
            e.designation || 'Engineer',
            e.employeeCode ? `Emp: ${e.employeeCode}` : '',
            e.erpnextEmployeeId ? `ERP: ${e.erpnextEmployeeId}` : '',
            e.email || '',
          ]
            .filter(Boolean)
            .join(' | '),
          searchText: `${e.name} ${e.id} ${e.employeeCode} ${e.erpnextEmployeeId} ${e.email} ${e.phone} ${e.lystlocId}`,
        })),
    [staffQ.data],
  );

  const suggestedStaff = useMemo(
    () => (staffQ.data?.staff ?? []).filter((s) => Boolean(s.suggestion)),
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
          <div className="grid gap-3 grid-cols-2 md:grid-cols-5">
            <MetricCard label="Total Lystloc Staff" value={staffQ.data?.summary?.totalStaff ?? 0} />
            <MetricCard label="Mapped Engineers" value={staffQ.data?.summary?.mapped ?? 0} tone="success" />
            <MetricCard label="Unmapped Staff" value={staffQ.data?.summary?.unmapped ?? 0} tone="warning" />
            <MetricCard label="Mapping Conflicts" value={staffQ.data?.summary?.conflicts ?? 0} tone="danger" />
            <MetricCard label="Not Field Engineers" value={staffQ.data?.summary?.notFieldEngineers ?? 0} />
          </div>

          <div className="hd-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Unified Employee Integration &amp; Mapping</h3>
                <p className="text-xs text-slate-500">
                  Lystloc emp_id strings (including leading zeros) map to native HelpDesk Pro Engineer profiles with explicit admin confirmation.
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

            {createdInviteLink && (
              <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs space-y-1">
                <div className="font-semibold text-emerald-900">Engineer Invitation Link Ready (24h single-use):</div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="flex-1 break-all bg-white px-2 py-1 rounded border">{createdInviteLink}</code>
                  <button type="button" className="hd-btn text-xs" onClick={() => setCreatedInviteLink(null)}>Dismiss</button>
                </div>
              </div>
            )}

            {suggestedStaff.length > 0 && staffQ.data?.canWrite && (
              <div className="rounded-lg border border-[#0f6e56]/40 bg-emerald-50/40 p-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#0f6e56]">
                    Verified Identity Suggestions ({suggestedStaff.length}) — Matched by ERPNext ID, Email, or Mobile only
                  </span>
                  <button
                    type="button"
                    className="hd-btn hd-btn-primary text-xs"
                    disabled={selectedBulkEmpIds.length === 0 || bulkLinkMut.isPending}
                    onClick={() => {
                      const pairs = suggestedStaff
                        .filter((s) => selectedBulkEmpIds.includes(s.empId) && s.suggestion)
                        .map((s) => ({ empId: s.empId, engineerId: s.suggestion!.engineerId }));
                      if (pairs.length > 0) bulkLinkMut.mutate(pairs);
                    }}
                  >
                    {bulkLinkMut.isPending ? 'Confirming...' : `Confirm Selected (${selectedBulkEmpIds.length})`}
                  </button>
                </div>
                <div className="space-y-1">
                  {suggestedStaff.map((s) => (
                    <label key={s.empId} className="flex flex-wrap items-center gap-2 rounded bg-white px-2.5 py-1.5 border border-slate-200">
                      <input
                        type="checkbox"
                        checked={selectedBulkEmpIds.includes(s.empId)}
                        onChange={(e) =>
                          setSelectedBulkEmpIds((prev) =>
                            e.target.checked ? [...prev, s.empId] : prev.filter((x) => x !== s.empId),
                          )
                        }
                      />
                      <span className="mono font-semibold">{s.empId}</span>
                      <span>{s.name}</span>
                      <span className="text-[#0f6e56] font-medium">-&gt; {s.suggestion!.engineerName} (#{s.suggestion!.engineerId})</span>
                      <span className="text-slate-500">({s.suggestion!.reason})</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
          </div>

          {pendingMap && (
            <div className="hd-card p-4 border-2 border-[#0f6e56] bg-emerald-50/40 space-y-3 text-xs">
              <h4 className="text-sm font-semibold text-slate-900">Confirm Employee Mapping</h4>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-500">Lystloc Employee</div>
                  <div className="font-semibold">{pendingMap.empName || pendingMap.empId}</div>
                  <div className="mono text-[11px] text-slate-600">Lystloc ID: {pendingMap.empId}</div>
                  {pendingMap.empErpId && <div className="text-[11px] text-slate-600">ERPNext: {pendingMap.empErpId}</div>}
                  {pendingMap.empEmail && <div className="text-[11px] text-slate-600">Email: {pendingMap.empEmail}</div>}
                </div>
                <div className="rounded border border-slate-200 bg-white p-2.5">
                  <div className="text-[10px] uppercase font-semibold text-slate-500">Target Native Engineer</div>
                  <div className="font-semibold">{pendingMap.engineerId ? pendingMap.engineerName : 'Unlink / Remove Mapping'}</div>
                  <div className="text-[11px] text-slate-600">{pendingMap.engineerMeta || '-'}</div>
                  {pendingMap.previousLystlocId && pendingMap.previousLystlocId !== pendingMap.empId && (
                    <div className="mt-1 text-amber-800 font-medium">
                      Warning: Replaces previous Lystloc ID {pendingMap.previousLystlocId}
                    </div>
                  )}
                </div>
              </div>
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

          {createEngModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
              <form
                className="hd-card w-full max-w-lg p-4 space-y-3 text-xs"
                onSubmit={(e) => {
                  e.preventDefault();
                  createEngMut.mutate(createEngModal);
                }}
              >
                <h3 className="text-sm font-bold text-[#0f6e56]">
                  Create &amp; Link Native Engineer Profile (Lystloc ID: {createEngModal.empId})
                </h3>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Engineer Display Name" required>
                    <input
                      className="hd-input text-xs"
                      required
                      value={createEngModal.displayName}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, displayName: e.target.value })}
                    />
                  </Field>
                  <Field label="Designation">
                    <input
                      className="hd-input text-xs"
                      value={createEngModal.designation}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, designation: e.target.value })}
                    />
                  </Field>
                  <Field label="ERPNext Employee ID">
                    <input
                      className="hd-input text-xs"
                      value={createEngModal.erpnextEmployeeId}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, erpnextEmployeeId: e.target.value })}
                    />
                  </Field>
                  <Field label="Service Zone">
                    <input
                      className="hd-input text-xs"
                      placeholder="e.g. Dehradun"
                      value={createEngModal.baseZone}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, baseZone: e.target.value })}
                    />
                  </Field>
                  <Field label="Mobile Number">
                    <input
                      className="hd-input text-xs"
                      value={createEngModal.phone}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, phone: e.target.value })}
                    />
                  </Field>
                  <Field label="Official Email">
                    <input
                      className="hd-input text-xs"
                      type="email"
                      value={createEngModal.email}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, email: e.target.value })}
                    />
                  </Field>
                </div>
                <label className="flex items-center gap-2 pt-1">
                  <input
                    type="checkbox"
                    checked={createEngModal.createInvite}
                    onChange={(e) =>
                      setCreateEngModal({
                        ...createEngModal,
                        createInvite: e.target.checked,
                        loginEmail: createEngModal.loginEmail || createEngModal.email,
                      })
                    }
                  />
                  <span>Also create Engineer account &amp; generate 24h invitation link</span>
                </label>
                {createEngModal.createInvite && (
                  <Field label="Login / Invitation Email" required>
                    <input
                      className="hd-input text-xs"
                      type="email"
                      required
                      value={createEngModal.loginEmail}
                      onChange={(e) => setCreateEngModal({ ...createEngModal, loginEmail: e.target.value })}
                    />
                  </Field>
                )}
                <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                  <button type="button" className="hd-btn text-xs" onClick={() => setCreateEngModal(null)}>Cancel</button>
                  <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={createEngMut.isPending}>
                    {createEngMut.isPending ? 'Creating...' : 'Create & Link Engineer'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="hd-card p-4 space-y-3">
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div className="flex flex-wrap gap-2">
                <Field label="Search Staff Directory">
                  <input
                    type="text"
                    className="hd-input text-xs w-64"
                    placeholder="Name, Lystloc ID, ERP ID, email, mobile..."
                    value={staffSearch}
                    onChange={(e) => { setStaffSearch(e.target.value); setStaffPage(1); }}
                  />
                </Field>
                <Field label="Mapping Status">
                  <select
                    className="hd-select text-xs w-44"
                    value={staffMappingFilter}
                    onChange={(e) => { setStaffMappingFilter(e.target.value); setStaffPage(1); }}
                  >
                    <option value="">All Statuses</option>
                    <option value="mapped">Mapped</option>
                    <option value="unmapped">Unmapped</option>
                    <option value="conflict">Conflict</option>
                    <option value="not_field_engineer">Not Field Engineer</option>
                  </select>
                </Field>
              </div>
              <div className="text-xs text-slate-500">
                Showing {pagedStaff.length} of {filteredStaff.length} employee(s)
              </div>
            </div>

            {staffQ.isLoading ? (
              <div className="text-sm text-slate-500">Loading staff directory...</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="p-2.5">Lystloc Emp ID</th>
                      <th className="p-2.5">Employee &amp; ERPNext</th>
                      <th className="p-2.5">Branch / Status</th>
                      <th className="p-2.5">Mapped Engineer &amp; Login</th>
                      <th className="p-2.5 min-w-[260px]">Link / Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {pagedStaff.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="p-4 text-center text-slate-500">
                          No matching Lystloc staff found.
                        </td>
                      </tr>
                    ) : (
                      pagedStaff.map((s) => (
                        <tr key={s.empId}>
                          <td className="p-2.5 font-mono font-semibold">{s.empId}</td>
                          <td className="p-2.5">
                            <div className="font-medium text-slate-900">{s.name || '—'}</div>
                            {s.erpnextEmployeeId && <div className="text-[11px] text-slate-500 mono">ERP: {s.erpnextEmployeeId}</div>}
                            {s.email && <div className="text-[11px] text-slate-500">{s.email}</div>}
                          </td>
                          <td className="p-2.5 space-y-1">
                            <div className="mono text-[11px]">{s.branchCode || '-'}</div>
                            <Badge
                              tone={
                                s.mappingStatus === 'mapped'
                                  ? 'success'
                                  : s.mappingStatus === 'conflict'
                                    ? 'danger'
                                    : s.mappingStatus === 'unmapped'
                                      ? 'warning'
                                      : 'neutral'
                              }
                            >
                              {s.mappingStatus === 'not_field_engineer' ? 'Not Field Engineer' : s.mappingStatus}
                            </Badge>
                            {s.conflictReason && <div className="text-[10px] text-red-700">{s.conflictReason}</div>}
                          </td>
                          <td className="p-2.5">
                            {s.engineerName ? (
                              <div className="space-y-0.5">
                                <div className="font-medium text-[#0f6e56]">{s.engineerName} (#{s.engineerId})</div>
                                <div className="text-[11px] text-slate-500">
                                  Login: {s.accountStatus}{s.userLogin ? ` (${s.userLogin})` : ''}
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-400">Not mapped</span>
                            )}
                          </td>
                          <td className="p-2.5 space-y-1.5">
                            {staffQ.data?.canWrite && s.mappingStatus !== 'not_field_engineer' && (
                              <SearchableCombobox
                                options={engineerOptions}
                                value={s.engineerId ?? ''}
                                placeholder="Search Engineer (#id, ERP, branch)..."
                                onChange={(nextId) => {
                                  if (!nextId) return;
                                  const eng = (staffQ.data?.engineers ?? []).find((x) => x.id === nextId);
                                  const opt = engineerOptions.find((o) => o.value === nextId);
                                  setPendingMap({
                                    empId: s.empId,
                                    empName: s.name,
                                    empEmail: s.email,
                                    empErpId: s.erpnextEmployeeId,
                                    engineerId: nextId,
                                    engineerName: eng?.name ?? '',
                                    engineerMeta: opt?.meta ?? '',
                                    previousLystlocId: eng?.lystlocId ?? '',
                                  });
                                }}
                              />
                            )}
                            {staffQ.data?.canWrite && (
                              <div className="flex flex-wrap gap-1.5">
                                {!s.engineerId && s.mappingStatus !== 'not_field_engineer' && (
                                  <>
                                    <button
                                      type="button"
                                      className="hd-btn text-[11px]"
                                      onClick={() =>
                                        setCreateEngModal({
                                          empId: s.empId,
                                          displayName: s.name || s.empId,
                                          erpnextEmployeeId: s.erpnextEmployeeId || '',
                                          email: s.email || '',
                                          phone: s.mobile || '',
                                          designation: 'Field Service Engineer',
                                          baseZone: '',
                                          createInvite: false,
                                          loginEmail: s.email || '',
                                        })
                                      }
                                    >
                                      + Create &amp; Link Profile
                                    </button>
                                    <button
                                      type="button"
                                      className="hd-btn text-[11px]"
                                      onClick={() => classifyMut.mutate({ empId: s.empId, classification: 'not_field_engineer' })}
                                    >
                                      Not Field Engineer
                                    </button>
                                  </>
                                )}
                                {s.mappingStatus === 'not_field_engineer' && (
                                  <button
                                    type="button"
                                    className="hd-btn text-[11px]"
                                    onClick={() => classifyMut.mutate({ empId: s.empId, classification: 'unclassified' })}
                                  >
                                    Restore to Unclassified
                                  </button>
                                )}
                                {s.engineerId && (
                                  <button
                                    type="button"
                                    className="text-[11px] text-red-700 hover:underline"
                                    onClick={() =>
                                      setPendingMap({
                                        empId: s.empId,
                                        empName: s.name,
                                        empEmail: s.email,
                                        empErpId: s.erpnextEmployeeId,
                                        engineerId: '',
                                        engineerName: '',
                                        engineerMeta: 'Unlinks Lystloc ID from this Engineer',
                                        previousLystlocId: s.empId,
                                      })
                                    }
                                  >
                                    Unmap
                                  </button>
                                )}
                              </div>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}

            {staffTotalPages > 1 && (
              <div className="flex items-center justify-between pt-2 text-xs">
                <button
                  type="button"
                  className="hd-btn text-xs"
                  disabled={staffPage <= 1}
                  onClick={() => setStaffPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span>Page {staffPage} of {staffTotalPages}</span>
                <button
                  type="button"
                  className="hd-btn text-xs"
                  disabled={staffPage >= staffTotalPages}
                  onClick={() => setStaffPage((p) => Math.min(staffTotalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            )}
          </div>

          {(staffQ.data?.duplicateReview ?? []).length > 0 && (
            <div className="hd-card p-4 space-y-2 text-xs border-amber-300">
              <h3 className="text-sm font-semibold text-amber-900">
                Duplicate / Ambiguous Engineer Name Review (Read-Only)
              </h3>
              <p className="text-slate-600">
                Identical display names are not automatically merged. Review Engineer IDs, linked Users, assignments, and reports before remapping.
              </p>
              <div className="space-y-2">
                {staffQ.data!.duplicateReview.map((grp) => (
                  <div key={grp.displayName} className="rounded border border-amber-200 bg-amber-50/40 p-2.5 space-y-1">
                    <div className="font-semibold">{grp.displayName} ({grp.count} profiles)</div>
                    <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                      {grp.profiles.map((p) => (
                        <div key={p.id} className="rounded bg-white border border-slate-200 p-2 space-y-0.5">
                          <div className="font-semibold text-[#0f6e56]">Engineer #{p.id} ({p.branchCode}) — {p.status}</div>
                          <div>User: {p.userLogin ? `${p.userLogin} (${p.accountStatus})` : 'Unlinked'}</div>
                          <div className="mono text-[11px]">ERP: {p.erpnextEmployeeId || '-'} | Lystloc: {p.lystlocId || '-'}</div>
                          <div className="text-[11px] text-slate-500">
                            Jobs: {p.assignmentCount} | FSRs: {p.reportCount} | Attendance: {p.attendanceCount}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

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
