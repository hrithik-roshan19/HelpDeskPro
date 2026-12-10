import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Field, Badge, EmptyState, ErrorState, formatInr, MetricCard, PageHeader, Skeleton } from '../components/ui/Primitives.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function AdminUsersRolesView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [login, setLogin] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [roleCode, setRoleCode] = useState('Support Agent');
  const [mobile, setMobile] = useState('');

  const [adminTab, setAdminTab] = useState<'users' | 'roles-profiles' | 'permission-manager'>('users');
  const [newRoleCode, setNewRoleCode] = useState('');
  const [newRoleDesc, setNewRoleDesc] = useState('');
  const [profileName, setProfileName] = useState('');
  const [profileDesc, setProfileDesc] = useState('');
  const [profileRoleIds, setProfileRoleIds] = useState<string[]>([]);
  const [permRoleId, setPermRoleId] = useState('');
  const [permDoctype, setPermDoctype] = useState('Ticket');
  const [permActions, setPermActions] = useState<string[]>(['read']);
  const [permOnlyOwner, setPermOnlyOwner] = useState(false);

  const usersQ = useQuery({
    queryKey: [branchId, 'admin-users', search],
    queryFn: () => apiFetch<{ users: Array<{ id: string; login: string; fullName: string | null; mobile: string | null; isActive: boolean; grants: Array<{ role: { code: string } }> }> }>(
      reqCtx,
      `/api/admin/users?q=${encodeURIComponent(search)}`,
    ),
  });

  const rolesQ = useQuery({
    queryKey: [branchId, 'admin-roles'],
    queryFn: () => apiFetch<{ roles: Array<{ role: string; permissions: string[]; readOnly: boolean }>; dynamicRolesEnabled?: boolean }>(reqCtx, '/api/admin/roles'),
  });

  const customRolesQ = useQuery({
    queryKey: [branchId, 'admin-custom-roles'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; code: string; description: string; isSystem: boolean; isFixedDefault: boolean; isActive: boolean; usersCount: number; profilesCount: number }>; dynamicRolesEnabled: boolean }>(reqCtx, '/api/admin/custom-roles'),
  });

  const profilesQ = useQuery({
    queryKey: [branchId, 'admin-role-profiles'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; name: string; description: string; roleIds: string[]; roleNames: string[]; usersCount: number }> }>(reqCtx, '/api/admin/role-profiles'),
  });

  const doctypesQ = useQuery({
    queryKey: [branchId, 'admin-doctypes'],
    queryFn: () => apiFetch<{ doctypes: Array<{ name: string; actions: Array<{ key: string; label: string }>; owner: boolean; note: string }> }>(reqCtx, '/api/admin/doctypes'),
  });

  const docPermsQ = useQuery({
    queryKey: [branchId, 'admin-doc-perms'],
    queryFn: () => apiFetch<{ items: Array<{ roleId: string; doctype: string; actions: string[]; onlyIfOwner: boolean; role: { code: string } }> }>(reqCtx, '/api/admin/doc-permissions'),
  });

  const createCustomRoleMut = useMutation({
    mutationFn: () => apiFetch(reqCtx, '/api/admin/custom-roles', { method: 'POST', body: JSON.stringify({ code: newRoleCode, description: newRoleDesc, isActive: true }) }),
    onSuccess: () => {
      notify('Custom role created', 'ok');
      setNewRoleCode(''); setNewRoleDesc('');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-custom-roles'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const createProfileMut = useMutation({
    mutationFn: () => apiFetch(reqCtx, '/api/admin/role-profiles', { method: 'POST', body: JSON.stringify({ name: profileName, description: profileDesc, roleIds: profileRoleIds }) }),
    onSuccess: () => {
      notify('Role profile saved', 'ok');
      setProfileName(''); setProfileDesc(''); setProfileRoleIds([]);
      qc.invalidateQueries({ queryKey: [branchId, 'admin-role-profiles'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const saveDocPermMut = useMutation({
    mutationFn: () => apiFetch(reqCtx, '/api/admin/doc-permissions', { method: 'PUT', body: JSON.stringify({ roleId: permRoleId, doctype: permDoctype, actions: permActions, onlyIfOwner: permOnlyOwner }) }),
    onSuccess: () => {
      notify('Role permissions updated (audited)', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-doc-perms'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const createMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, '/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({ login, fullName, password, roleCode, mobile: mobile || null, isActive: true }),
      }),
    onSuccess: () => {
      notify('User created with scrypt hash', 'ok');
      setLogin(''); setFullName(''); setPassword(''); setMobile('');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-users'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const toggleActiveMut = useMutation({
    mutationFn: (u: { id: string; isActive: boolean }) =>
      apiFetch(reqCtx, `/api/admin/users/${u.id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !u.isActive }),
      }),
    onSuccess: () => {
      notify('User status updated', 'ok');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-users'] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Users & Six-Role Permissions"
        breadcrumbs={['Management', 'Users & Roles']}
        subtitle="Manage branch-scoped accounts, custom roles, role profiles, and the Role Permission Manager."
      />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {([
            ['users', 'Users & 6-Role Matrix'],
            ['roles-profiles', 'Custom Roles & Profiles'],
            ['permission-manager', 'Role Permission Manager'],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" className={`hd-btn text-xs ${adminTab === key ? 'hd-btn-primary' : ''}`} onClick={() => setAdminTab(key)}>
              {label}
            </button>
          ))}
        </div>
        <Badge tone={rolesQ.data?.dynamicRolesEnabled ? 'success' : 'warning'}>
          {rolesQ.data?.dynamicRolesEnabled ? 'Dynamic Enforcement: Enabled' : 'Dynamic Enforcement: Disabled (Approval Required)'}
        </Badge>
      </div>

      {adminTab === 'roles-profiles' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="hd-card p-4 space-y-3">
            <h3 className="text-sm font-semibold">Roles ({customRolesQ.data?.items.length ?? 0})</h3>
            <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); createCustomRoleMut.mutate(); }}>
              <Field label="New custom role name" required>
                <input className="hd-input flex-1 min-w-[140px]" placeholder="New custom role name" value={newRoleCode} onChange={e => setNewRoleCode(e.target.value)} />
              </Field>
              <input className="hd-input flex-1 min-w-[140px]" placeholder="Description" value={newRoleDesc} onChange={e => setNewRoleDesc(e.target.value)} />
              <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={createCustomRoleMut.isPending}>Add Role</button>
            </form>
            <div className="space-y-1 text-xs">
              {(customRolesQ.data?.items ?? []).map(r => (
                <div key={r.id} className="flex items-center justify-between rounded bg-[var(--bg-secondary)] px-3 py-1.5">
                  <span><span className="font-medium">{r.code}</span> {r.description ? `— ${r.description}` : ''}</span>
                  <span className="flex gap-1.5">
                    {r.isSystem && <Badge tone="info">System</Badge>}
                    {r.isFixedDefault && !r.isSystem && <Badge tone="neutral">Default</Badge>}
                    <Badge tone={r.isActive ? 'success' : 'danger'}>{r.isActive ? 'Active' : 'Inactive'}</Badge>
                  </span>
                </div>
              ))}
            </div>
          </div>
          <div className="hd-card p-4 space-y-3">
            <h3 className="text-sm font-semibold">Role Profiles ({profilesQ.data?.items.length ?? 0})</h3>
            <form className="space-y-2" onSubmit={e => { e.preventDefault(); createProfileMut.mutate(); }}>
              <Field label="Profile name (e.g. Senior Field Lead)" required>
                <input className="hd-input" placeholder="Profile name (e.g. Senior Field Lead)" value={profileName} onChange={e => setProfileName(e.target.value)} />
              </Field>
              <input className="hd-input" placeholder="Description" value={profileDesc} onChange={e => setProfileDesc(e.target.value)} />
              <div className="flex flex-wrap gap-2 text-xs">
                {(customRolesQ.data?.items ?? []).filter(r => r.isActive).map(r => (
                  <label key={r.id} className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      checked={profileRoleIds.includes(r.id)}
                      onChange={e => setProfileRoleIds(prev => e.target.checked ? [...prev, r.id] : prev.filter(x => x !== r.id))}
                    />
                    {r.code}
                  </label>
                ))}
              </div>
              <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={createProfileMut.isPending || profileRoleIds.length === 0}>Save Profile</button>
            </form>
            <div className="space-y-1 text-xs">
              {(profilesQ.data?.items ?? []).map(p => (
                <div key={p.id} className="rounded bg-[var(--bg-secondary)] px-3 py-1.5">
                  <div className="font-medium">{p.name} ({p.usersCount} users)</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">{p.roleNames.join(', ')}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {adminTab === 'permission-manager' && (
        <div className="hd-card p-4 space-y-3 text-xs">
          <h3 className="text-sm font-semibold">Role Permission Manager</h3>
          <div className="grid gap-3 md:grid-cols-3">
            <select className="hd-select" value={permRoleId} onChange={e => setPermRoleId(e.target.value)} aria-label="Permission Role">
              <option value="">Select Role…</option>
              {(customRolesQ.data?.items ?? []).filter(r => !r.isSystem).map(r => (
                <option key={r.id} value={r.id}>{r.code}</option>
              ))}
            </select>
            <select className="hd-select" value={permDoctype} onChange={e => setPermDoctype(e.target.value)} aria-label="Permission Doctype">
              {(doctypesQ.data?.doctypes ?? []).map(d => (
                <option key={d.name} value={d.name}>{d.name}</option>
              ))}
            </select>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={permOnlyOwner} onChange={e => setPermOnlyOwner(e.target.checked)} />
              Only If Creator / Assigned
            </label>
          </div>
          <div className="flex flex-wrap gap-3">
            {(doctypesQ.data?.doctypes.find(d => d.name === permDoctype)?.actions ?? []).map(a => (
              <label key={a.key} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={permActions.includes(a.key)}
                  onChange={e => setPermActions(prev => e.target.checked ? [...prev, a.key] : prev.filter(x => x !== a.key))}
                />
                {a.label}
              </label>
            ))}
          </div>
          <button type="button" className="hd-btn hd-btn-primary text-xs" disabled={!permRoleId || saveDocPermMut.isPending} onClick={() => saveDocPermMut.mutate()}>
            {saveDocPermMut.isPending ? 'Saving…' : 'Save Doctype Permissions'}
          </button>
          <div className="border-t border-[var(--border)] pt-2 space-y-1">
            {(docPermsQ.data?.items ?? []).map(dp => (
              <div key={`${dp.roleId}-${dp.doctype}`} className="flex items-center justify-between rounded bg-[var(--bg-secondary)] px-3 py-1">
                <span><span className="font-medium">{dp.role.code}</span> / {dp.doctype}</span>
                <span className="mono">{dp.actions.join(', ')}{dp.onlyIfOwner ? ' [Own Only]' : ''}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {adminTab === 'users' && (
      <>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <div className="hd-card p-4 overflow-x-auto space-y-3">
          <input className="hd-input max-w-xs" placeholder="Search users…" value={search} onChange={e => setSearch(e.target.value)} />
          {usersQ.isLoading && <Skeleton />}
          {usersQ.isError && <ErrorState message={(usersQ.error as Error).message} onRetry={() => usersQ.refetch()} />}
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Name / Login</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2">Action</th>
              </tr>
            </thead>
            <tbody>
              {(usersQ.data?.users ?? []).map(u => (
                <tr key={u.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 font-medium">{u.fullName ?? u.login}<div className="text-[11px] text-[var(--text-secondary)] mono">{u.login}</div></td>
                  <td className="py-2 pr-3">{u.grants.map(g => g.role.code).join(', ')}</td>
                  <td className="py-2 pr-3">
                    <Badge tone={u.isActive ? 'success' : 'danger'}>{u.isActive ? 'Active' : 'Inactive'}</Badge>
                  </td>
                  <td className="py-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => toggleActiveMut.mutate({ id: u.id, isActive: u.isActive })}>
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form className="hd-card p-4 space-y-2.5" onSubmit={e => { e.preventDefault(); createMut.mutate(); }}>
          <h3 className="text-sm font-semibold">Create User</h3>
          <Field label="Full Name" required>
            <input className="hd-input" placeholder="Full Name" value={fullName} onChange={e => setFullName(e.target.value)} />
          </Field>
          <Field label="Email Login" required>
            <input className="hd-input" type="email" placeholder="Email Login" value={login} onChange={e => setLogin(e.target.value)} />
          </Field>
          <Field label="Password (min 8 chars)" required>
            <input className="hd-input" type="password" minLength={8} placeholder="Password (min 8 chars)" value={password} onChange={e => setPassword(e.target.value)} />
          </Field>
          <input className="hd-input" pattern="[6-9][0-9]{9}" placeholder="10-digit Mobile" value={mobile} onChange={e => setMobile(e.target.value)} />
          <Field label="Role" required>
            <select className="hd-select" value={roleCode} onChange={e => setRoleCode(e.target.value)} aria-label="User Role">
              {['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director'].map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={createMut.isPending}>
            {createMut.isPending ? 'Creating…' : 'Create User'}
          </button>
        </form>
      </div>

      <div className="hd-card p-4 overflow-x-auto">
        <h3 className="text-sm font-semibold mb-2">Six-Role Permission Matrix</h3>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Role</th>
              <th className="py-2 pr-3">Access Mode</th>
              <th className="py-2">Granted Permissions</th>
            </tr>
          </thead>
          <tbody>
            {(rolesQ.data?.roles ?? []).map(r => (
              <tr key={r.role} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 font-semibold">{r.role}</td>
                <td className="py-2 pr-3"><Badge tone={r.readOnly ? 'warning' : 'info'}>{r.readOnly ? 'Read-Only' : 'Read / Write'}</Badge></td>
                <td className="py-2 mono">{r.permissions.join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      </>
      )}
    </div>
  );
}

export function NativeReportsView() {
  const { branchId, reqCtx, token } = useAuth();
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const qs = `status=${encodeURIComponent(status)}&priority=${encodeURIComponent(priority)}&dateFrom=${encodeURIComponent(dateFrom)}&dateTo=${encodeURIComponent(dateTo)}`;
  const reportQ = useQuery({
    queryKey: [branchId, 'native-reports', status, priority, dateFrom, dateTo],
    queryFn: () => apiFetch<{
      totalTickets: number;
      slaCompliance: { metOrOnTrack: number; breached: number };
      avgFirstResponseMinutes: number | null;
      chargeableTotalInr: string;
      avgFeedbackRating: number | null;
      byStatus: Record<string, number>;
      byPriority: Record<string, number>;
      amcRenewals: Array<{ id: string; contractCode: string | null; companyName: string; endDate: string | null }>;
    }>(reqCtx, `/api/reports/summary?${qs}`),
  });

  const d = reportQ.data;
  const exportCsv = () => {
    const url = `/api/reports/export.csv?${qs}`;
    fetch(url, { headers: { Authorization: `Bearer ${token}`, 'X-Branch-Id': branchId ?? '' } })
      .then(r => r.blob())
      .then(blob => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'helpdesk-report.csv';
        a.click();
      });
  };

  return (
    <div className="space-y-4">
      <PageHeader
        title="Parameterized Service Reports"
        breadcrumbs={['Management', 'Reports']}
        actions={(
          <>
            <button type="button" className="hd-btn text-xs" onClick={exportCsv}>Export CSV</button>
            <button type="button" className="hd-btn text-xs" onClick={() => window.print()}>Print Report</button>
          </>
        )}
      />

      <div className="hd-card p-3 flex flex-wrap gap-2">
        <select className="hd-select max-w-[180px]" value={status} onChange={e => setStatus(e.target.value)} aria-label="Report Status Filter">
          <option value="">All Statuses</option>
          {['New', 'Acknowledged', 'In Progress', 'Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Closed', 'Cancelled'].map(s => <option key={s} value={s}>{s}</option>)}
        </select>
        <select className="hd-select max-w-[140px]" value={priority} onChange={e => setPriority(e.target.value)} aria-label="Report Priority Filter">
          <option value="">All Priorities</option>
          {['P1', 'P2', 'P3', 'P4'].map(p => <option key={p} value={p}>{p}</option>)}
        </select>
        <input type="date" className="hd-input max-w-[150px]" value={dateFrom} onChange={e => setDateFrom(e.target.value)} aria-label="From Date" />
        <input type="date" className="hd-input max-w-[150px]" value={dateTo} onChange={e => setDateTo(e.target.value)} aria-label="To Date" />
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard label="Filtered Tickets" value={d?.totalTickets ?? 0} />
        <MetricCard label="SLA Met / On Track" value={d?.slaCompliance?.metOrOnTrack ?? 0} />
        <MetricCard label="Chargeable Revenue (INR)" value={formatInr(d?.chargeableTotalInr)} />
        <MetricCard label="Avg First Response" value={d?.avgFirstResponseMinutes !== null && d?.avgFirstResponseMinutes !== undefined ? `${d.avgFirstResponseMinutes} min` : '—'} />
      </div>

      <div className="hd-card p-4">
        <h3 className="text-sm font-semibold mb-2">AMC Renewals Overview</h3>
        {(d?.amcRenewals ?? []).length === 0 ? (
          <EmptyState title="No AMC contracts found" />
        ) : (
          <div className="space-y-1 text-xs">
            {(d?.amcRenewals ?? []).map(a => (
              <div key={a.id} className="flex justify-between border-b border-[var(--border)] py-1.5 last:border-0">
                <span><strong className="mono">{a.contractCode}</strong> — {a.companyName}</span>
                <span className="mono">{a.endDate ? a.endDate.slice(0, 10) : '—'}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuditHistoryView() {
  const { branchId, reqCtx } = useAuth();
  const [action, setAction] = useState('');
  const [actorRef, setActorRef] = useState('');

  const auditQ = useQuery({
    queryKey: [branchId, 'audit-logs', action, actorRef],
    queryFn: () => apiFetch<{ items: Array<{ id: string; action: string; actorRef: string | null; subjectRef: string; outcome: string | null; occurredAt: string }> }>(
      reqCtx,
      `/api/audit-logs?action=${encodeURIComponent(action)}&actorRef=${encodeURIComponent(actorRef)}`,
    ),
  });

  return (
    <div className="space-y-4">
      <PageHeader title="Audit History" breadcrumbs={['Management', 'Audit History']} subtitle="Immutable security, RBAC, and business-event log." />
      <div className="hd-card p-4 space-y-3 overflow-x-auto">
        <div className="flex flex-wrap gap-2">
          <input className="hd-input max-w-xs" placeholder="Filter by action (e.g. ticket, admin)…" value={action} onChange={e => setAction(e.target.value)} />
          <input className="hd-input max-w-xs" placeholder="Filter by actor…" value={actorRef} onChange={e => setActorRef(e.target.value)} />
        </div>
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
              <th className="py-2 pr-3">Timestamp</th>
              <th className="py-2 pr-3">Action</th>
              <th className="py-2 pr-3">Actor</th>
              <th className="py-2 pr-3">Subject</th>
              <th className="py-2">Outcome</th>
            </tr>
          </thead>
          <tbody>
            {(auditQ.data?.items ?? []).map(a => (
              <tr key={a.id} className="border-b border-[var(--border)] last:border-0">
                <td className="py-2 pr-3 mono">{a.occurredAt.slice(0, 19).replace('T', ' ')}</td>
                <td className="py-2 pr-3 mono font-medium">{a.action}</td>
                <td className="py-2 pr-3">{a.actorRef ?? 'system'}</td>
                <td className="py-2 pr-3 mono">{a.subjectRef}</td>
                <td className="py-2"><Badge tone={a.outcome === 'succeeded' ? 'success' : 'danger'}>{a.outcome ?? 'logged'}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
