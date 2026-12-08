import React, { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';
import type { TicketEntry } from '../lib/types.ts';

export function TicketsTableView(props: {
  onSelectTicket: (localId: string) => void;
  onResumeDraft: (ticket: TicketEntry) => void;
}) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const ticketsQuery = useQuery({
    queryKey: [branchId, 'tickets-list'],
    queryFn: () => apiFetch<TicketEntry[]>(reqCtx, '/tickets.json'),
    enabled: Boolean(branchId),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (ticketsQuery.data ?? []).filter(t => {
      const isDraft = t.zoho?.status === 'draft';
      if (statusFilter === 'drafts' && !isDraft) return false;
      if (statusFilter !== 'all' && statusFilter !== 'drafts' && t.local_status !== statusFilter) return false;
      if (priorityFilter !== 'all' && t.ticket.priority !== priorityFilter) return false;
      if (!q) return true;
      return `${t.ticket.ticket_id ?? ''} ${t.ticket.company ?? ''} ${t.ticket.full_name ?? ''} ${t.ticket.summary ?? ''} ${t.ticket.assigned_agent ?? ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [ticketsQuery.data, search, statusFilter, priorityFilter]);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => (prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]));
  };

  const handleBulkDelete = async () => {
    if (!selectedIds.length) return;
    await apiFetch(reqCtx, '/ticket-delete', {
      method: 'POST',
      body: JSON.stringify({ local_ids: selectedIds, also_fsm: false }),
    });
    setSelectedIds([]);
    await qc.invalidateQueries({ queryKey: [branchId] });
    notify(`Deleted ${selectedIds.length} ticket(s)`);
  };

  return (
    <div className="space-y-3">
      <div className="hd-card flex flex-wrap items-center gap-2 p-3">
        <input
          type="text"
          aria-label="Search tickets"
          className="hd-input flex-1 min-w-[200px]"
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search ticket no, customer, contact, agent, or summary..."
        />
        <select
          aria-label="Filter by status"
          className="hd-select w-auto"
          value={statusFilter}
          onChange={e => setStatusFilter(e.target.value)}
        >
          <option value="all">All Statuses</option>
          <option value="drafts">Drafts</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="pending">Pending</option>
          <option value="completed">Completed</option>
          <option value="cancelled">Cancelled</option>
          <option value="closed">Closed</option>
        </select>
        <select
          aria-label="Filter by priority"
          className="hd-select w-auto"
          value={priorityFilter}
          onChange={e => setPriorityFilter(e.target.value)}
        >
          <option value="all">All Priorities</option>
          <option value="Critical">Critical</option>
          <option value="High">High</option>
          <option value="Medium">Medium</option>
          <option value="Low">Low</option>
        </select>
        {selectedIds.length > 0 && (
          <button type="button" onClick={handleBulkDelete} className="hd-btn hd-btn-danger text-xs">
            Delete Selected ({selectedIds.length})
          </button>
        )}
      </div>

      <div className="hd-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-xs">
            <thead className="bg-[var(--bg-secondary)] text-[var(--text-secondary)] uppercase text-[10px]">
              <tr>
                <th className="p-3 w-8">Sel</th>
                <th className="p-3">Ticket</th>
                <th className="p-3">Company / Contact</th>
                <th className="p-3">Summary</th>
                <th className="p-3">Priority</th>
                <th className="p-3">Status</th>
                <th className="p-3">Agent</th>
                <th className="p-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {filtered.map(t => {
                const isDraft = t.zoho?.status === 'draft';
                const ticketNo = t.ticket.ticket_id ?? t.local_id;
                return (
                  <tr key={t.local_id} className="hover:bg-[var(--bg-secondary)]/60">
                    <td className="p-3">
                      <input
                        type="checkbox"
                        aria-label={`Select ${ticketNo}`}
                        checked={selectedIds.includes(t.local_id)}
                        onChange={() => toggleSelect(t.local_id)}
                      />
                    </td>
                    <td className="p-3">
                      <button
                        type="button"
                        onClick={() => props.onSelectTicket(t.local_id)}
                        className="mono font-semibold text-[var(--accent)] hover:underline"
                      >
                        {ticketNo}
                      </button>
                      {t.zoho?.record_uid && (
                        <div className="mono text-[10px] text-[var(--text-secondary)]">{t.zoho.record_uid}</div>
                      )}
                    </td>
                    <td className="p-3">
                      <div className="font-medium">{t.ticket.company || '—'}</div>
                      <div className="text-[11px] text-[var(--text-secondary)]">{t.ticket.full_name}</div>
                    </td>
                    <td className="p-3 max-w-[280px] truncate">{t.ticket.summary}</td>
                    <td className="p-3">{t.ticket.priority}</td>
                    <td className="p-3">
                      <span
                        className={[
                          'rounded-full px-2 py-0.5 text-[10px] font-medium',
                          isDraft
                            ? 'bg-[var(--bg-warning)] text-[var(--text-warning)]'
                            : t.local_status === 'closed' || t.local_status === 'completed'
                              ? 'bg-[var(--bg-success)] text-[var(--text-success)]'
                              : 'bg-[var(--bg-info)] text-[var(--accent-dark)]',
                        ].join(' ')}
                      >
                        {isDraft ? 'Draft' : t.local_status}
                      </span>
                    </td>
                    <td className="p-3">{t.ticket.assigned_agent || 'Unassigned'}</td>
                    <td className="p-3 space-x-2">
                      <button
                        type="button"
                        onClick={() => props.onSelectTicket(t.local_id)}
                        className="text-[var(--accent)] font-medium hover:underline"
                      >
                        Open
                      </button>
                      {isDraft && (
                        <button
                          type="button"
                          onClick={() => props.onResumeDraft(t)}
                          className="text-[var(--text-warning)] font-medium hover:underline"
                        >
                          Resume
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-6 text-center text-[var(--text-secondary)]">
                    No matching tickets found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
