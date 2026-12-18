import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp, Plus, RefreshCw, Trash2, Upload } from 'lucide-react';
import { AssignEngineerView } from '../components/AssignEngineerView.tsx';
import { SearchableCombobox } from '../components/SearchableCombobox.tsx';
import { Badge, Field, FormLabel, formatInr } from '../components/ui/Primitives.tsx';
import { ApiError, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  DIAGNOSTIC_TEMPLATES,
  detectDiagnosticIssue,
  generateDiagnosticSet,
  type DiagnosticItem,
} from '../lib/diagnostics.ts';
import type {
  FsmDataResponse,
  TicketAttachment,
  TicketEntry,
} from '../lib/types.ts';

type CatalogServiceItem = {
  id: string;
  code: string;
  name: string;
  description: string;
  unit: string;
  rate: number;
  pricingConfigured?: boolean;
  pricingStatus?: 'configured' | 'zero_authorized' | 'missing';
  taxRate: number;
  source: 'rate_card' | 'erpnext_service';
};

type CatalogPartItem = {
  id: string;
  code: string;
  name: string;
  itemGroup: string;
  brand: string;
  unit: string;
  rate: number;
  pricingConfigured?: boolean;
  pricingStatus?: 'configured' | 'zero_authorized' | 'missing';
  taxRate: number;
};

type CatalogResponse = {
  services: CatalogServiceItem[];
  parts: CatalogPartItem[];
  priceBooks: Array<{ id: string; code: string; name: string; currency: string; isDefault: boolean }>;
  categories: Array<{ id: string; name: string; parentId: string | null; estHours: string | null }>;
  supportAgents?: Array<{ id: string; fullName: string; login: string; roleCode: string; employeeCode: string }>;
  fieldEngineers?: Array<{
    id: string;
    displayName: string;
    designation: string;
    erpnextEmployeeId: string;
    lystlocId: string;
    userId: string | null;
    status: string;
    baseZone: string;
    branchCode: string;
  }>;
  canOverridePricing?: boolean;
  chargeTypes: string[];
  ticketSources: string[];
  defaultTaxRate: number | null;
  indianStates: string[];
  flags: { whatsappEnabled: boolean; whatsappMode: string };
};

type CustomerAddressItem = {
  id: string;
  erpnextAddressId: string;
  addressTitle: string;
  addressType: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  pincode: string;
  country: string;
  formattedAddress: string;
  isPrimary: boolean;
  isShipping: boolean;
};

type CustomerContextResponse = {
  customer: { id: string; name: string; defaultAddressText: string | null; gstin: string | null };
  contacts: Array<{ id: string; name: string; phone: string; whatsapp: string | null; email?: string | null; designation: string | null; isPrimary: boolean }>;
  sites: Array<{ id: string; siteCode: string; siteName: string; address: string; city: string; state: string; zipCode: string; zone: string }>;
  assets: Array<{ id: string; assetCode: string; label: string; category: string; siteId: string; serialNumber: string | null; warrantyEnd: string | null; warrantyStatus: string | null }>;
  contracts: Array<{ id: string; contractCode: string; kind: string; title: string | null; startDate: string; endDate: string; status: string | null }>;
  addresses?: CustomerAddressItem[];
  serviceZones?: Array<{ id: string; name: string; state: string; cities: string[] }>;
  primaryAddress?: CustomerAddressItem | null;
  billingAddress?: CustomerAddressItem | null;
  serviceAddress?: CustomerAddressItem | null;
  serviceAddressSource?: 'designated' | 'primary_fallback' | 'customer_default_text' | 'none';
  recommendedZone?: string | null;
  recommendedPlaceOfSupply?: string | null;
};

type EditableLine = {
  key: string;
  lineKind: 'service' | 'part';
  itemCode: string;
  itemName: string;
  description: string;
  unit: string;
  qty: number;
  unitRate: number;
  taxRate: number;
  discountPct: number;
  catalogRate?: number;
  pricingStatus?: 'configured' | 'zero_authorized' | 'manual_override' | 'missing';
  overrideReason?: string;
};

type EditableTask = {
  key: string;
  title: string;
  instructions: string;
  assetId: string;
  serviceRef: string;
};

function makeBatchId(): string {
  return `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function calcLine(line: EditableLine) {
  const grossPaise = Math.round(Math.max(0, line.qty) * Math.max(0, line.unitRate) * 100);
  const discPaise = Math.round((grossPaise * Math.min(100, Math.max(0, line.discountPct))) / 100);
  const subPaise = Math.max(0, grossPaise - discPaise);
  const taxPaise = Math.round((subPaise * Math.min(50, Math.max(0, line.taxRate || 0))) / 100);
  return {
    subtotal: subPaise / 100,
    tax: taxPaise / 100,
    total: (subPaise + taxPaise) / 100,
  };
}

type CustomerHit = { id: string; name: string; status: string; erpnextId: string | null };

function FindCustomer({ onSelect }: { onSelect: (id: string) => void }) {
  const { branchId, reqCtx } = useAuth();
  const [search, setSearch] = useState('');
  const [term, setTerm] = useState('');
  const hits = useQuery({
    queryKey: [branchId, 'find-customer', term],
    enabled: term.length >= 2,
    queryFn: () => apiFetch<CustomerHit[]>(reqCtx, `/api/create-call/find-customer?q=${encodeURIComponent(term)}`),
  });
  return (
    <form className="hd-card max-w-[640px] p-5 space-y-2" onSubmit={e => {
      e.preventDefault();
      if (search.trim().length < 2) return;
      if (search.trim() === term) void hits.refetch();
      else setTerm(search.trim());
    }}>
      <FormLabel required htmlFor="cc-company">Find the customer</FormLabel>
      <div className="flex gap-2">
        <input type="search" id="cc-company" className="hd-input min-w-0 flex-1" autoFocus required
          minLength={2} maxLength={191} value={search} placeholder="Customer name, contact mobile, or site name"
          onChange={e => { setSearch(e.target.value); setTerm(''); }} />
        <button type="submit" className="hd-btn hd-btn-primary" disabled={hits.isFetching || search.trim().length < 2}>
          {hits.isFetching ? 'Searching...' : 'Search'}
        </button>
      </div>
      {hits.isError && <p role="alert">Customer search failed. Please try again.</p>}
      {hits.data?.length === 0 && <p role="status" className="text-sm">No customer found. Check the name or contact number.</p>}
      <ul className="divide-y divide-[var(--border)]">
        {hits.data?.map(hit => (
          <li key={hit.id} className="py-2 text-sm flex flex-wrap items-center gap-2">
            <button type="button" className="text-[#0f6e56] text-left hover:underline" onClick={() => onSelect(hit.id)}>
              {hit.name}
            </button>
            <span className="text-xs text-[var(--text-secondary)]">{hit.erpnextId}</span>
            {hit.status === 'Blocked' && <Badge tone="warning">Blocked</Badge>}
          </li>
        ))}
      </ul>
    </form>
  );
}

export function NewCallView(props: {
  resumeTicket: TicketEntry | null;
  onClearResume: () => void;
  onTicketSaved: (localId: string) => void;
  onOpenTicket: (id: string) => void;
}) {
  const { branchId, reqCtx, can, notify } = useAuth();
  const qc = useQueryClient();

  // ── Section 1: Call Summary ──
  const [draftLocalId, setDraftLocalId] = useState<string | null>(null);
  const [summary, setSummary] = useState('');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High' | 'Critical'>('Medium');
  const [callType, setCallType] = useState('Service');
  const [dueDate, setDueDate] = useState('');
  const [source, setSource] = useState('Phone');

  // ── Section 2: Contact Details ──
  const [customerId, setCustomerId] = useState('');
  const [contactId, setContactId] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [mobile, setMobile] = useState('');
  const [assignedAgentId, setAssignedAgentId] = useState('');
  const [agentName, setAgentName] = useState('');

  // ── Section 3: Asset & Coverage ──
  const [siteId, setSiteId] = useState('');
  const [assetIds, setAssetIds] = useState<string[]>([]);
  const [categoryId, setCategoryId] = useState('');
  const [coverageOverride, setCoverageOverride] = useState('');
  const [coverageOverrideReason, setCoverageOverrideReason] = useState('');
  const [chargeType, setChargeType] = useState('Visit charge');
  const [showQuickSite, setShowQuickSite] = useState(false);
  const [qsName, setQsName] = useState('');
  const [qsAddress, setQsAddress] = useState('');
  const [qsCity, setQsCity] = useState('');
  const [qsState, setQsState] = useState('');
  const [qsPin, setQsPin] = useState('');
  const [qsZone, setQsZone] = useState('');

  // ── Section 4: Address ──
  const [territoryName, setTerritoryName] = useState('');
  const [serviceAddressText, setServiceAddressText] = useState('');
  const [billingAddressText, setBillingAddressText] = useState('');
  const [placeOfSupply, setPlaceOfSupply] = useState('');
  const [selectedServiceAddrId, setSelectedServiceAddrId] = useState('');
  const [selectedBillingAddrId, setSelectedBillingAddrId] = useState('');
  const [serviceAddrDirty, setServiceAddrDirty] = useState(false);
  const [billingAddrDirty, setBillingAddrDirty] = useState(false);
  const [territoryDirty, setTerritoryDirty] = useState(false);
  const [placeOfSupplyDirty, setPlaceOfSupplyDirty] = useState(false);
  const [serviceAddrSourceLabel, setServiceAddrSourceLabel] = useState('');

  // ── Section 5: Customer Preference ──
  const [preferredDate1, setPreferredDate1] = useState('');
  const [preferredDate2, setPreferredDate2] = useState('');
  const [preferredTime, setPreferredTime] = useState('');
  const [preferenceNote, setPreferenceNote] = useState('');

  // ── Section 6: Diagnostics ──
  const [diagOpen, setDiagOpen] = useState(true);
  const [description, setDescription] = useState('');
  const [device, setDevice] = useState('');
  const [questions, setQuestions] = useState<DiagnosticItem[]>(
    (DIAGNOSTIC_TEMPLATES.Printer ?? []).map((q, idx) => ({ n: idx + 1, q, a: '' })),
  );
  const [customQ, setCustomQ] = useState('');

  // ── Section 7: Notifications ──
  const [whatsappCustomer, setWhatsappCustomer] = useState(false);
  const [whatsappFeedback, setWhatsappFeedback] = useState(false);

  // ── Section 8, 9, 10: Services, Parts, Financial Summary ──
  const [priceBookId, setPriceBookId] = useState('');
  const [serviceLines, setServiceLines] = useState<EditableLine[]>([]);
  const [partLines, setPartLines] = useState<EditableLine[]>([]);
  const [discountType, setDiscountType] = useState<'percent' | 'fixed'>('percent');
  const [discountValue, setDiscountValue] = useState('0');
  const [adjustmentAmount, setAdjustmentAmount] = useState('0');

  // ── Section 11: Service Tasks ──
  const [serviceTasks, setServiceTasks] = useState<EditableTask[]>([]);

  // ── Section 12: Notes & Attachments ──
  const [additionalNotes, setAdditionalNotes] = useState('');
  const [batchId, setBatchId] = useState(makeBatchId);
  const [attachments, setAttachments] = useState<TicketAttachment[]>([]);
  const [uploadBusy, setUploadBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [dragOver, setDragOver] = useState(false);

  // ── Submission & Feedback ──
  const [submitting, setSubmitting] = useState<'draft' | 'create' | null>(null);
  const [refreshingMaster, setRefreshingMaster] = useState(false);
  const [createdBanner, setCreatedBanner] = useState<{ ticketId: string; ticketNo: string; callNo?: string } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  // ── Queries ──
  const showForm = Boolean(customerId || draftLocalId);
  const catalogQuery = useQuery({
    queryKey: [branchId, 'create-call-catalog'],
    queryFn: () => apiFetch<CatalogResponse>(reqCtx, '/api/create-call/catalog'),
    enabled: Boolean(branchId && showForm),
  });

  const fsmQuery = useQuery({
    queryKey: [branchId, 'fsm-data'],
    queryFn: () => apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json'),
    enabled: Boolean(branchId && showForm),
  });

  const customerCtxQuery = useQuery({
    queryKey: [branchId, 'create-call-customer-ctx', customerId],
    queryFn: () => apiFetch<CustomerContextResponse>(reqCtx, `/api/create-call/customer-context/${customerId}`),
    enabled: Boolean(branchId && customerId),
  });

  const catalog = catalogQuery.data;
  const fsm = fsmQuery.data;
  const custCtx = customerCtxQuery.data;

  // Set default priceBookId & chargeType when catalog loads
  useEffect(() => {
    if (catalog?.priceBooks.length && !priceBookId) {
      const def = catalog.priceBooks.find(p => p.isDefault) ?? catalog.priceBooks[0]!;
      setPriceBookId(def.id);
    }
    if (catalog?.chargeTypes.length && !catalog.chargeTypes.includes(chargeType)) {
      setChargeType(catalog.chargeTypes[0]!);
    }
  }, [catalog, priceBookId, chargeType]);

  // Populate addresses, territory, and Place of Supply when customerContext loads (stale-safe, preserves manual edits)
  useEffect(() => {
    if (!custCtx || !customerId || String(custCtx.customer.id) !== String(customerId)) return;

    const firstSite = custCtx.sites[0] ?? null;
    if (!siteId && custCtx.sites.length === 1 && firstSite) {
      setSiteId(firstSite.id);
    }

    const activeSite = siteId ? custCtx.sites.find(s => s.id === siteId) ?? null : (custCtx.sites.length === 1 ? firstSite : null);
    const defaultBilling = custCtx.billingAddress ?? custCtx.primaryAddress ?? null;
    const defaultService = custCtx.serviceAddress ?? custCtx.primaryAddress ?? null;

    if (!billingAddrDirty) {
      if (defaultBilling) {
        setSelectedBillingAddrId(defaultBilling.id);
        setBillingAddressText(defaultBilling.formattedAddress);
      } else if (custCtx.customer.defaultAddressText) {
        setBillingAddressText(custCtx.customer.defaultAddressText);
      }
    }

    if (!serviceAddrDirty) {
      if (activeSite) {
        setServiceAddressText([activeSite.address, activeSite.city, activeSite.state, activeSite.zipCode].filter(Boolean).join(', '));
        setServiceAddrSourceLabel(`From site: ${activeSite.siteName}`);
      } else if (defaultService) {
        setSelectedServiceAddrId(defaultService.id);
        setServiceAddressText(defaultService.formattedAddress);
        setServiceAddrSourceLabel(
          custCtx.serviceAddressSource === 'primary_fallback'
            ? 'Fallback from customer primary address'
            : `ERPNext ${defaultService.addressType || 'Service'} address`,
        );
      } else if (custCtx.customer.defaultAddressText) {
        setServiceAddressText(custCtx.customer.defaultAddressText);
        setServiceAddrSourceLabel('Fallback from customer default address');
      } else {
        setServiceAddrSourceLabel('');
      }
    }

    if (!territoryDirty) {
      const nextZone = activeSite?.zone || custCtx.recommendedZone || '';
      if (nextZone) setTerritoryName(nextZone);
    }

    if (!placeOfSupplyDirty) {
      const nextPos = activeSite?.state || custCtx.recommendedPlaceOfSupply || '';
      if (nextPos) setPlaceOfSupply(nextPos);
    }

    // Prefill Quick Site from best available ERPNext address when Quick Site fields are blank
    const addrSeed = defaultService ?? defaultBilling;
    if (addrSeed && !qsName && !qsAddress && !qsCity) {
      setQsName(addrSeed.addressTitle || custCtx.customer.name);
      setQsAddress([addrSeed.addressLine1, addrSeed.addressLine2].filter(Boolean).join(', '));
      setQsCity(addrSeed.city || '');
      setQsState(addrSeed.state || '');
      setQsPin(addrSeed.pincode || '');
      if (custCtx.recommendedZone) setQsZone(custCtx.recommendedZone);
    }
  }, [custCtx, customerId, siteId, billingAddrDirty, serviceAddrDirty, territoryDirty, placeOfSupplyDirty, qsName, qsAddress, qsCity]);

  // Resume Draft if provided
  useEffect(() => {
    if (!props.resumeTicket) return;
    const t = props.resumeTicket;
    setDraftLocalId(t.local_id);
    apiFetch<{ ticket: Record<string, unknown> }>(reqCtx, `/api/create-call/draft/${encodeURIComponent(t.local_id)}`)
      .then(res => {
        const tk = res.ticket as Record<string, unknown>;
        let saved: Record<string, unknown> = {};
        try { saved = JSON.parse(String(tk.rawPayload ?? '{}')) ?? {}; } catch { /* legacy draft */ }
        setPriority(tk.priority === 'P1' ? 'Critical' : tk.priority === 'P2' ? 'High' : tk.priority === 'P4' ? 'Low' : 'Medium');
        setDueDate(String(tk.dueDate ?? '').slice(0, 10));
        setSource(String(tk.source ?? 'Phone'));
        setAssignedAgentId(String(tk.assignedAgentId ?? ''));
        setAgentName(String(tk.agent ?? ''));
        setCoverageOverride(String(saved.coverageOverride ?? ''));
        setCoverageOverrideReason(String(tk.coverageOverrideReason ?? ''));
        setChargeType(String(saved.chargeType ?? 'Visit charge'));
        if (saved.batchId) setBatchId(String(saved.batchId));
        setTerritoryName(String(tk.territoryName ?? ''));
        setServiceAddressText(String(tk.addressText ?? ''));
        setBillingAddressText(String(tk.billingAddressText ?? ''));
        setPlaceOfSupply(String(tk.placeOfSupply ?? ''));
        setServiceAddrDirty(Boolean(tk.addressText));
        setBillingAddrDirty(Boolean(tk.billingAddressText));
        setTerritoryDirty(Boolean(tk.territoryName));
        setPlaceOfSupplyDirty(Boolean(tk.placeOfSupply));
        setPreferredDate1(String(tk.preferredDate1 ?? '').slice(0, 10));
        setPreferredDate2(String(tk.preferredDate2 ?? '').slice(0, 10));
        setPreferredTime(String(tk.preferredTime ?? ''));
        setPreferenceNote(String(tk.preferenceNote ?? ''));
        setDevice(String(tk.device ?? ''));
        setWhatsappCustomer(Boolean(tk.whatsappCustomer));
        setWhatsappFeedback(Boolean(tk.whatsappFeedback));
        setDiscountType(tk.discountType === 'fixed' ? 'fixed' : 'percent');
        setDiscountValue(String(tk.discountValue ?? 0));
        setAdjustmentAmount(String(tk.adjustmentAmount ?? 0));
        setQuestions(((tk.diagnosticResponses ?? []) as Array<{question: string; answer: string}>)
          .map((q, i) => ({ n: i + 1, q: q.question, a: q.answer, custom: false })));
        setSummary(String(tk.summary ?? ''));
        setCallType(String(tk.callType ?? 'Service'));
        if (tk.customerId) setCustomerId(String(tk.customerId));
        if (tk.contactId) setContactId(String(tk.contactId));
        setContactName(String(tk.contactName ?? ''));
        setEmail(String(tk.email ?? ''));
        setPhone(String(tk.phone ?? ''));
        setMobile(String(tk.mobile ?? ''));
        setAssetIds(((tk.ticketAssets ?? []) as Array<{assetId: string}>).map(a => String(a.assetId)));
        setPriceBookId(String(tk.priceBookId ?? ''));
        if (tk.serviceSiteId) setSiteId(String(tk.serviceSiteId));
        if (tk.categoryId) setCategoryId(String(tk.categoryId));
        setDescription(String(tk.description ?? ''));
        setAdditionalNotes(String(tk.additionalNotes ?? ''));
        const items = (tk.lineItems as Array<Record<string, unknown>> | undefined) ?? [];
        setServiceLines(
          items
            .filter(i => i.lineKind === 'service')
            .map((i, idx) => ({
              key: `svc-res-${idx}`,
              lineKind: 'service',
              itemCode: String(i.itemCode ?? ''),
              itemName: String(i.itemName ?? ''),
              description: String(i.description ?? ''),
              unit: String(i.unit ?? 'Visit'),
              qty: Number(i.qty ?? 1),
              unitRate: Number(i.unitRate ?? 0),
              taxRate: Number(i.taxRate ?? NaN),
              discountPct: Number(i.discountPct ?? 0),
              overrideReason: String(i.overrideReason ?? ''),
              pricingStatus: i.pricingStatus as EditableLine['pricingStatus'],
            })),
        );
        setPartLines(
          items
            .filter(i => i.lineKind === 'part')
            .map((i, idx) => ({
              key: `part-res-${idx}`,
              lineKind: 'part',
              itemCode: String(i.itemCode ?? ''),
              itemName: String(i.itemName ?? ''),
              description: String(i.description ?? ''),
              unit: String(i.unit ?? 'Nos'),
              qty: Number(i.qty ?? 1),
              unitRate: Number(i.unitRate ?? 0),
              taxRate: Number(i.taxRate ?? NaN),
              discountPct: Number(i.discountPct ?? 0),
              overrideReason: String(i.overrideReason ?? ''),
              pricingStatus: i.pricingStatus as EditableLine['pricingStatus'],
            })),
        );
        const tasks = (tk.serviceTasks as Array<Record<string, unknown>> | undefined) ?? [];
        setServiceTasks(
          tasks.map((st, idx) => ({
            key: `task-res-${idx}`,
            title: String(st.title ?? ''),
            instructions: String(st.instructions ?? ''),
            assetId: st.assetId ? String(st.assetId) : '',
            serviceRef: String(st.serviceRef ?? ''),
          })),
        );
        setAttachments((tk.attachments as TicketAttachment[] | undefined) ?? []);
        notify(`Loaded draft ${t.local_id}`, 'ok');
      })
      .catch(() => {
        setSummary(t.ticket?.summary ?? '');
        setDescription(t.ticket?.description ?? '');
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.resumeTicket]);

  const filteredAssets = useMemo(() => {
    const all = custCtx?.assets ?? [];
    if (!siteId) return all;
    return all.filter(a => a.siteId === siteId);
  }, [custCtx?.assets, siteId]);

  // Use the same site, category, asset and IST rules as the submission transaction.
  const hasCoverageInputs = Boolean(customerId && (siteId || assetIds.length > 0 || categoryId));
  const coverageReady = Boolean(branchId && customerId && siteId && categoryId);
  const coverageQuery = useQuery({
    queryKey: [branchId, 'create-call-coverage', customerId, siteId, categoryId, assetIds],
    enabled: coverageReady,
    queryFn: () => apiFetch<{coverage: {chargeType: string}}>(reqCtx, '/api/native/tickets/coverage-preview', {
      method: 'POST', body: JSON.stringify({ customerId, siteId, categoryId, assetIds }),
    }),
  });
  const autoCoverage = coverageQuery.data?.coverage.chargeType
    ? coverageQuery.data.coverage.chargeType.replace(/^Free /, '')
    : hasCoverageInputs
      ? 'Pending'
      : 'Pending Selection';
  const effectiveCoverage = coverageOverride || autoCoverage;

  // Live Financial Summary Calculation (mirrors server paise arithmetic)
  const financials = useMemo(() => {
    const allLines = [...serviceLines, ...partLines];
    let subPaise = 0;
    let taxPaise = 0;
    for (const l of allLines) {
      const c = calcLine(l);
      subPaise += Math.round(c.subtotal * 100);
      taxPaise += Math.round(c.tax * 100);
    }
    const dVal = Math.max(0, Number(discountValue) || 0);
    const discPaise =
      discountType === 'percent'
        ? Math.round((subPaise * Math.min(100, dVal)) / 100)
        : Math.min(subPaise, Math.round(dVal * 100));
    const adjPaise = Math.round((Number(adjustmentAmount) || 0) * 100);
    const grandPaise = Math.max(0, subPaise + taxPaise - discPaise + adjPaise);
    return {
      subtotal: subPaise / 100,
      tax: taxPaise / 100,
      discount: discPaise / 100,
      adjustment: adjPaise / 100,
      grandTotal: grandPaise / 100,
    };
  }, [serviceLines, partLines, discountType, discountValue, adjustmentAmount]);

  // ── Handlers ──
  const handleRefreshMasterData = async () => {
    setRefreshingMaster(true);
    try {
      const freshFsm = await apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json?refresh=1');
      await catalogQuery.refetch({ throwOnError: true });
      if (customerId) {
        await qc.invalidateQueries({ queryKey: [branchId, 'create-call-customer-context', customerId] });
      }
      qc.setQueryData([branchId, 'fsm-data'], freshFsm);
      notify(`Master data refreshed (${freshFsm.companies.length} companies, ${freshFsm.services.length} services)`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Master data refresh failed', 'err');
    } finally {
      setRefreshingMaster(false);
    }
  };

  const handleSelectCompany = (id: string) => {
    setCustomerId(id);
    setContactId('');
    setContactName('');
    setEmail('');
    setPhone('');
    setMobile('');
    setSiteId('');
    setAssetIds([]);
    setCoverageOverride('');
    setCoverageOverrideReason('');
    setTerritoryName('');
    setServiceAddressText('');
    setBillingAddressText('');
    setPlaceOfSupply('');
    setSelectedServiceAddrId('');
    setSelectedBillingAddrId('');
    setServiceAddrDirty(false);
    setBillingAddrDirty(false);
    setTerritoryDirty(false);
    setPlaceOfSupplyDirty(false);
    setServiceAddrSourceLabel('');
    setQsName('');
    setQsAddress('');
    setQsCity('');
    setQsState('');
    setQsPin('');
    setQsZone('');
  };

  const handleSelectContact = (id: string) => {
    setContactId(id);
    const ct = custCtx?.contacts.find(c => c.id === id);
    if (ct) {
      setContactName(ct.name);
      setPhone(ct.phone || '');
      setMobile(ct.whatsapp || ct.phone || '');
      if (ct.email) setEmail(ct.email);
    }
  };

  const handleSelectSite = (id: string) => {
    setSiteId(id);
    setAssetIds([]);
    const st = custCtx?.sites.find(s => s.id === id);
    if (st) {
      setTerritoryDirty(false);
      setServiceAddrDirty(false);
      setPlaceOfSupplyDirty(false);
      setTerritoryName(st.zone || custCtx?.recommendedZone || '');
      setServiceAddressText([st.address, st.city, st.state, st.zipCode].filter(Boolean).join(', '));
      setServiceAddrSourceLabel(`From site: ${st.siteName}`);
      if (st.state) setPlaceOfSupply(st.state);
    }
  };

  const handleSaveQuickSite = async () => {
    if (!customerId || !qsName.trim() || !qsAddress.trim() || !qsCity.trim() || !qsPin.trim()) {
      notify('Site name, street address, city, and 6-digit PIN are required', 'err');
      return;
    }
    try {
      const res = await apiFetch<{ site: { id: string; siteCode: string; siteName: string; zone: string; address: string; city: string; state: string; zipCode: string } }>(
        reqCtx,
        '/api/sites',
        {
          method: 'POST',
          body: JSON.stringify({
            customerId,
            siteName: qsName.trim(),
            address: qsAddress.trim(),
            city: qsCity.trim(),
            state: qsState.trim(),
            zipCode: qsPin.trim(),
            zone: qsZone.trim() || 'Dehradun',
            geofenceM: 200,
          }),
        },
      );
      setShowQuickSite(false);
      setQsName('');
      setQsAddress('');
      setQsCity('');
      setQsPin('');
      await customerCtxQuery.refetch();
      setSiteId(res.site.id);
      setTerritoryName(res.site.zone);
      setServiceAddressText(`${res.site.address}, ${res.site.city}, ${res.site.state} ${res.site.zipCode}`);
      notify(`Created site ${res.site.siteCode}`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Quick site creation failed', 'err');
    }
  };

  const addServiceLine = (svc?: CatalogServiceItem) => {
    const rate = svc?.rate ?? 0;
    const status = svc?.pricingStatus ?? (svc?.pricingConfigured ? (rate > 0 ? 'configured' : 'zero_authorized') : 'missing');
    setServiceLines(prev => [
      ...prev,
      {
        key: `svc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        lineKind: 'service',
        itemCode: svc?.code ?? '',
        itemName: svc?.name ?? '',
        description: svc?.description ?? '',
        unit: svc?.unit ?? 'Visit',
        qty: 1,
        unitRate: rate,
        catalogRate: rate,
        pricingStatus: status,
        overrideReason: '',
        taxRate: svc?.taxRate ?? catalog?.defaultTaxRate ?? NaN,
        discountPct: 0,
      },
    ]);
  };

  const addPartLine = (part?: CatalogPartItem) => {
    const rate = part?.rate ?? 0;
    const status = part?.pricingStatus ?? (part?.pricingConfigured ? (rate > 0 ? 'configured' : 'zero_authorized') : 'missing');
    setPartLines(prev => [
      ...prev,
      {
        key: `part-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        lineKind: 'part',
        itemCode: part?.code ?? '',
        itemName: part?.name ?? '',
        description: part ? `${part.itemGroup}${part.brand ? ` | ${part.brand}` : ''}` : '',
        unit: part?.unit ?? 'Nos',
        qty: 1,
        unitRate: rate,
        catalogRate: rate,
        pricingStatus: status,
        overrideReason: '',
        taxRate: part?.taxRate ?? catalog?.defaultTaxRate ?? NaN,
        discountPct: 0,
      },
    ]);
  };

  const handleGenerateDiagnostics = () => {
    const gen = generateDiagnosticSet(`${summary} ${description}`, questions);
    const items = gen.questions.map((q, idx) => ({ n: idx + 1, q: q.q, a: q.a, custom: q.custom }));
    setQuestions(items);
    if (!device && gen.type) setDevice(gen.type);
    notify(`Generated ${items.length} diagnostic questions${gen.type ? ` (${gen.type})` : ''}`, 'ok');
  };

  const handleFilesSelected = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploadBusy(true);
    setUploadProgress(15);
    try {
      const fd = new FormData();
      fd.append('batch_id', batchId);
      for (const f of Array.from(files)) fd.append('files', f);
      setUploadProgress(55);
      const res = await apiFetch<{ success: boolean; attachments?: TicketAttachment[]; file?: TicketAttachment; error?: string }>(
        reqCtx,
        '/upload',
        { method: 'POST', body: fd },
      );
      const added = res.attachments ?? (res.file ? [res.file] : []);
      setAttachments(prev => [...prev, ...added]);
      setUploadProgress(100);
      notify(`Uploaded ${added.length} file(s)`, 'ok');
    } catch (err) {
      notify(err instanceof Error ? err.message : 'File upload failed', 'err');
    } finally {
      setUploadBusy(false);
      window.setTimeout(() => setUploadProgress(0), 400);
    }
  };

  const handleRemoveAttachment = async (attId: number) => {
    try {
      await apiFetch(reqCtx, '/attachment-delete', {
        method: 'POST',
        body: JSON.stringify({ id: String(attId), batch_id: batchId }),
      });
      setAttachments(prev => prev.filter(a => a.id !== attId));
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not remove attachment', 'err');
    }
  };

  const resetForm = (force = false) => {
    const dirty = Boolean(summary || description || customerId || serviceLines.length || partLines.length || serviceTasks.length);
    if (!force && dirty && !window.confirm('Clear all entered Create Call fields?')) return;
    setDraftLocalId(null);
    setSummary('');
    setPriority('Medium');
    setCallType('Service');
    setDueDate('');
    setSource('Phone');
    setCustomerId('');
    setContactId('');
    setContactName('');
    setEmail('');
    setPhone('');
    setMobile('');
    setAssignedAgentId('');
    setAgentName('');
    setSiteId('');
    setAssetIds([]);
    setCategoryId('');
    setCoverageOverride('');
    setCoverageOverrideReason('');
    setTerritoryName('');
    setServiceAddressText('');
    setBillingAddressText('');
    setPreferredDate1('');
    setPreferredDate2('');
    setPreferredTime('');
    setPreferenceNote('');
    setDescription('');
    setDevice('');
    setCustomQ('');
    setQuestions((DIAGNOSTIC_TEMPLATES.Printer ?? []).map((q, idx) => ({ n: idx + 1, q, a: '' })));
    setWhatsappCustomer(false);
    setWhatsappFeedback(false);
    setChargeType('Visit charge');
    setDiscountType('percent');
    setPriceBookId('');
    setPlaceOfSupply('');
    setSelectedServiceAddrId('');
    setSelectedBillingAddrId('');
    setServiceAddrDirty(false);
    setBillingAddrDirty(false);
    setTerritoryDirty(false);
    setPlaceOfSupplyDirty(false);
    setServiceAddrSourceLabel('');
    setShowQuickSite(false);
    setQsName('');
    setQsAddress('');
    setQsCity('');
    setQsPin('');
    setQsZone('');
    setQsState('');
    setServiceLines([]);
    setPartLines([]);
    setDiscountValue('0');
    setAdjustmentAmount('0');
    setServiceTasks([]);
    setAdditionalNotes('');
    setAttachments([]);
    setBatchId(makeBatchId());
    setCreatedBanner(null);
    props.onClearResume();
  };

  const isChargeableCall =
    effectiveCoverage === 'Chargeable';

  const unresolvedPricingLines = useMemo(
    () =>
      [...serviceLines, ...partLines].filter(l => {
        if (!l.itemName.trim()) return false;
        const overridden =
          l.pricingStatus === 'manual_override'
          || (l.pricingStatus === 'missing' && l.unitRate > 0);
        return l.pricingStatus === 'missing' && !overridden;
      }),
    [serviceLines, partLines],
  );

  const submitCall = async (mode: 'draft' | 'create') => {
    if ([...serviceLines, ...partLines].some(l => !Number.isFinite(l.taxRate))) {
      notify('Enter the applicable tax percentage on each line, including zero when exempt.', 'err');
      return;
    }
    if (submitting) return;
    if (mode === 'create') {
      if (!summary.trim()) {
        notify('Call Summary is required', 'err');
        return;
      }
      if (!customerId) {
        notify('Company / Customer is required to create a call', 'err');
        return;
      }
      if (coverageOverride && !coverageOverrideReason.trim()) {
        notify('Coverage override reason is required', 'err');
        return;
      }
      if (isChargeableCall && unresolvedPricingLines.length > 0) {
        notify('Cannot finalize a chargeable call with unresolved pricing. Configure Rate Card pricing, authorize a price override, or save as Draft.', 'err');
        return;
      }
      const missingOverrideReason = [...serviceLines, ...partLines].find(
        l => l.itemName.trim() && l.pricingStatus === 'manual_override' && !l.overrideReason?.trim(),
      );
      if (missingOverrideReason) {
        notify(`Price override reason is required for "${missingOverrideReason.itemName}"`, 'err');
        return;
      }
    }

    setSubmitting(mode);
    try {
      const allLineItems = [...serviceLines, ...partLines].filter(l => l.itemName.trim());
      const res = await apiFetch<{
        ticket: { id: string; localId: string; ticketNumber: string | null };
        serviceCall?: { callNo?: string } | null;
      }>(reqCtx, '/api/create-call', {
        method: 'POST',
        body: JSON.stringify({
          mode,
          draftLocalId: draftLocalId ?? undefined,
          summary: summary.trim(),
          priority,
          callType,
          dueDate: dueDate || null,
          source,
          customerId: customerId || null,
          contactId: contactId || null,
          contactName,
          email,
          phone,
          mobile,
          assignedAgentId: assignedAgentId || null,
          agentName,
          siteId: siteId || null,
          assetIds,
          categoryId: categoryId || null,
          coverageOverride: coverageOverride || null,
          coverageOverrideReason: coverageOverrideReason.trim(),
          chargeType,
          territoryName,
          serviceAddressText,
          billingAddressText,
          placeOfSupply,
          preferredDate1: preferredDate1 || null,
          preferredDate2: preferredDate2 || null,
          preferredTime,
          preferenceNote,
          description,
          device,
          diagnostics: questions.map(q => ({ question: q.q, answer: q.a })),
          whatsappCustomer,
          whatsappFeedback,
          priceBookId: priceBookId || null,
          lineItems: allLineItems.map(({ key: _k, ...rest }) => rest),
          discountType,
          discountValue: Number(discountValue) || 0,
          adjustmentAmount: Number(adjustmentAmount) || 0,
          serviceTasks: serviceTasks
            .filter(t => t.title.trim())
            .map(t => ({
              title: t.title.trim(),
              instructions: t.instructions.trim(),
              assetId: t.assetId || null,
              serviceRef: t.serviceRef,
            })),
          additionalNotes,
          batchId,
        }),
      });

      setDraftLocalId(res.ticket.localId);
      qc.invalidateQueries({ queryKey: [branchId, 'tickets'] });
      qc.invalidateQueries({ queryKey: [branchId, 'tickets-list'] });
      qc.invalidateQueries({ queryKey: [branchId, 'native-tickets'] });
      qc.invalidateQueries({ queryKey: [branchId, 'today'] });
      qc.invalidateQueries({ queryKey: [branchId, 'native-dashboard'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-calls'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-eligible-calls'] });
      props.onTicketSaved(res.ticket.localId);

      if (mode === 'draft') {
        notify(`Draft saved (${res.ticket.localId})`, 'ok');
      } else {
        const ticketNo = res.ticket.ticketNumber ?? res.ticket.localId;
        const callNo = res.serviceCall?.callNo;
        setCreatedBanner({ ticketId: res.ticket.id, ticketNo, callNo });
        notify(`Created call ${ticketNo}${callNo ? ` & ${callNo}` : ''}`, 'ok');
      }
    } catch (err) {
      const msg = err instanceof ApiError && err.status < 500 && !err.message.includes('No route registered')
        ? err.message
        : 'Unable to save call right now. Please try again.';
      notify(msg, 'err');
    } finally {
      setSubmitting(null);
    }
  };

  if (createdBanner && siteId && categoryId) {
    return (
      <div className="space-y-3">
        <p role="status" className="text-sm font-medium text-[#0f6e56]">
          Call Created: {createdBanner.ticketNo}
        </p>
        <AssignEngineerView ticketId={createdBanner.ticketId} onClose={() => props.onOpenTicket(createdBanner.ticketId)} />
      </div>
    );
  }
  if (!showForm) return <FindCustomer key={String(branchId)} onSelect={handleSelectCompany} />;

  const servicesCount = catalog?.services.length ?? 0;

  return (
    <div className="space-y-4 pb-32">
      {/* Top Bar */}
      <div className="hd-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-[var(--text-primary)]">Create Call</h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Register a customer support call, configure services &amp; parts, and schedule field dispatch
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={servicesCount > 0 ? 'success' : 'warning'}>
            {catalogQuery.isLoading
              ? 'Loading catalog...'
              : `${servicesCount} Services | ${catalog?.parts.length ?? 0} Parts`}
          </Badge>
          <button
            type="button"
            className="hd-btn text-xs inline-flex items-center gap-1.5"
            disabled={refreshingMaster}
            onClick={() => void handleRefreshMasterData()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshingMaster ? 'animate-spin' : ''}`} />
            {refreshingMaster ? 'Refreshing...' : 'Refresh Master Data'}
          </button>
        </div>
      </div>

      {createdBanner && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-2">
          <div>
            <strong>Call Created:</strong> <span className="mono font-semibold">{createdBanner.ticketNo}</span>
            {createdBanner.callNo && (
              <>
                {' '}| Linked Service Call: <span className="mono font-semibold">{createdBanner.callNo}</span>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              data-testid="created-open-ticket-btn"
              className="hd-btn hd-btn-primary text-xs"
              onClick={() => props.onOpenTicket(createdBanner.ticketId)}
            >
              Open Ticket
            </button>
            <button type="button" className="hd-btn text-xs" onClick={() => resetForm(true)}>
              Create Another Call
            </button>
          </div>
        </div>
      )}



      {catalogQuery.isError && (
        <div className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-700 flex items-center justify-between gap-2">
          <span>Services and parts catalog is temporarily unavailable. Please click Retry or Refresh Master Data.</span>
          <button type="button" className="hd-btn text-xs" onClick={() => catalogQuery.refetch()}>
            Retry
          </button>
        </div>
      )}

      {/* 1. Call Summary */}
      <section className="hd-card p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border)] pb-2">
          Call Summary
        </h3>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div className="md:col-span-2">
            <FormLabel required htmlFor="cc-summary">Summary</FormLabel>
            <input
              id="cc-summary"
              required
              aria-required="true"
              className="hd-input text-xs"
              placeholder="Concise summary of the customer call or work request..."
              value={summary}
              onChange={e => setSummary(e.target.value)}
            />
          </div>
          <Field label="Priority" required>
            <select
              aria-label="Priority"
              className="hd-select text-xs"
              value={priority}
              onChange={e => setPriority(e.target.value as typeof priority)}
            >
              <option value="Low">Low (P4)</option>
              <option value="Medium">Medium (P3)</option>
              <option value="High">High (P2)</option>
              <option value="Critical">Critical (P1)</option>
            </select>
          </Field>
          <Field label="Type" required>
            <select
              aria-label="Type"
              className="hd-select text-xs"
              value={callType}
              onChange={e => setCallType(e.target.value)}
            >
              {['Service', 'Complaint', 'AMC', 'Warranty', 'Installation', 'Inspection'].map(t => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </Field>
          <Field label="Due Date">
            <input
              type="date"
              aria-label="Due Date"
              className="hd-input text-xs"
              value={dueDate}
              onChange={e => setDueDate(e.target.value)}
            />
          </Field>
          <Field label="Source" required>
            <select
              aria-label="Source"
              className="hd-select text-xs"
              value={source}
              onChange={e => setSource(e.target.value)}
            >
              {(catalog?.ticketSources ?? ['Phone', 'Email', 'WhatsApp', 'Portal', 'Walk-in', 'Field']).map(s => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </Field>

        </div>
      </section>

      {/* 2. Contact Details */}
      <section className="hd-card p-4 space-y-3">
        <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border)] pb-2">
          Contact Details
        </h3>
        <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
          <div>
            <FormLabel required htmlFor="cc-company">Company</FormLabel>
            <SearchableCombobox
              id="cc-company"
              ariaLabel="Company"
              required
              value={customerId}
              placeholder="Search and select company..."
              emptyText="No matching companies found."
              options={(fsm?.companies ?? []).map(c => ({
                value: c.id,
                label: c.name,
                sublabel: c.address_text || undefined,
                keywords: c.id,
              }))}
              onChange={handleSelectCompany}
            />
          </div>

          <div>
            <FormLabel htmlFor="cc-contact">Contact</FormLabel>
            <SearchableCombobox
              id="cc-contact"
              ariaLabel="Contact"
              disabled={!customerId}
              value={contactId}
              placeholder={customerId ? 'Search and select contact...' : 'Select a company first'}
              emptyText="No contacts found for this company."
              options={(custCtx?.contacts ?? []).map(ct => ({
                value: ct.id,
                label: ct.name,
                sublabel: [ct.phone, ct.email].filter(Boolean).join(' | '),
                badge: ct.isPrimary ? 'Primary' : undefined,
              }))}
              onChange={handleSelectContact}
            />
          </div>

          <div className="space-y-1">
            <FormLabel>Assigned Support Agent</FormLabel>
            <SearchableCombobox
              value={assignedAgentId}
              placeholder="Unassigned (select Support Agent)..."
              options={(catalogQuery.data?.supportAgents ?? []).map(a => ({
                value: a.id,
                label: `${a.fullName} (${a.roleCode})`,
                meta: [a.login, a.employeeCode ? `Emp: ${a.employeeCode}` : ''].filter(Boolean).join(' | '),
                searchText: `${a.fullName} ${a.roleCode} ${a.login} ${a.employeeCode}`,
              }))}
              onChange={id => {
                setAssignedAgentId(id);
                const ag = (catalogQuery.data?.supportAgents ?? []).find(a => a.id === id);
                setAgentName(ag?.fullName ?? '');
              }}
            />
          </div>



          <Field label="Caller Name">
            <input className="hd-input text-xs" value={contactName} onChange={e => setContactName(e.target.value)} placeholder="Contact person" />
          </Field>
          <Field label="Email">
            <input type="email" className="hd-input text-xs" value={email} onChange={e => setEmail(e.target.value)} placeholder="email@company.com" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Phone">
              <input className="hd-input text-xs" value={phone} onChange={e => setPhone(e.target.value)} placeholder="Phone" />
            </Field>
            <Field label="Mobile">
              <input className="hd-input text-xs" value={mobile} onChange={e => setMobile(e.target.value)} placeholder="Mobile" />
            </Field>
          </div>
        </div>
      </section>

      {/* 3. Asset and Coverage + 4. Address */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="hd-card p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border)] pb-2">
            Asset and Coverage
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Service Category">
              <select aria-label="Service Category" className="hd-select text-xs" value={categoryId} onChange={e => setCategoryId(e.target.value)}>
                <option value="">Select category...</option>
                {(catalog?.categories ?? []).map(cat => (
                  <option key={cat.id} value={cat.id}>{cat.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Charge Type">
              <select aria-label="Charge Type" className="hd-select text-xs" value={chargeType} onChange={e => setChargeType(e.target.value)}>
                {(catalog?.chargeTypes ?? ['Visit charge', 'Quoted']).map(ct => (
                  <option key={ct} value={ct}>{ct}</option>
                ))}
              </select>
            </Field>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] font-medium text-[var(--text-secondary)]">
              Assets ({filteredAssets.length} available{siteId ? ' at selected site' : ''})
            </div>
            <SearchableCombobox id="cc-asset" ariaLabel="Asset" value="" clearOnSelect disabled={!customerId}
              placeholder="Find an asset by code, name or serial number" emptyText="No more matching assets"
              options={filteredAssets.filter(a => !assetIds.includes(a.id)).map(a => ({
                value: a.id, label: a.assetCode + ' - ' + a.label, keywords: a.serialNumber ?? '', sublabel: a.category,
              }))}
              onChange={id => { if (id) setAssetIds(prev => [...new Set([...prev, id])]); }} />
            <div className="max-h-32 overflow-y-auto rounded border border-[var(--border)] p-2 space-y-1 text-xs">
              {!customerId && <div className="text-[var(--text-secondary)]">Select a company to load assets.</div>}
              {customerId && filteredAssets.length === 0 && (
                <div className="text-[var(--text-secondary)]">No assets mapped for this selection.</div>
              )}
              {filteredAssets.filter(a => assetIds.includes(a.id)).map(a => {
                const checked = assetIds.includes(a.id);
                return (
                  <label key={a.id} className="flex items-center justify-between gap-2 py-0.5">
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e => {
                          if (e.target.checked) setAssetIds(prev => [...prev, a.id]);
                          else setAssetIds(prev => prev.filter(x => x !== a.id));
                        }}
                      />
                      <span className="mono font-medium">{a.assetCode}</span>
                      <span>{a.label} ({a.category})</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-secondary)]">
                      {a.warrantyEnd ? `War: ${a.warrantyEnd.slice(0, 10)}` : 'No War'}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>

          <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span>Auto-Determined Coverage:</span>
              <Badge tone={effectiveCoverage === 'Chargeable' ? 'warning' : effectiveCoverage.startsWith('Pending') ? 'neutral' : 'success'}>
                {effectiveCoverage}{coverageOverride ? ' (Overridden)' : coverageQuery.data?.coverage ? ' (Auto)' : ''}
              </Badge>
            </div>
            {!coverageReady && <p>Select company, site and category to check coverage.</p>}
            {coverageQuery.isFetching && <p>Checking coverage...</p>}
            {coverageQuery.isError && <button className="hd-btn" onClick={() => void coverageQuery.refetch()}>Retry coverage check</button>}
            <div className="grid gap-2 sm:grid-cols-2">
              <select
                aria-label="Coverage Override"
                className="hd-select text-xs"
                value={coverageOverride}
                onChange={e => setCoverageOverride(e.target.value)}
              >
                <option value="">Use Auto Coverage ({autoCoverage})</option>
                <option value="Warranty">Override: Warranty</option>
                <option value="AMC">Override: AMC</option>
                <option value="Chargeable">Override: Chargeable</option>
              </select>
              {coverageOverride && (
                <input
                  type="text"
                  required
                  aria-required="true"
                  className="hd-input text-xs"
                  placeholder="Mandatory override reason *"
                  value={coverageOverrideReason}
                  onChange={e => setCoverageOverrideReason(e.target.value)}
                />
              )}
            </div>
          </div>
        </section>

        <section className="hd-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Address</h3>
            {customerId && can('masters:write') && (
              <button type="button" className="text-[11px] font-medium text-[#0f6e56] hover:underline" onClick={() => setShowQuickSite(v => !v)}>
                {showQuickSite ? 'Hide Quick Site' : '+ Quick Site'}
              </button>
            )}
          </div>

          {showQuickSite && customerId && (
            <div className="rounded border border-[#0f6e56]/40 bg-[var(--bg-secondary)] p-2.5 space-y-2 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input className="hd-input text-xs" placeholder="Site Name *" value={qsName} onChange={e => setQsName(e.target.value)} />
                <input className="hd-input text-xs" placeholder="Street Address *" value={qsAddress} onChange={e => setQsAddress(e.target.value)} />
                <input className="hd-input text-xs" placeholder="City *" value={qsCity} onChange={e => setQsCity(e.target.value)} />
                <input className="hd-input text-xs" placeholder="6-digit PIN *" value={qsPin} onChange={e => setQsPin(e.target.value)} />
                <input className="hd-input text-xs" placeholder="State" value={qsState} onChange={e => setQsState(e.target.value)} />
                <input className="hd-input text-xs" placeholder="Zone" value={qsZone} onChange={e => setQsZone(e.target.value)} />
              </div>
              <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => void handleSaveQuickSite()}>
                Save Quick Site
              </button>
            </div>
          )}

          {customerId && customerCtxQuery.isSuccess && (custCtx?.addresses?.length ?? 0) === 0 && (custCtx?.sites?.length ?? 0) === 0 && !custCtx?.customer?.defaultAddressText && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              No address configured in ERPNext for this customer. Enter Service/Billing addresses manually below or click <strong>+ Quick Site</strong> to register a service location.
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Site">
              <SearchableCombobox
                id="cc-site"
                ariaLabel="Site"
                disabled={!customerId}
                value={siteId}
                placeholder={customerId ? 'Search and select site...' : 'Select a company first'}
                emptyText="No sites found for this company."
                options={(custCtx?.sites ?? []).map(s => ({
                  value: s.id,
                  label: `${s.siteCode} - ${s.siteName}`,
                  sublabel: [s.city, s.state].filter(Boolean).join(', '),
                }))}
                onChange={handleSelectSite}
              />
            </Field>
            <Field label="Territory / Service Zone">
              <input
                className="hd-input text-xs"
                value={territoryName}
                onChange={e => {
                  setTerritoryName(e.target.value);
                  setTerritoryDirty(true);
                }}
                placeholder="Auto from site or address zone"
              />
            </Field>
          </div>
          {(custCtx?.addresses?.length ?? 0) > 0 && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Select ERPNext Service Address">
                <SearchableCombobox
                  id="cc-service-addr-select"
                  ariaLabel="Select ERPNext Service Address"
                  value={selectedServiceAddrId}
                  placeholder="Choose customer service address..."
                  emptyText="No matching address."
                  options={(custCtx?.addresses ?? []).map(a => ({
                    value: a.id,
                    label: `${a.addressTitle || a.erpnextAddressId} (${a.addressType || 'Address'})`,
                    sublabel: [a.city, a.state, a.pincode].filter(Boolean).join(', '),
                  }))}
                  onChange={addrId => {
                    setSelectedServiceAddrId(addrId);
                    const found = custCtx?.addresses?.find(a => a.id === addrId);
                    if (found) {
                      setServiceAddressText(found.formattedAddress);
                      setServiceAddrDirty(true);
                      setServiceAddrSourceLabel(`ERPNext ${found.addressType || 'Service'} address`);
                      if (found.state && !placeOfSupplyDirty) setPlaceOfSupply(found.state);
                    }
                  }}
                />
              </Field>
              <Field label="Select ERPNext Billing Address">
                <SearchableCombobox
                  id="cc-billing-addr-select"
                  ariaLabel="Select ERPNext Billing Address"
                  value={selectedBillingAddrId}
                  placeholder="Choose customer billing address..."
                  emptyText="No matching address."
                  options={(custCtx?.addresses ?? []).map(a => ({
                    value: a.id,
                    label: `${a.addressTitle || a.erpnextAddressId} (${a.addressType || 'Address'})`,
                    sublabel: [a.city, a.state, a.pincode].filter(Boolean).join(', '),
                  }))}
                  onChange={addrId => {
                    setSelectedBillingAddrId(addrId);
                    const found = custCtx?.addresses?.find(a => a.id === addrId);
                    if (found) {
                      setBillingAddressText(found.formattedAddress);
                      setBillingAddrDirty(true);
                    }
                  }}
                />
              </Field>
            </div>
          )}
          <div className="space-y-1">
            <Field label="Service Address">
              <textarea
                rows={2}
                className="hd-input text-xs"
                value={serviceAddressText}
                onChange={e => {
                  setServiceAddressText(e.target.value);
                  setServiceAddrDirty(true);
                }}
              />
            </Field>
            {serviceAddrSourceLabel && (
              <p className="text-[11px] text-[var(--text-secondary)]">{serviceAddrSourceLabel}</p>
            )}
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <FormLabel htmlFor="cc-billing-addr">Billing Address</FormLabel>
              <button
                type="button"
                className="text-[11px] font-medium text-[#0f6e56] hover:underline"
                onClick={() => {
                  setBillingAddressText(serviceAddressText);
                  setBillingAddrDirty(true);
                }}
              >
                Same as Service Address
              </button>
            </div>
            <textarea
              id="cc-billing-addr"
              rows={2}
              className="hd-input text-xs"
              value={billingAddressText}
              onChange={e => {
                setBillingAddressText(e.target.value);
                setBillingAddrDirty(true);
              }}
            />
          </div>
          <Field label="Place of Supply">
            <select
              aria-label="Place of Supply"
              className="hd-select text-xs"
              value={placeOfSupply}
              onChange={e => {
                setPlaceOfSupply(e.target.value);
                setPlaceOfSupplyDirty(true);
              }}
            >
              <option value="">-- Select Place of Supply --</option>
              {(catalog?.indianStates ?? []).map(st => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </Field>
        </section>
      </div>

      {/* 5. Customer Preference & 7. Notifications */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="hd-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Customer Preference</h3>
            <span className="text-[11px] text-[var(--text-secondary)]">Advisory for Planner &amp; Dispatch</span>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Preferred Date 1">
              <input type="date" className="hd-input text-xs" value={preferredDate1} onChange={e => setPreferredDate1(e.target.value)} />
            </Field>
            <Field label="Preferred Date 2">
              <input type="date" className="hd-input text-xs" value={preferredDate2} onChange={e => setPreferredDate2(e.target.value)} />
            </Field>
            <Field label="Preferred Time">
              <input type="time" className="hd-input text-xs" value={preferredTime} onChange={e => setPreferredTime(e.target.value)} />
            </Field>
          </div>
          <Field label="Preference Note">
            <input className="hd-input text-xs" placeholder="Gate pass / site coordinator timing notes..." value={preferenceNote} onChange={e => setPreferenceNote(e.target.value)} />
          </Field>
        </section>

        <section className="hd-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Notifications</h3>
            <Badge tone="neutral">WhatsApp: {catalog?.flags.whatsappMode ?? 'simulated'}</Badge>
          </div>
          <div className="space-y-2 text-xs">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={whatsappCustomer} onChange={e => setWhatsappCustomer(e.target.checked)} />
              <span>WhatsApp Customer (ticket logged &amp; visit updates — simulated when external provider disabled)</span>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={whatsappFeedback} onChange={e => setWhatsappFeedback(e.target.checked)} />
              <span>WhatsApp Feedback (share post-resolution feedback link)</span>
            </label>
          </div>
        </section>
      </div>

      {/* 6. Diagnostics (Collapsible) */}
      <section className="hd-card p-4 space-y-3">
        <button
          type="button"
          className="w-full flex items-center justify-between border-b border-[var(--border)] pb-2 text-left"
          onClick={() => setDiagOpen(v => !v)}
        >
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
            Diagnostics (English, Hindi &amp; Hinglish)
          </span>
          {diagOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {diagOpen && (
          <div className="space-y-3">
            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-2">
                <FormLabel htmlFor="cc-problem">Describe Problem (English / Hindi / Hinglish)</FormLabel>
                <textarea
                  id="cc-problem"
                  rows={2}
                  className="hd-input text-xs"
                  placeholder="e.g. NVR offline hai aur camera no signal dikha raha hai..."
                  value={description}
                  onChange={e => setDescription(e.target.value)}
                />
              </div>
              <div className="space-y-2">
                <Field label="Detected Device / System">
                  <input className="hd-input text-xs" value={device} onChange={e => setDevice(e.target.value)} placeholder="Auto-detected or manual" />
                </Field>
                <button type="button" className="hd-btn w-full text-xs" onClick={handleGenerateDiagnostics}>
                  Generate Questions
                </button>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              {questions.map((q, idx) => (
                <div key={q.n} className="rounded border border-[var(--border)] p-2 text-xs space-y-1">
                  <div className="font-medium">{q.q}</div>
                  <input
                    className="hd-input text-xs"
                    placeholder="Diagnostic answer..."
                    value={q.a}
                    onChange={e =>
                      setQuestions(prev => prev.map((item, i) => (i === idx ? { ...item, a: e.target.value } : item)))
                    }
                  />
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-2">
              <input
                className="hd-input text-xs flex-1 min-w-[200px]"
                placeholder="Add custom diagnostic question..."
                value={customQ}
                onChange={e => setCustomQ(e.target.value)}
              />
              <button
                type="button"
                className="hd-btn text-xs"
                onClick={() => {
                  if (!customQ.trim()) return;
                  setQuestions(prev => [...prev, { n: prev.length + 1, q: customQ.trim(), a: '', custom: true }]);
                  setCustomQ('');
                }}
              >
                Add Custom Question
              </button>
              <button
                type="button"
                className="hd-btn text-xs"
                onClick={() => {
                  const answered = questions.filter(q => q.a.trim()).map(q => `${q.q}: ${q.a}`).join(' | ');
                  if (!summary.trim() && (device || description)) {
                    setSummary(`${device ? `${device}: ` : ''}${description.slice(0, 90) || 'Service Call'}`);
                  }
                  if (answered) setAdditionalNotes(prev => (prev ? `${prev}\n${answered}` : answered));
                }}
              >
                Generate Issue Summary
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 8. Services Table */}
      <section className="hd-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Services</h3>
          <div className="flex flex-wrap items-center gap-2">
            <SearchableCombobox id="cc-price-book" ariaLabel="Select Price Book" value={priceBookId}
              placeholder="Search price books" emptyText="No active price books found"
              options={(catalog?.priceBooks ?? []).map(pb => ({ value: pb.id, label: pb.name + ' (' + pb.currency + ')', keywords: pb.code }))}
              onChange={setPriceBookId} />
            <button type="button" className="hd-btn text-xs inline-flex items-center gap-1" onClick={() => addServiceLine()}>
              <Plus className="h-3.5 w-3.5" /> Add New Service Line
            </button>
          </div>
        </div>

        <div>
          <SearchableCombobox
            id="cc-add-service"
            ariaLabel="Quick Add Service"
            clearOnSelect
            value=""
            placeholder={
              servicesCount > 0
                ? 'Search and select a service to add...'
                : 'No configured services available'
            }
            emptyText="No matching services found."
            options={(catalog?.services ?? []).map(s => ({
              value: s.id,
              label: s.name,
              sublabel: `${s.code} | ${s.unit}`,
              badge: s.pricingConfigured === false ? 'Price not configured' : `${formatInr(s.rate)} / ${s.unit}`,
              keywords: `${s.code} ${s.description}`,
            }))}
            onChange={id => {
              const svc = catalog?.services.find(s => s.id === id);
              if (svc) addServiceLine(svc);
            }}
          />
        </div>

        {servicesCount === 0 && !catalogQuery.isLoading && (
          <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900 flex flex-wrap items-center justify-between gap-2">
            <span>No active services found in Rate Card or ERPNext SERVICE items. Add items in Rate Card or sync ERPNext items.</span>
            <button type="button" className="hd-btn text-xs" onClick={() => void handleRefreshMasterData()}>
              Refresh Master Data
            </button>
          </div>
        )}

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-1.5 pr-2">Service</th>
                <th className="py-1.5 pr-2">Description</th>
                <th className="py-1.5 pr-2 w-20">Qty</th>
                <th className="py-1.5 pr-2 w-28">Unit Rate (₹)</th>
                <th className="py-1.5 pr-2 w-20">Tax %</th>
                <th className="py-1.5 pr-2 w-20">Disc %</th>
                <th className="py-1.5 pr-2 text-right">Line Amount</th>
                <th className="py-1.5 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {serviceLines.map((line, idx) => {
                const c = calcLine(line);
                return (
                  <tr key={line.key} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-1.5 pr-2">
                      <input
                        className="hd-input text-xs"
                        value={line.itemName}
                        placeholder="Service name"
                        onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, itemName: e.target.value } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        className="hd-input text-xs"
                        value={line.description}
                        placeholder="Description"
                        onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        className="hd-input text-xs mono"
                        value={line.qty}
                        onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) || 0 } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        readOnly={!catalog?.canOverridePricing && (line.pricingStatus === 'configured' || line.pricingStatus === 'zero_authorized')}
                        className="hd-input text-xs mono"
                        value={line.unitRate}
                        onChange={e => {
                          const val = Number(e.target.value) || 0;
                          setServiceLines(prev =>
                            prev.map((x, i) => {
                              if (i !== idx) return x;
                              const baseRate = x.catalogRate ?? 0;
                              const isOverride = Math.abs(val - baseRate) > 0.005;
                              return {
                                ...x,
                                unitRate: val,
                                pricingStatus: isOverride ? 'manual_override' : (baseRate > 0 ? 'configured' : 'missing'),
                              };
                            }),
                          );
                        }}
                      />
                      <div className="mt-0.5 text-[10px]">
                        {line.pricingStatus === 'configured' && <span className="text-emerald-700">Configured</span>}
                        {line.pricingStatus === 'zero_authorized' && <span className="text-sky-700">Zero Authorized</span>}
                        {line.pricingStatus === 'manual_override' && <span className="text-amber-700">Override</span>}
                        {(!line.pricingStatus || line.pricingStatus === 'missing') && (
                          <span className="text-red-600 font-medium">Price Missing</span>
                        )}
                      </div>
                      {line.pricingStatus === 'manual_override' && (
                        <input
                          type="text"
                          required
                          aria-label={`Override reason for ${line.itemName}`}
                          className="hd-input mt-1 text-[10px]"
                          placeholder="Override reason *"
                          value={line.overrideReason ?? ''}
                          onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, overrideReason: e.target.value } : x)))}
                        />
                      )}
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        className="hd-input text-xs mono"
                        placeholder="Tax %" value={Number.isFinite(line.taxRate) ? line.taxRate : ''}
                        onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, taxRate: e.target.valueAsNumber } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="hd-input text-xs mono"
                        value={line.discountPct}
                        onChange={e => setServiceLines(prev => prev.map((x, i) => (i === idx ? { ...x, discountPct: Number(e.target.value) || 0 } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2 text-right mono font-medium">{formatInr(c.total)}</td>
                    <td className="py-1.5 text-right">
                      <button type="button" aria-label="Remove service line" className="text-red-600 p-1" onClick={() => setServiceLines(prev => prev.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {serviceLines.length === 0 && (
                <tr><td colSpan={8} className="py-3 text-center text-[var(--text-secondary)]">No service lines added yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* 9. Parts Table */}
      <section className="hd-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-2">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Parts</h3>
            <p className="text-[11px] text-[var(--text-secondary)]">Spare parts &amp; hardware catalog (no stock deduction or invoice created here)</p>
          </div>
          <button type="button" className="hd-btn text-xs inline-flex items-center gap-1" onClick={() => addPartLine()}>
            <Plus className="h-3.5 w-3.5" /> Add New Part Line
          </button>
        </div>

        <div>
          <SearchableCombobox
            id="cc-add-part"
            ariaLabel="Quick Add Part"
            clearOnSelect
            value=""
            placeholder="Search spare parts by name, code, or group..."
            emptyText="No matching parts found."
            maxVisible={120}
            options={(catalog?.parts ?? []).map(p => ({
              value: p.id,
              label: p.name,
              sublabel: `${p.code} | ${p.itemGroup}${p.brand ? ` | ${p.brand}` : ''}`,
              badge: p.pricingConfigured === false ? 'Price not configured' : formatInr(p.rate),
              keywords: `${p.code} ${p.itemGroup} ${p.brand}`,
            }))}
            onChange={id => {
              const part = catalog?.parts.find(p => p.id === id);
              if (part) addPartLine(part);
            }}
          />
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                <th className="py-1.5 pr-2">Part / Item</th>
                <th className="py-1.5 pr-2">Description</th>
                <th className="py-1.5 pr-2 w-20">Qty</th>
                <th className="py-1.5 pr-2 w-20">Unit</th>
                <th className="py-1.5 pr-2 w-28">Unit Rate (₹)</th>
                <th className="py-1.5 pr-2 w-20">Tax %</th>
                <th className="py-1.5 pr-2 w-20">Disc %</th>
                <th className="py-1.5 pr-2 text-right">Line Amount</th>
                <th className="py-1.5 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {partLines.map((line, idx) => {
                const c = calcLine(line);
                return (
                  <tr key={line.key} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-1.5 pr-2">
                      <input
                        className="hd-input text-xs"
                        value={line.itemName}
                        placeholder="Part name"
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, itemName: e.target.value } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        className="hd-input text-xs"
                        value={line.description}
                        placeholder="Description"
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, description: e.target.value } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0.01}
                        step="0.01"
                        className="hd-input text-xs mono"
                        value={line.qty}
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, qty: Number(e.target.value) || 0 } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        className="hd-input text-xs"
                        value={line.unit}
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, unit: e.target.value } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        readOnly={!catalog?.canOverridePricing && (line.pricingStatus === 'configured' || line.pricingStatus === 'zero_authorized')}
                        className="hd-input text-xs mono"
                        value={line.unitRate}
                        onChange={e => {
                          const val = Number(e.target.value) || 0;
                          setPartLines(prev =>
                            prev.map((x, i) => {
                              if (i !== idx) return x;
                              const baseRate = x.catalogRate ?? 0;
                              const isOverride = Math.abs(val - baseRate) > 0.005;
                              return {
                                ...x,
                                unitRate: val,
                                pricingStatus: isOverride ? 'manual_override' : (baseRate > 0 ? 'configured' : 'missing'),
                              };
                            }),
                          );
                        }}
                      />
                      <div className="mt-0.5 text-[10px]">
                        {line.pricingStatus === 'configured' && <span className="text-emerald-700">Configured</span>}
                        {line.pricingStatus === 'zero_authorized' && <span className="text-sky-700">Zero Authorized</span>}
                        {line.pricingStatus === 'manual_override' && <span className="text-amber-700">Override</span>}
                        {(!line.pricingStatus || line.pricingStatus === 'missing') && (
                          <span className="text-red-600 font-medium">Price Missing</span>
                        )}
                      </div>
                      {line.pricingStatus === 'manual_override' && (
                        <input
                          type="text"
                          required
                          aria-label={`Override reason for ${line.itemName}`}
                          className="hd-input mt-1 text-[10px]"
                          placeholder="Override reason *"
                          value={line.overrideReason ?? ''}
                          onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, overrideReason: e.target.value } : x)))}
                        />
                      )}
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={50}
                        className="hd-input text-xs mono"
                        placeholder="Tax %" value={Number.isFinite(line.taxRate) ? line.taxRate : ''}
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, taxRate: e.target.valueAsNumber } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        className="hd-input text-xs mono"
                        value={line.discountPct}
                        onChange={e => setPartLines(prev => prev.map((x, i) => (i === idx ? { ...x, discountPct: Number(e.target.value) || 0 } : x)))}
                      />
                    </td>
                    <td className="py-1.5 pr-2 text-right mono font-medium">{formatInr(c.total)}</td>
                    <td className="py-1.5 text-right">
                      <button type="button" aria-label="Remove part line" className="text-red-600 p-1" onClick={() => setPartLines(prev => prev.filter((_, i) => i !== idx))}>
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
              {partLines.length === 0 && (
                <tr><td colSpan={9} className="py-3 text-center text-[var(--text-secondary)]">No parts added yet.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {effectiveCoverage !== 'AMC' && effectiveCoverage !== 'Warranty' && unresolvedPricingLines.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
          <strong>Pricing Attention Required:</strong> {unresolvedPricingLines.length} line item(s) have missing pricing (
          {unresolvedPricingLines.map(l => l.itemName).join(', ')}). Configure Rate Card pricing, enter an authorized price override with reason, or save as Draft.
        </div>
      )}

      {/* 10. Financial Summary (Right-aligned on desktop) */}
      <div className="flex justify-end">
        <section className="hd-card p-4 w-full lg:w-96 space-y-2 text-xs">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <h3 className="font-semibold uppercase tracking-wide text-[var(--text-secondary)]">Financial Summary</h3>
            <span className="text-[11px] text-[var(--text-secondary)]">Estimated (Server-Verified)</span>
          </div>
          <div className="flex justify-between">
            <span>Sub Total</span>
            <span className="mono font-medium">{formatInr(financials.subtotal)}</span>
          </div>
          <div className="flex justify-between">
            <span>Tax Amount</span>
            <span className="mono font-medium">{formatInr(financials.tax)}</span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>Discount</span>
            <div className="flex items-center gap-1">
              <select aria-label="Discount Type" className="hd-select text-[11px] w-16" value={discountType} onChange={e => setDiscountType(e.target.value as 'percent' | 'fixed')}>
                <option value="percent">%</option>
                <option value="fixed">₹</option>
              </select>
              <input
                type="number"
                aria-label="Discount Value"
                min={0}
                step="0.01"
                className="hd-input text-xs mono w-20 text-right"
                value={discountValue}
                onChange={e => setDiscountValue(e.target.value)}
              />
              <span className="mono w-20 text-right">-{formatInr(financials.discount)}</span>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span>Adjustment (₹)</span>
            <input
              type="number"
              aria-label="Adjustment Amount"
              step="0.01"
              className="hd-input text-xs mono w-24 text-right"
              value={adjustmentAmount}
              onChange={e => setAdjustmentAmount(e.target.value)}
            />
          </div>
          <div className="flex justify-between border-t border-[var(--border)] pt-2 text-sm font-bold text-[#0f6e56]">
            <span>Grand Total</span>
            <span className="mono">{formatInr(financials.grandTotal)}</span>
          </div>
        </section>
      </div>

      {/* 11. Service Tasks + 12. Notes & Attachments */}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="hd-card p-4 space-y-3">
          <div className="flex items-center justify-between border-b border-[var(--border)] pb-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">Service Tasks</h3>
            <button
              type="button"
              className="hd-btn text-xs inline-flex items-center gap-1"
              onClick={() =>
                setServiceTasks(prev => [...prev, { key: `tsk-${Date.now()}`, title: '', instructions: '', assetId: assetIds[0] ?? '', serviceRef: '' }])
              }
            >
              <Plus className="h-3.5 w-3.5" /> Add New Line
            </button>
          </div>
          <div className="space-y-2 text-xs">
            {serviceTasks.map((t, idx) => (
              <div key={t.key} className="rounded border border-[var(--border)] p-2 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="mono text-[11px] font-semibold">Task #{idx + 1}</span>
                  <button type="button" className="text-red-600 text-[11px]" onClick={() => setServiceTasks(prev => prev.filter((_, i) => i !== idx))}>
                    Remove
                  </button>
                </div>
                <input
                  className="hd-input text-xs"
                  placeholder="Task description *"
                  value={t.title}
                  onChange={e => setServiceTasks(prev => prev.map((x, i) => (i === idx ? { ...x, title: e.target.value } : x)))}
                />
                <input
                  className="hd-input text-xs"
                  placeholder="Engineer instructions / checklist notes"
                  value={t.instructions}
                  onChange={e => setServiceTasks(prev => prev.map((x, i) => (i === idx ? { ...x, instructions: e.target.value } : x)))}
                />
              </div>
            ))}
            {serviceTasks.length === 0 && <div className="text-[var(--text-secondary)]">No service tasks added.</div>}
          </div>
        </section>

        <section className="hd-card p-4 space-y-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] border-b border-[var(--border)] pb-2">
            Notes and Attachments
          </h3>
          <Field label="Additional Notes">
            <textarea rows={2} className="hd-input text-xs" value={additionalNotes} onChange={e => setAdditionalNotes(e.target.value)} placeholder="Internal coordination or customer notes..." />
          </Field>

          <div
            onDragOver={e => { e.preventDefault(); setDragOver(true); }}
            onDragLeave={() => setDragOver(false)}
            onDrop={e => { e.preventDefault(); setDragOver(false); void handleFilesSelected(e.dataTransfer.files); }}
            className={`rounded-lg border-2 border-dashed p-4 text-center text-xs transition-colors ${
              dragOver ? 'border-[#0f6e56] bg-emerald-50/50' : 'border-[var(--border)] bg-[var(--bg-secondary)]'
            }`}
          >
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={e => void handleFilesSelected(e.target.files)}
            />
            <Upload className="h-5 w-5 mx-auto mb-1 text-[#0f6e56]" />
            <div className="font-medium">Drag &amp; drop files here, or click to select</div>
            <button type="button" className="hd-btn text-xs mt-2" disabled={uploadBusy} onClick={() => fileRef.current?.click()}>
              {uploadBusy ? `Uploading (${uploadProgress}%)...` : 'Select Files'}
            </button>
          </div>

          {attachments.length > 0 && (
            <ul className="space-y-1 text-xs">
              {attachments.map(att => (
                <li key={att.id} className="flex items-center justify-between rounded border border-[var(--border)] px-2.5 py-1.5">
                  <span className="truncate">{att.original_name} ({Math.max(1, Math.round((att.size_bytes ?? 0) / 1024))} KB)</span>
                  <button type="button" className="text-red-600 text-[11px]" onClick={() => void handleRemoveAttachment(att.id)}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Sticky Action Bar */}
      <div className="sticky bottom-0 z-20 rounded-xl border border-[var(--border)] bg-[var(--bg-primary)]/95 backdrop-blur px-4 py-3 shadow-lg flex flex-wrap items-center justify-between gap-3">
        <button type="button" className="hd-btn text-xs" onClick={() => resetForm(false)} disabled={Boolean(submitting)}>
          Clear Form
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="hd-btn text-xs"
            disabled={Boolean(submitting)}
            onClick={() => void submitCall('draft')}
          >
            {submitting === 'draft' ? 'Saving Draft...' : 'Save Draft'}
          </button>
          <button
            id="cc-submit-btn"
            type="button"
            className="hd-btn hd-btn-primary text-xs"
            disabled={Boolean(submitting)}
            onClick={() => void submitCall('create')}
          >
            {submitting === 'create' ? 'Creating Call...' : 'Create Call'}
          </button>
        </div>
      </div>
    </div>
  );
}
