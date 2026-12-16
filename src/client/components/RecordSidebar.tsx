import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '../lib/api.ts';
import { useAuth } from '../lib/authContext.tsx';

type RecordKey = 'ticket' | 'call' | 'customer' | 'site' | 'asset' | 'amc' | 'engineer';

type SidebarPayload = {
  assignments: Array<{ id: string; userId: string; userName: string; note: string; createdAt: string }>;
  comments: Array<{ id: string; userName: string; body: string; createdAt: string }>;
  activities: Array<{ id: string; userName: string; action: string; message: string; createdAt: string }>;
  attachments: Array<{ id: string; filename: string; mimeType: string; sizeBytes: string; createdAt: string }>;
};

export function RecordSidebar({ recordKey, recordId }: { recordKey: RecordKey; recordId: string }) {
  const { branchId, reqCtx, notify } = useAuth();
  const qc = useQueryClient();
  const [commentText, setCommentText] = useState('');
  const [assignUserId, setAssignUserId] = useState('');

  const sidebarQ = useQuery({
    queryKey: [branchId, 'record-sidebar', recordKey, recordId],
    queryFn: () => apiFetch<SidebarPayload>(reqCtx, `/api/records/${recordKey}/${recordId}/sidebar`),
    enabled: Boolean(branchId && recordId),
  });

  const usersQ = useQuery({
    queryKey: [branchId, 'record-sidebar-users'],
    queryFn: () => apiFetch<{ items?: Array<{ id: string; fullName: string | null; login: string }> }>(reqCtx, '/api/admin/users'),
    enabled: Boolean(branchId),
  });

  const refresh = () => qc.invalidateQueries({ queryKey: [branchId, 'record-sidebar', recordKey, recordId] });

  const assignMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/records/${recordKey}/${recordId}/assign`, {
        method: 'POST',
        body: JSON.stringify({ userId: assignUserId }),
      }),
    onSuccess: () => {
      setAssignUserId('');
      notify('User assigned', 'ok');
      void refresh();
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const unassignMut = useMutation({
    mutationFn: (uid: string) =>
      apiFetch(reqCtx, `/api/records/${recordKey}/${recordId}/assign/${uid}`, { method: 'DELETE' }),
    onSuccess: () => void refresh(),
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const commentMut = useMutation({
    mutationFn: () =>
      apiFetch(reqCtx, `/api/records/${recordKey}/${recordId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentText }),
      }),
    onSuccess: () => {
      setCommentText('');
      notify('Comment added', 'ok');
      void refresh();
    },
    onError: (e: Error) => notify(e.message, 'err'),
  });

  const data = sidebarQ.data;
  const users = usersQ.data?.items ?? [];

  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-secondary)] p-3 space-y-3 text-xs">
      <div className="space-y-1.5">
        <div className="font-semibold text-[var(--text-primary)]">Assigned To ({data?.assignments.length ?? 0})</div>
        <div className="flex flex-wrap gap-1.5">
          {(data?.assignments ?? []).map(a => (
            <span
              key={a.id}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-primary)] border border-[var(--border)] px-2 py-0.5 text-[11px]"
            >
              {a.userName}
              <button
                type="button"
                aria-label={`Remove ${a.userName}`}
                className="text-red-600 hover:font-bold"
                onClick={() => unassignMut.mutate(a.userId)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        {users.length > 0 && (
          <div className="flex gap-1.5">
            <select
              aria-label="Assign user to record"
              className="hd-select text-[11px] flex-1"
              value={assignUserId}
              onChange={e => setAssignUserId(e.target.value)}
            >
              <option value="">+ Assign user...</option>
              {users.map(u => (
                <option key={u.id} value={u.id}>
                  {u.fullName || u.login}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="hd-btn text-[11px]"
              disabled={!assignUserId || assignMut.isPending}
              onClick={() => assignMut.mutate()}
            >
              Assign
            </button>
          </div>
        )}
      </div>

      <div className="space-y-1 border-t border-[var(--border)] pt-2">
        <div className="font-semibold text-[var(--text-primary)]">Attachments ({data?.attachments.length ?? 0})</div>
        {(data?.attachments ?? []).length === 0 ? (
          <div className="text-[11px] text-[var(--text-secondary)]">No attachments uploaded.</div>
        ) : (
          <ul className="space-y-0.5 text-[11px]">
            {(data?.attachments ?? []).map(att => (
              <li key={att.id} className="truncate">
                {att.filename}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="space-y-1.5 border-t border-[var(--border)] pt-2">
        <div className="font-semibold text-[var(--text-primary)]">Comments ({data?.comments.length ?? 0})</div>
        <div className="flex gap-1.5">
          <input
            type="text"
            aria-label="Add record comment"
            placeholder="Write an internal comment..."
            className="hd-input text-[11px] flex-1"
            value={commentText}
            onChange={e => setCommentText(e.target.value)}
          />
          <button
            type="button"
            className="hd-btn hd-btn-primary text-[11px]"
            disabled={!commentText.trim() || commentMut.isPending}
            onClick={() => commentMut.mutate()}
          >
            Post
          </button>
        </div>
        <div className="space-y-1 max-h-32 overflow-y-auto">
          {(data?.comments ?? []).map(c => (
            <div key={c.id} className="rounded bg-[var(--bg-primary)] border border-[var(--border)] p-1.5 text-[11px]">
              <div className="flex justify-between text-[var(--text-secondary)]">
                <span className="font-medium text-[var(--text-primary)]">{c.userName}</span>
                <span>{c.createdAt.slice(0, 16).replace('T', ' ')}</span>
              </div>
              <div className="mt-0.5">{c.body}</div>
            </div>
          ))}
        </div>
      </div>

      <div className="space-y-1 border-t border-[var(--border)] pt-2">
        <div className="font-semibold text-[var(--text-primary)]">Activity Log ({data?.activities.length ?? 0})</div>
        <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-[var(--text-secondary)]">
          {(data?.activities ?? []).map(act => (
            <div key={act.id}>
              <span className="font-medium text-[var(--text-primary)]">{act.action}</span>: {act.message}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
