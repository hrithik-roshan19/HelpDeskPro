import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Field, Badge, EmptyState, ErrorState, formatInr, MetricCard, PageHeader, Skeleton } from '../components/ui/Primitives.tsx';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export function AdminUsersRolesView() {
  const { branchId, reqCtx, notify, user, activeBranch } = useAuth();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [login, setLogin] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [createMode, setCreateMode] = useState<'invite' | 'temp_password'>('invite');
  const [additionalBranches, setAdditionalBranches] = useState<string[]>([]);
  const [engineerId, setEngineerId] = useState('');
  const [createEngineerProfile, setCreateEngineerProfile] = useState(true);
  const [erpId, setErpId] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designation, setDesignation] = useState('');
  const [department, setDepartment] = useState('');
  const [roleCode, setRoleCode] = useState('Support Agent');
  const [mobile, setMobile] = useState('');
  const [generatedLink, setGeneratedLink] = useState<{ label: string; url: string } | null>(null);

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
    queryKey: [branchId, 'admin-users', search, roleFilter, statusFilter],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set('q', search);
      if (roleFilter) qs.set('roleCode', roleFilter);
      if (statusFilter) qs.set('accountStatus', statusFilter);
      return apiFetch<{
        users: Array<{
          id: string;
          login: string;
          fullName: string | null;
          mobile: string | null;
          employeeCode: string | null;
          designation: string | null;
          accountStatus: string;
          lastLoginAt: string | null;
          createdAt: string;
          hasPendingInvite: boolean;
          isActive: boolean;
          linkedEngineer?: { id: string; displayName: string; status: string; erpnextEmployeeId: string | null } | null;
          grants: Array<{ role: { code: string } }>;
        }>;
        unlinkedEngineers?: Array<{ id: string; displayName: string; erpnextEmployeeId: string | null; phone: string }>;
      }>(reqCtx, `/api/admin/users?${qs.toString()}`);
    },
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
      apiFetch<{ user: unknown; inviteUrl?: string }>(reqCtx, '/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          login,
          fullName,
          additionalBranches, mode: createMode,
          ...(createMode === 'temp_password' ? { password, mustChangePassword: true } : {}),
          roleCode,
          mobile: mobile || null,
          engineerId: engineerId || null,
          createEngineerProfile: roleCode === 'Engineer' && !engineerId ? createEngineerProfile : false,
          erpnextEmployeeId: erpId || null,
          employeeCode: employeeCode || null,
          designation: designation || null,
          department: department || null,
          isActive: true,
        }),
      }),
    onSuccess: res => {
      if (res.inviteUrl) {
        setGeneratedLink({ label: `Invitation link for ${login}`, url: `${window.location.origin}${res.inviteUrl}` });
        notify('Account created with invitation link', 'ok');
      } else {
        notify('User created with scrypt hash', 'ok');
      }
      setAdditionalBranches([]); setEngineerId(''); setErpId(''); setLogin(''); setFullName(''); setPassword(''); setMobile(''); setEmployeeCode(''); setDesignation(''); setDepartment('');
      qc.invalidateQueries({ queryKey: [branchId, 'admin-users'] });
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-engineers'] });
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
      qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-engineers'] });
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
          {generatedLink && (
            <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{generatedLink.label}</div>
                <div className="mono truncate text-[11px]">{generatedLink.url}</div>
              </div>
              <button
                type="button"
                className="hd-btn text-xs"
                onClick={() => {
                  if (!navigator.clipboard) return notify('Select and copy the link manually.', 'err');
                  void navigator.clipboard.writeText(generatedLink.url).then(() => notify('Link copied', 'ok')).catch(() => notify('Select and copy the link manually.', 'err'));
                }}
              >
                Copy Link
              </button>
              <button type="button" className="hd-btn" onClick={() => setGeneratedLink(null)}>Dismiss</button>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <input className="hd-input max-w-xs" placeholder="Search name, email, emp ID…" value={search} onChange={e => setSearch(e.target.value)} />
            <select className="hd-select w-40 text-xs" aria-label="Filter Role" value={roleFilter} onChange={e => setRoleFilter(e.target.value)}>
              <option value="">All Roles</option>
              {['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director'].map(r => <option key={r} value={r}>{r}</option>)}
            </select>
            <select className="hd-select w-36 text-xs" aria-label="Filter Status" value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              {['Active', 'Invited', 'Deactivated'].map(s => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {usersQ.isLoading && <Skeleton />}
          {usersQ.isError && <ErrorState message={(usersQ.error as Error).message} onRetry={() => usersQ.refetch()} />}
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-2 pr-3">Employee / Email</th>
                <th className="py-2 pr-3">Emp ID</th>
                <th className="py-2 pr-3">Role</th>
                <th className="py-2 pr-3">Engineer Mapping</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 pr-3">Last Login</th>
                <th className="py-2">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(usersQ.data?.users ?? []).map(u => (
                <tr key={u.id} className="border-b border-[var(--border)] last:border-0">
                  <td className="py-2 pr-3 font-medium">
                    {u.fullName ?? u.login}
                    <div className="text-[11px] text-[var(--text-secondary)] mono">{u.login}</div>
                    {u.designation && <div className="text-[10px] text-[var(--text-secondary)]">{u.designation}</div>}
                  </td>
                  <td className="py-2 pr-3 mono">{u.employeeCode ?? '-'}</td>
                  <td className="py-2 pr-3">{u.id === user?.userId ? u.grants.map(g => g.role.code).join(', ') :
                    <select aria-label={'Role for ' + u.login} className="hd-select" value={u.grants[0]?.role.code}
                      onChange={e => void apiFetch(reqCtx, '/api/admin/users/' + u.id, { method: 'PUT', body: JSON.stringify({roleCode: e.target.value}) })
                        .then(() => qc.invalidateQueries({queryKey:[branchId,'admin-users']})).catch((e: Error) => notify(e.message,'err'))}>
                      {['Admin','Service Coordinator','Support Agent','Engineer','Manager','Director'].map(r => <option key={r}>{r}</option>)}
                    </select>}</td>
                  <td className="py-2 pr-3 text-[11px]">
                    {u.linkedEngineer ? (
                      <Badge tone="success">Mapped: {u.linkedEngineer.displayName} (#{u.linkedEngineer.id})</Badge>
                    ) : u.grants.some(g => g.role.code.toLowerCase() === 'engineer') ? (
                      <div className="flex flex-wrap items-center gap-1">
                        <Badge tone="warning">Unlinked Engineer</Badge>
                        <button
                          type="button"
                          className="hd-btn text-[10px]"
                          onClick={() =>
                            void apiFetch(reqCtx, `/api/admin/users/${u.id}`, {
                              method: 'PUT',
                              body: JSON.stringify({ createEngineerProfile: true }),
                            })
                              .then(() => {
                                notify('Native Engineer profile created & linked', 'ok');
                                return qc.invalidateQueries({ queryKey: [branchId, 'admin-users'] });
                              })
                              .catch((e: Error) => notify(e.message, 'err'))
                          }
                        >
                          Create &amp; Link Profile
                        </button>
                      </div>
                    ) : (
                      <span className="text-[var(--text-secondary)]">-</span>
                    )}
                  </td>
                  <td className="py-2 pr-3">
                    <Badge tone={u.isActive ? 'success' : u.accountStatus === 'Invited' ? 'warning' : 'danger'}>
                      {u.accountStatus || (u.isActive ? 'Active' : 'Deactivated')}
                    </Badge>
                  </td>
                  <td className="py-2 pr-3 mono text-[11px]">{u.lastLoginAt ? u.lastLoginAt.slice(0, 10) : 'Never'}</td>
                  <td className="py-2 flex flex-wrap gap-1">
                    {u.accountStatus !== 'Invited' && <button type="button" className="hd-btn text-[11px]" onClick={() => toggleActiveMut.mutate({ id: u.id, isActive: u.isActive })}>
                      {u.isActive ? 'Deactivate' : 'Activate'}
                    </button>}
                    {u.accountStatus === 'Invited' && <button
                      type="button"
                      className="hd-btn text-[11px]"
                      onClick={() => void apiFetch<{ inviteUrl: string }>(reqCtx, `/api/admin/users/${u.id}/invite`, { method: 'POST', body: '{}' }).then(r => { setGeneratedLink({ label: `Invite link for ${u.login}`, url: `${window.location.origin}${r.inviteUrl}` }); qc.invalidateQueries({ queryKey: [branchId, 'admin-users'] }); }).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      {u.hasPendingInvite ? 'Resend Invite' : 'Invite Link'}
                    </button>}
                    {u.hasPendingInvite && <button className="hd-btn" onClick={() => void apiFetch(reqCtx, '/api/admin/users/' + u.id + '/revoke-invite', {method:'POST',body:'{}'})
                      .then(() => { setGeneratedLink(null); return qc.invalidateQueries({queryKey:[branchId,'admin-users']}); }).catch((e: Error) => notify(e.message,'err'))}>Revoke Invite</button>}
                    {u.isActive && <button
                      type="button"
                      className="hd-btn text-[11px]"
                      onClick={() => void apiFetch<{ resetUrl: string }>(reqCtx, `/api/admin/users/${u.id}/initiate-reset`, { method: 'POST', body: '{}' }).then(r => setGeneratedLink({ label: `Reset link for ${u.login}`, url: `${window.location.origin}${r.resetUrl}` })).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      Reset Link
                    </button>}
                    <button
                      type="button"
                      className="hd-btn text-[11px]"
                      onClick={() => void apiFetch(reqCtx, `/api/admin/users/${u.id}/revoke-sessions`, { method: 'POST', body: '{}' }).then(() => notify('Sessions revoked', 'ok')).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      Revoke Sessions
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <form className="hd-card p-4 space-y-2.5" onSubmit={e => { e.preventDefault(); createMut.mutate(); }}>
          <h3 className="text-sm font-semibold">Create User</h3>
          <div className="flex gap-2 text-xs">
            <label className="flex items-center gap-1"><input type="radio" checked={createMode === 'temp_password'} onChange={() => setCreateMode('temp_password')} /> Temp Password</label>
            <label className="flex items-center gap-1"><input type="radio" checked={createMode === 'invite'} onChange={() => setCreateMode('invite')} /> Invite Link</label>
          </div>
          <Field label="Full Name" required>
            <input className="hd-input" placeholder="Full Name" value={fullName} onChange={e => setFullName(e.target.value)} />
          </Field>
          <Field label="Email Login" required>
            <input className="hd-input" type="email" placeholder="Email Login" value={login} onChange={e => setLogin(e.target.value)} />
          </Field>
          {createMode === 'temp_password' && (
            <>
              <Field label="Password (min 8 chars)" required>
                <input className="hd-input" type="password" minLength={8} placeholder="Password (min 8 chars)" value={password} onChange={e => setPassword(e.target.value)} />
              </Field>
              <label className="flex items-center gap-2 text-xs">
                <span>Require password change on first login</span>
              </label>
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <input className="hd-input text-xs" placeholder="Employee ID" value={employeeCode} onChange={e => setEmployeeCode(e.target.value)} />
            <input className="hd-input text-xs" pattern="[6-9][0-9]{9}" placeholder="10-digit Mobile" value={mobile} onChange={e => setMobile(e.target.value)} />
            <input className="hd-input text-xs" placeholder="Designation" value={designation} onChange={e => setDesignation(e.target.value)} />
            <input className="hd-input text-xs" placeholder="Department" value={department} onChange={e => setDepartment(e.target.value)} />
          </div>
          <p className="text-xs">Branch: {activeBranch?.branchName || activeBranch?.branchCode}. Optional links use local synced records.</p>
          {user?.grants.filter(g => g.branchId !== branchId && g.tenantId === activeBranch?.tenantId && g.permissions.includes('*')).map(g =>
            <label className="flex gap-2 text-xs" key={g.branchId}><input type="checkbox" checked={additionalBranches.includes(g.branchId)}
              onChange={e => setAdditionalBranches(e.target.checked ? [...additionalBranches,g.branchId] : additionalBranches.filter(id => id !== g.branchId))}/>
              Also grant access to {g.branchName ?? g.branchCode}
            </label>)}
          <Field label="Role" required>
            <select className="hd-select" value={roleCode} onChange={e => setRoleCode(e.target.value)} aria-label="User Role">
              {['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director'].map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </Field>
          {roleCode === 'Engineer' && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 space-y-2 text-xs">
              <div className="font-semibold text-[#0f6e56]">Engineer Profile Mapping</div>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={createEngineerProfile && !engineerId}
                  onChange={() => { setEngineerId(''); setCreateEngineerProfile(true); }}
                />
                <span>Create new native Engineer profile automatically</span>
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="radio"
                  checked={!createEngineerProfile || Boolean(engineerId)}
                  onChange={() => setCreateEngineerProfile(false)}
                />
                <span>Link an existing unlinked Engineer record</span>
              </label>
              {(!createEngineerProfile || Boolean(engineerId)) && (
                <select
                  className="hd-select text-xs"
                  aria-label="Select existing unlinked engineer"
                  value={engineerId}
                  onChange={e => setEngineerId(e.target.value)}
                >
                  <option value="">Select unlinked Engineer in branch…</option>
                  {(usersQ.data?.unlinkedEngineers ?? []).map(eng => (
                    <option key={eng.id} value={eng.id}>
                      {eng.displayName} (#{eng.id}){eng.erpnextEmployeeId ? ` - ${eng.erpnextEmployeeId}` : ''}
                    </option>
                  ))}
                </select>
              )}
              <input className="hd-input text-xs" aria-label="ERPNext employee ID" placeholder="Optional ERPNext employee ID" value={erpId} onChange={e => setErpId(e.target.value)} />
            </div>
          )}
          {roleCode !== 'Engineer' && (
            <div className="grid grid-cols-2 gap-2">
              <input className="hd-input text-xs" aria-label="Native engineer ID" placeholder="Native engineer ID" inputMode="numeric" value={engineerId} onChange={e => setEngineerId(e.target.value)} />
              <input className="hd-input text-xs" aria-label="ERPNext employee ID" placeholder="ERPNext employee ID" value={erpId} onChange={e => setErpId(e.target.value)} />
            </div>
          )}
          <button type="submit" className="hd-btn hd-btn-primary w-full" disabled={createMut.isPending}>
            {createMut.isPending ? 'Creating…' : createMode === 'invite' ? 'Create & Generate Invite' : 'Create User'}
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
