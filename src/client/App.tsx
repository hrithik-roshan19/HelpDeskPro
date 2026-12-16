import React, { lazy, Suspense, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell, type NavViewId, type SidebarBadges } from './components/AppShell.tsx';
import { TicketDetailModal } from './components/TicketDetailModal.tsx';
import { Skeleton } from './components/ui/Primitives.tsx';
import { apiFetch } from './lib/api.ts';
import { AuthProvider, useAuth } from './lib/authContext.tsx';
import type { TicketEntry, TodayResponse } from './lib/types.ts';
import { LoginView } from './views/LoginView.tsx';
import { NewCallView } from './views/NewCallView.tsx';
import { PublicFeedbackView } from './views/PublicFeedbackView.tsx';

const PublicSiteLocationView = lazy(() => import('./views/PublicMapsViews.tsx').then(m => ({ default: m.PublicSiteLocationView })));
const PublicTrackVisitView = lazy(() => import('./views/PublicMapsViews.tsx').then(m => ({ default: m.PublicTrackVisitView })));

const TicketsTableView = lazy(() => import('./views/TicketsTableView.tsx').then(m => ({ default: m.TicketsTableView })));
const TodayDashboardView = lazy(() => import('./views/TodayDashboardView.tsx').then(m => ({ default: m.TodayDashboardView })));
const Phase2CallsViews = lazy(() => import('./views/Phase2CallsViews.tsx').then(m => ({ default: m.Phase2CallsViews })));
const PlannerView = lazy(() => import('./views/PlannerView.tsx').then(m => ({ default: m.PlannerView })));
const VisitsBlockersView = lazy(() => import('./views/VisitsBlockersView.tsx').then(m => ({ default: m.VisitsBlockersView })));
const AmcView = lazy(() => import('./views/AmcFeedbackViews.tsx').then(m => ({ default: m.AmcView })));
const FeedbackView = lazy(() => import('./views/AmcFeedbackViews.tsx').then(m => ({ default: m.FeedbackView })));
const AgentsView = lazy(() => import('./views/AgentsReportsSettingsViews.tsx').then(m => ({ default: m.AgentsView })));
const ReportsView = lazy(() => import('./views/AgentsReportsSettingsViews.tsx').then(m => ({ default: m.ReportsView })));
const SettingsNoticeView = lazy(() => import('./views/AgentsReportsSettingsViews.tsx').then(m => ({ default: m.SettingsNoticeView })));

const CustomersView = lazy(() => import('./views/MastersViews.tsx').then(m => ({ default: m.CustomersView })));
const ContactsView = lazy(() => import('./views/MastersViews.tsx').then(m => ({ default: m.ContactsView })));
const SitesView = lazy(() => import('./views/MastersViews.tsx').then(m => ({ default: m.SitesView })));
const AssetsView = lazy(() => import('./views/MastersViews.tsx').then(m => ({ default: m.AssetsView })));
const AmcContractsView = lazy(() => import('./views/MastersViews.tsx').then(m => ({ default: m.AmcContractsView })));

const EngineersSkillsView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.EngineersSkillsView })));
const ServiceZonesView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.ServiceZonesView })));
const TicketCategoriesView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.TicketCategoriesView })));
const SlaAndBusinessHoursView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.SlaAndBusinessHoursView })));
const DiagnosticQuestionsView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.DiagnosticQuestionsView })));
const IntegrationsStatusView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.IntegrationsStatusView })));
const DropdownOptionsView = lazy(() => import('./views/ConfigAndWorkforceViews.tsx').then(m => ({ default: m.DropdownOptionsView })));
const LiveMapView = lazy(() => import('./views/MapsAndTravelViews.tsx').then(m => ({ default: m.LiveMapView })));
const LystlocFieldView = lazy(() => import('./views/LystlocFieldView.tsx').then(m => ({ default: m.LystlocFieldView })));
const TravelAllowanceView = lazy(() => import('./views/MapsAndTravelViews.tsx').then(m => ({ default: m.TravelAllowanceView })));

const NativeDashboardView = lazy(() => import('./views/NativeTicketsViews.tsx').then(m => ({ default: m.NativeDashboardView })));
const NativeTicketsWorkspaceView = lazy(() => import('./views/NativeTicketsViews.tsx').then(m => ({ default: m.NativeTicketsWorkspaceView })));
const NativeNewTicketView = lazy(() => import('./views/NativeTicketsViews.tsx').then(m => ({ default: m.NativeNewTicketView })));

const AdminUsersRolesView = lazy(() => import('./views/AdminReportsAuditViews.tsx').then(m => ({ default: m.AdminUsersRolesView })));
const NativeReportsView = lazy(() => import('./views/AdminReportsAuditViews.tsx').then(m => ({ default: m.NativeReportsView })));
const AuditHistoryView = lazy(() => import('./views/AdminReportsAuditViews.tsx').then(m => ({ default: m.AuditHistoryView })));

function AuthenticatedHelpDesk() {
  const { user, booting, bootError, retryAuth, logout, branchId, reqCtx } = useAuth();
  const [activeView, setActiveView] = useState<NavViewId>('new-call');
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [nativeTicketId, setNativeTicketId] = useState<string | null>(null);
  const [repeatParentId, setRepeatParentId] = useState<string | null>(null);
  const [resumeTicket, setResumeTicket] = useState<TicketEntry | null>(null);
  const [activeBadge, setActiveBadge] = useState<string>('NEW CALL');

  const todayQuery = useQuery({
    queryKey: [branchId, 'today'],
    queryFn: () => apiFetch<TodayResponse>(reqCtx, '/today.json'),
    enabled: Boolean(user && branchId),
  });

  const amcQuery = useQuery({
    queryKey: [branchId, 'amc-all'],
    queryFn: () => apiFetch<{ amc: Array<{ status?: string }> }>(reqCtx, '/amc.json'),
    enabled: Boolean(user && branchId),
  });

  const ticketsListQuery = useQuery({
    queryKey: [branchId, 'tickets-list'],
    queryFn: () => apiFetch<TicketEntry[]>(reqCtx, '/tickets.json'),
    enabled: Boolean(user && branchId),
  });

  const badges = useMemo<SidebarBadges>(() => {
    const td = todayQuery.data;
    const amcs = amcQuery.data?.amc ?? [];
    const list = ticketsListQuery.data ?? [];
    return {
      openTickets: list.filter(t => !t.is_closed).length,
      todayCalls: td?.new_today ?? 0,
      blockerCount: td?.counts?.blockers ?? 0,
      planCount: td?.counts?.revisits ?? 0,
      amcCount: amcs.filter(a => a.status === 'active' || a.status === 'expiring_soon').length,
    };
  }, [todayQuery.data, amcQuery.data, ticketsListQuery.data]);

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-tertiary)] text-sm text-[var(--text-secondary)]">
        Loading workspace…
      </div>
    );
  }

  if (bootError && !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--bg-tertiary)] p-4">
        <div className="hd-card max-w-md p-5 space-y-3">
          <h2 className="text-base font-semibold text-[var(--text-danger)]">Backend Unavailable</h2>
          <p className="text-xs text-[var(--text-secondary)]">{bootError}</p>
          <div className="flex gap-2">
            <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={retryAuth}>Retry Connection</button>
            <button type="button" className="hd-btn text-xs" onClick={logout}>Back to Login</button>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginView />;
  }

  return (
    <AppShell
      activeView={activeView}
      onSelectView={(view, ticketId) => {
        if (ticketId) setNativeTicketId(ticketId);
        setActiveView(view);
      }}
      badges={badges}
      activeTicketBadge={activeView === 'new-call' ? activeBadge : undefined}
    >
      <Suspense fallback={<div className="hd-card p-6"><Skeleton lines={6} /></div>}>
        {activeView === 'new-call' && (
          <NewCallView
            resumeTicket={resumeTicket}
            onClearResume={() => setResumeTicket(null)}
            onTicketSaved={localId => setActiveBadge(localId)}
          />
        )}
        {activeView === 'all-tickets' && (
          <TicketsTableView
            onSelectTicket={id => setSelectedTicketId(id)}
            onResumeDraft={t => {
              setResumeTicket(t);
              setActiveView('new-call');
            }}
          />
        )}
        {activeView === 'today' && <TodayDashboardView />}
        {activeView === 'planner' && (
          <div className="space-y-6">
            <Phase2CallsViews initialTab="dispatch" />
            <PlannerView />
          </div>
        )}
        {activeView === 'rate-card' && <Phase2CallsViews initialTab="rate-card" />}
        {activeView === 'my-jobs' && <Phase2CallsViews initialTab="my-jobs" />}
        {activeView === 'blockers' && <VisitsBlockersView onSelectTicket={id => setSelectedTicketId(id)} />}
        {activeView === 'amc' && <AmcView />}
        {activeView === 'feedback' && <FeedbackView onSelectTicket={id => setSelectedTicketId(id)} />}
        {activeView === 'agents' && <AgentsView />}
        {activeView === 'reports' && <ReportsView />}
        {activeView === 'settings' && <SettingsNoticeView />}
        {activeView === 'customers' && <CustomersView />}
        {activeView === 'contacts' && <ContactsView />}
        {activeView === 'sites' && <SitesView />}
        {activeView === 'assets' && <AssetsView />}
        {activeView === 'amc-contracts' && <AmcContractsView />}
        {activeView === 'engineers' && <EngineersSkillsView />}
        {activeView === 'service-zones' && <ServiceZonesView />}
        {activeView === 'ticket-categories' && <TicketCategoriesView />}
        {activeView === 'sla-policies' && <SlaAndBusinessHoursView />}
        {activeView === 'diagnostic-questions' && <DiagnosticQuestionsView />}
        {activeView === 'integrations' && <IntegrationsStatusView />}
        {activeView === 'dropdown-options' && <DropdownOptionsView />}
        {activeView === 'live-map' && <LiveMapView />}
        {activeView === 'lystloc-field' && <LystlocFieldView />}
        {activeView === 'travel-allowance' && <TravelAllowanceView />}
        {activeView === 'native-dashboard' && (
          <NativeDashboardView
            onOpenTicket={id => {
              setNativeTicketId(id);
              setActiveView('native-tickets');
            }}
          />
        )}
        {activeView === 'native-new-ticket' && (
          <NativeNewTicketView
            parentTicketId={repeatParentId}
            onCreated={id => {
              setRepeatParentId(null);
              setNativeTicketId(id);
              setActiveView('native-tickets');
            }}
          />
        )}
        {activeView === 'native-tickets' && (
          <NativeTicketsWorkspaceView
            selectedId={nativeTicketId}
            onSelectId={setNativeTicketId}
            onCreateRepeatTicket={pid => {
              setRepeatParentId(pid);
              setActiveView('native-new-ticket');
            }}
          />
        )}
        {activeView === 'admin-users' && <AdminUsersRolesView />}
        {activeView === 'native-reports' && <NativeReportsView />}
        {activeView === 'audit-history' && <AuditHistoryView />}
      </Suspense>

      <TicketDetailModal
        localId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onDeleted={() => setSelectedTicketId(null)}
      />
    </AppShell>
  );
}

export function App() {
  const locMatch = /^\/l\/([A-Za-z0-9_-]{20,64})$/.exec(window.location.pathname);
  if (locMatch) {
    return (
      <Suspense fallback={<div className="p-6 text-xs text-[var(--text-secondary)]">Loading location form...</div>}>
        <PublicSiteLocationView token={locMatch[1]!} />
      </Suspense>
    );
  }
  const trackMatch = /^\/t\/([A-Za-z0-9_-]{20,64})$/.exec(window.location.pathname);
  if (trackMatch) {
    return (
      <Suspense fallback={<div className="p-6 text-xs text-[var(--text-secondary)]">Loading live visit tracking...</div>}>
        <PublicTrackVisitView token={trackMatch[1]!} />
      </Suspense>
    );
  }
  if (window.location.pathname === '/feedback') {
    const params = new URLSearchParams(window.location.search);
    return <PublicFeedbackView token={params.get('t') ?? ''} />;
  }

  return (
    <AuthProvider>
      <AuthenticatedHelpDesk />
    </AuthProvider>
  );
}
