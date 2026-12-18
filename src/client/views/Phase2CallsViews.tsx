import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { escapeMapHtml, OsmMapView } from '../components/maps/OsmMap.tsx';
import { RecordSidebar } from '../components/RecordSidebar.tsx';
import { ApiError, apiDownloadBlob, apiFetch, todayIstDate } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { Field, FormLabel, Badge, formatInr, MetricCard, PageHeader, type BadgeTone } from '../components/ui/Primitives.tsx';
import { SearchableCombobox } from '../components/SearchableCombobox.tsx';
import { ServiceReportModal } from './FieldServiceReportViews.tsx';

type Phase2Tab = 'dispatch' | 'day-timeline' | 'calendar' | 'kanban' | 'planner-map' | 'reschedules' | 'calls' | 'rate-card' | 'my-jobs';

type ServiceCallRow = {
  id: string;
  callNo: string;
  callType: string;
  status: string;
  priority: string;
  subject: string;
  description: string | null;
  scheduledDate: string | null;
  slotStart: string | null;
  slotEnd: string | null;
  coverage: string;
  chargeType: string;
  estimatedTotal: string | null;
  taxRate: string | null;
  approvalStatus: string;
  approvedAmount: string | null;
  approvedByName: string | null;
  approvalMethod: string | null;
  approvalNote: string | null;
  actualCharge: string | null;
  invoiceStatus: string;
  invoiceRef: string | null;
  customer?: { id: string; name: string } | null;
  site?: { id: string; siteCode: string; siteName: string; address: string; city: string; state: string; latitude: string | number | null; longitude: string | number | null } | null;
  ticket?: { id: string; ticketNumber: string | null; localId: string; summary: string; localStatus: string } | null;
  visitDays?: Array<{ id: string; visitDate: string; engineerNames?: string }>;
  serviceReports?: Array<{ id: string; reportNo: string; status: string; resolutionStatus: string; visitDayId: string | null; visitDate: string }>;
  paymentStatus: string;
  workDone: string | null;
  cancelReason: string | null;
  customerId: string;
  siteId: string;
  categoryId: string;
  ticketId: string | null;
  engineers: Array<{
    id: string;
    engineerId: string;
    isLead: boolean;
  }>;
};

type EngineerBoardRow = {
  lastSeenAt?: string | null;
  lastSource?: string | null;
  id: string;
  displayName: string;
  canLead: boolean;
  maxJobsPerDay: number;
  status: string;
};

type DispatchResponse = {
  unassigned: ServiceCallRow[];
  scheduled: ServiceCallRow[];
  engineers: EngineerBoardRow[];
};

type ChargeRateRow = {
  id: string;
  name: string;
  lineType: string;
  rate: string;
  unit: string;
  isActive: boolean;
};

type AppNotificationRow = {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  readAt: string | null;
  createdAt: string;
};

type CallDetailResponse = {
  call: ServiceCallRow & {
    chargeLines: Array<{
      id: string;
      lineType: string;
      description: string;
      qty: string;
      rate: string;
      amount: string;
    }>;
    activities: Array<{
      id: string;
      action: string;
      actorRef: string | null;
      note: string | null;
      createdAt: string;
    }>;
  };
};

const KANBAN_COLUMNS = [
  'Pending Assignment',
  'Scheduled',
  'In Progress',
  'Reschedule Required',
  'Awaiting Material',
  'Awaiting Approval',
  'Completed',
  'Cancelled',
] as const;

const CALL_TRANSITIONS: Record<string, string[]> = {
  'Pending Assignment': ['Scheduled', 'In Progress', 'Cancelled'],
  Scheduled: ['In Progress', 'Reschedule Required', 'Awaiting Material', 'Awaiting Approval', 'Completed', 'Cancelled'],
  'In Progress': ['Reschedule Required', 'Awaiting Material', 'Awaiting Approval', 'Completed', 'Cancelled'],
  'Reschedule Required': ['Scheduled', 'Cancelled'],
  'Awaiting Material': ['In Progress', 'Awaiting Approval', 'Completed', 'Cancelled'],
  'Awaiting Approval': ['In Progress', 'Completed', 'Cancelled'],
  Completed: [],
  Cancelled: [],
};

function statusTone(status: string): BadgeTone {
  switch (status) {
    case 'Completed':
      return 'success';
    case 'Cancelled':
      return 'danger';
    case 'In Progress':
    case 'Scheduled':
      return 'info';
    case 'Reschedule Required':
    case 'Awaiting Material':
    case 'Awaiting Approval':
      return 'warning';
    default:
      return 'neutral';
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const dt = new Date(`${isoDate}T00:00:00.000Z`);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export function Phase2CallsViews(props: { initialTab?: Phase2Tab }) {
  const { branchId, reqCtx, notify, can, activeBranch } = useAuth();
  const fieldOnly = activeBranch?.roleCode?.toLowerCase() === 'engineer';
  const qc = useQueryClient();

  const [tab, setTab] = useState<Phase2Tab>(props.initialTab ?? 'dispatch');
  const [boardDate, setBoardDate] = useState(() => todayIstDate());
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [activeFsrId, setActiveFsrId] = useState<string | null>(null);
  const [arrivalModalJobId, setArrivalModalJobId] = useState<string | null>(null);
  const [arrivalReason, setArrivalReason] = useState('Arrived at customer premises');
  const [detailTab, setDetailTab] = useState<'overview' | 'assign' | 'reschedule' | 'charges' | 'billing' | 'activity'>('overview');

  // New Service Call modal
  const [createOpen, setCreateOpen] = useState(false);
  const [newCallType, setNewCallType] = useState('Complaint');
  const [newTicketId, setNewTicketId] = useState('');
  const [newCustomerId, setNewCustomerId] = useState('');
  const [newSiteId, setNewSiteId] = useState('');
  const [newCategoryId, setNewCategoryId] = useState('');
  const [newPriority, setNewPriority] = useState('P3');
  const [newCoverage, setNewCoverage] = useState('Warranty');
  const [newChargeType, setNewChargeType] = useState('Free (Warranty)');
  const [newSubject, setNewSubject] = useState('');
  const [newDescription, setNewDescription] = useState('');

  // Assign form state
  const [assignEngineerIds, setAssignEngineerIds] = useState<string[]>([]);
  const [assignLeadId, setAssignLeadId] = useState('');
  const [assignDate, setAssignDate] = useState(() => todayIstDate());
  const [assignFrom, setAssignFrom] = useState('10:00');
  const [assignTo, setAssignTo] = useState('12:00');
  const [allowOverbook, setAllowOverbook] = useState(false);
  const [overbookReason, setOverbookReason] = useState('');
  const [confirmSlotClash, setConfirmSlotClash] = useState(false);

  // Transition state
  const [workDoneInput, setWorkDoneInput] = useState('');
  const [cancelReasonInput, setCancelReasonInput] = useState('');
  const [actualChargeInput, setActualChargeInput] = useState('');

  // Charges & approval state
  const [taxRateEdit, setTaxRateEdit] = useState('18');
  const [chargeLinesEdit, setChargeLinesEdit] = useState<Array<{ lineType: string; description: string; qty: string; rate: string }>>([]);
  const [approvedByInput, setApprovedByInput] = useState('');
  const [approvalMethodInput, setApprovalMethodInput] = useState('Phone');
  const [approvalNoteInput, setApprovalNoteInput] = useState('');

  // Billing state
  const [invoiceStatusInput, setInvoiceStatusInput] = useState('Invoiced');
  const [invoiceRefInput, setInvoiceRefInput] = useState('');
  const [paymentStatusInput, setPaymentStatusInput] = useState('Paid');

  // Rate card creation & editing state
  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [rateSearch, setRateSearch] = useState('');
  const [rateItemCode, setRateItemCode] = useState('');
  const [rateName, setRateName] = useState('');
  const [rateLineType, setRateLineType] = useState('Labour');
  const [rateUnitPrice, setRateUnitPrice] = useState('500');
  const [rateTaxOverride, setRateTaxOverride] = useState('');
  const [rateZeroAuth, setRateZeroAuth] = useState(false);
  const [rateUnit, setRateUnit] = useState('per visit');
  const [defaultTaxInput, setDefaultTaxInput] = useState('18');
  const [trackLinkUrl, setTrackLinkUrl] = useState<string | null>(null);

  const dispatchQuery = useQuery({
    queryKey: [branchId, 'phase2-dispatch', boardDate],
    queryFn: () => apiFetch<DispatchResponse>(reqCtx, '/api/calls/board/dispatch'),
    enabled: Boolean(branchId) && tab === 'dispatch',
  });

  const calendarQuery = useQuery({
    queryKey: [branchId, 'phase2-calendar'],
    queryFn: () => apiFetch<{ items: ServiceCallRow[] }>(reqCtx, '/api/calls/board/calendar'),
    enabled: Boolean(branchId) && tab === 'calendar',
  });

  const kanbanQuery = useQuery({
    queryKey: [branchId, 'phase2-kanban'],
    queryFn: () => apiFetch<{ columns: Record<string, ServiceCallRow[]> }>(reqCtx, '/api/calls/board/kanban'),
    enabled: Boolean(branchId) && tab === 'kanban',
  });

  const callsQuery = useQuery({
    queryKey: [branchId, 'phase2-calls', statusFilter],
    queryFn: () =>
      apiFetch<{ items: ServiceCallRow[] }>(
        reqCtx,
        statusFilter ? `/api/calls?status=${encodeURIComponent(statusFilter)}` : '/api/calls',
      ),
    enabled: Boolean(branchId) && (tab === 'calls' || tab === 'dispatch' || tab === 'day-timeline' || tab === 'planner-map'),
  });

  const [rescheduleWho, setRescheduleWho] = useState<string>('');
  const reschedulesQuery = useQuery({
    queryKey: [branchId, 'phase2-reschedules', rescheduleWho],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          callId: string;
          callNo: string;
          subject: string;
          status: string;
          customerName: string;
          siteName: string;
          fromDate: string | null;
          fromSlot: string;
          toDate: string;
          toSlot: string;
          requestedBy: string;
          reason: string;
          byName: string | null;
          createdAt: string;
        }>;
        total: number;
        byWho: Array<{ requestedBy: string; n: number }>;
      }>(reqCtx, rescheduleWho ? `/api/calls/reschedules?requestedBy=${encodeURIComponent(rescheduleWho)}` : '/api/calls/reschedules'),
    enabled: Boolean(branchId) && tab === 'reschedules',
  });

  const dispatchForTimelineQuery = useQuery({
    queryKey: [branchId, 'phase2-dispatch-timeline', boardDate],
    queryFn: () => apiFetch<DispatchResponse>(reqCtx, '/api/calls/board/dispatch'),
    enabled: Boolean(branchId) && tab === 'day-timeline',
  });

  const priceBooksQuery = useQuery({
    queryKey: [branchId, 'price-books'],
    queryFn: () => apiFetch<{ items: Array<{ id: string; code: string; name: string; isDefault: boolean; isActive: boolean }> }>(reqCtx, '/api/price-books'),
    enabled: Boolean(branchId) && tab === 'rate-card',
  });
  const [pbCode, setPbCode] = useState('');
  const [pbName, setPbName] = useState('');
  const [pbDefault, setPbDefault] = useState(false);

  const handleCreatePriceBook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch(reqCtx, '/api/price-books', {
        method: 'POST',
        body: JSON.stringify({ code: pbCode.trim(), name: pbName.trim(), isDefault: pbDefault }),
      });
      setPbCode('');
      setPbName('');
      setPbDefault(false);
      await Promise.all([
        qc.invalidateQueries({ queryKey: [branchId, 'price-books'] }),
        qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] }),
      ]);
      notify('Price book added', 'ok');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to create price book', 'err');
    }
  };

  const handleTogglePriceBook = async (id: string, patch: { isActive?: boolean; isDefault?: boolean }) => {
    try {
      await apiFetch(reqCtx, `/api/price-books/${id}`, { method: 'PUT', body: JSON.stringify(patch) });
      await Promise.all([
        qc.invalidateQueries({ queryKey: [branchId, 'price-books'] }),
        qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] }),
      ]);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to update price book', 'err');
    }
  };

  const rateCardQuery = useQuery({
    queryKey: [branchId, 'phase2-rate-card'],
    queryFn: () => apiFetch<{
      items: Array<ChargeRateRow & { itemCode?: string | null; taxRate?: string | null; isZeroAuthorized?: boolean }>;
      catalogItems?: Array<{ itemCode: string; itemName: string; itemGroup: string; brand: string; kind: 'Service' | 'Material'; hasConfiguredRate: boolean }>;
      defaultTaxRate: number;
    }>(reqCtx, '/api/rate-card'),
    enabled: Boolean(branchId) && !fieldOnly && (tab === 'rate-card' || selectedCallId !== null),
  });

  const myJobsQuery = useQuery({
    queryKey: [branchId, 'phase2-my-jobs'],
    queryFn: () => apiFetch<{ items: ServiceCallRow[]; currentEngineerId?: string | null }>(reqCtx, '/api/my-jobs'),
    enabled: Boolean(branchId) && tab === 'my-jobs',
  });

  const [myPerfDays, setMyPerfDays] = useState(30);
  const myPerfQuery = useQuery({
    queryKey: [branchId, 'phase2-my-perf', myPerfDays],
    queryFn: () =>
      apiFetch<{
        linked: boolean;
        engineerName?: string;
        items: Array<{
          category: string;
          previous: boolean;
          completed: number;
          perActiveDay: number;
          travel: number | null;
          response: number | null;
          onsite: number | null;
          firstFix: number | null;
          estimatedKm: number;
          routedKm: number;
          manualKm: number;
        }>;
      }>(reqCtx, `/api/my-jobs/performance?days=${myPerfDays}`),
    enabled: Boolean(branchId) && tab === 'my-jobs',
  });

  const notificationsQuery = useQuery({
    queryKey: [branchId, 'phase2-notifications'],
    queryFn: () => apiFetch<{ items: AppNotificationRow[]; unread: number }>(reqCtx, '/api/app-notifications'),
    enabled: Boolean(branchId),
  });

  const engineersQuery = useQuery({
    queryKey: [branchId, 'phase2-engineers'],
    queryFn: () => apiFetch<{ rows: EngineerBoardRow[] }>(reqCtx, '/api/engineers'),
    enabled: Boolean(branchId) && !fieldOnly,
  });

  const nativeTicketsQuery = useQuery({
    queryKey: [branchId, 'phase2-open-tickets'],
    queryFn: () =>
      apiFetch<{ rows: Array<{ id: string; ticketNumber: string; summary: string; localStatus: string; customerId: string; serviceSiteId: string | null; categoryId: string | null }> }>(
        reqCtx,
        '/api/native/tickets',
      ),
    enabled: Boolean(branchId) && createOpen,
  });

  const customersQuery = useQuery({
    queryKey: [branchId, 'phase2-customers'],
    queryFn: () => apiFetch<{ rows: Array<{ id: string; name: string }> }>(reqCtx, '/api/customers'),
    enabled: Boolean(branchId) && createOpen,
  });

  const sitesQuery = useQuery({
    queryKey: [branchId, 'phase2-sites', newCustomerId],
    queryFn: () => apiFetch<{ rows: Array<{ id: string; siteName: string; siteCode: string }> }>(reqCtx, `/api/sites?customerId=${encodeURIComponent(newCustomerId)}`),
    enabled: Boolean(branchId) && createOpen && Boolean(newCustomerId),
  });

  const categoriesQuery = useQuery({
    queryKey: [branchId, 'phase2-categories'],
    queryFn: () => apiFetch<{ rows: Array<{ id: string; name: string }> }>(reqCtx, '/api/ticket-categories'),
    enabled: Boolean(branchId) && createOpen,
  });

  const callDetailQuery = useQuery({
    queryKey: [branchId, 'phase2-call-detail', selectedCallId],
    queryFn: () => apiFetch<CallDetailResponse>(reqCtx, `/api/calls/${selectedCallId}`),
    enabled: Boolean(branchId) && Boolean(selectedCallId),
  });

  const refreshPhase2 = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-dispatch'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'ticket-assign-view'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-dispatch-timeline'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-eligible-calls'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-calendar'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-kanban'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-calls'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-call-detail'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] }),
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-notifications'] }),
    ]);
  };

  const openCallDetail = (call: ServiceCallRow) => {
    setSelectedCallId(call.id);
    setDetailTab('overview');
    setAssignEngineerIds(call.engineers.map(e => e.engineerId));
    setAssignLeadId(call.engineers.find(e => e.isLead)?.engineerId ?? call.engineers[0]?.engineerId ?? '');
    setAssignDate(call.scheduledDate ? call.scheduledDate.slice(0, 10) : boardDate);
    setAssignFrom(call.slotStart ?? '10:00');
    setAssignTo(call.slotEnd ?? '12:00');
    setAllowOverbook(false);
    setOverbookReason('');
    setConfirmSlotClash(false);
    setWorkDoneInput(call.workDone ?? '');
    setCancelReasonInput(call.cancelReason ?? '');
    setActualChargeInput(call.actualCharge ?? call.estimatedTotal ?? '');
    setTaxRateEdit(call.taxRate ?? String(rateCardQuery.data?.defaultTaxRate ?? 18));
    setApprovedByInput(call.approvedByName ?? '');
    setInvoiceStatusInput(call.invoiceStatus === 'Invoiced' ? 'Invoiced' : 'Invoiced');
    setInvoiceRefInput(call.invoiceRef ?? '');
    setPaymentStatusInput(call.paymentStatus ?? 'Paid');
  };

  const filteredCalls = useMemo(() => {
    const rows = callsQuery.data?.items ?? [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      r => r.callNo.toLowerCase().includes(q) || r.subject.toLowerCase().includes(q),
    );
  }, [callsQuery.data, searchTerm]);

  const selectedTicket = (nativeTicketsQuery.data?.rows ?? []).find(t => t.id === newTicketId);

  const handleCreateCall = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiFetch<{ call: ServiceCallRow }>(reqCtx, '/api/calls', {
        method: 'POST',
        body: JSON.stringify({
          callType: newCallType,
          ticketId: newTicketId || undefined,
          customerId: newCustomerId || selectedTicket?.customerId,
          siteId: newSiteId || selectedTicket?.serviceSiteId,
          categoryId: newCategoryId || selectedTicket?.categoryId || categoriesQuery.data?.rows?.[0]?.id,
          priority: newPriority,
          coverage: newCoverage,
          chargeType: newChargeType,
          subject: newSubject,
          description: newDescription || undefined,
        }),
      });
      notify(`Service Call ${res.call.callNo} created`, 'ok');
      setCreateOpen(false);
      setNewSubject('');
      setNewDescription('');
      await refreshPhase2();
      openCallDetail(res.call);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to create service call', 'err');
    }
  };

  const handleAssignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCallId) return;
    try {
      await apiFetch(reqCtx, `/api/calls/${selectedCallId}/assign`, {
        method: 'POST',
        body: JSON.stringify({
          engineerIds: assignEngineerIds,
          leadEngineerId: assignLeadId || undefined,
          scheduledDate: assignDate,
          slotStart: assignFrom,
          slotEnd: assignTo,
          allowOverbook,
          overbookReason: allowOverbook ? overbookReason : undefined,
          confirmSlotClash,
        }),
      });
      notify('Service call assigned & scheduled', 'ok');
      await refreshPhase2();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Assignment failed', 'err');
    }
  };

  const handleTransition = async (toStatus: string) => {
    if (!selectedCallId) return;
    try {
      await apiFetch(reqCtx, `/api/calls/${selectedCallId}/transition`, {
        method: 'POST',
        body: JSON.stringify({
          toStatus,
          workDone: workDoneInput || undefined,
          cancelReason: cancelReasonInput || undefined,
          actualCharge: actualChargeInput ? Number(actualChargeInput) : undefined,
        }),
      });
      notify(`Call moved to ${toStatus}`, 'ok');
      await refreshPhase2();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Status transition failed', 'err');
    }
  };

  const handleSaveCharges = async () => {
    if (!selectedCallId) return;
    try {
      await apiFetch(reqCtx, `/api/calls/${selectedCallId}/charges`, {
        method: 'PUT',
        body: JSON.stringify({
          taxRate: Number(taxRateEdit || '18'),
          lines: chargeLinesEdit.map(l => ({
            lineType: l.lineType,
            description: l.description,
            qty: Number(l.qty || '1'),
            rate: Number(l.rate || '0'),
          })),
        }),
      });
      notify('Service charges updated', 'ok');
      await refreshPhase2();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to update charges', 'err');
    }
  };

  const handleApprove = async (decision: 'Approved' | 'Rejected') => {
    if (!selectedCallId) return;
    try {
      await apiFetch(reqCtx, `/api/calls/${selectedCallId}/approve`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          approvedByName: approvedByInput || 'Customer Representative',
          approvalMethod: approvalMethodInput,
          approvalNote: approvalNoteInput || undefined,
        }),
      });
      notify(`Charges ${decision}`, 'ok');
      await refreshPhase2();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Approval failed', 'err');
    }
  };

  const handleSaveBilling = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCallId) return;
    try {
      await apiFetch(reqCtx, `/api/calls/${selectedCallId}/billing`, {
        method: 'PUT',
        body: JSON.stringify({
          invoiceStatus: invoiceStatusInput,
          invoiceRef: invoiceRefInput || undefined,
          paymentStatus: paymentStatusInput,
          actualCharge: actualChargeInput ? Number(actualChargeInput) : undefined,
        }),
      });
      notify('Billing & invoice updated', 'ok');
      await refreshPhase2();
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Billing update failed', 'err');
    }
  };

  const resetRateForm = () => {
    setEditingRateId(null);
    setRateItemCode('');
    setRateName('');
    setRateLineType('Labour');
    setRateUnitPrice('500');
    setRateTaxOverride('');
    setRateZeroAuth(false);
    setRateUnit('per visit');
  };

  const handleSaveRate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        name: rateName.trim(),
        itemCode: rateItemCode.trim() || null,
        lineType: rateLineType,
        rate: Number(rateUnitPrice),
        taxRate: rateTaxOverride.trim() ? Number(rateTaxOverride) : null,
        isZeroAuthorized: rateZeroAuth,
        unit: rateUnit.trim(),
      };
      if (editingRateId) {
        await apiFetch(reqCtx, `/api/rate-card/${editingRateId}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        notify('Rate card item updated', 'ok');
      } else {
        await apiFetch(reqCtx, '/api/rate-card', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        notify('Rate card item added', 'ok');
      }
      resetRateForm();
      await Promise.all([
        qc.invalidateQueries({ queryKey: [branchId, 'phase2-rate-card'] }),
        qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] }),
      ]);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to save rate card item', 'err');
    }
  };

  const handleToggleRateActive = async (id: string, currentActive: boolean) => {
    try {
      await apiFetch(reqCtx, `/api/rate-card/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ isActive: !currentActive }),
      });
      await Promise.all([
        qc.invalidateQueries({ queryKey: [branchId, 'phase2-rate-card'] }),
        qc.invalidateQueries({ queryKey: [branchId, 'create-call-catalog'] }),
      ]);
      notify(`Rate card item ${!currentActive ? 'activated' : 'deactivated'}`, 'ok');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to update rate status', 'err');
    }
  };

  const handleSaveDefaultTax = async () => {
    try {
      await apiFetch(reqCtx, '/api/rate-card/settings/tax-rate', {
        method: 'PUT',
        body: JSON.stringify({ defaultTaxRate: Number(defaultTaxInput) }),
      });
      notify(`Default GST rate updated to ${defaultTaxInput}%`, 'ok');
      await qc.invalidateQueries({ queryKey: [branchId, 'phase2-rate-card'] });
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to update default GST rate', 'err');
    }
  };

  const handleMarkNotificationsRead = async (notificationId?: string) => {
    await apiFetch(reqCtx, '/api/app-notifications/read', {
      method: 'POST',
      body: JSON.stringify(notificationId ? { ids: [notificationId] } : { all: true }),
    });
    await qc.invalidateQueries({ queryKey: [branchId, 'phase2-notifications'] });
  };

  const activeCall = callDetailQuery.data?.call;
  const unreadCount = notificationsQuery.data?.unread ?? 0;

  return (
    <div className="space-y-4">
      <PageHeader
        title={fieldOnly ? "My Jobs" : "Service Calls, Dispatch & Billing (Phase 2)"}
        breadcrumbs={['Workspace', 'Call Planner & Dispatch']}
        subtitle="Native PostgreSQL service calls, dispatch board, calendar, kanban, rate card, charge approvals and billing."
        actions={
          !fieldOnly && can('tickets:write') ? (
            <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => setCreateOpen(true)}>
              + New Service Call
            </button>
          ) : undefined
        }
      />

      {/* Unified Phase 2 Tab Strip */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] pb-2">
        {(
          [
            ['dispatch', 'Dispatch Board'],
            ['day-timeline', 'Day Timeline'],
            ['calendar', 'Calendar'],
            ['kanban', 'Kanban'],
            ['planner-map', 'Map View'],
            ['reschedules', 'Reschedule History'],
            ['calls', 'Service Calls & Billing'],
            ['rate-card', 'Rate Card & GST'],
            ['my-jobs', `My Jobs${unreadCount > 0 ? ` (${unreadCount})` : ''}`],
          ] as Array<[Phase2Tab, string]>
        ).filter(([id]) => !fieldOnly || id === 'my-jobs').map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              tab === id
                ? 'bg-[#0f6e56] text-white'
                : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            {label}
          </button>
        ))}

        <div className="ml-auto flex items-center gap-2">
          <label className="text-xs text-[var(--text-secondary)]">Date (IST)</label>
          <input
            type="date"
            value={boardDate}
            onChange={e => setBoardDate(e.target.value)}
            className="hd-input text-xs"
          />
        </div>
      </div>

      {/* DISPATCH BOARD */}
      {tab === 'dispatch' && (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <div className="hd-card p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Unscheduled Queue
              </h3>
              <Badge tone="warning">{dispatchQuery.data?.unassigned.length ?? 0}</Badge>
            </div>
            <div className="space-y-2 max-h-[520px] overflow-y-auto">
              {(dispatchQuery.data?.unassigned ?? []).map(call => (
                <button
                  key={call.id}
                  type="button"
                  onClick={() => openCallDetail(call)}
                  className="w-full rounded-md border border-[var(--border)] p-2.5 text-left hover:border-[#0f6e56] transition-colors"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="mono text-xs font-semibold text-[#0f6e56]">{call.callNo}</span>
                    <Badge tone={statusTone(call.status)}>{call.priority}</Badge>
                  </div>
                  <div className="mt-1 text-xs font-medium text-[var(--text-primary)]">{call.subject}</div>
                  <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{call.callType} • {call.coverage}</div>
                </button>
              ))}
              {!dispatchQuery.isLoading && (dispatchQuery.data?.unassigned.length ?? 0) === 0 && (
                <div className="py-6 text-center text-xs text-[var(--text-secondary)]">No unscheduled calls.</div>
              )}
            </div>
          </div>

          <div className="hd-card p-3 space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Engineer Capacity & Scheduled Jobs ({boardDate})
            </h3>
            <div className="space-y-3">
              {(dispatchQuery.data?.engineers ?? []).map(eng => {
                const jobs = (dispatchQuery.data?.scheduled ?? []).filter(
                  c => (!c.scheduledDate || c.scheduledDate.slice(0, 10) === boardDate) &&
                    c.engineers.some(e => e.engineerId === eng.id),
                );
                const overbooked = jobs.length > eng.maxJobsPerDay;
                return (
                  <div key={eng.id} className="rounded-md border border-[var(--border)] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold">{eng.displayName}</span>
                        {eng.canLead && <Badge tone="info">Lead</Badge>}
                        {overbooked && <Badge tone="danger">Overbooked</Badge>}
                      </div>
                      <span className="mono text-xs text-[var(--text-secondary)]">
                        {jobs.length} / {eng.maxJobsPerDay} jobs
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-[var(--text-secondary)]">
                      {eng.lastSeenAt && eng.lastSource !== 'Simulated'
                        ? 'Last GPS fix ' + new Date(eng.lastSeenAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }) + ' IST'
                        : 'GPS unavailable'}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {jobs.map(job => (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() => openCallDetail(job)}
                          className="rounded border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1.5 text-left text-xs hover:border-[#0f6e56]"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="mono font-semibold text-[#0f6e56]">{job.callNo}</span>
                            <span className="mono text-[11px] text-[var(--text-secondary)]">
                              {job.slotStart ?? '--:--'}–{job.slotEnd ?? '--:--'}
                            </span>
                            <Badge tone={statusTone(job.status)}>{job.status}</Badge>
                          </div>
                          <div className="mt-0.5 text-[11px] text-[var(--text-primary)]">{job.subject}</div>
                        </button>
                      ))}
                      {jobs.length === 0 && (
                        <span className="text-xs text-[var(--text-secondary)]">Available all day</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* CALENDAR */}
      {tab === 'calendar' && (
        <div className="grid gap-3 md:grid-cols-7">
          {Array.from({ length: 7 }).map((_, idx) => {
            const day = addDaysIso(boardDate, idx);
            const dayCalls = (calendarQuery.data?.items ?? []).filter(
              c => c.scheduledDate && c.scheduledDate.slice(0, 10) === day,
            );
            return (
              <div key={day} className="hd-card p-2.5 space-y-2 min-h-[240px]">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-1">
                  <span className="mono text-xs font-semibold">{day}</span>
                  <Badge tone="neutral">{dayCalls.length}</Badge>
                </div>
                <div className="space-y-1.5">
                  {dayCalls.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => openCallDetail(c)}
                      className="w-full rounded border border-[var(--border)] p-2 text-left text-[11px] hover:border-[#0f6e56]"
                    >
                      <div className="mono font-semibold text-[#0f6e56]">{c.callNo}</div>
                      <div className="font-medium truncate">{c.subject}</div>
                      <div className="mono text-[var(--text-secondary)]">
                        {c.slotStart ?? '09:30'}–{c.slotEnd ?? '11:30'}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* KANBAN */}
      {tab === 'kanban' && (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {KANBAN_COLUMNS.map(col => {
            const cards = kanbanQuery.data?.columns?.[col] ?? [];
            return (
              <div key={col} className="hd-card w-64 shrink-0 p-2.5 space-y-2">
                <div className="flex items-center justify-between border-b border-[var(--border)] pb-1.5">
                  <span className="text-xs font-semibold">{col}</span>
                  <Badge tone={statusTone(col)}>{cards.length}</Badge>
                </div>
                <div className="space-y-2 max-h-[520px] overflow-y-auto">
                  {cards.map(c => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => openCallDetail(c)}
                      className="w-full rounded border border-[var(--border)] bg-[var(--bg-primary)] p-2 text-left text-xs hover:border-[#0f6e56]"
                    >
                      <div className="flex items-center justify-between">
                        <span className="mono font-semibold text-[#0f6e56]">{c.callNo}</span>
                        <Badge tone="neutral">{c.coverage}</Badge>
                      </div>
                      <div className="mt-1 font-medium">{c.subject}</div>
                      <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">{c.callType}</div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* DAY TIMELINE (Engineer x Hour) */}
      {tab === 'day-timeline' && (
        <div className="hd-card p-3 space-y-3 overflow-x-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Engineer Day Timeline — {boardDate}
            </h3>
            <span className="text-xs text-[var(--text-secondary)]">
              {(dispatchForTimelineQuery.data?.scheduled ?? []).filter(c => c.scheduledDate?.slice(0, 10) === boardDate).length} scheduled visit(s)
            </span>
          </div>
          <div className="min-w-[760px] space-y-2">
            {(dispatchForTimelineQuery.data?.engineers ?? []).map(eng => {
              const jobs = (dispatchForTimelineQuery.data?.scheduled ?? []).filter(
                c => c.scheduledDate?.slice(0, 10) === boardDate && c.engineers.some(e => e.engineerId === eng.id),
              );
              const overbooked = jobs.length > eng.maxJobsPerDay;
              return (
                <div key={eng.id} className="grid grid-cols-[180px_1fr] gap-2 items-center border-b border-[var(--border)] pb-2">
                  <div>
                    <div className="text-xs font-semibold">{eng.displayName}</div>
                    <div className={`text-[11px] ${overbooked ? 'text-red-600 font-semibold' : 'text-[var(--text-secondary)]'}`}>
                      Load: {jobs.length}/{eng.maxJobsPerDay}{overbooked ? ' (Overbooked)' : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {jobs.length === 0 ? (
                      <span className="text-xs text-[var(--text-secondary)]">No visits scheduled</span>
                    ) : (
                      jobs.map(j => (
                        <button
                          key={j.id}
                          type="button"
                          onClick={() => openCallDetail(j)}
                          className="rounded border border-[#0f6e56]/40 bg-[#0f6e56]/5 px-2.5 py-1.5 text-left text-xs hover:border-[#0f6e56]"
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="mono font-semibold text-[#0f6e56]">{j.callNo}</span>
                            <span className="mono text-[11px] text-[var(--text-secondary)]">{j.slotStart ?? 'All day'}{j.slotEnd ? `–${j.slotEnd}` : ''}</span>
                            <Badge tone={statusTone(j.status)}>{j.status}</Badge>
                          </div>
                          <div className="text-[11px] font-medium truncate max-w-[260px]">{j.subject}</div>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PLANNER MAP VIEW */}
      {tab === 'planner-map' && (
        <div className="hd-card p-3 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              Service Calls Map View
            </h3>
            <span className="text-xs text-[var(--text-secondary)]">
              {(callsQuery.data?.items ?? []).filter(c => c.site?.latitude != null && c.site?.longitude != null).length} call(s) with site GPS
            </span>
          </div>
          <OsmMapView
            height={420}
            markers={(callsQuery.data?.items ?? [])
              .filter(c => c.site?.latitude != null && c.site?.longitude != null)
              .map(c => ({
                id: `call-${c.id}`,
                point: { lat: Number(c.site!.latitude), lng: Number(c.site!.longitude) },
                kind: 'site' as const,
                label: c.callNo,
                title: `${c.callNo} — ${c.customer?.name ?? ''}`,
                popupHtml: `<strong>${escapeMapHtml(c.callNo)}</strong><br/>${escapeMapHtml(c.customer?.name ?? '')}<br/>${escapeMapHtml(c.site?.siteName ?? '')}<br/>Status: ${escapeMapHtml(c.status)}`,
              }))}
          />
        </div>
      )}

      {/* RESCHEDULE HISTORY */}
      {tab === 'reschedules' && (
        <div className="hd-card p-3 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Reschedule History ({reschedulesQuery.data?.total ?? 0})
              </h3>
              {(reschedulesQuery.data?.byWho ?? []).map(w => (
                <Badge key={w.requestedBy} tone="neutral">{w.requestedBy}: {w.n}</Badge>
              ))}
            </div>
            <select
              className="hd-select text-xs max-w-[160px]"
              value={rescheduleWho}
              onChange={e => setRescheduleWho(e.target.value)}
              aria-label="Filter reschedules by requester"
            >
              <option value="">All Requesters</option>
              <option value="Customer">Customer</option>
              <option value="Engineer">Engineer</option>
              <option value="Office">Office</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="hd-table text-xs">
              <thead>
                <tr>
                  <th>Call</th>
                  <th>Customer / Site</th>
                  <th>From</th>
                  <th>To</th>
                  <th>Requested By</th>
                  <th>Reason</th>
                  <th>Updated By</th>
                </tr>
              </thead>
              <tbody>
                {(reschedulesQuery.data?.items ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-6 text-[var(--text-secondary)]">No reschedules recorded.</td>
                  </tr>
                ) : (
                  (reschedulesQuery.data?.items ?? []).map(r => (
                    <tr key={r.id}>
                      <td className="mono font-semibold text-[#0f6e56]">{r.callNo}</td>
                      <td>
                        <div className="font-medium">{r.customerName}</div>
                        <div className="text-[11px] text-[var(--text-secondary)]">{r.siteName}</div>
                      </td>
                      <td className="mono">{r.fromDate ?? '—'} {r.fromSlot}</td>
                      <td className="mono">{r.toDate} {r.toSlot}</td>
                      <td><Badge tone="info">{r.requestedBy}</Badge></td>
                      <td className="max-w-xs">{r.reason}</td>
                      <td>{r.byName ?? 'System'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SERVICE CALLS & BILLING TABLE */}
      {tab === 'calls' && (
        <div className="hd-card p-3 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              placeholder="Search call #, subject..."
              value={searchTerm}
              onChange={e => setSearchTerm(e.target.value)}
              className="hd-input text-xs w-64"
            />
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className="hd-select text-xs">
              <option value="">All statuses</option>
              {KANBAN_COLUMNS.map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <tr>
                  <th className="py-2 pr-3">Call #</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 pr-3">Charges</th>
                  <th className="py-2 pr-3">Invoice / Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredCalls.map(c => (
                  <tr key={c.id} onClick={() => openCallDetail(c)} className="cursor-pointer hover:bg-[var(--bg-secondary)]">
                    <td className="py-2 pr-3 mono font-semibold text-[#0f6e56]">{c.callNo}</td>
                    <td className="py-2 pr-3">{c.callType}</td>
                    <td className="py-2 pr-3">{c.subject}</td>
                    <td className="py-2 pr-3"><Badge tone={statusTone(c.status)}>{c.status}</Badge></td>
                    <td className="py-2 pr-3 mono">
                      {c.coverage} • {formatInr(c.estimatedTotal)} ({c.approvalStatus})
                    </td>
                    <td className="py-2 pr-3">
                      {c.invoiceStatus} {c.invoiceRef ? `(${c.invoiceRef})` : ''} • {c.paymentStatus}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* RATE CARD & GST */}
      {tab === 'rate-card' && (
        <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
          <div className="hd-card p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Standard Charge Rate Card
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {(rateCardQuery.data?.items ?? []).length} configured rates | {(rateCardQuery.data?.catalogItems ?? []).filter(c => !c.hasConfiguredRate).length} catalog items unpriced
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-[var(--text-secondary)]">Default GST %</span>
                <input
                  type="number"
                  step="0.01"
                  aria-label="Default GST %"
                  value={defaultTaxInput}
                  onChange={e => setDefaultTaxInput(e.target.value)}
                  className="hd-input w-20 text-xs"
                />
                <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={handleSaveDefaultTax}>
                  Save GST
                </button>
              </div>
            </div>
            <input
              type="text"
              aria-label="Search Rate Card"
              placeholder="Filter configured rates by name, item code, or type..."
              className="hd-input text-xs"
              value={rateSearch}
              onChange={e => setRateSearch(e.target.value)}
            />
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <tr>
                    <th className="py-2 pr-3">Name / Code</th>
                    <th className="py-2 pr-3">Line Type</th>
                    <th className="py-2 pr-3">Rate (₹)</th>
                    <th className="py-2 pr-3">Unit</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {(rateCardQuery.data?.items ?? [])
                    .filter(r => {
                      const q = rateSearch.trim().toLowerCase();
                      if (!q) return true;
                      return `${r.name} ${r.itemCode ?? ''} ${r.lineType}`.toLowerCase().includes(q);
                    })
                    .map(r => (
                      <tr key={r.id}>
                        <td className="py-2 pr-3">
                          <div className="font-medium">{r.name}</div>
                          {r.itemCode && <div className="mono text-[10px] text-[var(--text-secondary)]">{r.itemCode}</div>}
                        </td>
                        <td className="py-2 pr-3">{r.lineType}</td>
                        <td className="py-2 pr-3 mono">
                          {formatInr(r.rate)}
                          {Number(r.rate) === 0 && r.isZeroAuthorized && (
                            <span className="ml-1.5 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-medium text-sky-800">
                              Zero Authorized
                            </span>
                          )}
                        </td>
                        <td className="py-2 pr-3">{r.unit}</td>
                        <td className="py-2 pr-3">
                          <Badge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        <td className="py-2 text-right space-x-2">
                          <button
                            type="button"
                            className="text-[11px] font-medium text-[#0f6e56] hover:underline"
                            onClick={() => {
                              setEditingRateId(r.id);
                              setRateItemCode(r.itemCode ?? '');
                              setRateName(r.name);
                              setRateLineType(r.lineType);
                              setRateUnitPrice(String(Number(r.rate)));
                              setRateTaxOverride(r.taxRate ? String(Number(r.taxRate)) : '');
                              setRateZeroAuth(Boolean(r.isZeroAuthorized));
                              setRateUnit(r.unit);
                            }}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className="text-[11px] font-medium text-[var(--text-secondary)] hover:underline"
                            onClick={() => void handleToggleRateActive(r.id, r.isActive)}
                          >
                            {r.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  {(rateCardQuery.data?.items ?? []).length === 0 && (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-[var(--text-secondary)]">
                        No Rate Card items configured yet. Select a service/part or add a custom rate on the right.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <form onSubmit={handleSaveRate} className="hd-card p-3 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                {editingRateId ? 'Edit Rate Card Item' : 'Add Rate Card Item'}
              </h3>
              {editingRateId && (
                <button type="button" className="text-[11px] text-[var(--text-secondary)] hover:underline" onClick={resetRateForm}>
                  Cancel Edit
                </button>
              )}
            </div>
            <div className="space-y-2">
              <Field label="Link Catalog Service / Part (Optional)">
                <SearchableCombobox
                  id="rc-catalog-item"
                  ariaLabel="Link Catalog Service or Part"
                  value={rateItemCode}
                  placeholder="Search services & spare parts..."
                  emptyText="No matching catalog items."
                  options={(rateCardQuery.data?.catalogItems ?? []).map(c => ({
                    value: c.itemCode,
                    label: c.itemName,
                    sublabel: `${c.itemCode} | ${c.itemGroup}`,
                    badge: c.hasConfiguredRate ? 'Priced' : 'Unpriced',
                    keywords: `${c.itemCode} ${c.itemGroup} ${c.brand}`,
                  }))}
                  onChange={code => {
                    setRateItemCode(code);
                    const found = (rateCardQuery.data?.catalogItems ?? []).find(c => c.itemCode === code);
                    if (found) {
                      setRateName(found.itemName.slice(0, 100));
                      setRateLineType(found.kind === 'Service' ? 'Special service' : 'Material');
                      setRateUnit(found.kind === 'Service' ? 'per visit' : 'Nos');
                    }
                  }}
                />
              </Field>
              <Field label="Item name (e.g. Standard Visit)" required>
                <input
                  type="text"
                  required
                  placeholder="Item name (e.g. Standard Visit)"
                  value={rateName}
                  onChange={e => setRateName(e.target.value)}
                  className="hd-input w-full text-xs"
                />
              </Field>
              <Field label="Line type" required>
                <select aria-label="Rate Line Type" value={rateLineType} onChange={e => setRateLineType(e.target.value)} className="hd-select w-full text-xs">
                  <option value="Visit charge">Visit charge</option>
                  <option value="Special service">Special service</option>
                  <option value="Labour">Labour</option>
                  <option value="Travel">Travel</option>
                  <option value="Transportation">Transportation</option>
                  <option value="Material">Material</option>
                  <option value="Additional visit">Additional visit</option>
                  <option value="Discount">Discount</option>
                </select>
              </Field>
              <div className="grid grid-cols-2 gap-2">
                <Field label="Rate ₹" required>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    placeholder="Rate ₹"
                    value={rateUnitPrice}
                    onChange={e => setRateUnitPrice(e.target.value)}
                    className="hd-input w-full text-xs"
                  />
                </Field>
                <Field label="GST % (Optional)">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="50"
                    placeholder={`Default ${rateCardQuery.data?.defaultTaxRate ?? 18}%`}
                    value={rateTaxOverride}
                    onChange={e => setRateTaxOverride(e.target.value)}
                    className="hd-input w-full text-xs"
                  />
                </Field>
              </div>
              <Field label="Unit (per visit / per hour / Nos)" required>
                <input
                  type="text"
                  required
                  placeholder="Unit (per visit / per hour)"
                  value={rateUnit}
                  onChange={e => setRateUnit(e.target.value)}
                  className="hd-input w-full text-xs"
                />
              </Field>
              <label className="flex items-center gap-2 text-xs pt-1">
                <input
                  type="checkbox"
                  checked={rateZeroAuth}
                  onChange={e => setRateZeroAuth(e.target.checked)}
                />
                <span>Authorize ₹0.00 (Explicit Zero-Price Item)</span>
              </label>
              <button type="submit" className="hd-btn hd-btn-primary w-full text-xs">
                {editingRateId ? 'Update Rate Item' : 'Add Rate Item'}
              </button>
            </div>
          </form>

          <div className="hd-card p-3 space-y-3 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  Local Price Books (INR)
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Manage local price books independently of ERPNext.
                </p>
              </div>
              <form className="flex flex-wrap items-center gap-2" onSubmit={handleCreatePriceBook}>
                <input
                  type="text"
                  required
                  placeholder="Code (e.g. AMC-2026)"
                  value={pbCode}
                  onChange={e => setPbCode(e.target.value)}
                  className="hd-input w-32 text-xs"
                />
                <input
                  type="text"
                  required
                  placeholder="Price book name"
                  value={pbName}
                  onChange={e => setPbName(e.target.value)}
                  className="hd-input w-44 text-xs"
                />
                <label className="flex items-center gap-1 text-xs">
                  <input type="checkbox" checked={pbDefault} onChange={e => setPbDefault(e.target.checked)} />
                  <span>Default</span>
                </label>
                <button type="submit" className="hd-btn hd-btn-primary text-xs">Add Price Book</button>
              </form>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                    <th className="py-1.5 pr-3">Code</th>
                    <th className="py-1.5 pr-3">Name</th>
                    <th className="py-1.5 pr-3">Default</th>
                    <th className="py-1.5 pr-3">Status</th>
                    <th className="py-1.5">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(priceBooksQuery.data?.items ?? []).map(pb => (
                    <tr key={pb.id} className="border-b border-[var(--border)] last:border-0">
                      <td className="py-1.5 pr-3 mono font-medium">{pb.code}</td>
                      <td className="py-1.5 pr-3">{pb.name}</td>
                      <td className="py-1.5 pr-3">{pb.isDefault ? <Badge tone="success">Default</Badge> : '—'}</td>
                      <td className="py-1.5 pr-3">{pb.isActive ? <Badge tone="success">Active</Badge> : <Badge tone="neutral">Inactive</Badge>}</td>
                      <td className="py-1.5 flex gap-2">
                        {!pb.isDefault && pb.isActive && (
                          <button type="button" className="text-[#0f6e56] hover:underline" onClick={() => handleTogglePriceBook(pb.id, { isDefault: true })}>
                            Set Default
                          </button>
                        )}
                        <button type="button" className="text-slate-600 hover:underline" onClick={() => handleTogglePriceBook(pb.id, { isActive: !pb.isActive })}>
                          {pb.isActive ? 'Deactivate' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MY JOBS & NOTIFICATIONS */}
      {tab === 'my-jobs' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="hd-card p-3 space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              My Assigned Jobs
            </h3>
            {(myJobsQuery.data?.items ?? []).map(job => {
              const myAssignment = (job.engineers as Array<{
                engineerId: string;
                acceptedAt?: string | null;
                onTheWayAt?: string | null;
                reachedAt?: string | null;
                workStartedAt?: string | null;
                leftSiteAt?: string | null;
              }>).find(e => !myJobsQuery.data?.currentEngineerId || e.engineerId === myJobsQuery.data.currentEngineerId) ?? job.engineers[0];
              const assignment = myAssignment as {
                acceptedAt?: string | null;
                onTheWayAt?: string | null;
                reachedAt?: string | null;
                workStartedAt?: string | null;
              } | undefined;
              const isCancelledOrClosed = job.status === 'Cancelled' || job.status === 'Completed';
              const accepted = Boolean(assignment?.acceptedAt);
              const onTheWay = Boolean(assignment?.onTheWayAt);
              const reached = Boolean(assignment?.reachedAt);
              const started = Boolean(assignment?.workStartedAt);
              const latestReport = job.serviceReports?.[0] ?? null;
              const reportActionLabel = !latestReport
                ? 'Create Service Report'
                : latestReport.status === 'Draft'
                  ? 'Continue Draft Report'
                  : latestReport.status === 'Correction Requested'
                    ? 'Edit Correction Report'
                    : latestReport.status === 'Approved'
                      ? 'View Approved Report'
                      : 'View Submitted Report';
              const siteText = job.site
                ? [job.site.siteName, job.site.city, job.site.state].filter(Boolean).join(', ')
                : 'Site not specified';

              return (
                <div key={job.id} className="rounded border border-[var(--border)] p-2.5 text-xs space-y-2 hover:border-[#0f6e56]">
                  <button
                    type="button"
                    onClick={() => openCallDetail(job)}
                    className="w-full text-left"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="mono font-semibold text-[#0f6e56]">
                        {job.callNo} {job.ticket?.ticketNumber ? `(${job.ticket.ticketNumber})` : ''}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {latestReport && (
                          <Badge tone={latestReport.status === 'Approved' ? 'success' : latestReport.status === 'Draft' || latestReport.status === 'Correction Requested' ? 'warning' : 'info'}>
                            {latestReport.reportNo}: {latestReport.status}
                          </Badge>
                        )}
                        <Badge tone={statusTone(job.status)}>{job.status}</Badge>
                      </div>
                    </div>
                    <div className="mt-1 font-medium">{job.customer?.name ?? 'Customer'} — {job.subject}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
                      {siteText} {job.site && job.site.latitude == null ? '(No Site GPS)' : ''} | {job.scheduledDate ? job.scheduledDate.slice(0, 10) : 'Unscheduled'} {job.slotStart ?? ''}
                    </div>
                  </button>
                  <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--border)]">
                    <button
                      type="button"
                      className="hd-btn text-[11px]"
                      disabled={isCancelledOrClosed || accepted}
                      title={isCancelledOrClosed ? 'Call is closed or cancelled' : accepted ? 'Already accepted' : 'Accept assigned job'}
                      onClick={() => void apiFetch(reqCtx, `/api/calls/${job.id}/job-action`, { method: 'POST', body: JSON.stringify({ action: 'accept' }) }).then(() => { notify('Job accepted', 'ok'); qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] }); }).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      {accepted ? 'Accepted' : 'Accept Job'}
                    </button>
                    <button
                      type="button"
                      className="hd-btn text-[11px]"
                      disabled={isCancelledOrClosed || !accepted || onTheWay || reached}
                      title={!accepted ? 'Accept the job first' : onTheWay || reached ? 'Already marked on the way' : 'Mark travel started'}
                      onClick={() => void apiFetch(reqCtx, `/api/calls/${job.id}/job-action`, { method: 'POST', body: JSON.stringify({ action: 'on_the_way' }) }).then(() => { notify('Marked On the Way', 'ok'); qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] }); }).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      {onTheWay ? 'On the Way ✓' : 'On the Way'}
                    </button>
                    <button
                      type="button"
                      className="hd-btn text-[11px]"
                      disabled={isCancelledOrClosed || !accepted || reached}
                      title={!accepted ? 'Accept the job first' : reached ? 'Arrival already recorded' : 'Confirm arrival at customer site'}
                      onClick={() => {
                        setArrivalReason('Arrived at customer premises');
                        setArrivalModalJobId(job.id);
                      }}
                    >
                      {reached ? 'Reached Site ✓' : 'Reached Site'}
                    </button>
                    <button
                      type="button"
                      className="hd-btn text-[11px]"
                      disabled={isCancelledOrClosed || !reached || started}
                      title={!reached ? 'Record site arrival first' : started ? 'Work already started' : 'Start on-site work'}
                      onClick={() => void apiFetch(reqCtx, `/api/calls/${job.id}/job-action`, { method: 'POST', body: JSON.stringify({ action: 'start_work' }) }).then(() => { notify('Work started', 'ok'); qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] }); }).catch((e: Error) => notify(e.message, 'err'))}
                    >
                      {started ? 'Work Started ✓' : 'Start Work'}
                    </button>
                    <button
                      type="button"
                      className="hd-btn hd-btn-primary text-[11px]"
                      disabled={job.status === 'Cancelled'}
                      title={job.status === 'Cancelled' ? 'Cannot create report for cancelled call' : reportActionLabel}
                      onClick={() => {
                        if (latestReport) {
                          setActiveFsrId(latestReport.id);
                          return;
                        }
                        void apiFetch<{ report: { id: string } }>(reqCtx, `/api/service-reports/from-call/${job.id}`, { method: 'POST', body: JSON.stringify({}) })
                          .then(res => {
                            qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
                            qc.invalidateQueries({ queryKey: [branchId, 'fsr-list'] });
                            setActiveFsrId(res.report.id);
                          })
                          .catch((e: Error) => notify(e.message, 'err'));
                      }}
                    >
                      {reportActionLabel}
                    </button>
                    {latestReport?.status === 'Approved' && (
                      <button
                        type="button"
                        className="hd-btn text-[11px]"
                        onClick={() => void apiDownloadBlob(reqCtx, `/api/service-reports/${latestReport.id}/pdf?download=1`, `${latestReport.reportNo}.pdf`).catch((e: Error) => notify(e.message, 'err'))}
                      >
                        Download Approved Report
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {arrivalModalJobId && (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
                <div className="hd-card w-full max-w-md p-4 space-y-3 text-xs">
                  <h3 className="text-sm font-bold text-[#0f6e56]">Confirm Site Arrival</h3>
                  <p className="text-[var(--text-secondary)]">
                    Provide a manual arrival confirmation reason if site GPS coordinates are unavailable or outside geofence.
                  </p>
                  <input
                    className="hd-input"
                    value={arrivalReason}
                    onChange={e => setArrivalReason(e.target.value)}
                    placeholder="Manual arrival reason"
                    aria-label="Manual arrival reason"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => setArrivalModalJobId(null)}>Cancel</button>
                    <button
                      type="button"
                      className="hd-btn hd-btn-primary text-xs"
                      onClick={() => {
                        const targetId = arrivalModalJobId;
                        void apiFetch(reqCtx, `/api/calls/${targetId}/job-action`, {
                          method: 'POST',
                          body: JSON.stringify({ action: 'reached', manualReason: arrivalReason.trim() || 'Arrived at customer premises' }),
                        })
                          .then(() => {
                            setArrivalModalJobId(null);
                            notify('Arrival recorded', 'ok');
                            qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
                          })
                          .catch((e: Error) => notify(e.message, 'err'));
                      }}
                    >
                      Confirm Arrival
                    </button>
                  </div>
                </div>
              </div>
            )}
            {activeFsrId && <ServiceReportModal reportId={activeFsrId} onClose={() => setActiveFsrId(null)} />}
            {(myJobsQuery.data?.items.length ?? 0) === 0 && (
              <div className="py-6 text-center text-xs text-[var(--text-secondary)]">No jobs assigned to your account.</div>
            )}
          </div>

          <div className="hd-card p-3 space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                In-App Notifications ({unreadCount} unread)
              </h3>
              {unreadCount > 0 && (
                <button type="button" className="hd-btn text-xs" onClick={() => handleMarkNotificationsRead()}>
                  Mark All Read
                </button>
              )}
            </div>
            {(notificationsQuery.data?.items ?? []).map(n => (
              <div
                key={n.id}
                className={`rounded border p-2.5 text-xs ${n.readAt ? 'border-[var(--border)] opacity-75' : 'border-[#0f6e56] bg-[var(--bg-secondary)]'}`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold">{n.title}</span>
                  {!n.readAt && (
                    <button type="button" className="text-[11px] text-[#0f6e56] underline" onClick={() => handleMarkNotificationsRead(n.id)}>
                      Mark Read
                    </button>
                  )}
                </div>
                {n.body && <p className="mt-1 text-[11px] text-[var(--text-secondary)]">{n.body}</p>}
              </div>
            ))}
          </div>
          {myPerfQuery.data?.linked && (
            <div className="hd-card p-3 space-y-2 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
                  My Performance — {myPerfQuery.data.engineerName}
                </h3>
                <select
                  aria-label="My performance period"
                  className="hd-select text-xs w-44"
                  value={myPerfDays}
                  onChange={e => setMyPerfDays(Number(e.target.value))}
                >
                  {[7, 30, 90, 183].map(n => (
                    <option key={n} value={n}>Last {n} days vs prior {n}d</option>
                  ))}
                </select>
              </div>
              {myPerfQuery.data.items.length === 0 ? (
                <p className="text-xs text-[var(--text-secondary)]">No completed assignments recorded in this period.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                      <tr>
                        <th className="py-1.5 pr-3">Period</th>
                        <th className="py-1.5 pr-3">Category</th>
                        <th className="py-1.5 pr-3">Completed</th>
                        <th className="py-1.5 pr-3">Jobs / Day</th>
                        <th className="py-1.5 pr-3">Response (m)</th>
                        <th className="py-1.5 pr-3">On-Site (m)</th>
                        <th className="py-1.5 pr-3">First Fix %</th>
                        <th className="py-1.5">Claim km (Est / Road / Manual)</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border)]">
                      {myPerfQuery.data.items.map((r, i) => (
                        <tr key={i}>
                          <td className="py-1.5 pr-3">{r.previous ? 'Previous' : 'Current'}</td>
                          <td className="py-1.5 pr-3 font-medium">{r.category}</td>
                          <td className="py-1.5 pr-3 mono">{r.completed}</td>
                          <td className="py-1.5 pr-3 mono">{r.perActiveDay}</td>
                          <td className="py-1.5 pr-3 mono">{r.response ?? 'N/A'}</td>
                          <td className="py-1.5 pr-3 mono">{r.onsite ?? 'N/A'}</td>
                          <td className="py-1.5 pr-3 mono">{r.firstFix != null ? `${r.firstFix}%` : 'N/A'}</td>
                          <td className="py-1.5 mono">{r.estimatedKm} / {r.routedKm} / {r.manualKm} km</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* CREATE SERVICE CALL MODAL */}
      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreateCall} className="hd-card w-full max-w-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Create Native Service Call</h3>
              <button type="button" className="text-xs text-[var(--text-secondary)]" onClick={() => setCreateOpen(false)}>Close</button>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Call type" required>
                <select value={newCallType} onChange={e => setNewCallType(e.target.value)} className="hd-select text-xs">
                  <option value="Complaint">Complaint (Ticket Required)</option>
                  <option value="AMC Visit">AMC Visit</option>
                  <option value="Warranty">Warranty</option>
                  <option value="Installation">Installation</option>
                  <option value="Inspection">Inspection</option>
                  <option value="Preventive Maintenance">Preventive Maintenance</option>
                </select>
              </Field>
              <select value={newPriority} onChange={e => setNewPriority(e.target.value)} className="hd-select text-xs">
                <option value="P1">P1</option>
                <option value="P2">P2</option>
                <option value="P3">P3</option>
                <option value="P4">P4</option>
              </select>
            </div>
            {newCallType === 'Complaint' && (
              <Field label="Native ticket" required>
                <select value={newTicketId} onChange={e => setNewTicketId(e.target.value)} className="hd-select w-full text-xs">
                  <option value="">Select Open Native Ticket...</option>
                  {(nativeTicketsQuery.data?.rows ?? [])
                    .filter(t => t.localStatus !== 'Closed' && t.localStatus !== 'Cancelled')
                    .map(t => (
                      <option key={t.id} value={t.id}>
                        {t.ticketNumber} — {t.summary} ({t.localStatus})
                      </option>
                    ))}
                </select>
              </Field>
            )}
            <div className="grid gap-2 sm:grid-cols-2">
              <Field label="Customer" required={!selectedTicket?.customerId}>
                <select value={newCustomerId} onChange={e => { setNewCustomerId(e.target.value); setNewSiteId(''); }} className="hd-select text-xs">
                  <option value="">Select Customer...</option>
                  {(customersQuery.data?.rows ?? []).map(c => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Site" required={!selectedTicket?.serviceSiteId}>
                <select value={newSiteId} onChange={e => setNewSiteId(e.target.value)} className="hd-select text-xs">
                  <option value="">Select Site...</option>
                  {(sitesQuery.data?.rows ?? []).map(s => (
                    <option key={s.id} value={s.id}>{s.siteCode} — {s.siteName}</option>
                  ))}
                </select>
              </Field>
            </div>
            <div className="grid gap-2 sm:grid-cols-3">
              <select value={newCategoryId} onChange={e => setNewCategoryId(e.target.value)} className="hd-select text-xs">
                <option value="">Category...</option>
                {(categoriesQuery.data?.rows ?? []).map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
              <Field label="Coverage" required>
                <select value={newCoverage} onChange={e => setNewCoverage(e.target.value)} className="hd-select text-xs">
                  <option value="Warranty">Warranty</option>
                  <option value="AMC">AMC</option>
                  <option value="Chargeable">Chargeable</option>
                </select>
              </Field>
              <Field label="Charge type" required>
                <select value={newChargeType} onChange={e => setNewChargeType(e.target.value)} className="hd-select text-xs">
                  <option value="Free (Warranty)">Free (Warranty)</option>
                  <option value="Free (AMC)">Free (AMC)</option>
                  <option value="Visit charge">Visit charge</option>
                  <option value="Quoted">Quoted</option>
                </select>
              </Field>
            </div>
            <Field label="Subject" required>
              <input
                type="text"
                placeholder="Subject"
                value={newSubject}
                onChange={e => setNewSubject(e.target.value)}
                className="hd-input w-full text-xs"
              />
            </Field>
            <textarea
              placeholder="Work scope / notes"
              value={newDescription}
              onChange={e => setNewDescription(e.target.value)}
              className="hd-input w-full text-xs"
              rows={2}
            />
            <div className="flex justify-end gap-2">
              <button type="button" className="hd-btn text-xs" onClick={() => setCreateOpen(false)}>Cancel</button>
              <button type="submit" className="hd-btn hd-btn-primary text-xs">Create Service Call</button>
            </div>
          </form>
        </div>
      )}

      {/* CALL DETAIL DRAWER / MODAL */}
      {selectedCallId && activeCall && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/45">
          <div className="hd-card h-full w-full max-w-2xl overflow-y-auto rounded-none p-4 space-y-4">
            <div className="flex items-start justify-between border-b border-[var(--border)] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="mono text-sm font-bold text-[#0f6e56]">{activeCall.callNo}</span>
                  <Badge tone={statusTone(activeCall.status)}>{activeCall.status}</Badge>
                  <Badge tone="neutral">{activeCall.callType}</Badge>
                </div>
                <h3 className="mt-1 text-sm font-semibold">{activeCall.subject}</h3>
              </div>
              <button type="button" className="hd-btn text-xs" onClick={() => { setSelectedCallId(null); setTrackLinkUrl(null); }}>Close</button>
            </div>

            <div className="flex flex-wrap gap-1.5 border-b border-[var(--border)] pb-2">
              {(['overview', 'assign', 'reschedule', 'charges', 'billing', 'activity'] as const).filter(t => !fieldOnly || t === 'overview').map(t => (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setDetailTab(t);
                    if (t === 'charges') {
                      setChargeLinesEdit(
                        activeCall.chargeLines.map(l => ({
                          lineType: l.lineType,
                          description: l.description,
                          qty: l.qty,
                          rate: l.rate,
                        })),
                      );
                    }
                  }}
                  className={`rounded px-2.5 py-1 text-xs font-medium capitalize ${
                    detailTab === t ? 'bg-[#0f6e56] text-white' : 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>

            {detailTab === 'overview' && (
              <div className="space-y-3 text-xs">
                <div className="grid gap-2 sm:grid-cols-3">
                  <MetricCard label="Coverage" value={activeCall.coverage} />
                  <MetricCard label="Total (incl. GST)" value={formatInr(activeCall.estimatedTotal)} />
                  <MetricCard label="Approval" value={activeCall.approvalStatus} />
                </div>
                <div className="space-y-2">
                  <FormLabel htmlFor="call-work-done" required={(CALL_TRANSITIONS[activeCall.status] ?? []).includes('Completed')}>
                    Work Done Notes (required to complete)
                  </FormLabel>
                  <textarea id="call-work-done" value={workDoneInput} onChange={e => setWorkDoneInput(e.target.value)} className="hd-input w-full text-xs" rows={2} />
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <FormLabel htmlFor="call-actual-charge">Actual Charge (₹)</FormLabel>
                      <input id="call-actual-charge" type="number" step="0.01" value={actualChargeInput} onChange={e => setActualChargeInput(e.target.value)} className="hd-input w-full text-xs" />
                    </div>
                    <div>
                      <FormLabel htmlFor="call-cancel-reason">Cancel Reason</FormLabel>
                      <input id="call-cancel-reason" type="text" value={cancelReasonInput} onChange={e => setCancelReasonInput(e.target.value)} className="hd-input w-full text-xs" />
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {(CALL_TRANSITIONS[activeCall.status] ?? []).map(nextSt => (
                      <button
                        key={nextSt}
                        type="button"
                        onClick={() => handleTransition(nextSt)}
                        className={`hd-btn text-xs ${nextSt === 'Completed' ? 'hd-btn-primary' : ''}`}
                      >
                        Move to {nextSt}
                      </button>
                    ))}
                    {activeCall.status === 'Completed' && (
                      <Badge tone="success">Completed (Permanently Closed)</Badge>
                    )}
                  </div>
                </div>

                <CallSiteMapAndTracking
                  callId={activeCall.id}
                  customerId={activeCall.customerId}
                  siteId={activeCall.siteId}
                  trackLinkUrl={trackLinkUrl}
                  onTrackLink={setTrackLinkUrl}
                  onRefresh={() => void refreshPhase2()}
                />
              </div>
            )}

            {detailTab === 'reschedule' && (
              <CallReschedulePanel
                callId={activeCall.id}
                status={activeCall.status}
                onRefresh={() => void refreshPhase2()}
              />
            )}

            {detailTab === 'assign' && (
              <form onSubmit={handleAssignSubmit} className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Select Active Engineers</label>
                  <div className="grid gap-1.5 sm:grid-cols-2 max-h-40 overflow-y-auto border border-[var(--border)] rounded p-2">
                    {(engineersQuery.data?.rows ?? [])
                      .filter(e => e.status === 'Active')
                      .map(eng => {
                        const checked = assignEngineerIds.includes(eng.id);
                        return (
                          <label key={eng.id} className="flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={ev => {
                                if (ev.target.checked) setAssignEngineerIds([...assignEngineerIds, eng.id]);
                                else setAssignEngineerIds(assignEngineerIds.filter(id => id !== eng.id));
                              }}
                            />
                            <span>{eng.displayName} {eng.canLead ? '(Lead)' : ''}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
                {assignEngineerIds.length > 1 && (
                  <div>
                    <label className="block font-medium">Lead Engineer</label>
                    <select value={assignLeadId} onChange={e => setAssignLeadId(e.target.value)} className="hd-select w-full text-xs">
                      <option value="">Select lead...</option>
                      {assignEngineerIds.map(id => {
                        const eng = (engineersQuery.data?.rows ?? []).find(r => r.id === id);
                        return <option key={id} value={id}>{eng?.displayName ?? id}</option>;
                      })}
                    </select>
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-3">
                  <Field label="Scheduled date" required>
                    <input type="date" value={assignDate} onChange={e => setAssignDate(e.target.value)} className="hd-input text-xs" />
                  </Field>
                  <input type="time" value={assignFrom} onChange={e => setAssignFrom(e.target.value)} className="hd-input text-xs" />
                  <input type="time" value={assignTo} onChange={e => setAssignTo(e.target.value)} className="hd-input text-xs" />
                </div>
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={allowOverbook} onChange={e => setAllowOverbook(e.target.checked)} />
                  <span>Allow Overbook (requires reason)</span>
                </label>
                {allowOverbook && (
                  <Field label="Overbook reason" required>
                    <input type="text" placeholder="Overbook reason" value={overbookReason} onChange={e => setOverbookReason(e.target.value)} className="hd-input w-full text-xs" />
                  </Field>
                )}
                <label className="flex items-center gap-2">
                  <input type="checkbox" checked={confirmSlotClash} onChange={e => setConfirmSlotClash(e.target.checked)} />
                  <span>Confirm time-slot overlap if engineer has an adjacent call</span>
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <button type="submit" className="hd-btn hd-btn-primary text-xs">Assign &amp; Schedule</button>
                  {activeCall.engineers.length > 0 && activeCall.status !== 'Completed' && activeCall.status !== 'Cancelled' && (
                    <button
                      type="button"
                      className="hd-btn hd-btn-danger text-xs"
                      onClick={async () => {
                        try {
                          await apiFetch(reqCtx, `/api/calls/${activeCall.id}/unassign`, {
                            method: 'POST',
                            body: JSON.stringify({ reason: 'Unassigned from Call Detail' }),
                          });
                          notify('Engineers unassigned; call returned to Pending Assignment', 'ok');
                          await refreshPhase2();
                        } catch (err) {
                          notify(err instanceof ApiError ? err.message : 'Unable to unassign', 'err');
                        }
                      }}
                    >
                      Unassign All
                    </button>
                  )}
                </div>
              </form>
            )}

            {detailTab === 'charges' && (
              <div className="space-y-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">GST %</label>
                  <input type="number" step="0.01" value={taxRateEdit} onChange={e => setTaxRateEdit(e.target.value)} className="hd-input w-32 text-xs" />
                </div>
                <div className="space-y-2">
                  {chargeLinesEdit.map((line, idx) => (
                    <div key={idx} className="grid gap-1.5 sm:grid-cols-[110px_1fr_70px_90px_auto]">
                      <select
                        value={line.lineType}
                        onChange={e => {
                          const next = [...chargeLinesEdit];
                          next[idx] = { ...line, lineType: e.target.value };
                          setChargeLinesEdit(next);
                        }}
                        className="hd-select text-xs"
                      >
                        <option value="Visit charge">Visit charge</option>
                        <option value="Special service">Special service</option>
                        <option value="Labour">Labour</option>
                        <option value="Travel">Travel</option>
                        <option value="Transportation">Transportation</option>
                        <option value="Material">Material</option>
                        <option value="Additional visit">Additional visit</option>
                        <option value="Discount">Discount</option>
                      </select>
                      <input
                        type="text"
                        placeholder="Description"
                        value={line.description}
                        onChange={e => {
                          const next = [...chargeLinesEdit];
                          next[idx] = { ...line, description: e.target.value };
                          setChargeLinesEdit(next);
                        }}
                        className="hd-input text-xs"
                      />
                      <Field label="Quantity" required>
                        <input type="number"
                          step="0.01"
                          value={line.qty}
                          onChange={e => {
                            const next = [...chargeLinesEdit];
                            next[idx] = { ...line, qty: e.target.value };
                            setChargeLinesEdit(next);
                          }}
                          className="hd-input text-xs"
                        />
                      </Field>
                      <Field label="Rate" required>
                        <input type="number"
                          step="0.01"
                          value={line.rate}
                          onChange={e => {
                            const next = [...chargeLinesEdit];
                            next[idx] = { ...line, rate: e.target.value };
                            setChargeLinesEdit(next);
                          }}
                          className="hd-input text-xs"
                        />
                      </Field>
                      <button
                        type="button"
                        className="hd-btn text-xs"
                        onClick={() => setChargeLinesEdit(chargeLinesEdit.filter((_, i) => i !== idx))}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      className="hd-btn text-xs"
                      onClick={() => setChargeLinesEdit([...chargeLinesEdit, { lineType: 'Labour', description: 'Service Visit', qty: '1', rate: '500' }])}
                    >
                      + Add Line
                    </button>
                    <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={handleSaveCharges}>
                      Save Charges
                    </button>
                  </div>
                </div>
                <div className="border-t border-[var(--border)] pt-3 space-y-2">
                  <div className="font-semibold">Customer / Manager Approval</div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    <Field label="Approved by" required>
                      <input type="text" placeholder="Approved by name" value={approvedByInput} onChange={e => setApprovedByInput(e.target.value)} className="hd-input text-xs" />
                    </Field>
                    <Field label="Approval method" required>
                      <select value={approvalMethodInput} onChange={e => setApprovalMethodInput(e.target.value)} className="hd-select text-xs">
                        <option value="Phone">Phone</option>
                        <option value="WhatsApp">WhatsApp</option>
                        <option value="Email">Email</option>
                        <option value="In Person">In Person</option>
                        <option value="Portal">Portal</option>
                      </select>
                    </Field>
                    <input type="text" placeholder="Approval note" value={approvalNoteInput} onChange={e => setApprovalNoteInput(e.target.value)} className="hd-input text-xs" />
                  </div>
                  <div className="flex gap-2">
                    <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => handleApprove('Approved')}>Approve Charges</button>
                    <button type="button" className="hd-btn text-xs" onClick={() => handleApprove('Rejected')}>Reject Charges</button>
                  </div>
                </div>
              </div>
            )}

            {detailTab === 'billing' && (
              <form onSubmit={handleSaveBilling} className="space-y-3 text-xs">
                <div className="grid gap-2 sm:grid-cols-2">
                  <select value={invoiceStatusInput} onChange={e => setInvoiceStatusInput(e.target.value)} className="hd-select text-xs">
                    <option value="Not invoiced">Not invoiced</option>
                    <option value="Invoiced">Invoiced</option>
                    <option value="Not billable">Not billable</option>
                  </select>
                  <Field label="Invoice reference" required={invoiceStatusInput === 'Invoiced'}>
                    <input type="text" placeholder="Invoice Ref (e.g. INV-2026-001)" value={invoiceRefInput} onChange={e => setInvoiceRefInput(e.target.value)} className="hd-input text-xs" />
                  </Field>
                  <select value={paymentStatusInput} onChange={e => setPaymentStatusInput(e.target.value)} className="hd-select text-xs">
                    <option value="Unpaid">Unpaid</option>
                    <option value="Part paid">Part paid</option>
                    <option value="Paid">Paid</option>
                    <option value="Not applicable">Not applicable</option>
                  </select>
                  <input type="number" step="0.01" placeholder="Actual Charge ₹" value={actualChargeInput} onChange={e => setActualChargeInput(e.target.value)} className="hd-input text-xs" />
                </div>
                <button type="submit" className="hd-btn hd-btn-primary text-xs">Update Billing</button>
              </form>
            )}

            {detailTab === 'activity' && (
              <div className="space-y-2 text-xs">
                {activeCall.activities.map(a => (
                  <div key={a.id} className="rounded border border-[var(--border)] p-2">
                    <div className="flex items-center justify-between font-semibold">
                      <span>{a.action}</span>
                      <span className="mono text-[11px] text-[var(--text-secondary)]">{a.createdAt.slice(0, 19).replace('T', ' ')}</span>
                    </div>
                    <div className="text-[11px] text-[var(--text-secondary)]">By {a.actorRef ?? 'System'}</div>
                    {a.note && <div className="mt-1">{a.note}</div>}
                  </div>
                ))}
              </div>
            )}

            <div className="border-t border-[var(--border)] pt-3">
              <RecordSidebar recordKey="call" recordId={activeCall.id} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CallReschedulePanel({
  callId,
  status,
  onRefresh,
}: {
  callId: string;
  status: string;
  onRefresh: () => void;
}) {
  const { reqCtx, notify } = useAuth();
  const [pendingWork, setPendingWork] = useState('');
  const [leaveReason, setLeaveReason] = useState('Pending work');
  const [toDate, setToDate] = useState(() => todayIstDate());
  const [toSlot, setToSlot] = useState('10:00-12:00');
  const [requestedBy, setRequestedBy] = useState<'Customer' | 'Engineer' | 'Office'>('Office');
  const [reschedReason, setReschedReason] = useState('');
  const [busy, setBusy] = useState('');

  const handleLeaveForToday = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('leave');
    try {
      await apiFetch(reqCtx, `/api/calls/${callId}/leave-for-today`, {
        method: 'POST',
        body: JSON.stringify({ pendingWork, reason: leaveReason }),
      });
      setPendingWork('');
      notify('Visit logged and marked Reschedule Required', 'ok');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to log visit day', 'err');
    } finally {
      setBusy('');
    }
  };

  const handleReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy('reschedule');
    try {
      await apiFetch(reqCtx, `/api/calls/${callId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ toDate, toSlot, requestedBy, reason: reschedReason }),
      });
      setReschedReason('');
      notify(`Rescheduled to ${toDate}`, 'ok');
      onRefresh();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to reschedule', 'err');
    } finally {
      setBusy('');
    }
  };

  const locked = status === 'Completed' || status === 'Cancelled';

  return (
    <div className="grid gap-3 sm:grid-cols-2 text-xs">
      <form onSubmit={handleLeaveForToday} className="rounded-lg border border-[var(--border)] p-3 space-y-2">
        <div className="font-semibold">Leave for Today (Work Pending)</div>
        <Field label="Pending work" required>
          <textarea
            rows={2}
            className="hd-input text-xs w-full"
            placeholder="Describe pending work..."
            value={pendingWork}
            onChange={e => setPendingWork(e.target.value)}
            disabled={locked}
          />
        </Field>
        <Field label="Reason">
          <input className="hd-input text-xs w-full" value={leaveReason} onChange={e => setLeaveReason(e.target.value)} disabled={locked} />
        </Field>
        <button type="submit" className="hd-btn text-xs" disabled={locked || !pendingWork.trim() || !!busy}>
          {busy === 'leave' ? 'Saving...' : 'Mark Reschedule Required'}
        </button>
      </form>

      <form onSubmit={handleReschedule} className="rounded-lg border border-[var(--border)] p-3 space-y-2">
        <div className="font-semibold">Reschedule Visit</div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="New date" required>
            <input type="date" className="hd-input text-xs" value={toDate} onChange={e => setToDate(e.target.value)} disabled={locked} />
          </Field>
          <Field label="Slot">
            <input type="text" className="hd-input text-xs" value={toSlot} onChange={e => setToSlot(e.target.value)} placeholder="10:00-12:00" disabled={locked} />
          </Field>
        </div>
        <Field label="Requested by" required>
          <select className="hd-select text-xs" value={requestedBy} onChange={e => setRequestedBy(e.target.value as 'Customer' | 'Engineer' | 'Office')} disabled={locked}>
            <option value="Office">Office</option>
            <option value="Customer">Customer</option>
            <option value="Engineer">Engineer</option>
          </select>
        </Field>
        <Field label="Reason" required>
          <input type="text" className="hd-input text-xs w-full" placeholder="Reschedule reason" value={reschedReason} onChange={e => setReschedReason(e.target.value)} disabled={locked} />
        </Field>
        <button type="submit" className="hd-btn hd-btn-primary text-xs" disabled={locked || !reschedReason.trim() || !!busy}>
          {busy === 'reschedule' ? 'Saving...' : 'Confirm Reschedule'}
        </button>
      </form>
    </div>
  );
}

function CallSiteMapAndTracking({
  callId,
  customerId,
  siteId,
  trackLinkUrl,
  onTrackLink,
  onRefresh,
}: {
  callId: string;
  customerId: string;
  siteId: string;
  trackLinkUrl: string | null;
  onTrackLink: (url: string) => void;
  onRefresh: () => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const [busyAction, setBusyAction] = useState('');

  const siteQuery = useQuery({
    queryKey: [branchId, 'call-site-map', customerId, siteId],
    queryFn: () =>
      apiFetch<{
        items?: Array<{ id: string; siteName: string; city: string; latitude: number | string | null; longitude: number | string | null; geofenceM: number }>;
      }>(reqCtx, `/api/sites?customerId=${encodeURIComponent(customerId)}`),
    enabled: Boolean(branchId && customerId),
  });

  const site = (siteQuery.data?.items ?? []).find(s => s.id === siteId) ?? null;
  const lat = site?.latitude != null ? Number(site.latitude) : null;
  const lng = site?.longitude != null ? Number(site.longitude) : null;
  const hasCoords = lat !== null && lng !== null && Number.isFinite(lat) && Number.isFinite(lng);

  const runTrackingAction = async (kind: 'on-the-way' | 'reached' | 'track-link') => {
    setBusyAction(kind);
    try {
      const res = await apiFetch<{ url?: string }>(reqCtx, `/api/maps/calls/${callId}/${kind}`, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      if (kind === 'track-link' && res.url) {
        onTrackLink(res.url);
        notify('Customer tracking link ready', 'ok');
      } else {
        notify(kind === 'on-the-way' ? 'Marked On the Way' : 'Marked Reached Site', 'ok');
        onRefresh();
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Tracking action failed', 'err');
    } finally {
      setBusyAction('');
    }
  };

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold text-xs">Site Location &amp; Visit Tracking</div>
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            className="hd-btn text-[11px]"
            disabled={!!busyAction}
            onClick={() => void runTrackingAction('on-the-way')}
          >
            {busyAction === 'on-the-way' ? 'Saving...' : 'On the Way'}
          </button>
          <button
            type="button"
            className="hd-btn text-[11px]"
            disabled={!!busyAction}
            onClick={() => void runTrackingAction('reached')}
          >
            {busyAction === 'reached' ? 'Saving...' : 'Reached Site'}
          </button>
          <button
            type="button"
            className="hd-btn hd-btn-primary text-[11px]"
            disabled={!!busyAction}
            onClick={() => void runTrackingAction('track-link')}
          >
            {busyAction === 'track-link' ? 'Generating...' : 'Customer Track Link'}
          </button>
        </div>
      </div>

      {trackLinkUrl && (
        <div className="rounded border border-[var(--border)] bg-[var(--bg-primary)] p-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
          <code className="mono break-all">{trackLinkUrl}</code>
          <a href={trackLinkUrl} target="_blank" rel="noreferrer" className="text-[#0f6e56] font-semibold underline">
            Open
          </a>
        </div>
      )}

      {hasCoords ? (
        <OsmMapView
          markers={[
            {
              id: `call-site-${siteId}`,
              point: { lat, lng },
              kind: 'site',
              title: site?.siteName ?? 'Site',
              popupHtml: `<b>${escapeMapHtml(site?.siteName ?? 'Site')}</b><br/>Geofence: ${site?.geofenceM ?? 200} m`,
            },
          ]}
          geofences={[
            {
              id: `call-gf-${siteId}`,
              center: { lat, lng },
              radiusM: site?.geofenceM ?? 200,
              label: site?.siteName ?? 'Site',
              color: '#0f6e56',
            },
          ]}
          height={180}
          fitKey={`call-site-${siteId}`}
          ariaLabel="Service call site OpenStreetMap"
        />
      ) : (
        <div className="text-[11px] text-[var(--text-secondary)]">
          Site coordinates not set yet. Pick coordinates on Sites to preview the OpenStreetMap geofence.
        </div>
      )}
    </div>
  );
}
