import { RequiredIndicator } from '../components/ui/Primitives.tsx';
import React, { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDownloadBlob, apiFetch, todayIstDate } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import {
  DIAGNOSTIC_TEMPLATES,
  buildAutoSummary,
  diagnosticQuestionsFor,
  generateDiagnosticSet,
  reconcileDiagnosticQuestions,
} from '../lib/diagnostics.ts';
import type {
  AgentRow,
  AmcContract,
  ChargeLine,
  FsmDataResponse,
  TicketAttachment,
  TicketEntry,
} from '../lib/types.ts';

function newBatchId(): string {
  return `batch_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

export function NewCallView(props: {
  resumeTicket: TicketEntry | null;
  onClearResume: () => void;
  onTicketSaved: (localId: string) => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const [existingLocalId, setExistingLocalId] = useState<string>('');
  const [ticketBadge, setTicketBadge] = useState<string>('NEW CALL');
  const [batchId, setBatchId] = useState<string>(() => newBatchId());
  const [attachments, setAttachments] = useState<TicketAttachment[]>([]);

  const [companyId, setCompanyId] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [contactId, setContactId] = useState('');
  const [contactName, setContactName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [serviceId, setServiceId] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [territoryId, setTerritoryId] = useState('');
  const [amcId, setAmcId] = useState('');
  const [agent, setAgent] = useState('');
  const [priority, setPriority] = useState<'Low' | 'Medium' | 'High' | 'Critical'>('Medium');
  const [scheduledDate, setScheduledDate] = useState('');

  const [problemDesc, setProblemDesc] = useState('');
  const [diagType, setDiagType] = useState('');
  const [diagHint, setDiagHint] = useState('');
  const [diagQuestions, setDiagQuestions] = useState<Array<{ q: string; a: string; custom: boolean }>>([]);
  const [summary, setSummary] = useState('');
  const [manualSummary, setManualSummary] = useState(false);

  const [charges, setCharges] = useState<ChargeLine[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastSaveNotice, setLastSaveNotice] = useState<string | null>(null);
  const [refreshingFsm, setRefreshingFsm] = useState(false);

  const fsmQuery = useQuery({
    queryKey: [branchId, 'fsm-data'],
    queryFn: () => apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json'),
    enabled: Boolean(branchId),
  });

  const agentsQuery = useQuery({
    queryKey: [branchId, 'agents'],
    queryFn: () => apiFetch<AgentRow[]>(reqCtx, '/agents.json'),
    enabled: Boolean(branchId),
  });

  const recentQuery = useQuery({
    queryKey: [branchId, 'recent-tickets'],
    queryFn: () => apiFetch<TicketEntry[]>(reqCtx, '/tickets.json'),
    enabled: Boolean(branchId),
  });

  const amcForCompanyQuery = useQuery({
    queryKey: [branchId, 'amc', companyId],
    queryFn: () =>
      apiFetch<{ amc: AmcContract[] }>(reqCtx, `/amc.json?company_id=${encodeURIComponent(companyId)}`),
    enabled: Boolean(branchId && companyId),
  });

  const duplicateQuery = useQuery({
    queryKey: [branchId, 'duplicate-check', companyId, summary.slice(0, 60)],
    queryFn: () =>
      apiFetch<{
        open: Array<{ local_id: string; ticket_no: string; summary: string; status: string }>;
        recent: Array<{ local_id: string; ticket_no: string; summary: string }>;
      }>(
        reqCtx,
        `/duplicate-check.json?company_id=${encodeURIComponent(companyId)}&summary=${encodeURIComponent(summary.slice(0, 120))}`,
      ),
    enabled: Boolean(branchId && companyId),
  });

  const fsm = fsmQuery.data;
  const selectedCompany = useMemo(
    () => fsm?.companies.find(c => c.id === companyId) ?? null,
    [fsm, companyId],
  );
  const companyContacts = useMemo(
    () => (fsm?.contacts ?? []).filter(c => !companyId || c.company_id === companyId),
    [fsm, companyId],
  );
  const activeAmcs = useMemo(
    () => (amcForCompanyQuery.data?.amc ?? []).filter(a => a.status === 'active' || a.status === 'expiring_soon'),
    [amcForCompanyQuery.data],
  );

  const loadEntryIntoForm = (entry: TicketEntry) => {
    setExistingLocalId(entry.local_id);
    setTicketBadge(entry.ticket.ticket_id || entry.local_id);
    if (entry.batch_id) setBatchId(entry.batch_id);
    setCompanyId(entry.company_id || '');
    setCompanyName(entry.ticket.company || '');
    setContactId(entry.contact_id || '');
    setContactName(entry.ticket.full_name || '');
    setPhone(entry.ticket.phone || '');
    setEmail(entry.ticket.email || '');
    setServiceName(entry.ticket.service || '');
    setAgent(entry.ticket.assigned_agent || '');
    const p = entry.ticket.priority;
    if (p === 'Low' || p === 'Medium' || p === 'High' || p === 'Critical') {
      setPriority(p);
    }
    setAmcId(entry.amc_id || '');
    setSummary(entry.ticket.summary || '');
    setManualSummary(Boolean(entry.ticket.summary));
    if (entry.ticket.diagnostics) {
      try {
        const parsed = JSON.parse(entry.ticket.diagnostics) as Array<{
          q?: string;
          a?: string;
          equipment_type?: string;
          reported_problem?: string;
          kind?: string;
        }>;
        if (Array.isArray(parsed)) {
          const rp = parsed.find(i => i.reported_problem)?.reported_problem ?? '';
          const eq = parsed.find(i => i.equipment_type)?.equipment_type ?? '';
          setProblemDesc(rp);
          setDiagType(eq);
          setDiagQuestions(
            parsed
              .filter(i => i.kind !== 'problem_description' && (i.q || i.a))
              .map(i => ({ q: i.q ?? '', a: i.a ?? '', custom: true })),
          );
        }
      } catch {
        // Ignore non-JSON legacy notes
      }
    }
    apiFetch<{ success: boolean; ticket?: { attachments?: TicketAttachment[] } }>(
      reqCtx,
      `/ticket-detail.json?id=${encodeURIComponent(entry.local_id)}`,
    )
      .then(d => {
        if (d.ticket?.attachments) setAttachments(d.ticket.attachments);
      })
      .catch(() => {});
  };

  useEffect(() => {
    if (props.resumeTicket) loadEntryIntoForm(props.resumeTicket);
  }, [props.resumeTicket]);

  useEffect(() => {
    if (manualSummary) return;
    const auto = buildAutoSummary({
      problemDescription: problemDesc,
      equipmentType: diagType,
      questions: diagQuestions,
    });
    if (auto) setSummary(auto);
  }, [problemDesc, diagType, diagQuestions, manualSummary]);

  const resetForm = () => {
    props.onClearResume();
    setExistingLocalId('');
    setTicketBadge('NEW CALL');
    setBatchId(newBatchId());
    setAttachments([]);
    setCompanyId('');
    setCompanyName('');
    setContactId('');
    setContactName('');
    setPhone('');
    setEmail('');
    setServiceId('');
    setServiceName('');
    setTerritoryId('');
    setAmcId('');
    setAgent('');
    setPriority('Medium');
    setScheduledDate('');
    setProblemDesc('');
    setDiagType('');
    setDiagHint('');
    setDiagQuestions([]);
    setSummary('');
    setManualSummary(false);
    setCharges([]);
    setFormError(null);
  };

  const handleRefreshFsm = async () => {
    setRefreshingFsm(true);
    try {
      const fresh = await apiFetch<FsmDataResponse>(reqCtx, '/fsm-data.json?refresh=1');
      qc.setQueryData([branchId, 'fsm-data'], fresh);
      notify(`Loaded ${fresh.companies.length} companies from master cache`);
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to refresh master data cache', 'err');
    } finally {
      setRefreshingFsm(false);
    }
  };

  const handleCompanySelect = (id: string) => {
    setCompanyId(id);
    const comp = fsm?.companies.find(c => c.id === id);
    setCompanyName(comp?.name ?? '');
    const matchingContacts = (fsm?.contacts ?? []).filter(c => c.company_id === id);
    if (matchingContacts.length === 1) {
      setContactId(matchingContacts[0].id);
      setContactName(matchingContacts[0].name);
      setPhone(matchingContacts[0].phone ?? '');
      setEmail(matchingContacts[0].email ?? '');
    } else {
      setContactId('');
      setContactName('');
      setPhone('');
      setEmail('');
    }
    setAmcId('');
  };

  const handleContactSelect = (id: string) => {
    setContactId(id);
    const c = fsm?.contacts.find(x => x.id === id);
    setContactName(c?.name ?? '');
    setPhone(c?.phone ?? '');
    setEmail(c?.email ?? '');
  };

  const handleServiceSelect = (id: string) => {
    setServiceId(id);
    const svc = fsm?.services.find(s => s.id === id);
    setServiceName(svc?.name ?? '');
    if (svc && /amc|warranty|contract/i.test(svc.name) && activeAmcs.length === 1) {
      setAmcId(activeAmcs[0].id);
    }
  };

  const handleGenerateQuestions = () => {
    const generated = generateDiagnosticSet(problemDesc, diagQuestions);
    setDiagType(generated.type);
    setDiagHint(generated.hint);
    setDiagQuestions(generated.questions);
  };

  const handleEquipmentChange = (nextType: string) => {
    setDiagType(nextType);
    const base = nextType ? diagnosticQuestionsFor(nextType, '') : [];
    setDiagQuestions(prev => reconcileDiagnosticQuestions(base, prev));
    setDiagHint(nextType ? `Loaded ${nextType} diagnostic template.` : '');
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('batch_id', batchId);
    fd.append('file', file);
    if (existingLocalId) fd.append('local_id', existingLocalId);
    try {
      const res = await apiFetch<{ success: boolean; file?: TicketAttachment; error?: string }>(
        reqCtx,
        '/upload',
        { method: 'POST', body: fd },
      );
      if (res.file) {
        setAttachments(prev => [...prev, res.file!]);
        notify(`Uploaded ${res.file.original_name}`);
      } else {
        notify(res.error ?? 'Upload failed', 'err');
      }
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'File upload rejected', 'err');
    } finally {
      e.target.value = '';
    }
  };

  const handleRemoveAttachment = async (attId: number) => {
    try {
      const res = await apiFetch<{ success: boolean; error?: string }>(reqCtx, '/attachment-delete', {
        method: 'POST',
        body: JSON.stringify({ id: attId, batch_id: batchId }),
      });
      if (!res.success) {
        notify(res.error ?? 'Cannot delete attachment', 'warn');
        return;
      }
      setAttachments(prev => prev.filter(a => a.id !== attId));
      notify('Attachment removed');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to remove attachment', 'err');
    }
  };

  const handleSubmit = async (isDraft: boolean) => {
    setFormError(null);
    setLastSaveNotice(null);
    if (!summary.trim() && !problemDesc.trim()) {
      setFormError('Describe the problem or provide a call summary first.');
      return;
    }

    const diagItems = diagQuestions
      .filter(q => q.q.trim() || q.a.trim())
      .map((q, idx) => ({
        n: idx + 1,
        q: q.q.trim(),
        choice: '',
        a: q.a.trim(),
        equipment_type: diagType,
        ...(idx === 0 && problemDesc.trim() ? { reported_problem: problemDesc.trim() } : {}),
      }));
    if (!diagItems.length && problemDesc.trim()) {
      diagItems.push({
        n: 0,
        q: '',
        choice: '',
        a: '',
        equipment_type: diagType,
        reported_problem: problemDesc.trim(),
      });
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        success: boolean;
        local_id?: string;
        ticket?: { ticket_id?: string };
        draft?: boolean;
        error?: string;
        zoho?: { synced: boolean; record_uid?: string; error?: string };
      }>(reqCtx, '/submit_ticket.php', {
        method: 'POST',
        body: JSON.stringify({
          is_draft: isDraft,
          existing_local_id: existingLocalId,
          company_id: companyId,
          company_name: companyName || selectedCompany?.name || '',
          contact_id: contactId,
          contact_name: contactName,
          phone,
          email,
          service_id: serviceId,
          service_name: serviceName,
          service_address_id: selectedCompany?.service_address_id ?? '',
          billing_address_id: selectedCompany?.billing_address_id ?? '',
          address_text: selectedCompany?.address_text ?? '',
          territory_id: territoryId,
          amc_id: amcId,
          agent,
          priority,
          summary: summary.trim() || problemDesc.trim(),
          batch_id: batchId,
          diagnostics: JSON.stringify(diagItems),
          charge_lines: charges.filter(c => c.service_id).length
            ? JSON.stringify(charges.filter(c => c.service_id))
            : '',
        }),
      });

      if (!res.success) {
        setFormError(res.error ?? 'Could not save call.');
        return;
      }

      const ticketNo = res.ticket?.ticket_id ?? res.local_id ?? '';
      if (res.local_id) {
        setExistingLocalId(res.local_id);
        setTicketBadge(ticketNo);
        props.onTicketSaved(res.local_id);
      }
      await qc.invalidateQueries({ queryKey: [branchId] });

      if (isDraft) {
        notify(`Saved draft ${ticketNo}`);
      } else {
        const zMsg = `Created ${ticketNo} in HelpDesk Pro`;
        resetForm();
        setLastSaveNotice(zMsg);
        notify(zMsg, 'ok');
      }
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Save failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const answeredCount = diagQuestions.filter(q => q.q.trim() && q.a.trim()).length;
  const diagPct = diagQuestions.length ? Math.round((answeredCount / diagQuestions.length) * 100) : 0;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_320px] items-start">
      <div className="space-y-3">
        <section className="hd-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
                1. Caller &amp; Customer
              </span>
              {existingLocalId && (
                <span className="rounded bg-[var(--bg-warning)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-warning)]">
                  Editing {ticketBadge}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleRefreshFsm}
              disabled={refreshingFsm}
              className="hd-btn text-xs py-1 px-2.5"
            >
              {refreshingFsm ? 'Refreshing…' : 'Refresh Master Data'}
            </button>
          </div>

          <div className="p-4 space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="nc-company" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Company <RequiredIndicator />
                </label>
                <select
                  id="nc-company" required aria-required="true"
                  className="hd-select"
                  value={companyId}
                  onChange={e => handleCompanySelect(e.target.value)}
                >
                  <option value="">Select company ({fsm?.companies.length ?? 0} cached)</option>
                  {(fsm?.companies ?? []).map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                {selectedCompany ? (
                  <p
                    className={[
                      'mt-1 text-[11px]',
                      selectedCompany.service_address_id ? 'text-[var(--text-success)]' : 'text-[var(--text-danger)]',
                    ].join(' ')}
                  >
                    {selectedCompany.address_text
                      ? `Service address: ${selectedCompany.address_text}`
                      : 'No service address mapped.'}
                  </p>
                ) : (
                  <input
                    aria-label="Company name fallback"
                    type="text"
                    className="hd-input mt-1.5"
                    value={companyName}
                    onChange={e => setCompanyName(e.target.value)}
                    placeholder="Or type company name for draft..."
                  />
                )}
              </div>

              <div>
                <label htmlFor="nc-contact" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Contact Person <RequiredIndicator />
                </label>
                <select
                  id="nc-contact" required aria-required="true"
                  className="hd-select"
                  value={contactId}
                  onChange={e => handleContactSelect(e.target.value)}
                >
                  <option value="">
                    {companyId ? `Select contact (${companyContacts.length})` : 'Select company first'}
                  </option>
                  {companyContacts.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <input
                  aria-label="Contact name"
                  type="text"
                  className="hd-input mt-1.5"
                  value={contactName}
                  onChange={e => setContactName(e.target.value)}
                  placeholder="Contact name"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="nc-phone" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Phone
                </label>
                <input
                  id="nc-phone"
                  type="tel"
                  className="hd-input"
                  value={phone}
                  onChange={e => setPhone(e.target.value)}
                  placeholder="+91 ..."
                />
              </div>
              <div>
                <label htmlFor="nc-email" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Email
                </label>
                <input
                  id="nc-email"
                  type="email"
                  className="hd-input"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  placeholder="caller@company.com"
                />
              </div>
            </div>

            {duplicateQuery.data && duplicateQuery.data.open.length > 0 && (
              <div className="rounded-lg border border-[var(--text-warning)] bg-[var(--bg-warning)] px-3 py-2 text-xs text-[var(--text-warning)]">
                <strong>Possible duplicate open call(s):</strong>{' '}
                {duplicateQuery.data.open.map(o => `${o.ticket_no}: ${o.summary}`).join(' | ')}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div>
                <label htmlFor="nc-service" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Service Type <RequiredIndicator />
                </label>
                <select
                  id="nc-service" required aria-required="true"
                  className="hd-select"
                  value={serviceId}
                  onChange={e => handleServiceSelect(e.target.value)}
                >
                  <option value="">Select service</option>
                  {(fsm?.services ?? []).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nc-amc" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  AMC / Warranty Coverage
                </label>
                <select
                  id="nc-amc"
                  className="hd-select"
                  value={amcId}
                  onChange={e => setAmcId(e.target.value)}
                >
                  <option value="">None / Out of AMC</option>
                  {(amcForCompanyQuery.data?.amc ?? []).map(a => (
                    <option key={a.id} value={a.id}>
                      {a.contract_ref || `AMC #${a.id}`} ({a.status ?? 'active'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="nc-territory" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Territory
                </label>
                <select
                  id="nc-territory"
                  className="hd-select"
                  value={territoryId}
                  onChange={e => setTerritoryId(e.target.value)}
                >
                  <option value="">Default branch territory</option>
                  {(fsm?.territories ?? []).map(t => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <span className="block text-[11px] text-[var(--text-secondary)] mb-1">Priority</span>
                <div className="grid grid-cols-4 gap-1.5">
                  {(['Low', 'Medium', 'High', 'Critical'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPriority(p)}
                      className={[
                        'rounded-lg border py-1.5 text-xs font-medium transition-colors',
                        priority === p
                          ? p === 'Critical'
                            ? 'border-[#e24b4a] bg-[#fcebeb] text-[#a32d2d]'
                            : p === 'High'
                              ? 'border-[#d85a30] bg-[#faece7] text-[#993c1d]'
                              : p === 'Medium'
                                ? 'border-[#ba7517] bg-[#faeeda] text-[#854f0b]'
                                : 'border-[#639922] bg-[#eaf3de] text-[#3b6d11]'
                          : 'border-[var(--border-md)] bg-white text-[var(--text-secondary)]',
                      ].join(' ')}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="nc-agent" className="block text-[11px] text-[var(--text-secondary)] mb-1">
                  Assign Agent / Engineer
                </label>
                <select
                  id="nc-agent"
                  className="hd-select"
                  value={agent}
                  onChange={e => setAgent(e.target.value)}
                >
                  <option value="">Unassigned</option>
                  {(agentsQuery.data ?? []).map(a => (
                    <option key={a.name} value={a.name}>
                      {a.name} ({a.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </section>

        <section className="hd-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
              2. Diagnostics (English / Hindi / Hinglish)
            </span>
            <span className="text-xs text-[var(--text-secondary)]">
              {diagQuestions.length ? `${answeredCount} / ${diagQuestions.length} answered` : 'Describe problem'}
            </span>
          </div>

          <div className="p-4 space-y-3">
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="diagnostic-problem"
                type="text"
                className="hd-input flex-1"
                value={problemDesc}
                onChange={e => setProblemDesc(e.target.value)}
                placeholder="e.g. Printer print nahi nikal raha / प्रिंटर काम नहीं कर रहा / Laptop bahut slow hai"
              />
              <button
                type="button"
                onClick={handleGenerateQuestions}
                className="hd-btn hd-btn-primary whitespace-nowrap"
              >
                Generate Questions
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="diagnostic-type" className="text-[11px] text-[var(--text-secondary)]">
                Equipment:
              </label>
              <select
                id="diagnostic-type"
                className="hd-select max-w-[200px]"
                value={diagType}
                onChange={e => handleEquipmentChange(e.target.value)}
              >
                <option value="">Auto-detect</option>
                {Object.keys(DIAGNOSTIC_TEMPLATES).map(eq => (
                  <option key={eq} value={eq}>
                    {eq}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setDiagQuestions(prev => [...prev, { q: '', a: '', custom: true }])}
                className="hd-btn text-xs py-1"
              >
                + Add custom question
              </button>
            </div>

            {diagHint && <p className="text-xs font-medium text-[var(--text-info)]">{diagHint}</p>}

            {diagQuestions.length > 0 && (
              <div className="space-y-2">
                {diagQuestions.map((item, idx) => (
                  <div key={idx} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-2.5">
                    <div className="flex items-center gap-2 mb-1.5">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[var(--bg-info)] text-[10px] font-semibold text-[var(--accent)]">
                        {idx + 1}
                      </span>
                      {item.custom ? (
                        <input
                          type="text"
                          className="hd-input flex-1 text-xs"
                          value={item.q}
                          placeholder="Custom diagnostic question"
                          onChange={e =>
                            setDiagQuestions(prev =>
                              prev.map((q, i) => (i === idx ? { ...q, q: e.target.value } : q)),
                            )
                          }
                        />
                      ) : (
                        <span className="flex-1 text-xs font-medium">{item.q}</span>
                      )}
                      {item.custom && (
                        <button
                          type="button"
                          onClick={() => setDiagQuestions(prev => prev.filter((_, i) => i !== idx))}
                          className="text-[11px] text-[var(--text-danger)] hover:underline"
                        >
                          Remove
                        </button>
                      )}
                    </div>
                    <textarea
                      className="hd-textarea text-xs min-h-[48px]"
                      value={item.a}
                      placeholder="Customer answer..."
                      onChange={e =>
                        setDiagQuestions(prev =>
                          prev.map((q, i) => (i === idx ? { ...q, a: e.target.value } : q)),
                        )
                      }
                    />
                  </div>
                ))}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="nc-summary" className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Ticket Summary {!problemDesc.trim() && <RequiredIndicator />}
                </label>
                {manualSummary && (
                  <button
                    type="button"
                    onClick={() => setManualSummary(false)}
                    className="text-[11px] text-[var(--accent)] hover:underline"
                  >
                    Rebuild from diagnostics
                  </button>
                )}
              </div>
              <textarea
                id="nc-summary" required={!problemDesc.trim()} aria-required={!problemDesc.trim()}
                className="hd-textarea min-h-[82px]"
                value={summary}
                onChange={e => {
                  setManualSummary(true);
                  setSummary(e.target.value);
                }}
                placeholder="Complete issue summary for service ticket..."
              />
            </div>
          </div>
        </section>

        <section className="hd-card p-4 space-y-4">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-semibold uppercase tracking-wide text-[var(--accent)]">
                3. Attachments &amp; Charges
              </span>
              <span className="mono text-[11px] text-[var(--text-secondary)]">{batchId}</span>
            </div>
            <input
              type="file"
              aria-label="Upload ticket attachment"
              onChange={handleUploadFile}
              className="block w-full text-xs text-[var(--text-secondary)]"
            />
            {attachments.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-2">
                {attachments.map(att => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] px-2.5 py-1 text-xs"
                  >
                    <button
                      type="button"
                      onClick={() => void apiDownloadBlob(reqCtx, att.url, att.original_name)}
                      className="text-[var(--accent)] hover:underline"
                    >
                      {att.original_name}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleRemoveAttachment(att.id)}
                      className="text-[var(--text-danger)] font-bold"
                      aria-label={`Remove ${att.original_name}`}
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="border-t border-[var(--border)] pt-3">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium text-[var(--text-secondary)]">Estimated Service Charges</span>
              <button
                type="button"
                onClick={() =>
                  setCharges(prev => [...prev, { service_id: serviceId, quantity: 1, list_price: 0 }])
                }
                className="hd-btn text-xs py-1"
              >
                + Add charge line
              </button>
            </div>
            {charges.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_80px_110px_auto] mb-2">
                <select
                  className="hd-select text-xs"
                  value={line.service_id}
                  onChange={e => {
                    const s = fsm?.services.find(x => x.id === e.target.value);
                    setCharges(prev =>
                      prev.map((c, i) =>
                        i === idx
                          ? { ...c, service_id: e.target.value, list_price: s?.price ?? c.list_price }
                          : c,
                      ),
                    );
                  }}
                >
                  <option value="">Select service</option>
                  {(fsm?.services ?? []).map(s => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  className="hd-input text-xs"
                  value={line.quantity}
                  onChange={e =>
                    setCharges(prev =>
                      prev.map((c, i) => (i === idx ? { ...c, quantity: Number(e.target.value) || 1 } : c)),
                    )
                  }
                />
                <input
                  type="number"
                  min={0}
                  className="hd-input text-xs"
                  value={line.list_price}
                  onChange={e =>
                    setCharges(prev =>
                      prev.map((c, i) => (i === idx ? { ...c, list_price: Number(e.target.value) || 0 } : c)),
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() => setCharges(prev => prev.filter((_, i) => i !== idx))}
                  className="hd-btn hd-btn-danger text-xs py-1"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </section>

        {formError && (
          <div role="alert" className="rounded-xl border border-[var(--text-danger)] bg-[var(--bg-danger)] px-4 py-2.5 text-xs text-[var(--text-danger)]">
            {formError}
          </div>
        )}
        {lastSaveNotice && (
          <div className="rounded-xl border border-[var(--accent)] bg-[var(--bg-info)] px-4 py-2.5 text-xs text-[var(--accent-dark)]">
            {lastSaveNotice}
          </div>
        )}

        <div className="hd-card flex flex-wrap items-center gap-2 p-3">
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(true)}
            className="hd-btn"
          >
            Save Draft
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit(false)}
            className="hd-btn hd-btn-primary"
          >
            {submitting ? 'Submitting…' : 'Create Ticket & Push to FSM'}
          </button>
          <button type="button" onClick={resetForm} className="hd-btn hd-btn-danger ml-auto">
            Clear Form
          </button>
        </div>
      </div>

      <aside className="space-y-3 lg:sticky lg:top-4">
        <div className="hd-card p-4 space-y-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-info)] font-semibold text-[var(--accent)]">
              {(contactName || companyName || 'NC').slice(0, 2).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-semibold truncate">{contactName || 'Caller preview'}</div>
              <div className="text-xs text-[var(--text-secondary)] truncate">
                {companyName || selectedCompany?.name || 'No company selected'}
              </div>
            </div>
          </div>

          <div className="text-xs space-y-1 border-t border-[var(--border)] pt-2">
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Date (IST)</span>
              <span>{scheduledDate || todayIstDate()}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Priority</span>
              <span className="font-medium">{priority}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[var(--text-secondary)]">Diagnostics</span>
              <span className="font-medium">{diagPct}%</span>
            </div>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded bg-[var(--bg-secondary)]">
            <div className="h-full bg-[var(--accent)] transition-all" style={{ width: `${diagPct}%` }} />
          </div>
        </div>

        <div className="hd-card p-4">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)] mb-2">
            Recent Calls &amp; Drafts
          </h2>
          <div className="space-y-2 max-h-[360px] overflow-y-auto">
            {(recentQuery.data ?? []).slice(0, 8).map(t => {
              const isDraft = t.zoho?.status === 'draft';
              return (
                <button
                  key={t.local_id}
                  type="button"
                  onClick={() => {
                    props.onClearResume();
                    loadEntryIntoForm(t);
                  }}
                  className="w-full rounded-lg border border-[var(--border)] p-2.5 text-left hover:bg-[var(--bg-secondary)]"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="mono font-medium text-[var(--accent)]">{t.ticket.ticket_id ?? t.local_id}</span>
                    <span
                      className={[
                        'rounded px-1.5 py-0.5 text-[10px] font-medium',
                        isDraft
                          ? 'bg-[var(--bg-warning)] text-[var(--text-warning)]'
                          : 'bg-[var(--bg-info)] text-[var(--accent)]',
                      ].join(' ')}
                    >
                      {isDraft ? 'Draft' : t.local_status}
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-medium truncate">{t.ticket.company || 'No company'}</div>
                  <div className="text-[11px] text-[var(--text-secondary)] truncate">{t.ticket.summary}</div>
                </button>
              );
            })}
            {(recentQuery.data ?? []).length === 0 && (
              <p className="text-xs text-[var(--text-secondary)]">No recent tickets yet in this branch.</p>
            )}
          </div>
        </div>
      </aside>
    </div>
  );
}
