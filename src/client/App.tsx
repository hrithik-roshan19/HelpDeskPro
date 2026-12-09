import React, { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AppShell, type NavViewId, type SidebarBadges } from './components/AppShell.tsx';
import { TicketDetailModal } from './components/TicketDetailModal.tsx';
import { apiFetch } from './lib/api.ts';
import { AuthProvider, useAuth } from './lib/authContext.tsx';
import type { TicketEntry, TodayResponse } from './lib/types.ts';
import {
  AgentsView,
  ReportsView,
  SettingsNoticeView,
} from './views/AgentsReportsSettingsViews.tsx';
import { AmcView, FeedbackView } from './views/AmcFeedbackViews.tsx';
import {
  DiagnosticQuestionsView,
  EngineersSkillsView,
  IntegrationsStatusView,
  ServiceZonesView,
  SlaAndBusinessHoursView,
  TicketCategoriesView,
} from './views/ConfigAndWorkforceViews.tsx';
import {
  AmcContractsView,
  AssetsView,
  ContactsView,
  CustomersView,
  SitesView,
} from './views/MastersViews.tsx';
import {
  NativeDashboardView,
  NativeNewTicketView,
  NativeTicketsWorkspaceView,
} from './views/NativeTicketsViews.tsx';
import { LoginView } from './views/LoginView.tsx';
import { NewCallView } from './views/NewCallView.tsx';
import { PlannerView } from './views/PlannerView.tsx';
import { PublicFeedbackView } from './views/PublicFeedbackView.tsx';
import { TicketsTableView } from './views/TicketsTableView.tsx';
import { TodayDashboardView } from './views/TodayDashboardView.tsx';
import { VisitsBlockersView } from './views/VisitsBlockersView.tsx';

function AuthenticatedHelpDesk() {
  const { user, booting, branchId, reqCtx } = useAuth();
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

  if (!user) {
    return <LoginView />;
  }

  return (
    <AppShell
      activeView={activeView}
      onSelectView={setActiveView}
      badges={badges}
      activeTicketBadge={activeView === 'new-call' ? activeBadge : undefined}
    >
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
      {activeView === 'planner' && <PlannerView />}
      {activeView === 'blockers' && (
        <VisitsBlockersView onSelectTicket={id => setSelectedTicketId(id)} />
      )}
      {activeView === 'amc' && <AmcView />}
      {activeView === 'feedback' && (
        <FeedbackView onSelectTicket={id => setSelectedTicketId(id)} />
      )}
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

      <TicketDetailModal
        localId={selectedTicketId}
        onClose={() => setSelectedTicketId(null)}
        onDeleted={() => setSelectedTicketId(null)}
      />
    </AppShell>
  );
}

export function App() {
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
