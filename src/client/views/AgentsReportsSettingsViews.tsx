import { Field } from '../components/ui/Primitives.tsx';
import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiDownloadBlob, apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { AgentRow, TicketEntry } from '../lib/types.ts';

export function AgentsView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const [name, setName] = useState('');
  const [role, setRole] = useState('Field Engineer');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');

  const agentsQuery = useQuery({
    queryKey: [branchId, 'agents'],
    queryFn: () => apiFetch<AgentRow[]>(reqCtx, '/agents.json'),
    enabled: Boolean(branchId),
  });

  const ignoredQuery = useQuery({
    queryKey: [branchId, 'agent-ignore'],
    queryFn: () => apiFetch<{ ignored: Record<string, boolean> }>(reqCtx, '/agent-ignore'),
    enabled: Boolean(branchId),
  });

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      notify('Enter engineer name first.', 'warn');
      return;
    }
    const existing = agentsQuery.data ?? [];
    if (existing.some(a => a.name.toLowerCase() === name.trim().toLowerCase())) {
      notify('Agent with that name already exists.', 'warn');
      return;
    }
    const next = [...existing, { name: name.trim(), role, phone, email, notes: '' }];
    try {
      await apiFetch(reqCtx, '/agents.json', { method: 'POST', body: JSON.stringify(next) });
      setName('');
      setPhone('');
      setEmail('');
      await qc.invalidateQueries({ queryKey: [branchId, 'agents'] });
      notify('Engineer added');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Failed to save agents', 'err');
    }
  };

  const handleImportFsm = async () => {
    try {
      const res = await apiFetch<{ success: boolean; added?: number; error?: string }>(
        reqCtx,
        '/import-agents.json',
        { method: 'POST' },
      );
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify(res.success ? `Synced ${res.added ?? 0} new engineer(s)` : res.error ?? 'Sync failed', res.success ? 'ok' : 'err');
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'Import failed', 'err');
    }
  };

  const handleIgnoreToggle = async (target: string, restore = false) => {
    await apiFetch(reqCtx, '/agent-ignore', {
      method: 'POST',
      body: JSON.stringify(restore ? { restore: target } : { name: target }),
    });
    await qc.invalidateQueries({ queryKey: [branchId, 'agent-ignore'] });
    notify(restore ? `Restored ${target}` : `Ignored ${target}`);
  };

  const ignoredNames = Object.keys(ignoredQuery.data?.ignored ?? {});

  return (
    <div className="space-y-4">
      <div className="hd-card flex flex-wrap items-center justify-between gap-2 p-4">
        <div>
          <h2 className="text-sm font-semibold">Agents &amp; Engineers ({agentsQuery.data?.length ?? 0})</h2>
          <p className="text-xs text-[var(--text-secondary)]">Branch-scoped field engineer directory</p>
        </div>
        <button type="button" onClick={handleImportFsm} className="hd-btn hd-btn-primary text-xs">
          Sync from ERPNext Employees
        </button>
      </div>

      <form onSubmit={handleAdd} className="hd-card grid grid-cols-1 gap-2.5 p-4 md:grid-cols-5">
        <Field label="Name" required>
          <input type="text" className="hd-input" placeholder="Name" value={name} onChange={e => setName(e.target.value)} />
        </Field>
        <input type="text" className="hd-input" placeholder="Role" value={role} onChange={e => setRole(e.target.value)} />
        <input type="tel" className="hd-input" placeholder="Phone" value={phone} onChange={e => setPhone(e.target.value)} />
        <input type="email" className="hd-input" placeholder="Email" value={email} onChange={e => setEmail(e.target.value)} />
        <button type="submit" className="hd-btn hd-btn-primary">
          Add Engineer
        </button>
      </form>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {(agentsQuery.data ?? []).map(a => (
          <div key={a.name} className="hd-card p-3.5 text-xs space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-semibold">{a.name}</div>
                <div className="text-[var(--text-secondary)]">{a.role}</div>
              </div>
              <button
                type="button"
                onClick={() => void handleIgnoreToggle(a.name, false)}
                className="text-[11px] text-[var(--text-secondary)] hover:text-[var(--text-danger)]"
              >
                Ignore
              </button>
            </div>
            {(a.phone || a.email) && (
              <div className="text-[var(--text-secondary)]">
                {a.phone} {a.email ? `· ${a.email}` : ''}
              </div>
            )}
          </div>
        ))}
      </div>

      {ignoredNames.length > 0 && (
        <div className="hd-card p-4 text-xs space-y-2">
          <div className="font-semibold text-[var(--text-secondary)]">Ignored Names</div>
          <div className="flex flex-wrap gap-2">
            {ignoredNames.map(n => (
              <button
                key={n}
                type="button"
                onClick={() => void handleIgnoreToggle(n, true)}
                className="hd-btn text-xs py-1"
              >
                Restore {n}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function ReportsView() {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const ticketsQuery = useQuery({
    queryKey: [branchId, 'tickets-list'],
    queryFn: () => apiFetch<TicketEntry[]>(reqCtx, '/tickets.json'),
    enabled: Boolean(branchId),
  });

  const handleImportHistory = async (remove = false) => {
    try {
      const res = await apiFetch<{ success: boolean; added?: number; removed?: number; error?: string }>(
        reqCtx,
        '/import-fsm.json',
        {
          method: 'POST',
          body: JSON.stringify(remove ? { remove: true } : { pages: 3 }),
        },
      );
      await qc.invalidateQueries({ queryKey: [branchId] });
      notify(
        remove
          ? `Removed ${res.removed ?? 0} imported historical ticket(s)`
          : res.success
            ? `Imported ${res.added ?? 0} historical work order(s)`
            : res.error ?? 'Import failed',
        res.success ? 'ok' : 'err',
      );
    } catch (err) {
      notify(err instanceof ApiError ? err.message : 'FSM history action failed', 'err');
    }
  };

  const rows = ticketsQuery.data ?? [];
  const byStatus = rows.reduce<Record<string, number>>((acc, t) => {
    const k = t.zoho?.status === 'draft' ? 'draft' : t.local_status;
    acc[k] = (acc[k] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="space-y-4">
      <div className="hd-card flex flex-wrap items-center justify-between gap-2 p-4">
        <div className="text-sm font-semibold">CSV Exports &amp; Historical Sync</div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void apiDownloadBlob(reqCtx, '/export.csv?type=tickets', 'tickets_export.csv')}
            className="hd-btn hd-btn-primary text-xs"
          >
            Export Tickets CSV
          </button>
          <button type="button" onClick={() => void handleImportHistory(false)} className="hd-btn text-xs">
            Import FSM History
          </button>
          <button type="button" onClick={() => void handleImportHistory(true)} className="hd-btn hd-btn-danger text-xs">
            Remove Imported History
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <div className="hd-card p-3.5">
          <div className="text-[11px] text-[var(--text-secondary)]">Total Branch Tickets</div>
          <div className="mt-1 text-lg font-semibold text-[var(--accent)]">{rows.length}</div>
        </div>
        {Object.entries(byStatus).map(([k, count]) => (
          <div key={k} className="hd-card p-3.5">
            <div className="text-[11px] uppercase text-[var(--text-secondary)]">{k}</div>
            <div className="mt-1 text-lg font-semibold text-[var(--accent)]">{count}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function SettingsNoticeView() {
  const { branchId, activeBranch, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const settingsQuery = useQuery({
    queryKey: [branchId, 'safe-settings'],
    queryFn: () =>
      apiFetch<{
        success: boolean;
        branchId: string;
        message: string;
        settings: Array<{ name: string; value: string }>;
      }>(reqCtx, '/api/settings'),
    enabled: Boolean(branchId),
  });

  const handleRefreshMaster = async () => {
    await apiFetch(reqCtx, '/fsm-data.json?refresh=1');
    await qc.invalidateQueries({ queryKey: [branchId, 'fsm-data'] });
    notify('Master cache refreshed');
  };

  const data = settingsQuery.data;

  return (
    <div className="hd-card max-w-2xl p-5 space-y-4">
      <div>
        <h2 className="text-sm font-semibold">Environment &amp; Integration Status</h2>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Non-secret operational configuration for {activeBranch?.branchName ?? activeBranch?.branchCode ?? 'this branch'}.
        </p>
      </div>

      {data && (
        <div className="space-y-3 text-xs">
          <div className="rounded-lg bg-[var(--bg-secondary)] p-3">
            <div className="text-[var(--text-secondary)]">Policy</div>
            <div className="font-medium mt-0.5">{data.message}</div>
          </div>
          {data.settings.length > 0 && (
            <dl className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {data.settings.map(item => (
                <div key={item.name} className="rounded-lg bg-[var(--bg-secondary)] p-3">
                  <dt className="text-[var(--text-secondary)]">{item.name}</dt>
                  <dd className="font-semibold mt-0.5">{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}

      <button type="button" onClick={handleRefreshMaster} className="hd-btn hd-btn-primary text-xs">
        Refresh Master Data Cache
      </button>
    </div>
  );
}
