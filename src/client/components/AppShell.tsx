import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { GlobalSearchModal } from './GlobalSearchModal.tsx';

export type NavViewId =
  | 'new-call'
  | 'all-tickets'
  | 'today'
  | 'feedback'
  | 'amc'
  | 'planner'
  | 'blockers'
  | 'agents'
  | 'reports'
  | 'settings'
  | 'customers'
  | 'contacts'
  | 'sites'
  | 'assets'
  | 'amc-contracts'
  | 'engineers'
  | 'service-zones'
  | 'ticket-categories'
  | 'sla-policies'
  | 'diagnostic-questions'
  | 'integrations'
  | 'native-dashboard'
  | 'native-tickets'
  | 'native-new-ticket'
  | 'admin-users'
  | 'native-reports'
  | 'audit-history'
  | 'rate-card'
  | 'my-jobs'
  | 'dropdown-options'
  | 'live-map'
  | 'travel-allowance';

export type SidebarBadges = {
  openTickets?: number;
  todayCalls?: number;
  amcCount?: number;
  planCount?: number;
  blockerCount?: number;
};

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: NavViewId; label: string; badgeKey?: keyof SidebarBadges; perm?: string }>;
}> = [
  {
    group: 'Workspace',
    items: [
      { id: 'native-dashboard', label: 'FSM Dashboard', perm: 'tickets:read' },
      { id: 'native-tickets', label: 'Native Tickets', perm: 'tickets:read' },
      { id: 'native-new-ticket', label: 'New Native Ticket', perm: 'tickets:write' },
      { id: 'new-call', label: 'New Call', perm: 'tickets:write' },
      { id: 'all-tickets', label: 'All Tickets', badgeKey: 'openTickets', perm: 'tickets:read' },
      { id: 'today', label: 'Today', badgeKey: 'todayCalls', perm: 'tickets:read' },
      { id: 'planner', label: 'Call planner', badgeKey: 'planCount', perm: 'tickets:read' },
      { id: 'my-jobs', label: 'My Jobs', perm: 'tickets:read' },
      { id: 'blockers', label: 'Blockers', badgeKey: 'blockerCount', perm: 'tickets:read' },
      { id: 'feedback', label: 'Feedback', perm: 'tickets:read' },
    ],
  },
  {
    group: 'Masters',
    items: [
      { id: 'customers', label: 'Customers', perm: 'masters:read' },
      { id: 'contacts', label: 'Contacts', perm: 'masters:read' },
      { id: 'sites', label: 'Sites', perm: 'masters:read' },
      { id: 'assets', label: 'Assets', perm: 'masters:read' },
      { id: 'amc-contracts', label: 'AMC Contracts', badgeKey: 'amcCount', perm: 'masters:read' },
      { id: 'amc', label: 'Legacy AMC', perm: 'masters:read' },
    ],
  },
  {
    group: 'Workforce',
    items: [
      { id: 'engineers', label: 'Engineers & Skills', perm: 'masters:read' },
      { id: 'service-zones', label: 'Service Zones', perm: 'masters:read' },
      { id: 'live-map', label: 'Live Map', perm: 'masters:read' },
      { id: 'agents', label: 'Legacy Agents', perm: 'masters:read' },
    ],
  },
  {
    group: 'Configuration',
    items: [
      { id: 'ticket-categories', label: 'Ticket Categories', perm: 'masters:read' },
      { id: 'diagnostic-questions', label: 'Diagnostic Questions', perm: 'masters:read' },
      { id: 'sla-policies', label: 'SLA & Business Hours', perm: 'masters:read' },
      { id: 'rate-card', label: 'Rate Card & GST', perm: 'masters:read' },
      { id: 'dropdown-options', label: 'Dropdown Options', perm: 'admin:write' },
    ],
  },
  {
    group: 'Management',
    items: [
      { id: 'native-reports', label: 'Service Reports', perm: 'reports:read' },
      { id: 'travel-allowance', label: 'Travel Allowance', perm: 'reports:read' },
      { id: 'reports', label: 'Legacy CSV Reports', perm: 'reports:read' },
      { id: 'admin-users', label: 'Users & Roles', perm: 'admin:write' },
      { id: 'audit-history', label: 'Audit History', perm: 'admin:write' },
      { id: 'integrations', label: 'Integration Status', perm: 'masters:read' },
      { id: 'settings', label: 'Settings' },
    ],
  },
];

const VIEW_TITLES: Record<NavViewId, string> = {
  'new-call': 'Register New Call',
  'all-tickets': 'All Tickets',
  today: 'Today Snapshot',
  feedback: 'Customer Feedback',
  amc: 'Legacy AMC Contracts',
  planner: 'Call Planner',
  blockers: 'Blockers & Visits',
  agents: 'Legacy Agents',
  reports: 'Legacy Reports & Export',
  settings: 'Environment & Cache Settings',
  customers: 'Customers (ERPNext-Owned)',
  contacts: 'Contact Management',
  sites: 'Sites & Geofencing',
  assets: 'Asset Register & QR',
  'amc-contracts': 'AMC Contracts',
  engineers: 'Engineers & Skill Matrix',
  'service-zones': 'Service Zones',
  'ticket-categories': 'Ticket Categories',
  'sla-policies': 'SLA Policies & Business Hours',
  'diagnostic-questions': 'Diagnostic Questions',
  integrations: 'Integration Status',
  'native-dashboard': 'Independent FSM Dashboard',
  'native-tickets': 'Native Ticket Workspace',
  'native-new-ticket': 'Create Native Ticket',
  'admin-users': 'Users & Six-Role Permissions',
  'native-reports': 'Parameterized Service Reports',
  'audit-history': 'Audit History',
  'rate-card': 'Rate Card & Default GST',
  'my-jobs': 'My Jobs & Notifications',
  'dropdown-options': 'Dropdown Options',
  'live-map': 'Live Map & Field Tracking',
  'travel-allowance': 'Travel Allowance & Claims',
};

const ROLE_LABELS: Record<string, string> = {
  admin: 'Administrator',
  administrator: 'Administrator',
  branch_head: 'Branch Head',
  service_coordinator: 'Service Coordinator',
  back_office: 'Back Office',
  engineer: 'Engineer',
  viewer: 'Viewer',
};

function formatRoleLabel(role?: string | null): string {
  if (!role) return 'User';
  const normalized = role.trim().toLowerCase();
  if (ROLE_LABELS[normalized]) return ROLE_LABELS[normalized];
  return normalized
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map(w => w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

export function AppShell(props: {
  activeView: NavViewId;
  onSelectView: (view: NavViewId, ticketId?: string) => void;
  badges: SidebarBadges;
  activeTicketBadge?: string;
  children: React.ReactNode;
}) {
  const { user, branchId, reqCtx, activeBranch, setBranchId, logout, can, toasts } = useAuth();
  const qc = useQueryClient();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('hd_sidebar_collapsed') === '1'; } catch { return false; }
  });
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>(() => {
    const defaults: Record<string, boolean> = {};
    for (const g of NAV_GROUPS) defaults[g.group] = true;
    try {
      const saved = localStorage.getItem('hd_nav_groups_open');
      if (saved) {
        const parsed = JSON.parse(saved) as Record<string, unknown>;
        for (const g of NAV_GROUPS) {
          if (typeof parsed[g.group] === 'boolean') defaults[g.group] = parsed[g.group] as boolean;
        }
      }
    } catch {
      // Ignore invalid localStorage state
    }
    return defaults;
  });
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const notifQ = useQuery({
    queryKey: [branchId, 'notifications'],
    queryFn: () => apiFetch<{ notifications: Array<{ id: string; ticketId: string; ticketNumber: string; level: string; note: string; read: boolean }>; unreadCount: number }>(reqCtx, '/api/notifications'),
    enabled: Boolean(user && branchId),
  });

  const markReadMut = useMutation({
    mutationFn: (id: string) => apiFetch(reqCtx, `/api/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [branchId, 'notifications'] }),
  });

  useEffect(() => {
    const t = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setNotifOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const activeGrp = NAV_GROUPS.find(g => g.items.some(i => i.id === props.activeView));
    if (activeGrp) {
      setOpenGroups(prev => {
        if (prev[activeGrp.group]) return prev;
        const next = { ...prev, [activeGrp.group]: true };
        try { localStorage.setItem('hd_nav_groups_open', JSON.stringify(next)); } catch {}
        return next;
      });
    }
  }, [props.activeView]);

  const toggleGroup = (groupName: string) => {
    setOpenGroups(prev => {
      const next = { ...prev, [groupName]: !prev[groupName] };
      try { localStorage.setItem('hd_nav_groups_open', JSON.stringify(next)); } catch {}
      return next;
    });
  };

  const toggleCollapsed = () => {
    setCollapsed(prev => {
      const next = !prev;
      try { localStorage.setItem('hd_sidebar_collapsed', next ? '1' : '0'); } catch {}
      return next;
    });
  };

  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');

  const selectAndClose = (id: NavViewId) => {
    props.onSelectView(id);
    setDrawerOpen(false);
  };

  return (
    <div className="flex h-screen min-h-[600px] overflow-hidden bg-[var(--bg-tertiary)] text-[var(--text-primary)]">
      {drawerOpen && (
        <div
          className="fixed inset-0 z-30 bg-black/40 md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-sidebar"
        aria-label="Primary navigation"
        className={[
          'fixed inset-y-0 left-0 z-40 flex flex-shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-primary)] transition-transform duration-200 ease-out md:transition-[width] motion-reduce:transition-none md:static md:translate-x-0',
          collapsed ? 'w-[236px] md:w-[68px]' : 'w-[236px]',
          drawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none md:pointer-events-auto',
        ].join(' ')}
      >
        <div className="border-b border-[var(--border)] px-3.5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[var(--accent)] text-white font-semibold text-sm">
              HP
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold leading-tight">HelpDesk Pro</div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate">
                {activeBranch?.branchName ?? activeBranch?.branchCode ?? 'IT Call Registration'}
              </div>
            </div>
          </div>


        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2 py-2.5 space-y-2 hd-sidebar-scroll">
          {NAV_GROUPS.map(grp => {
            const visibleItems = grp.items.filter(item => !item.perm || can(item.perm));
            if (visibleItems.length === 0) return null;
            const isGroupOpen = collapsed ? true : (openGroups[grp.group] ?? true);
            const panelId = `nav-group-${grp.group.toLowerCase().replace(/\s+/g, '-')}`;
            return (
              <div key={grp.group} className="space-y-0.5">
                {!collapsed && (
                  <button
                    type="button"
                    data-nav-group={grp.group}
                    aria-expanded={isGroupOpen}
                    aria-controls={panelId}
                    onClick={() => toggleGroup(grp.group)}
                    className="flex w-full items-center justify-between rounded-lg bg-[var(--bg-secondary)]/60 px-2.5 py-1.5 text-left text-[11px] font-bold uppercase tracking-wider text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-secondary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]"
                  >
                    <span className="truncate">{grp.group}</span>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 16 16"
                      fill="none"
                      aria-hidden="true"
                      className={[
                        'flex-shrink-0 text-[var(--text-secondary)] transition-transform duration-200',
                        isGroupOpen ? 'rotate-0' : '-rotate-90',
                      ].join(' ')}
                    >
                      <path
                        d="M4 6l4 4 4-4"
                        stroke="currentColor"
                        strokeWidth="1.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                )}
                {isGroupOpen && (
                  <div id={panelId} className="space-y-0.5 pt-0.5 transition-all duration-150">
                    {visibleItems.map(item => {
                      const active = props.activeView === item.id;
                      const badge = item.badgeKey ? props.badges[item.badgeKey] : undefined;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-nav={item.id}
                          title={item.label}
                          onClick={() => selectAndClose(item.id)}
                          className={[
                            'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)]',
                            active
                              ? 'bg-[var(--bg-info)] text-[var(--accent)] font-medium'
                              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]',
                          ].join(' ')}
                        >
                          <span className={collapsed ? 'md:truncate' : 'truncate'}>{collapsed ? item.label.slice(0, 2) : item.label}</span>
                          {!collapsed && typeof badge === 'number' && badge > 0 && (
                            <span className="ml-2 flex-shrink-0 rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-dark)]">
                              {badge}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="flex-shrink-0 border-t border-[var(--border)] bg-[var(--bg-primary)] px-3.5 py-3 text-[11px] space-y-1.5">
          {!collapsed && (
            <>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Open tickets</span>
                <span className="font-semibold">{props.badges.openTickets ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Today&apos;s calls</span>
                <span className="font-semibold">{props.badges.todayCalls ?? 0}</span>
              </div>
            </>
          )}
          <details className="relative">
            <summary
              aria-label="Account menu"
              title={user?.fullName || user?.login || 'Account menu'}
              className={`flex cursor-pointer list-none items-center gap-2 ${collapsed ? 'justify-center' : ''}`}
            >
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-xs font-semibold text-white" aria-hidden="true">
                {(user?.fullName ?? user?.login ?? 'U').split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              {!collapsed && (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-[var(--text-primary)]">{user?.fullName || user?.login}</div>
                    <div className="truncate text-[10px] text-[var(--text-secondary)]">{formatRoleLabel(activeBranch?.roleCode ?? activeBranch?.role)}</div>
                  </div>
                  <svg className="h-3 w-3 shrink-0" aria-hidden="true" viewBox="0 0 12 12" fill="none" stroke="currentColor"><path d="m2 8 4-4 4 4" /></svg>
                </>
              )}
            </summary>
            <div className="absolute bottom-full left-0 mb-2 min-w-[160px] rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] p-1.5 shadow-[var(--shadow-md)] space-y-1">
              <button
                type="button"
                onClick={e => {
                  (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                  selectAndClose('settings');
                }}
                className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
              >
                Account settings
              </button>
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-danger)] hover:bg-[var(--bg-danger)]"
              >
                Sign out
              </button>
            </div>
          </details>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-primary)] px-4 py-2.5 md:px-5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              aria-label="Open navigation"
              aria-controls="app-sidebar"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(o => !o)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-md)] md:hidden"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M4 6h16M4 12h16M4 18h16" />
              </svg>
            </button>
            <h1 className="text-[15px] font-semibold truncate">{VIEW_TITLES[props.activeView]}</h1>
            {props.activeTicketBadge && (
              <span className="mono rounded bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {props.activeTicketBadge}
              </span>
            )}
          </div>

          {user && user.grants.length > 0 && (
            <label className="flex items-center gap-1.5 text-xs">
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7">
                <path d="M3 21h18M5 21V4h11v17M16 10h4v11M8 8h2m2 0h1m-5 4h2m2 0h1m-5 4h2" />
              </svg>
              <select aria-label="Active Branch" className="hd-select max-w-40 text-xs"
                value={activeBranch?.branchId ?? ''} onChange={e => setBranchId(e.target.value)}>
                {user.grants.map(g => <option key={g.branchId} value={g.branchId}>{g.branchName || g.branchCode}</option>)}
              </select>
            </label>
          )}
          <div className="flex items-center gap-2 relative">
            <button
              type="button"
              className="hidden md:inline-flex hd-btn text-xs"
              onClick={toggleCollapsed}
              aria-label="Toggle sidebar"
            >
              {collapsed ? 'Expand' : 'Collapse'}
            </button>
            <button
              type="button"
              data-testid="global-search-btn"
              className="hd-btn text-xs"
              onClick={() => setSearchOpen(true)}
            >
              Search <span className="mono text-[10px] text-[var(--text-secondary)]">Ctrl+K</span>
            </button>
            <button
              type="button"
              aria-label="Notifications"
              className="hd-btn text-xs"
              onClick={() => setNotifOpen(o => !o)}
            >
              Alerts {(notifQ.data?.unreadCount ?? 0) > 0 && (
                <span className="rounded-full bg-[var(--bg-danger)] px-1.5 py-0.5 text-[10px] text-[var(--text-danger)]">
                  {notifQ.data!.unreadCount}
                </span>
              )}
            </button>
            {notifOpen && (
              <div className="hd-card absolute right-0 top-11 z-40 w-80 p-3 shadow-[var(--shadow-md)] space-y-2 text-xs">
                <div className="font-semibold">Simulated SLA & System Alerts</div>
                {(notifQ.data?.notifications ?? []).length === 0 ? (
                  <div className="text-[var(--text-secondary)]">No alerts.</div>
                ) : (
                  (notifQ.data?.notifications ?? []).slice(0, 6).map(n => (
                    <div key={n.id} className="border-b border-[var(--border)] pb-1.5 last:border-0">
                      <button
                        type="button"
                        className="text-left hover:underline font-medium"
                        onClick={() => {
                          if (!n.read) markReadMut.mutate(n.id);
                          setNotifOpen(false);
                          props.onSelectView('native-tickets', n.ticketId);
                        }}
                      >
                        <span className="mono text-[var(--accent)]">{n.ticketNumber}</span> {n.note}
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
            <span className="hidden sm:inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-success)] px-2.5 py-1 text-xs font-medium text-[var(--text-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4f8a1e]" />
              Call Ready
            </span>
            <span className="mono text-sm font-medium">{mm}:{ss}</span>
          </div>
        </header>

        <GlobalSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onNavigate={(view, ticketId) => props.onSelectView(view, ticketId)}
        />

        <main className="flex-1 overflow-y-auto p-3 md:p-5">{props.children}</main>
      </div>

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-4 right-4 z-50 flex max-w-sm flex-col gap-2"
        >
          {toasts.map(t => (
            <div
              key={t.id}
              className={[
                'rounded-xl border px-4 py-2.5 text-xs font-medium shadow-lg',
                t.tone === 'err'
                  ? 'border-[var(--text-danger)] bg-[var(--bg-danger)] text-[var(--text-danger)]'
                  : t.tone === 'warn'
                    ? 'border-[var(--text-warning)] bg-[var(--bg-warning)] text-[var(--text-warning)]'
                    : 'border-[var(--accent)] bg-[var(--bg-info)] text-[var(--accent-dark)]',
              ].join(' ')}
            >
              {t.message}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
