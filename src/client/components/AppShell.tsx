import React, { useEffect, useState } from 'react';
import { useAuth } from '../lib/authContext.tsx';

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
  | 'native-new-ticket';

export type SidebarBadges = {
  openTickets?: number;
  todayCalls?: number;
  amcCount?: number;
  planCount?: number;
  blockerCount?: number;
};

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: NavViewId; label: string; badgeKey?: keyof SidebarBadges }>;
}> = [
  {
    group: 'Workspace',
    items: [
      { id: 'native-dashboard', label: 'FSM Dashboard' },
      { id: 'native-tickets', label: 'Native Tickets' },
      { id: 'native-new-ticket', label: 'New Native Ticket' },
      { id: 'new-call', label: 'New Call' },
      { id: 'all-tickets', label: 'All Tickets', badgeKey: 'openTickets' },
      { id: 'today', label: 'Today', badgeKey: 'todayCalls' },
      { id: 'planner', label: 'Call planner', badgeKey: 'planCount' },
      { id: 'blockers', label: 'Blockers', badgeKey: 'blockerCount' },
      { id: 'feedback', label: 'Feedback' },
    ],
  },
  {
    group: 'Customer Management',
    items: [
      { id: 'customers', label: 'Customers' },
      { id: 'contacts', label: 'Contacts' },
      { id: 'sites', label: 'Sites' },
      { id: 'assets', label: 'Assets' },
      { id: 'amc-contracts', label: 'AMC Contracts', badgeKey: 'amcCount' },
      { id: 'amc', label: 'Legacy AMC' },
    ],
  },
  {
    group: 'Workforce',
    items: [
      { id: 'engineers', label: 'Engineers & Skills' },
      { id: 'service-zones', label: 'Service Zones' },
      { id: 'agents', label: 'Legacy Agents' },
    ],
  },
  {
    group: 'Configuration',
    items: [
      { id: 'ticket-categories', label: 'Ticket Categories' },
      { id: 'diagnostic-questions', label: 'Diagnostic Questions' },
      { id: 'sla-policies', label: 'SLA & Business Hours' },
    ],
  },
  {
    group: 'Administration',
    items: [
      { id: 'reports', label: 'Reports' },
      { id: 'integrations', label: 'Integration Status' },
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
  reports: 'Reports & Export',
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
  integrations: 'Integration Status (Simulated)',
  'native-dashboard': 'Independent FSM Dashboard',
  'native-tickets': 'Native Ticket Workspace',
  'native-new-ticket': 'Create Native Ticket',
};

export function AppShell(props: {
  activeView: NavViewId;
  onSelectView: (view: NavViewId) => void;
  badges: SidebarBadges;
  activeTicketBadge?: string;
  children: React.ReactNode;
}) {
  const { user, activeBranch, setBranchId, logout, toasts } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    const t = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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
          'fixed inset-y-0 left-0 z-40 flex w-[236px] flex-shrink-0 flex-col border-r border-[var(--border)] bg-[var(--bg-primary)] transition-transform duration-200 md:static md:translate-x-0',
          drawerOpen ? 'translate-x-0' : '-translate-x-full',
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

          {user && user.grants.length > 0 && (
            <div className="mt-2.5">
              <label className="block text-[10px] uppercase tracking-wider text-[var(--text-secondary)] mb-1">
                Active Branch
              </label>
              <select
                aria-label="Active Branch"
                className="hd-select text-xs"
                value={activeBranch?.branchId ?? ''}
                onChange={e => setBranchId(e.target.value)}
              >
                {user.grants.map(g => (
                  <option key={g.branchId} value={g.branchId}>
                    {g.branchCode}
                    {g.branchName ? ` — ${g.branchName}` : ''} ({g.roleCode ?? g.role ?? 'user'})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-2 py-2.5 space-y-3">
          {NAV_GROUPS.map(grp => (
            <div key={grp.group} className="space-y-0.5">
              <div className="px-2.5 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-tertiary)]">
                {grp.group}
              </div>
              {grp.items.map(item => {
                const active = props.activeView === item.id;
                const badge = item.badgeKey ? props.badges[item.badgeKey] : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-nav={item.id}
                    onClick={() => selectAndClose(item.id)}
                    className={[
                      'flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors',
                      active
                        ? 'bg-[var(--bg-info)] text-[var(--accent)] font-medium'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--bg-secondary)] hover:text-[var(--text-primary)]',
                    ].join(' ')}
                  >
                    <span>{item.label}</span>
                    {typeof badge === 'number' && badge > 0 && (
                      <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent-dark)]">
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="border-t border-[var(--border)] px-3.5 py-3 text-[11px] space-y-1.5">
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Open tickets</span>
            <span className="font-semibold">{props.badges.openTickets ?? 0}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-[var(--text-secondary)]">Today&apos;s calls</span>
            <span className="font-semibold">{props.badges.todayCalls ?? 0}</span>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border)]">
            <span className="truncate font-medium text-[var(--text-primary)]">{user?.login}</span>
            <button
              type="button"
              onClick={logout}
              className="text-[11px] font-medium text-[var(--text-danger)] hover:underline"
            >
              Sign out
            </button>
          </div>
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

          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-success)] px-2.5 py-1 text-xs font-medium text-[var(--text-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4f8a1e]" />
              Call Ready
            </span>
            <span className="mono text-lg font-medium">{mm}:{ss}</span>
          </div>
        </header>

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
