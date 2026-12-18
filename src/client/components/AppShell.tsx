import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle,
  BarChart3,
  Bell,
  Briefcase,
  Building2,
  Calendar,
  CalendarCheck,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Clock,
  FileCheck2,
  FileSpreadsheet,
  FileText,
  FolderTree,
  HardDrive,
  HelpCircle,
  History,
  IndianRupee,
  LayoutDashboard,
  ListTodo,
  LogOut,
  Map as MapIcon,
  MapPin,
  Menu,
  MessageSquare,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneCall,
  Plug,
  PlusCircle,
  Receipt,
  Search,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Ticket,
  UserCog,
  Users,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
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
  | 'service-reports'
  | 'dropdown-options'
  | 'live-map'
  | 'lystloc-field'
  | 'travel-allowance';

export type SidebarBadges = {
  openTickets?: number;
  todayCalls?: number;
  amcCount?: number;
  planCount?: number;
  blockerCount?: number;
};

const NAV_ICONS: Record<NavViewId, LucideIcon> = {
  'native-dashboard': LayoutDashboard,
  'native-tickets': Ticket,
  'native-new-ticket': PlusCircle,
  'new-call': PhoneCall,
  'all-tickets': ListTodo,
  today: Calendar,
  planner: CalendarClock,
  'my-jobs': Briefcase,
  'service-reports': FileCheck2,
  blockers: AlertTriangle,
  feedback: MessageSquare,
  customers: Building2,
  contacts: Users,
  sites: MapPin,
  assets: HardDrive,
  'amc-contracts': FileCheck2,
  amc: FileText,
  engineers: Wrench,
  'service-zones': MapIcon,
  'live-map': Navigation,
  'lystloc-field': CalendarCheck,
  agents: UserCog,
  'ticket-categories': FolderTree,
  'diagnostic-questions': HelpCircle,
  'sla-policies': Clock,
  'rate-card': IndianRupee,
  'dropdown-options': SlidersHorizontal,
  'native-reports': BarChart3,
  'travel-allowance': Receipt,
  reports: FileSpreadsheet,
  'admin-users': ShieldCheck,
  'audit-history': History,
  integrations: Plug,
  settings: Settings,
};

const NAV_GROUPS: Array<{
  group: string;
  items: Array<{ id: NavViewId; label: string; badgeKey?: keyof SidebarBadges; perm?: string }>;
}> = [
  {
    group: 'Workspace',
    items: [
      { id: 'native-dashboard', label: 'Dashboard', perm: 'tickets:read' },
      { id: 'new-call', label: 'Create Call', perm: 'tickets:write' },
      { id: 'native-tickets', label: 'Tickets', badgeKey: 'openTickets', perm: 'tickets:read' },
      { id: 'today', label: 'Today', badgeKey: 'todayCalls', perm: 'tickets:read' },
      { id: 'planner', label: 'Call Planner', badgeKey: 'planCount', perm: 'tickets:read' },
      { id: 'my-jobs', label: 'My Jobs', perm: 'tickets:read' },
      { id: 'service-reports', label: 'Service Reports', perm: 'tickets:read' },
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
    ],
  },
  {
    group: 'Workforce',
    items: [
      { id: 'engineers', label: 'Engineers & Skills', perm: 'masters:read' },
      { id: 'service-zones', label: 'Service Zones', perm: 'masters:read' },
      { id: 'live-map', label: 'Live Map', perm: 'masters:read' },
      { id: 'lystloc-field', label: 'Field Attendance & Lystloc', perm: 'reports:read' },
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
      { id: 'travel-allowance', label: 'Travel Allowance', perm: 'reports:read' },
      { id: 'native-reports', label: 'Reports & Analytics', perm: 'reports:read' },
      { id: 'admin-users', label: 'Users & Roles', perm: 'admin:write' },
      { id: 'audit-history', label: 'Audit History', perm: 'admin:write' },
      { id: 'integrations', label: 'Integration Status', perm: 'masters:read' },
      { id: 'settings', label: 'Settings' },
    ],
  },
];

export function allowedView(id: NavViewId, role: string | undefined, can: (permission: string) => boolean) {
  if (role?.toLowerCase() === 'engineer') return ['my-jobs', 'service-reports'].includes(id) && can('tickets:read');
  if (id === 'admin-users') return can('*');
  if (id === 'service-reports') return can('tickets:close') || can('reports:read');
  const item = NAV_GROUPS.flatMap(group => group.items).find(item => item.id === id);
  return item ? !item.perm || can(item.perm) : can('tickets:read');
}

const VIEW_TITLES: Record<NavViewId, string> = {
  'new-call': 'Create Call',
  'all-tickets': 'Tickets',
  today: 'Today',
  feedback: 'Feedback',
  amc: 'AMC Contracts',
  planner: 'Call Planner',
  blockers: 'Blockers',
  agents: 'Engineers & Skills',
  reports: 'Reports & Analytics',
  settings: 'Settings',
  customers: 'Customers',
  contacts: 'Contacts',
  sites: 'Sites',
  assets: 'Assets',
  'amc-contracts': 'AMC Contracts',
  engineers: 'Engineers & Skills',
  'service-zones': 'Service Zones',
  'ticket-categories': 'Ticket Categories',
  'sla-policies': 'SLA & Business Hours',
  'diagnostic-questions': 'Diagnostic Questions',
  integrations: 'Integration Status',
  'native-dashboard': 'Dashboard',
  'native-tickets': 'Tickets',
  'native-new-ticket': 'Create Call',
  'admin-users': 'Users & Roles',
  'native-reports': 'Reports & Analytics',
  'audit-history': 'Audit History',
  'rate-card': 'Rate Card & GST',
  'my-jobs': 'My Jobs',
  'service-reports': 'Service Reports',
  'dropdown-options': 'Dropdown Options',
  'live-map': 'Live Map',
  'lystloc-field': 'Field Attendance & Lystloc',
  'travel-allowance': 'Travel Allowance',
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

function useIsDesktopMd(): boolean {
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 768px)').matches : true,
  );
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 768px)');
    const onChange = () => setIsDesktop(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return isDesktop;
}

export function AppShell(props: {
  activeView: NavViewId;
  onSelectView: (view: NavViewId, ticketId?: string) => void;
  badges: SidebarBadges;
  activeTicketBadge?: string;
  children: React.ReactNode;
}) {
  const { user, branchId, reqCtx, activeBranch, setBranchId, logout, can, toasts, updateSessionToken, notify } = useAuth();
  const fieldOnly = activeBranch?.roleCode?.toLowerCase() === 'engineer';
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [currPwd, setCurrPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confPwd, setConfPwd] = useState('');
  const qc = useQueryClient();
  const isDesktop = useIsDesktopMd();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try { return localStorage.getItem('hd_sidebar_collapsed') === '1'; } catch { return false; }
  });
  const isCompactDesktop = isDesktop && collapsed;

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
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [seconds, setSeconds] = useState(0);

  const notifQ = useQuery({
    queryKey: [branchId, 'notifications'],
    queryFn: () => apiFetch<{ notifications: Array<{ id: string; ticketId: string; ticketNumber: string; level: string; note: string; read: boolean }>; unreadCount: number }>(reqCtx, '/api/notifications'),
    enabled: Boolean(user && branchId && activeBranch?.roleCode?.toLowerCase() !== 'engineer'),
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
    if (!drawerOpen || isDesktop) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [drawerOpen, isDesktop]);

  useEffect(() => {
    if (isDesktop) setDrawerOpen(false);
  }, [isDesktop]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        setNotifOpen(false);
        setQuickCreateOpen(false);
      }
      if (!fieldOnly && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fieldOnly]);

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

  const activeBranchLabel = activeBranch?.branchName || activeBranch?.branchCode || 'Authorized Branch';

  return (
    <div className="flex h-screen w-full min-h-[540px] overflow-hidden bg-[var(--bg-tertiary)] text-[var(--text-primary)]">
      {drawerOpen && (
        <div
          data-testid="mobile-backdrop"
          className="fixed inset-0 z-30 bg-black/45 md:hidden"
          onClick={() => setDrawerOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        id="app-sidebar"
        aria-label="Primary navigation"
        data-collapsed={isCompactDesktop ? 'true' : 'false'}
        className={[
          'fixed inset-y-0 left-0 z-40 flex flex-shrink-0 flex-col overflow-hidden border-r border-[#14362c] bg-[#0b241d] text-[#d9e8e2] transition-[transform,width] duration-200 ease-out motion-reduce:transition-none md:static md:translate-x-0',
          isCompactDesktop ? 'w-[64px]' : 'w-[250px]',
          drawerOpen ? 'translate-x-0' : '-translate-x-full pointer-events-none md:pointer-events-auto',
        ].join(' ')}
      >
        <div
          className={[
            'flex-shrink-0 border-b border-[#14362c] py-3',
            isCompactDesktop ? 'flex items-center justify-center px-2' : 'flex items-center justify-between gap-2 px-3.5',
          ].join(' ')}
        >
          <div className={`flex items-center gap-2.5 min-w-0 ${isCompactDesktop ? 'justify-center' : ''}`}>
            <div
              className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-[#0f6e56] text-white font-bold text-sm"
              title="HelpDesk Pro"
            >
              HP
            </div>
            {!isCompactDesktop && (
              <div className="min-w-0">
                <div className="text-sm font-bold leading-tight text-white truncate">HelpDesk Pro</div>
                <div className="text-[11px] text-[#8eb0a4] truncate">
                  {activeBranchLabel}
                </div>
              </div>
            )}
          </div>
          {!isDesktop && (
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setDrawerOpen(false)}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#b7ccc4] hover:bg-[#13352b] hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto overflow-x-hidden px-2.5 py-3 space-y-3 hd-sidebar-scroll">
          {NAV_GROUPS.map(grp => {
            const visibleItems = grp.items.filter(item => allowedView(item.id, activeBranch?.roleCode, can));
            if (visibleItems.length === 0) return null;
            const isGroupOpen = isCompactDesktop ? true : (openGroups[grp.group] ?? true);
            const panelId = `nav-group-${grp.group.toLowerCase().replace(/\s+/g, '-')}`;
            return (
              <div key={grp.group} className="space-y-0.5">
                {!isCompactDesktop && (
                  <button
                    type="button"
                    data-nav-group={grp.group}
                    aria-expanded={isGroupOpen}
                    aria-controls={panelId}
                    onClick={() => toggleGroup(grp.group)}
                    className="flex w-full items-center justify-between rounded px-2 py-1 text-left text-[10.5px] font-bold uppercase tracking-wider text-[#7ea094] transition-colors hover:text-white focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1d9e75]"
                  >
                    <span className="truncate">{grp.group}</span>
                    <ChevronDown
                      className={[
                        'h-3.5 w-3.5 flex-shrink-0 text-[#7ea094] transition-transform duration-200',
                        isGroupOpen ? 'rotate-0' : '-rotate-90',
                      ].join(' ')}
                      aria-hidden="true"
                    />
                  </button>
                )}
                {isGroupOpen && (
                  <div id={panelId} className="space-y-0.5 pt-0.5">
                    {visibleItems.map(item => {
                      const active = props.activeView === item.id;
                      const badge = item.badgeKey ? props.badges[item.badgeKey] : undefined;
                      const Icon = NAV_ICONS[item.id];
                      return (
                        <button
                          key={item.id}
                          type="button"
                          data-nav={item.id}
                          title={item.label}
                          aria-label={item.label}
                          aria-current={active ? 'page' : undefined}
                          onClick={() => selectAndClose(item.id)}
                          className={[
                            'flex w-full items-center rounded-md py-2 text-left text-[13px] transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[#1d9e75]',
                            isCompactDesktop ? 'justify-center px-2' : 'justify-between gap-2 px-2.5',
                            active
                              ? 'bg-[#0f6e56] text-white font-semibold shadow-sm'
                              : 'text-[#b7ccc4] hover:bg-[#13352b] hover:text-white',
                          ].join(' ')}
                        >
                          <span className={`flex items-center min-w-0 ${isCompactDesktop ? 'justify-center' : 'gap-2.5'}`}>
                            <Icon className="h-4 w-4 flex-shrink-0" aria-hidden="true" />
                            {!isCompactDesktop && <span className="nav-label truncate">{item.label}</span>}
                          </span>
                          {!isCompactDesktop && typeof badge === 'number' && badge > 0 && (
                            <span
                              className={`ml-2 flex-shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                active ? 'bg-white/20 text-white' : 'bg-[#13352b] text-[#9fe1cb]'
                              }`}
                            >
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

        <div className="flex-shrink-0 border-t border-[#14362c] bg-[#091e18] px-3 py-3 text-[11px] space-y-2">
          {!isCompactDesktop && (
            <div className="space-y-1 text-[#8eb0a4]">
              <div className="flex justify-between">
                <span>Open tickets</span>
                <span className="font-semibold mono text-white">{props.badges.openTickets ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span>Today&apos;s calls</span>
                <span className="font-semibold mono text-white">{props.badges.todayCalls ?? 0}</span>
              </div>
            </div>
          )}
          <details className="relative">
            <summary
              aria-label="Account menu"
              title={user?.fullName || user?.login || 'Account menu'}
              className={`flex cursor-pointer list-none items-center gap-2 ${isCompactDesktop ? 'justify-center' : ''}`}
            >
              <div className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full bg-[#0f6e56] text-xs font-semibold text-white" aria-hidden="true">
                {(user?.fullName ?? user?.login ?? 'U').split(/\s+/).map(part => part[0]).join('').slice(0, 2).toUpperCase()}
              </div>
              {!isCompactDesktop && (
                <>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-white">{user?.fullName || user?.login}</div>
                    <div className="truncate text-[10px] text-[#8eb0a4]">{formatRoleLabel(activeBranch?.roleCode ?? activeBranch?.role)}</div>
                  </div>
                  <ChevronUp className="h-3.5 w-3.5 flex-shrink-0 text-[#8eb0a4]" aria-hidden="true" />
                </>
              )}
            </summary>
            <div className="absolute bottom-full left-0 z-50 mb-2 min-w-[176px] rounded-xl border border-[var(--border)] bg-[var(--bg-primary)] p-1.5 shadow-[var(--shadow-md)] space-y-1">
              <button
                type="button"
                onClick={e => {
                  (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                  setProfileModalOpen(true);
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                My Profile &amp; Security
              </button>
              <button
                type="button"
                onClick={e => {
                  (e.currentTarget.closest('details') as HTMLDetailsElement | null)?.removeAttribute('open');
                  if (activeBranch?.roleCode?.toLowerCase() === 'engineer') setProfileModalOpen(true); else selectAndClose('settings');
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs text-[var(--text-primary)] hover:bg-[var(--bg-secondary)]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Account settings
              </button>
              <button
                type="button"
                onClick={logout}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-xs font-medium text-[var(--text-danger)] hover:bg-[var(--bg-danger)]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>
            </div>
          </details>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex flex-shrink-0 flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-primary)] px-3 py-2.5 md:px-5">
          <div className="flex min-w-[140px] flex-1 items-center gap-2">
            <button
              type="button"
              aria-label="Open navigation"
              aria-controls="app-sidebar"
              aria-expanded={drawerOpen}
              onClick={() => setDrawerOpen(o => !o)}
              className="inline-flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-[var(--border-md)] md:hidden"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="hidden md:inline-flex hd-btn px-2.5 py-1.5 text-xs flex-shrink-0"
              onClick={toggleCollapsed}
              aria-label="Toggle sidebar"
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" aria-hidden="true" /> : <PanelLeftClose className="h-4 w-4" aria-hidden="true" />}
              <span className="hidden lg:inline">{collapsed ? 'Expand' : 'Collapse'}</span>
            </button>
            <div className="min-w-0">
              <div className="hidden sm:flex items-center gap-1 text-[11px] text-[var(--text-secondary)] leading-none mb-0.5">
                <span>{NAV_GROUPS.find(g => g.items.some(i => i.id === props.activeView))?.group ?? 'Workspace'}</span>
                <span aria-hidden="true">/</span>
              </div>
              <h1 className="text-[15px] font-semibold truncate">{VIEW_TITLES[props.activeView]}</h1>
            </div>
            {props.activeTicketBadge && (
              <span className="mono hidden sm:inline-block flex-shrink-0 rounded bg-[var(--bg-secondary)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                {props.activeTicketBadge}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 relative">
            {user && user.grants.length > 0 && (
              <label className="flex items-center gap-1.5 text-xs">
                <Building2 className="h-4 w-4 flex-shrink-0 text-[var(--text-secondary)]" aria-hidden="true" />
                <select
                  aria-label="Active Branch"
                  className="hd-select w-auto min-w-[120px] max-w-[180px] text-xs py-1.5"
                  value={activeBranch?.branchId ?? ''}
                  onChange={e => setBranchId(e.target.value)}
                >
                  {user.grants.map(g => (
                    <option key={g.branchId} value={g.branchId}>
                      {g.branchName || g.branchCode || `Branch ${g.branchId}`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {!fieldOnly && <>
            <div className="relative">
              <button
                type="button"
                data-testid="quick-create-btn"
                className="hd-btn hd-btn-primary px-2.5 py-1.5 text-xs"
                onClick={() => setQuickCreateOpen(o => !o)}
                aria-expanded={quickCreateOpen}
                aria-label="Quick Create"
              >
                <span>+ New</span>
              </button>
              {quickCreateOpen && (
                <div className="hd-card absolute right-0 top-10 z-40 w-48 p-1.5 shadow-[var(--shadow-md)] space-y-0.5 text-xs">
                  {(
                    [
                      ['new-call', 'Create Call', 'tickets:write'],
                      ['customers', 'Customers', 'masters:read'],
                      ['contacts', 'Contacts', 'masters:read'],
                      ['sites', 'Sites', 'masters:read'],
                      ['assets', 'Assets', 'masters:read'],
                      ['amc-contracts', 'AMC Contracts', 'masters:read'],
                      ['engineers', 'Engineers & Skills', 'masters:read'],
                    ] as Array<[NavViewId, string, string]>
                  )
                    .filter(([id, , perm]) => allowedView(id, activeBranch?.roleCode, can) && can(perm))
                    .map(([id, label]) => (
                      <button
                        key={id}
                        type="button"
                        className="flex w-full items-center rounded px-2.5 py-1.5 text-left hover:bg-[var(--bg-secondary)]"
                        onClick={() => {
                          setQuickCreateOpen(false);
                          props.onSelectView(id);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                </div>
              )}
            </div>
            <button
              type="button"
              data-testid="global-search-btn"
              className="hd-btn px-2.5 py-1.5 text-xs"
              onClick={() => setSearchOpen(true)}
              aria-label="Global Search"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Search</span>
              <span className="mono hidden lg:inline text-[10px] text-[var(--text-secondary)]">Ctrl+K</span>
            </button>
            <button
              type="button"
              aria-label="Notifications"
              className="hd-btn px-2.5 py-1.5 text-xs"
              onClick={() => setNotifOpen(o => !o)}
            >
              <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Alerts</span>
              {(notifQ.data?.unreadCount ?? 0) > 0 && (
                <span className="rounded-full bg-[var(--bg-danger)] px-1.5 py-0.5 text-[10px] text-[var(--text-danger)]">
                  {notifQ.data!.unreadCount}
                </span>
              )}
            </button>
            </>}
            {notifOpen && (
              <div className="hd-card absolute right-0 top-11 z-40 w-80 max-w-[calc(100vw-24px)] p-3 shadow-[var(--shadow-md)] space-y-2 text-xs">
                <div className="font-semibold">Simulated SLA &amp; System Alerts</div>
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
            <span className="hidden lg:inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-success)] px-2.5 py-1 text-xs font-medium text-[var(--text-success)]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#4f8a1e]" />
              Call Ready
            </span>
            <span className="mono hidden sm:inline-block text-xs font-medium text-[var(--text-secondary)]">{mm}:{ss}</span>
          </div>
        </header>

        <GlobalSearchModal
          open={searchOpen}
          onClose={() => setSearchOpen(false)}
          onNavigate={(view, ticketId) => props.onSelectView(view, ticketId)}
        />

        <main className="@container flex-1 min-w-0 overflow-y-auto overflow-x-hidden p-3 md:p-5">{props.children}</main>
      </div>

      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-4 left-4 z-[60] flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2 break-words"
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
      {profileModalOpen && user && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="hd-card w-full max-w-md p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
              <h3 className="text-sm font-semibold text-[#0f6e56]">My Profile &amp; Security</h3>
              <button type="button" className="hd-btn text-xs" onClick={() => setProfileModalOpen(false)}>Close</button>
            </div>
            <div className="rounded-lg bg-[var(--bg-secondary)] p-3 space-y-1">
              <div><strong>Name:</strong> {user.fullName || user.login}</div>
              <div><strong>Email / Login:</strong> <span className="mono">{user.login}</span></div>
              <div><strong>Assigned Role:</strong> {activeBranch?.roleCode ?? 'Member'} (read-only)</div>
              <div><strong>Branch:</strong> {activeBranch?.branchName || activeBranch?.branchCode}</div>
              {user.lastLoginAt && <div><strong>Last login:</strong> {new Date(user.lastLoginAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST</div>}
              {user.employeeCode && <div><strong>Employee ID:</strong> <span className="mono">{user.employeeCode}</span></div>}
              {user.designation && <div><strong>Designation:</strong> {user.designation}</div>}
              {user.department && <div><strong>Department:</strong> {user.department}</div>}
            </div>
            <form
              className="space-y-2"
              onSubmit={async e => {
                e.preventDefault();
                try {
                  const res = await apiFetch<{ token: string }>(reqCtx, '/api/auth/change-password', {
                    method: 'POST',
                    body: JSON.stringify({ currentPassword: currPwd, newPassword: newPwd, confirmPassword: confPwd }),
                  });
                  updateSessionToken(res.token);
                  setCurrPwd(''); setNewPwd(''); setConfPwd('');
                  notify('Password changed and other sessions invalidated', 'ok');
                } catch (err) {
                  notify(err instanceof Error ? err.message : 'Failed to change password', 'err');
                }
              }}
            >
              <div className="font-semibold">Change Password</div>
              <input type="password" required className="hd-input text-xs" placeholder="Current password" value={currPwd} onChange={e => setCurrPwd(e.target.value)} />
              <input type="password" required minLength={8} className="hd-input text-xs" placeholder="New password (min 8 chars)" value={newPwd} onChange={e => setNewPwd(e.target.value)} />
              <input type="password" required minLength={8} className="hd-input text-xs" placeholder="Confirm new password" value={confPwd} onChange={e => setConfPwd(e.target.value)} />
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="submit" className="hd-btn hd-btn-primary text-xs">Update Password</button>
                <button
                  type="button"
                  className="hd-btn text-xs"
                  onClick={() => void apiFetch(reqCtx, '/api/auth/revoke-my-sessions', { method: 'POST', body: '{}' }).then(() => { notify('All active sessions revoked; please sign in again.', 'ok'); logout(); }).catch((err: Error) => notify(err.message, 'err'))}
                >
                  Revoke All Sessions
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
