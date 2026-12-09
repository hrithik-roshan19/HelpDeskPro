import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { NavViewId } from './AppShell.tsx';

type SearchResults = {
  tickets: Array<{ id: string; ticketNumber: string | null; localId: string; subject: string | null; localStatus: string | null }>;
  customers: Array<{ id: string; erpnextId: string | null; name: string; status: string }>;
  contacts: Array<{ id: string; name: string | null; phone: string | null }>;
  sites: Array<{ id: string; siteCode: string | null; siteName: string | null; zone: string | null }>;
  assets: Array<{ id: string; assetCode: string | null; label: string; serialNumber: string | null }>;
  contracts: Array<{ id: string; contractCode: string | null; title: string | null; kind: string }>;
  engineers: Array<{ id: string; displayName: string; baseZone: string | null }>;
};

export function GlobalSearchModal(props: {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: NavViewId, ticketId?: string) => void;
}) {
  const { branchId, reqCtx } = useAuth();
  const [rawQuery, setRawQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (props.open) {
      setTimeout(() => inputRef.current?.focus(), 20);
    } else {
      setRawQuery('');
      setDebounced('');
      setActiveIndex(0);
    }
  }, [props.open]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(rawQuery.trim()), 200);
    return () => clearTimeout(t);
  }, [rawQuery]);

  const searchQ = useQuery({
    queryKey: [branchId, 'global-search', debounced],
    queryFn: () => apiFetch<{ results: SearchResults }>(reqCtx, `/api/search?q=${encodeURIComponent(debounced)}`),
    enabled: props.open && debounced.length >= 1,
  });

  if (!props.open) return null;

  const r = searchQ.data?.results;
  const flat: Array<{ group: string; label: string; sub: string; view: NavViewId; ticketId?: string }> = [];
  for (const t of r?.tickets ?? []) {
    flat.push({ group: 'Tickets', label: `${t.ticketNumber ?? t.localId} — ${t.subject ?? ''}`, sub: t.localStatus ?? '', view: 'native-tickets', ticketId: t.id });
  }
  for (const c of r?.customers ?? []) {
    flat.push({ group: 'Customers', label: c.name, sub: `${c.erpnextId ?? ''} • ${c.status}`, view: 'customers' });
  }
  for (const ct of r?.contacts ?? []) {
    flat.push({ group: 'Contacts', label: ct.name ?? 'Contact', sub: ct.phone ?? '', view: 'contacts' });
  }
  for (const s of r?.sites ?? []) {
    flat.push({ group: 'Sites', label: `${s.siteCode ?? ''} ${s.siteName ?? ''}`, sub: s.zone ?? '', view: 'sites' });
  }
  for (const a of r?.assets ?? []) {
    flat.push({ group: 'Assets', label: `${a.assetCode ?? ''} ${a.label}`, sub: a.serialNumber ?? '', view: 'assets' });
  }
  for (const m of r?.contracts ?? []) {
    flat.push({ group: 'AMC Contracts', label: `${m.contractCode ?? ''} ${m.title ?? ''}`, sub: m.kind, view: 'amc-contracts' });
  }
  for (const e of r?.engineers ?? []) {
    flat.push({ group: 'Engineers', label: e.displayName, sub: e.baseZone ?? '', view: 'engineers' });
  }

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      props.onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(i => (flat.length ? (i + 1) % flat.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(i => (flat.length ? (i - 1 + flat.length) % flat.length : 0));
    } else if (e.key === 'Enter' && flat[activeIndex]) {
      e.preventDefault();
      const item = flat[activeIndex]!;
      props.onNavigate(item.view, item.ticketId);
      props.onClose();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/45 p-4 pt-16"
      role="dialog"
      aria-modal="true"
      aria-label="Global Search"
      onClick={e => { if (e.target === e.currentTarget) props.onClose(); }}
    >
      <div className="hd-card w-full max-w-xl p-4 shadow-[var(--shadow-md)] space-y-3" onKeyDown={onKeyDown}>
        <div className="flex items-center gap-2">
          <input
            ref={inputRef}
            className="hd-input"
            placeholder="Search tickets, customers, contacts, sites, assets, AMCs, engineers… (Esc to close)"
            value={rawQuery}
            onChange={e => { setRawQuery(e.target.value); setActiveIndex(0); }}
            aria-label="Global Search Input"
          />
          <button type="button" className="hd-btn text-xs" onClick={props.onClose}>Esc</button>
        </div>

        <div className="max-h-80 overflow-y-auto text-xs space-y-1">
          {searchQ.isFetching && <div className="py-3 text-center text-[var(--text-secondary)]">Searching…</div>}
          {!searchQ.isFetching && debounced && flat.length === 0 && (
            <div className="py-4 text-center text-[var(--text-secondary)]">No matching records found for “{debounced}”.</div>
          )}
          {flat.map((item, idx) => (
            <button
              key={`${item.group}-${idx}`}
              type="button"
              onClick={() => { props.onNavigate(item.view, item.ticketId); props.onClose(); }}
              className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left ${
                idx === activeIndex ? 'bg-[var(--bg-info)] text-[var(--accent)]' : 'hover:bg-[var(--bg-secondary)]'
              }`}
            >
              <div>
                <span className="mr-2 rounded bg-[var(--bg-tertiary)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--text-secondary)]">
                  {item.group}
                </span>
                <span className="font-medium">{item.label}</span>
              </div>
              <span className="text-[11px] text-[var(--text-secondary)] mono">{item.sub}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
