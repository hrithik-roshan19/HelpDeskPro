import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge, Field } from '../components/ui/Primitives.tsx';
import { SignaturePad } from '../components/SignaturePad.tsx';
import { apiDownloadBlob, apiFetch, apiPreviewBlob } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

export type FsrTask = {
  id?: string;
  title: string;
  instructions?: string;
  status: 'Pending' | 'Completed' | 'Not Applicable';
  remarks?: string;
  isMandatory?: boolean;
  completedByName?: string;
  completedAt?: string | null;
};

export type FsrPart = {
  itemId?: string | null;
  itemCode?: string;
  itemName: string;
  description?: string;
  qty: number;
  unit?: string;
  serialNumber?: string;
  oldComponentDetails?: string;
  replacementDetails?: string;
  coverageType?: 'Warranty' | 'AMC' | 'Chargeable';
  isEstimated?: boolean;
  unitRate?: number | null;
  remarks?: string;
};

export type FsrEvidence = {
  id: string;
  category: string;
  originalName: string;
  mimeType: string;
  caption: string;
  uploadedByName: string;
  uploadedAt: string;
};

export type FsrAck = {
  id: string;
  revisionNo: number;
  outcome: string;
  repName: string;
  repDesignation: string;
  customerRemarks: string;
  acknowledgementText: string;
  signatureDataUrl: string | null;
  exceptionReason: string;
  capturedAt: string;
  isInvalidated: boolean;
  invalidationReason: string;
};

export type ServiceReportDetail = {
  id: string;
  reportNo: string;
  callId: string;
  ticketId: string | null;
  customerId: string;
  siteId: string;
  visitDate: string;
  status: string;
  resolutionStatus: string;
  currentRevision: number;
  travelDurationMin: number | null;
  serviceDurationMin: number | null;
  customerSnapshot: Record<string, unknown> | null;
  siteSnapshot: Record<string, unknown> | null;
  assetSnapshots: Array<Record<string, unknown>> | null;
  reportedProblem: string;
  actualIssue: string;
  inspectionFindings: string;
  rootCause: string;
  diagnosticObservations: string;
  conditionBefore: string;
  technicalReadings: string;
  workPerformed: string;
  repairDetails: string;
  maintenanceActivities: string;
  configurationChanges: string;
  replacedComponents: string;
  testingPerformed: string;
  conditionAfter: string;
  finalResolutionNotes: string;
  recommendations: string;
  engineerAckName: string;
  engineerAckAt: string | null;
  reviewNotes: string;
  correctionReason: string;
  tasks: FsrTask[];
  parts: FsrPart[];
  evidences: FsrEvidence[];
  acknowledgements: FsrAck[];
};

function EvidenceThumbnail(props: { reportId: string; evidence: FsrEvidence }) {
  const { reqCtx } = useAuth();
  const [src, setSrc] = useState<string | null>(null);
  const isImg = props.evidence.mimeType.startsWith('image/');

  useEffect(() => {
    if (!isImg) return;
    let revoked = false;
    let objUrl: string | null = null;
    const headers = new Headers();
    if (reqCtx.token) headers.set('Authorization', `Bearer ${reqCtx.token}`);
    if (reqCtx.branchId) headers.set('X-Branch-Id', reqCtx.branchId);
    fetch(`/api/service-reports/${props.reportId}/evidence/${props.evidence.id}`, { headers })
      .then(res => (res.ok ? res.blob() : null))
      .then(blob => {
        if (!blob || revoked) return;
        objUrl = URL.createObjectURL(blob);
        setSrc(objUrl);
      })
      .catch(() => {});
    return () => {
      revoked = true;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [isImg, props.reportId, props.evidence.id, reqCtx.token, reqCtx.branchId]);

  if (!isImg) return null;
  if (!src) {
    return (
      <div className="flex h-28 w-full items-center justify-center rounded border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] text-[10px] text-[var(--text-secondary)]">
        Loading preview...
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={props.evidence.caption || props.evidence.originalName}
      className="h-28 w-full rounded border border-[var(--border)] object-cover bg-white"
    />
  );
}

const RESOLUTION_OPTIONS = [
  'Resolved',
  'Partially Resolved',
  'Pending Spare Parts',
  'Pending Customer Approval',
  'Further Visit Required',
  'Unable to Resolve',
] as const;

export function ServiceReportModal(props: {
  reportId: string;
  onClose: () => void;
}) {
  const { branchId, reqCtx, notify, can, user } = useAuth();
  const qc = useQueryClient();
  const isCoordinator = can('tickets:close');

  const reportQ = useQuery({
    queryKey: [branchId, 'fsr-detail', props.reportId],
    queryFn: () => apiFetch<{ report: ServiceReportDetail }>(reqCtx, `/api/service-reports/${props.reportId}`),
    enabled: Boolean(props.reportId),
  });

  const [form, setForm] = useState<Partial<ServiceReportDetail>>({});
  const [tasks, setTasks] = useState<FsrTask[]>([]);
  const [parts, setParts] = useState<FsrPart[]>([]);
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newPartName, setNewPartName] = useState('');
  const [newPartQty, setNewPartQty] = useState('1');
  const [evCategory, setEvCategory] = useState<'before' | 'during' | 'after' | 'faulty' | 'replaced' | 'document'>('before');
  const [evCaption, setEvCaption] = useState('');
  const [ackOutcome, setAckOutcome] = useState<'signed' | 'customer_unavailable' | 'signature_refused'>('signed');
  const [repName, setRepName] = useState('');
  const [repDesignation, setRepDesignation] = useState('');
  const [customerRemarks, setCustomerRemarks] = useState('');
  const [ackChecked, setAckChecked] = useState(false);
  const [exceptionReason, setExceptionReason] = useState('');
  const [reviewNotes, setReviewNotes] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    const r = reportQ.data?.report;
    if (!r) return;
    setForm({
      resolutionStatus: r.resolutionStatus,
      reportedProblem: r.reportedProblem,
      actualIssue: r.actualIssue,
      inspectionFindings: r.inspectionFindings,
      rootCause: r.rootCause,
      diagnosticObservations: r.diagnosticObservations,
      conditionBefore: r.conditionBefore,
      technicalReadings: r.technicalReadings,
      workPerformed: r.workPerformed,
      repairDetails: r.repairDetails,
      maintenanceActivities: r.maintenanceActivities,
      configurationChanges: r.configurationChanges,
      replacedComponents: r.replacedComponents,
      testingPerformed: r.testingPerformed,
      conditionAfter: r.conditionAfter,
      finalResolutionNotes: r.finalResolutionNotes,
      recommendations: r.recommendations,
    });
    setTasks(r.tasks ?? []);
    setParts((r.parts ?? []).map(p => ({ ...p, qty: Number(p.qty) })));
    setDirty(false);
  }, [reportQ.data]);

  const saveDraftMut = useMutation({
    mutationFn: () =>
      apiFetch<{ report: ServiceReportDetail; signatureInvalidated: boolean }>(reqCtx, `/api/service-reports/${props.reportId}`, {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          tasks: tasks.map(t => ({
            ...(t.id ? { id: t.id } : {}),
            title: t.title,
            instructions: t.instructions ?? '',
            status: t.status,
            remarks: t.remarks ?? '',
            isMandatory: Boolean(t.isMandatory),
          })),
          parts: parts.map(p => ({
            itemCode: p.itemCode ?? '',
            itemName: p.itemName,
            description: p.description ?? '',
            qty: Number(p.qty) || 1,
            unit: p.unit ?? 'Nos',
            serialNumber: p.serialNumber ?? '',
            oldComponentDetails: p.oldComponentDetails ?? '',
            replacementDetails: p.replacementDetails ?? '',
            coverageType: p.coverageType ?? 'Chargeable',
            isEstimated: Boolean(p.isEstimated),
            remarks: p.remarks ?? '',
          })),
        }),
      }),
    onSuccess: res => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-detail', props.reportId] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-list'] });
      notify(
        res.signatureInvalidated
          ? 'Draft saved. Previous customer signature was invalidated due to material changes.'
          : 'Service Report draft saved',
        res.signatureInvalidated ? 'warn' : 'ok',
      );
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const uploadEvidenceMut = useMutation({
    mutationFn: async (file: File) => {
      const base64Data = await new Promise<string>((res, rej) => {
        const reader = new FileReader();
        reader.onload = () => res(String(reader.result ?? ''));
        reader.onerror = () => rej(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      return apiFetch(reqCtx, `/api/service-reports/${props.reportId}/evidence`, {
        method: 'POST',
        body: JSON.stringify({
          originalName: file.name,
          mimeType: file.type || 'image/jpeg',
          category: evCategory,
          caption: evCaption,
          base64Data,
        }),
      });
    },
    onSuccess: () => {
      setEvCaption('');
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-detail', props.reportId] });
      notify('Evidence uploaded', 'ok');
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const ackMut = useMutation({
    mutationFn: (signatureDataUrl?: string) =>
      apiFetch(reqCtx, `/api/service-reports/${props.reportId}/acknowledgement`, {
        method: 'POST',
        body: JSON.stringify({
          outcome: ackOutcome,
          repName,
          repDesignation,
          customerRemarks,
          acknowledgedCheckbox: ackChecked,
          signatureDataUrl,
          exceptionReason,
        }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-detail', props.reportId] });
      notify('Customer acknowledgement recorded', 'ok');
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const submitMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/service-reports/${props.reportId}/submit`, {
        method: 'POST',
        body: JSON.stringify({ engineerAckName: user?.fullName ?? 'Engineer' }),
      }),
    onSuccess: () => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-detail', props.reportId] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-list'] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-eligible-calls'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
      notify('Field Service Report submitted for review', 'ok');
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const reviewMut = useMutation({
    mutationFn: (decision: 'Under Review' | 'Correction Requested' | 'Approved') =>
      apiFetch(reqCtx, `/api/service-reports/${props.reportId}/review`, {
        method: 'POST',
        body: JSON.stringify({ decision, reviewNotes, correctionReason }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-detail', props.reportId] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-list'] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-eligible-calls'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-calls'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
      notify('Report review updated', 'ok');
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const r = reportQ.data?.report;
  const locked = r?.status !== 'Draft' && r?.status !== 'Correction Requested';
  const activeAck = r?.acknowledgements?.find(a => a.revisionNo === r.currentRevision && !a.isInvalidated);
  const custSnap = (r?.customerSnapshot ?? {}) as Record<string, unknown>;
  const siteSnap = (r?.siteSnapshot ?? {}) as Record<string, unknown>;

  const handleClose = () => {
    if (dirty && !window.confirm('You have unsaved Service Report changes. Close anyway?')) return;
    props.onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[94vh] w-full max-w-4xl flex-col rounded-xl bg-[var(--bg-primary)] shadow-2xl border border-[var(--border)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#0f6e56]">
              {r ? `Field Service Report: ${r.reportNo}` : 'Loading Field Service Report...'}
            </h2>
            {r && (
              <div className="text-[11px] text-[var(--text-secondary)]">
                Status: <strong>{r.status}</strong> | Rev {r.currentRevision} | Visit {r.visitDate.slice(0, 10)}
              </div>
            )}
          </div>
          <div className="flex items-center gap-2">
            {r && (
              <>
                <button
                  type="button"
                  className="hd-btn text-xs"
                  onClick={() => void apiPreviewBlob(reqCtx, `/api/service-reports/${r.id}/pdf`)}
                >
                  Preview PDF
                </button>
                <button
                  type="button"
                  className="hd-btn text-xs"
                  onClick={() => void apiDownloadBlob(reqCtx, `/api/service-reports/${r.id}/pdf?download=1`, `${r.reportNo}.pdf`)}
                >
                  Download PDF
                </button>
              </>
            )}
            <button type="button" className="hd-btn text-xs" onClick={handleClose}>
              Close
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {r && (
            <>
              <div className="rounded-lg bg-[var(--bg-secondary)] p-3 grid gap-2 sm:grid-cols-2">
                <div><strong>Customer:</strong> {String(custSnap.name ?? '-')}</div>
                <div><strong>Ticket / Call:</strong> {String(custSnap.ticketNumber ?? '-')} / {String(custSnap.callNo ?? '-')}</div>
                <div><strong>Contact:</strong> {[custSnap.contactName, custSnap.contactPhone, custSnap.contactEmail].filter(Boolean).join(' | ') || '-'}</div>
                <div><strong>Coverage:</strong> {String(custSnap.coverage ?? '-')}</div>
                <div><strong>Site &amp; Address:</strong> {[siteSnap.siteCode, siteSnap.siteName, siteSnap.address, siteSnap.city, siteSnap.state].filter(Boolean).join(', ') || '-'}</div>
                <div><strong>Durations:</strong> Travel {r.travelDurationMin ?? '-'}m | Service {r.serviceDurationMin ?? '-'}m</div>
                <div className="sm:col-span-2">
                  <strong>Assigned Engineers:</strong>{' '}
                  {Array.isArray(custSnap.engineers) && custSnap.engineers.length > 0
                    ? custSnap.engineers.map((e: Record<string, unknown>) => String(e.name ?? '')).filter(Boolean).join(', ')
                    : '-'}
                </div>
                {Array.isArray(r.assetSnapshots) && r.assetSnapshots.length > 0 && (
                  <div className="sm:col-span-2">
                    <strong>Assets:</strong>{' '}
                    {r.assetSnapshots.map(a => [a.assetCode, a.label, a.serialNumber ? `S/N: ${a.serialNumber}` : ''].filter(Boolean).join(' - ')).join(' | ')}
                  </div>
                )}
              </div>

              <details open className="hd-card p-3 space-y-2">
                <summary className="cursor-pointer font-semibold text-[#0f6e56]">Technical Inspection &amp; Work Performed</summary>
                <div className="grid gap-2 sm:grid-cols-2 pt-2">
                  <Field label="Resolution Status" required>
                    <select
                      className="hd-select text-xs"
                      disabled={locked}
                      value={form.resolutionStatus ?? 'Resolved'}
                      onChange={e => { setForm(p => ({ ...p, resolutionStatus: e.target.value })); setDirty(true); }}
                    >
                      {RESOLUTION_OPTIONS.map(opt => <option key={opt} value={opt}>{opt}</option>)}
                    </select>
                  </Field>
                  <Field label="Equipment Condition Before">
                    <input className="hd-input text-xs" disabled={locked} value={form.conditionBefore ?? ''} onChange={e => { setForm(p => ({ ...p, conditionBefore: e.target.value })); setDirty(true); }} />
                  </Field>
                </div>
                <Field label="Actual Issue Identified" required>
                  <textarea className="hd-input text-xs min-h-[56px]" disabled={locked} value={form.actualIssue ?? ''} onChange={e => { setForm(p => ({ ...p, actualIssue: e.target.value })); setDirty(true); }} />
                </Field>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Inspection Findings">
                    <textarea className="hd-input text-xs min-h-[52px]" disabled={locked} value={form.inspectionFindings ?? ''} onChange={e => { setForm(p => ({ ...p, inspectionFindings: e.target.value })); setDirty(true); }} />
                  </Field>
                  <Field label="Root Cause">
                    <textarea className="hd-input text-xs min-h-[52px]" disabled={locked} value={form.rootCause ?? ''} onChange={e => { setForm(p => ({ ...p, rootCause: e.target.value })); setDirty(true); }} />
                  </Field>
                </div>
                <Field label="Work Performed (English / Hindi / Hinglish)" required>
                  <textarea className="hd-input text-xs min-h-[64px]" disabled={locked} value={form.workPerformed ?? ''} onChange={e => { setForm(p => ({ ...p, workPerformed: e.target.value })); setDirty(true); }} />
                </Field>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Field label="Testing Performed">
                    <input className="hd-input text-xs" disabled={locked} value={form.testingPerformed ?? ''} onChange={e => { setForm(p => ({ ...p, testingPerformed: e.target.value })); setDirty(true); }} />
                  </Field>
                  <Field label="Equipment Condition After">
                    <input className="hd-input text-xs" disabled={locked} value={form.conditionAfter ?? ''} onChange={e => { setForm(p => ({ ...p, conditionAfter: e.target.value })); setDirty(true); }} />
                  </Field>
                </div>
                <Field label="Recommendations">
                  <input className="hd-input text-xs" disabled={locked} value={form.recommendations ?? ''} onChange={e => { setForm(p => ({ ...p, recommendations: e.target.value })); setDirty(true); }} />
                </Field>
              </details>

              <details open className="hd-card p-3 space-y-2">
                <summary className="cursor-pointer font-semibold text-[#0f6e56]">Service Task Checklist ({tasks.length})</summary>
                <div className="space-y-2 pt-2">
                  {tasks.map((t, idx) => (
                    <div key={`${t.title}-${idx}`} className="rounded border border-[var(--border)] p-2 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">{t.title} {t.isMandatory && <span className="text-red-600">*</span>}</span>
                        <select
                          className="hd-select w-36 text-xs"
                          disabled={locked}
                          value={t.status}
                          onChange={e => {
                            const next = [...tasks];
                            next[idx] = { ...t, status: e.target.value as FsrTask['status'] };
                            setTasks(next);
                            setDirty(true);
                          }}
                        >
                          <option value="Pending">Pending</option>
                          <option value="Completed">Completed</option>
                          <option value="Not Applicable">Not Applicable</option>
                        </select>
                      </div>
                      <input
                        className="hd-input text-xs"
                        placeholder="Task remarks..."
                        disabled={locked}
                        value={t.remarks ?? ''}
                        onChange={e => {
                          const next = [...tasks];
                          next[idx] = { ...t, remarks: e.target.value };
                          setTasks(next);
                          setDirty(true);
                        }}
                      />
                    </div>
                  ))}
                  {!locked && (
                    <div className="flex gap-2">
                      <input className="hd-input text-xs" placeholder="Add additional task..." value={newTaskTitle} onChange={e => setNewTaskTitle(e.target.value)} />
                      <button
                        type="button"
                        className="hd-btn text-xs"
                        onClick={() => {
                          if (!newTaskTitle.trim()) return;
                          setTasks(p => [...p, { title: newTaskTitle.trim(), status: 'Pending', remarks: '' }]);
                          setNewTaskTitle('');
                          setDirty(true);
                        }}
                      >
                        Add Task
                      </button>
                    </div>
                  )}
                </div>
              </details>

              <details className="hd-card p-3 space-y-2">
                <summary className="cursor-pointer font-semibold text-[#0f6e56]">Parts &amp; Materials Used ({parts.length})</summary>
                <div className="space-y-1.5 pt-2">
                  {parts.map((p, i) => (
                    <div key={i} className="flex flex-wrap items-center justify-between gap-2 rounded bg-[var(--bg-secondary)] px-2.5 py-1.5">
                      <span>
                        <span className="rounded bg-white px-1.5 py-0.5 text-[10px] mr-1">{p.isEstimated ? 'Estimated' : 'Consumed'}</span>
                        <strong>{p.itemName}</strong> x {p.qty} {p.unit ?? 'Nos'} ({p.coverageType ?? 'Chargeable'})
                      </span>
                      {!locked && !p.isEstimated && (
                        <button type="button" className="text-red-600 text-[11px]" onClick={() => { setParts(prev => prev.filter((_, idx) => idx !== i)); setDirty(true); }}>
                          Remove
                        </button>
                      )}
                    </div>
                  ))}
                  {!locked && (
                    <div className="flex flex-wrap gap-2">
                      <input className="hd-input flex-1 text-xs" placeholder="Consumed part name..." value={newPartName} onChange={e => setNewPartName(e.target.value)} />
                      <input type="number" min="1" className="hd-input w-20 text-xs" value={newPartQty} onChange={e => setNewPartQty(e.target.value)} />
                      <button
                        type="button"
                        className="hd-btn text-xs"
                        onClick={() => {
                          if (!newPartName.trim()) return;
                          setParts(p => [...p, { itemName: newPartName.trim(), qty: Number(newPartQty) || 1, unit: 'Nos', isEstimated: false, coverageType: 'Chargeable' }]);
                          setNewPartName('');
                          setDirty(true);
                        }}
                      >
                        Add Consumed Part
                      </button>
                    </div>
                  )}
                </div>
              </details>

              <details open className="hd-card p-3 space-y-2">
                <summary className="cursor-pointer font-semibold text-[#0f6e56]">Photographic Evidence ({r.evidences.length})</summary>
                {!locked && (
                  <div className="flex flex-wrap items-center gap-2 pt-2">
                    <select className="hd-select w-36 text-xs" value={evCategory} onChange={e => setEvCategory(e.target.value as typeof evCategory)}>
                      <option value="before">Before Service</option>
                      <option value="during">During Service</option>
                      <option value="after">After Service</option>
                      <option value="faulty">Faulty Equipment</option>
                      <option value="replaced">Replaced Component</option>
                      <option value="document">Supporting Doc</option>
                    </select>
                    <input className="hd-input flex-1 text-xs" placeholder="Caption..." value={evCaption} onChange={e => setEvCaption(e.target.value)} />
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,application/pdf"
                      capture="environment"
                      className="text-xs"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (file) uploadEvidenceMut.mutate(file);
                        e.currentTarget.value = '';
                      }}
                    />
                  </div>
                )}
                <div className="grid gap-2 sm:grid-cols-3 pt-2">
                  {r.evidences.map(ev => (
                    <div key={ev.id} className="rounded border border-[var(--border)] p-2 space-y-1.5 bg-[var(--bg-primary)]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold uppercase text-[10px] text-[#0f6e56]">{ev.category}</span>
                        <span className="text-[10px] text-[var(--text-secondary)]">{ev.uploadedAt ? ev.uploadedAt.slice(0, 10) : ''}</span>
                      </div>
                      <EvidenceThumbnail reportId={r.id} evidence={ev} />
                      <div className="truncate font-medium" title={ev.caption || ev.originalName}>{ev.caption || ev.originalName}</div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          className="hd-btn text-[11px]"
                          onClick={() => void apiPreviewBlob(reqCtx, `/api/service-reports/${r.id}/evidence/${ev.id}`)}
                        >
                          Preview
                        </button>
                        <button
                          type="button"
                          className="hd-btn text-[11px]"
                          onClick={() => void apiDownloadBlob(reqCtx, `/api/service-reports/${r.id}/evidence/${ev.id}`, ev.originalName)}
                        >
                          Download
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </details>

              <details open className="hd-card p-3 space-y-2">
                <summary className="cursor-pointer font-semibold text-[#0f6e56]">Customer Digital Signature &amp; Acknowledgement</summary>
                {activeAck ? (
                  <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 space-y-1 text-emerald-900">
                    <div><strong>Outcome:</strong> {activeAck.outcome} (Rev {activeAck.revisionNo})</div>
                    {activeAck.repName && <div><strong>Representative:</strong> {activeAck.repName} {activeAck.repDesignation ? `(${activeAck.repDesignation})` : ''}</div>}
                    {activeAck.exceptionReason && <div><strong>Exception Reason:</strong> {activeAck.exceptionReason}</div>}
                    {activeAck.signatureDataUrl && (
                      <img src={activeAck.signatureDataUrl} alt="Customer Signature" className="h-20 rounded border bg-white p-1" />
                    )}
                  </div>
                ) : !locked ? (
                  <div className="space-y-2 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <select className="hd-select w-52 text-xs" value={ackOutcome} onChange={e => setAckOutcome(e.target.value as typeof ackOutcome)}>
                        <option value="signed">Customer Signature Captured</option>
                        <option value="customer_unavailable">Customer Unavailable</option>
                        <option value="signature_refused">Signature Refused</option>
                      </select>
                      {ackOutcome === 'signed' && (
                        <>
                          <input className="hd-input flex-1 text-xs" placeholder="Customer Rep Name *" value={repName} onChange={e => setRepName(e.target.value)} />
                          <input className="hd-input w-40 text-xs" placeholder="Designation" value={repDesignation} onChange={e => setRepDesignation(e.target.value)} />
                        </>
                      )}
                    </div>
                    <input className="hd-input text-xs" placeholder="Customer remarks..." value={customerRemarks} onChange={e => setCustomerRemarks(e.target.value)} />
                    {ackOutcome === 'signed' ? (
                      <>
                        <label className="flex items-center gap-2 text-xs">
                          <input type="checkbox" checked={ackChecked} onChange={e => setAckChecked(e.target.checked)} />
                          <span>Customer acknowledges the documented visit &amp; work performed (does not waive rights or approve billing).</span>
                        </label>
                        <SignaturePad disabled={dirty || ackMut.isPending} onConfirm={dataUrl => ackMut.mutate(dataUrl)} />
                      </>
                    ) : (
                      <div className="flex gap-2">
                        <input className="hd-input flex-1 text-xs" placeholder="Reason customer unavailable / refused *" value={exceptionReason} onChange={e => setExceptionReason(e.target.value)} />
                        <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => ackMut.mutate(undefined)}>
                          Record Exception
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-[11px] text-[var(--text-secondary)] pt-1">No active customer signature on this revision.</div>
                )}
              </details>

              {isCoordinator && (r.status === 'Submitted' || r.status === 'Under Review') && (
                <div className="hd-card p-3 space-y-2 border-[#0f6e56]">
                  <div className="font-semibold text-[#0f6e56]">Coordinator / Manager Review</div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input className="hd-input text-xs" placeholder="Review notes..." value={reviewNotes} onChange={e => setReviewNotes(e.target.value)} />
                    <input className="hd-input text-xs" placeholder="Correction reason (if requesting changes)..." value={correctionReason} onChange={e => setCorrectionReason(e.target.value)} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="hd-btn text-xs" onClick={() => reviewMut.mutate('Under Review')}>Mark Under Review</button>
                    <button type="button" className="hd-btn text-xs text-amber-800" onClick={() => reviewMut.mutate('Correction Requested')}>Request Correction</button>
                    <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => reviewMut.mutate('Approved')}>Approve Report &amp; Finalize PDF</button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {r && !locked && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--bg-secondary)] px-4 py-2.5">
            <span className="text-[11px] text-[var(--text-secondary)]">
              {dirty ? 'Unsaved changes' : 'All changes saved'}
            </span>
            <div className="flex gap-2">
              <button type="button" className="hd-btn text-xs" disabled={saveDraftMut.isPending} onClick={() => saveDraftMut.mutate()}>
                {saveDraftMut.isPending ? 'Saving...' : 'Save Draft'}
              </button>
              {(r.status === 'Draft' || r.status === 'Correction Requested') && (
                <button type="button" className="hd-btn hd-btn-primary text-xs" disabled={dirty || submitMut.isPending} onClick={() => submitMut.mutate()}>
                  {submitMut.isPending ? 'Submitting...' : 'Submit Service Report'}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

type EligibleCallItem = {
  id: string;
  callNo: string;
  subject: string;
  status: string;
  scheduledDate: string | null;
  slotStart: string | null;
  customer: { id: string; name: string } | null;
  site: {
    id: string;
    siteCode: string;
    siteName: string;
    address: string;
    city: string;
    state: string;
    latitude: string | number | null;
    longitude: string | number | null;
  } | null;
  ticket: {
    id: string;
    ticketNumber: string | null;
    localId: string;
    summary: string;
    localStatus: string;
  } | null;
  visitDays: Array<{ id: string; visitDate: string; engineerNames?: string }>;
  serviceReports: Array<{
    id: string;
    reportNo: string;
    visitDayId: string | null;
    visitDate: string;
    status: string;
    resolutionStatus: string;
  }>;
};

function CreateServiceReportModal(props: {
  onClose: () => void;
  onReportOpened: (reportId: string) => void;
  onNavigateMyJobs?: () => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [q, setQ] = useState('');
  const [selectedVisitByCall, setSelectedVisitByCall] = useState<Record<string, string>>({});

  const eligibleQ = useQuery({
    queryKey: [branchId, 'fsr-eligible-calls', q],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (q.trim()) qs.set('q', q.trim());
      return apiFetch<{ items: EligibleCallItem[]; hasEngineerProfile: boolean }>(
        reqCtx,
        `/api/service-reports/eligible-calls?${qs.toString()}`,
      );
    },
    enabled: Boolean(branchId),
  });

  const createMut = useMutation({
    mutationFn: async (input: { callId: string; visitDayId?: string | null; visitDate?: string | null }) =>
      apiFetch<{ report: { id: string } }>(reqCtx, `/api/service-reports/from-call/${input.callId}`, {
        method: 'POST',
        body: JSON.stringify({
          visitDayId: input.visitDayId || null,
          visitDate: input.visitDate || null,
        }),
      }),
    onSuccess: res => {
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-list'] });
      qc.invalidateQueries({ queryKey: [branchId, 'fsr-eligible-calls'] });
      qc.invalidateQueries({ queryKey: [branchId, 'phase2-my-jobs'] });
      props.onReportOpened(res.report.id);
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const items = eligibleQ.data?.items ?? [];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-2 sm:p-4">
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col rounded-xl bg-[var(--bg-primary)] shadow-2xl border border-[var(--border)]">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2 className="text-sm font-bold text-[#0f6e56]">Create Field Service Report</h2>
            <p className="text-[11px] text-[var(--text-secondary)]">
              Select an assigned service call or visit day. Existing drafts open automatically without duplicates.
            </p>
          </div>
          <button type="button" className="hd-btn text-xs" onClick={props.onClose}>Close</button>
        </div>

        <div className="border-b border-[var(--border)] px-4 py-2.5 flex flex-wrap items-center gap-2">
          <input
            className="hd-input flex-1 min-w-[200px] text-xs"
            placeholder="Search by Call #, Ticket #, customer, site, or issue..."
            value={q}
            onChange={e => setQ(e.target.value)}
            aria-label="Search eligible service calls"
          />
          {props.onNavigateMyJobs && (
            <button
              type="button"
              className="hd-btn text-xs"
              onClick={() => {
                props.onClose();
                props.onNavigateMyJobs?.();
              }}
            >
              View My Jobs
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {eligibleQ.isLoading && (
            <div className="py-6 text-center text-[var(--text-secondary)]">Loading assigned service calls...</div>
          )}
          {eligibleQ.isError && (
            <div className="rounded-lg border border-red-300 bg-red-50 p-4 space-y-2 text-red-800">
              <div className="font-semibold">Unable to load eligible service calls.</div>
              <div className="text-[11px]">
                {(eligibleQ.error as { status?: number })?.status
                  ? `Diagnostic reference: HTTP ${(eligibleQ.error as { status?: number }).status}`
                  : 'Please check your connection or retry.'}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => void eligibleQ.refetch()}>
                  Retry
                </button>
                {props.onNavigateMyJobs && (
                  <button
                    type="button"
                    className="hd-btn text-xs"
                    onClick={() => {
                      props.onClose();
                      props.onNavigateMyJobs?.();
                    }}
                  >
                    View My Jobs
                  </button>
                )}
              </div>
            </div>
          )}
          {!eligibleQ.isLoading && !eligibleQ.isError && items.length === 0 && (
            <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] p-6 text-center space-y-2">
              <div className="font-semibold text-[var(--text-primary)]">
                {eligibleQ.data?.hasEngineerProfile === false
                  ? 'Engineer Profile Not Linked'
                  : 'No Eligible Service Calls'}
              </div>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {eligibleQ.data?.hasEngineerProfile === false
                  ? 'Your account is not linked to an Engineer profile. Please contact your administrator.'
                  : 'No eligible service calls are currently assigned to you. Please contact your coordinator or check My Jobs.'}
              </p>
              {props.onNavigateMyJobs && (
                <button
                  type="button"
                  className="hd-btn hd-btn-primary text-xs"
                  onClick={() => {
                    props.onClose();
                    props.onNavigateMyJobs?.();
                  }}
                >
                  View My Jobs
                </button>
              )}
            </div>
          )}

          {items.map(call => {
            const visitDays = call.visitDays ?? [];
            const selectedVisitId = selectedVisitByCall[call.id] ?? (visitDays[visitDays.length - 1]?.id ?? '');
            const selectedVisit = visitDays.find(v => v.id === selectedVisitId) ?? null;
            const matchingReport = selectedVisit
              ? call.serviceReports.find(r => r.visitDayId === selectedVisit.id)
              : call.serviceReports[0];
            const isDraft = matchingReport?.status === 'Draft' || matchingReport?.status === 'Correction Requested';
            const siteAddr = call.site
              ? [call.site.siteName, call.site.address, call.site.city, call.site.state].filter(Boolean).join(', ')
              : 'Site not specified';

            return (
              <div key={call.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mono font-bold text-[#0f6e56]">{call.callNo}</span>
                      <span className="mono text-[11px] text-[var(--text-secondary)]">
                        Ticket: {call.ticket?.ticketNumber ?? call.ticket?.localId ?? '-'}
                      </span>
                      <Badge tone={call.status === 'In Progress' ? 'info' : call.status === 'Completed' ? 'success' : 'neutral'}>
                        {call.status}
                      </Badge>
                    </div>
                    <div className="mt-1 font-semibold text-[var(--text-primary)]">{call.customer?.name ?? 'Unknown Customer'}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">{siteAddr}</div>
                  </div>
                  <div className="text-right space-y-1">
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      Scheduled: <span className="mono">{call.scheduledDate ? call.scheduledDate.slice(0, 10) : 'Unscheduled'}</span>
                    </div>
                    <div>
                      {matchingReport ? (
                        <Badge tone={matchingReport.status === 'Approved' ? 'success' : isDraft ? 'warning' : 'info'}>
                          {matchingReport.reportNo} ({matchingReport.status})
                        </Badge>
                      ) : (
                        <Badge tone="neutral">No Report Yet</Badge>
                      )}
                    </div>
                  </div>
                </div>

                <div className="text-[11px] text-[var(--text-primary)]">
                  <strong>Issue:</strong> {call.subject || call.ticket?.summary || '-'}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[var(--border)]">
                  {visitDays.length > 0 ? (
                    <label className="flex items-center gap-2 text-[11px]">
                      <span>Visit Day:</span>
                      <select
                        className="hd-select text-[11px] w-auto"
                        value={selectedVisitId}
                        onChange={e => setSelectedVisitByCall(prev => ({ ...prev, [call.id]: e.target.value }))}
                      >
                        {visitDays.map((v, idx) => (
                          <option key={v.id} value={v.id}>
                            Day {idx + 1} ({v.visitDate.slice(0, 10)}){v.engineerNames ? ` - ${v.engineerNames}` : ''}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : (
                    <span className="text-[11px] text-[var(--text-secondary)]">Single visit / primary call date</span>
                  )}

                  <button
                    type="button"
                    className="hd-btn hd-btn-primary text-xs"
                    disabled={createMut.isPending}
                    onClick={() => {
                      if (matchingReport) {
                        props.onReportOpened(matchingReport.id);
                        return;
                      }
                      createMut.mutate({
                        callId: call.id,
                        visitDayId: selectedVisit?.id ?? null,
                        visitDate: selectedVisit ? selectedVisit.visitDate.slice(0, 10) : null,
                      });
                    }}
                  >
                    {matchingReport
                      ? isDraft
                        ? 'Continue Draft'
                        : 'Open Report'
                      : createMut.isPending
                        ? 'Opening...'
                        : 'Create Service Report'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export function ServiceReportsView(props?: { onNavigateMyJobs?: () => void }) {
  const { branchId, reqCtx, can, notify } = useAuth();
  const isCoordinator = can('tickets:close');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const [createModalOpen, setCreateModalOpen] = useState(false);

  const listQ = useQuery({
    queryKey: [branchId, 'fsr-list', search, status, from, to],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (search) qs.set('q', search);
      if (status) qs.set('status', status);
      if (from) qs.set('from', from);
      if (to) qs.set('to', to);
      return apiFetch<{
        items: Array<{
          id: string;
          reportNo: string;
          callId: string;
          visitDate: string;
          status: string;
          resolutionStatus: string;
          customerSnapshot: { name?: string; ticketNumber?: string; callNo?: string } | null;
          acknowledgements: Array<{ outcome: string; repName: string }>;
        }>;
        counts?: { assignedJobs: number; draft: number; submitted: number; approved: number };
      }>(reqCtx, `/api/service-reports?${qs.toString()}`);
    },
    enabled: Boolean(branchId),
  });

  const counts = listQ.data?.counts ?? { assignedJobs: 0, draft: 0, submitted: 0, approved: 0 };
  const items = listQ.data?.items ?? [];

  const rowActionLabel = (itemStatus: string) => {
    if (itemStatus === 'Draft') return 'Continue Draft';
    if (itemStatus === 'Correction Requested') return 'Edit Correction';
    if (isCoordinator && (itemStatus === 'Submitted' || itemStatus === 'Under Review')) return 'Review Report';
    return 'View Report';
  };

  return (
    <div className="space-y-4">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <div className="hd-card p-3">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">Assigned Jobs</div>
          <div className="mt-1 text-xl font-bold text-[#0f6e56]">{counts.assignedJobs}</div>
        </div>
        <div className="hd-card p-3">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">Draft / Correction</div>
          <div className="mt-1 text-xl font-bold text-amber-700">{counts.draft}</div>
        </div>
        <div className="hd-card p-3">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">Submitted / Review</div>
          <div className="mt-1 text-xl font-bold text-blue-700">{counts.submitted}</div>
        </div>
        <div className="hd-card p-3">
          <div className="text-[11px] font-medium text-[var(--text-secondary)]">Approved Reports</div>
          <div className="mt-1 text-xl font-bold text-emerald-700">{counts.approved}</div>
        </div>
      </div>

      <div className="hd-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Digital Field Service Reports</h2>
            <p className="text-xs text-[var(--text-secondary)]">Visit documentation, photographic evidence, customer signatures, and PDF reports</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {props?.onNavigateMyJobs && (
              <button type="button" className="hd-btn text-xs" onClick={props.onNavigateMyJobs}>
                View My Jobs
              </button>
            )}
            <button
              type="button"
              className="hd-btn hd-btn-primary text-xs"
              onClick={() => setCreateModalOpen(true)}
            >
              + Create Report
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <input className="hd-input max-w-xs" placeholder="Search FSR #, issue, work..." value={search} onChange={e => setSearch(e.target.value)} />
          <select className="hd-select w-44" value={status} onChange={e => setStatus(e.target.value)}>
            <option value="">All Review Statuses</option>
            {['Draft', 'Submitted', 'Under Review', 'Correction Requested', 'Approved'].map(s => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
          <input type="date" aria-label="FSR From" className="hd-input w-36" value={from} onChange={e => setFrom(e.target.value)} />
          <input type="date" aria-label="FSR To" className="hd-input w-36" value={to} onChange={e => setTo(e.target.value)} />
        </div>

        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--bg-secondary)] p-8 text-center space-y-3">
            <div className="text-sm font-semibold text-[var(--text-primary)]">No Field Service Reports found</div>
            <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
              Start a new service report from one of your assigned service calls, or review your job queue in My Jobs.
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              <button type="button" className="hd-btn hd-btn-primary text-xs" onClick={() => setCreateModalOpen(true)}>
                + Create Report
              </button>
              {props?.onNavigateMyJobs && (
                <button type="button" className="hd-btn text-xs" onClick={props.onNavigateMyJobs}>
                  View My Jobs
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-3">Report #</th>
                  <th className="py-2 pr-3">Ticket / Call</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Visit Date</th>
                  <th className="py-2 pr-3">Resolution</th>
                  <th className="py-2 pr-3">Signature</th>
                  <th className="py-2 pr-3">Review Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map(item => (
                  <tr key={item.id} className="border-b border-[var(--border)] last:border-0">
                    <td className="py-2 pr-3 mono font-semibold text-[#0f6e56]">{item.reportNo}</td>
                    <td className="py-2 pr-3 mono">{item.customerSnapshot?.ticketNumber ?? '-'} / {item.customerSnapshot?.callNo ?? item.callId}</td>
                    <td className="py-2 pr-3">{item.customerSnapshot?.name ?? '-'}</td>
                    <td className="py-2 pr-3 mono">{item.visitDate.slice(0, 10)}</td>
                    <td className="py-2 pr-3">{item.resolutionStatus}</td>
                    <td className="py-2 pr-3">{item.acknowledgements[0]?.outcome ?? 'Pending'}</td>
                    <td className="py-2 pr-3 font-medium">{item.status}</td>
                    <td className="py-2 flex flex-wrap gap-1.5">
                      <button type="button" className="hd-btn text-xs" onClick={() => setOpenReportId(item.id)}>
                        {rowActionLabel(item.status)}
                      </button>
                      <button
                        type="button"
                        className="hd-btn text-xs"
                        onClick={() => void apiPreviewBlob(reqCtx, `/api/service-reports/${item.id}/pdf`).catch((e: Error) => notify(e.message, 'err'))}
                      >
                        Preview PDF
                      </button>
                      <button
                        type="button"
                        className="hd-btn text-xs"
                        onClick={() => void apiDownloadBlob(reqCtx, `/api/service-reports/${item.id}/pdf?download=1`, `${item.reportNo}.pdf`).catch((e: Error) => notify(e.message, 'err'))}
                      >
                        Download PDF
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {createModalOpen && (
        <CreateServiceReportModal
          onClose={() => setCreateModalOpen(false)}
          onReportOpened={reportId => {
            setCreateModalOpen(false);
            setOpenReportId(reportId);
          }}
          onNavigateMyJobs={props?.onNavigateMyJobs}
        />
      )}
      {openReportId && <ServiceReportModal reportId={openReportId} onClose={() => setOpenReportId(null)} />}
    </div>
  );
}

export function EntityServiceHistoryPanel(props: { kind: 'customer' | 'asset'; entityId: string }) {
  const { branchId, reqCtx } = useAuth();
  const [openReportId, setOpenReportId] = useState<string | null>(null);
  const q = useQuery({
    queryKey: [branchId, 'service-history', props.kind, props.entityId],
    queryFn: () =>
      apiFetch<{
        items: Array<{
          id: string;
          reportNo: string;
          visitDate: string;
          status: string;
          resolutionStatus: string;
          actualIssue: string;
          workPerformed: string;
          parts: Array<{ itemName: string; qty: string; isEstimated: boolean }>;
          evidences: Array<{ id: string }>;
        }>;
      }>(reqCtx, `/api/service-history/${props.kind}/${props.entityId}`),
    enabled: Boolean(branchId && props.entityId),
  });

  return (
    <div className="space-y-2 text-xs">
      {(q.data?.items ?? []).length === 0 && <div className="text-[var(--text-secondary)]">No historical Field Service Reports recorded.</div>}
      {(q.data?.items ?? []).map(item => (
        <div key={item.id} className="rounded-lg bg-[var(--bg-secondary)] p-3 space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="mono font-semibold text-[#0f6e56]">{item.reportNo} ({item.visitDate.slice(0, 10)})</span>
            <span>{item.resolutionStatus} | <strong>{item.status}</strong></span>
          </div>
          <div className="text-[var(--text-secondary)]">Issue: {item.actualIssue || '-'} | Work: {item.workPerformed || '-'}</div>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button type="button" className="hd-btn text-[11px]" onClick={() => setOpenReportId(item.id)}>Open Report</button>
            <button type="button" className="hd-btn text-[11px]" onClick={() => void apiDownloadBlob(reqCtx, `/api/service-reports/${item.id}/pdf?download=1`, `${item.reportNo}.pdf`)}>
              Download PDF
            </button>
          </div>
        </div>
      ))}
      {openReportId && <ServiceReportModal reportId={openReportId} onClose={() => setOpenReportId(null)} />}
    </div>
  );
}
