import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import { Badge, FormLabel } from './ui/Primitives.tsx';

type EmailTemplateRow = {
  id: string;
  name: string;
  subject: string;
  body: string;
  isShared: boolean;
};

type CommunicationRow = {
  id: string;
  channel: string;
  toAddress: string;
  subject: string;
  body: string;
  status: string;
  createdAt: string;
};

export function CustomerCommsPanel({
  customerId,
  customerName,
  primaryContactName,
  primaryContactPhone,
}: {
  customerId: string;
  customerName: string;
  primaryContactName?: string;
  primaryContactPhone?: string;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [channel, setChannel] = useState<'Email' | 'WhatsApp' | 'Call'>('Email');
  const [toAddress, setToAddress] = useState(primaryContactPhone ?? '');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState('');

  const commsQ = useQuery({
    queryKey: [branchId, 'customer-comms', customerId],
    queryFn: () =>
      apiFetch<{ items: CommunicationRow[]; emailMode: string }>(reqCtx, `/api/customers/${customerId}/communications`),
    enabled: Boolean(branchId && customerId),
  });

  const templatesQ = useQuery({
    queryKey: [branchId, 'email-templates'],
    queryFn: () => apiFetch<{ items: EmailTemplateRow[] }>(reqCtx, '/api/email-templates'),
    enabled: Boolean(branchId),
  });

  const sigQ = useQuery({
    queryKey: ['user-email-signature'],
    queryFn: () => apiFetch<{ emailSignature: string }>(reqCtx, '/api/auth/email-signature'),
  });

  const sendMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/customers/${customerId}/communications`, {
        method: 'POST',
        body: JSON.stringify({
          channel,
          toAddress: toAddress.trim(),
          subject: subject.trim(),
          body: sigQ.data?.emailSignature && channel === 'Email' ? `${body}\n\n${sigQ.data.emailSignature}` : body,
        }),
      }),
    onSuccess: () => {
      notify(`${channel} communication logged (${commsQ.data?.emailMode ?? 'simulated'})`, 'ok');
      setSubject('');
      setBody('');
      void qc.invalidateQueries({ queryKey: [branchId, 'customer-comms', customerId] });
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const applyTemplate = (tplId: string) => {
    setSelectedTemplateId(tplId);
    const tpl = (templatesQ.data?.items ?? []).find(t => t.id === tplId);
    if (!tpl) return;
    const fill = (s: string) =>
      s
        .replace(/\{\{customer_name\}\}/g, customerName)
        .replace(/\{\{contact_name\}\}/g, primaryContactName || 'Customer')
        .replace(/\{\{ticket_no\}\}/g, 'TKT-PENDING')
        .replace(/\{\{ticket_subject\}\}/g, 'Service Request');
    setSubject(fill(tpl.subject));
    setBody(fill(tpl.body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()));
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="font-semibold">Customer Communications</div>
        <Badge tone="neutral">Mode: {commsQ.data?.emailMode ?? 'simulated'} (external send disabled)</Badge>
      </div>

      <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {(['Email', 'WhatsApp', 'Call'] as const).map(ch => (
            <button
              key={ch}
              type="button"
              onClick={() => setChannel(ch)}
              className={`rounded px-2.5 py-1 text-[11px] font-medium ${
                channel === ch ? 'bg-[#0f6e56] text-white' : 'bg-[var(--bg-primary)] border border-[var(--border)]'
              }`}
            >
              {ch}
            </button>
          ))}
        </div>

        {channel === 'Email' && (
          <div>
            <FormLabel htmlFor="comm-tpl-select">Email Template</FormLabel>
            <select
              id="comm-tpl-select"
              className="hd-select text-xs w-full"
              value={selectedTemplateId}
              onChange={e => applyTemplate(e.target.value)}
            >
              <option value="">Choose a template (5 standard)...</option>
              {(templatesQ.data?.items ?? []).map(t => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <FormLabel required htmlFor="comm-to">
            {channel === 'Email' ? 'Recipient Email' : 'Phone / WhatsApp Number'}
          </FormLabel>
          <input
            id="comm-to"
            required
            className="hd-input text-xs w-full"
            placeholder={channel === 'Email' ? 'customer@example.com' : '+91 98...'}
            value={toAddress}
            onChange={e => setToAddress(e.target.value)}
          />
        </div>

        {channel === 'Email' && (
          <div>
            <FormLabel htmlFor="comm-subject">Subject</FormLabel>
            <input
              id="comm-subject"
              className="hd-input text-xs w-full"
              placeholder="Email subject"
              value={subject}
              onChange={e => setSubject(e.target.value)}
            />
          </div>
        )}

        <div>
          <FormLabel htmlFor="comm-body">Message / Notes</FormLabel>
          <textarea
            id="comm-body"
            rows={3}
            className="hd-input text-xs w-full"
            placeholder={`Write ${channel} message...`}
            value={body}
            onChange={e => setBody(e.target.value)}
          />
        </div>

        <button
          type="button"
          className="hd-btn hd-btn-primary text-xs"
          disabled={!toAddress.trim() || sendMut.isPending}
          onClick={() => sendMut.mutate()}
        >
          {sendMut.isPending ? 'Logging...' : `Log ${channel}`}
        </button>
      </div>

      <div className="space-y-1">
        <div className="font-semibold">Communication History ({commsQ.data?.items.length ?? 0})</div>
        {(commsQ.data?.items ?? []).length === 0 ? (
          <div className="text-[11px] text-[var(--text-secondary)]">No communications logged yet.</div>
        ) : (
          <div className="space-y-1 max-h-40 overflow-y-auto">
            {(commsQ.data?.items ?? []).map(item => (
              <div key={item.id} className="rounded border border-[var(--border)] p-2 text-[11px]">
                <div className="flex items-center justify-between font-medium">
                  <span>{item.channel} → {item.toAddress}</span>
                  <Badge tone="neutral">{item.status}</Badge>
                </div>
                {item.subject && <div className="font-medium mt-0.5">{item.subject}</div>}
                {item.body && <div className="text-[var(--text-secondary)] mt-0.5 line-clamp-2">{item.body}</div>}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
