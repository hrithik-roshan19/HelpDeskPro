import { RequiredIndicator } from '../components/ui/Primitives.tsx';
import React, { useEffect, useState } from 'react';
import { apiFetch } from '../lib/api.ts';

const STAR_LABELS: Record<number, string> = {
  1: '1 — Very poor',
  2: '2 — Poor',
  3: '3 — Average',
  4: '4 — Good',
  5: '5 — Excellent',
};

export function PublicFeedbackView({ token }: { token: string }) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [already, setAlready] = useState(false);
  const [done, setDone] = useState(false);
  const [ticketInfo, setTicketInfo] = useState<{
    ticket_no?: string;
    company?: string;
    summary?: string;
    engineer?: string;
    service?: string;
  } | null>(null);

  const [overall, setOverall] = useState(0);
  const [engineerRating, setEngineerRating] = useState(0);
  const [resolved, setResolved] = useState<'yes' | 'partly' | 'no' | ''>('');
  const [comments, setComments] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitErr, setSubmitErr] = useState<string | null>(null);

  useEffect(() => {
    if (!token.trim()) {
      setError('This feedback link is not valid.');
      setLoading(false);
      return;
    }
    apiFetch<{
      success: boolean;
      already?: boolean;
      error?: string;
      ticket_no?: string;
      company?: string;
      summary?: string;
      engineer?: string;
      service?: string;
    }>({ token: null, branchId: null }, `/feedback-data.json?t=${encodeURIComponent(token)}`)
      .then(data => {
        if (!data.success) {
          setAlready(Boolean(data.already));
          setError(data.error ?? 'This feedback link is unavailable.');
        } else {
          setTicketInfo(data);
        }
      })
      .catch(() => setError('Could not load feedback details.'))
      .finally(() => setLoading(false));
  }, [token]);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitErr(null);
    if (overall < 1 || overall > 5) {
      setSubmitErr('Please select an overall star rating.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ success: boolean; error?: string }>(
        { token: null, branchId: null },
        '/feedback-submit',
        {
          method: 'POST',
          body: JSON.stringify({
            t: token,
            overall,
            engineer: engineerRating,
            resolved,
            comments,
            engineer_name: ticketInfo?.engineer ?? '',
          }),
        },
      );
      if (!res.success) {
        setSubmitErr(res.error ?? 'Could not save feedback.');
      } else {
        setDone(true);
      }
    } catch {
      setSubmitErr('Network error while saving feedback.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f5f5f3] pb-12">
      <div className="bg-[var(--accent)] px-5 py-4 text-white">
        <div className="mx-auto max-w-lg">
          <h1 className="text-[17px] font-medium">Dreamzcraft Infomatics</h1>
          <p className="text-xs opacity-90">How did we do?</p>
        </div>
      </div>

      <div className="mx-auto max-w-lg p-4">
        {loading && <div className="hd-card p-6 text-center text-sm text-[var(--text-secondary)]">Loading…</div>}

        {!loading && error && (
          <div className="hd-card p-8 text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--accent-soft)] text-xl text-[var(--accent)]">
              {already ? '✓' : '!'}
            </div>
            <p className="text-sm font-medium">{error}</p>
          </div>
        )}

        {!loading && done && (
          <div className="hd-card p-8 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--accent-soft)] text-2xl text-[var(--accent)]">
              ✓
            </div>
            <h2 className="text-base font-semibold">Thank you for your feedback!</h2>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              Your response has been recorded for ticket {ticketInfo?.ticket_no}.
            </p>
          </div>
        )}

        {!loading && !error && !done && ticketInfo && (
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="hd-card p-4 text-xs text-[var(--text-secondary)] space-y-1">
              <div>
                Ticket: <strong className="text-[var(--text-primary)]">{ticketInfo.ticket_no}</strong>
                {ticketInfo.company ? ` · ${ticketInfo.company}` : ''}
              </div>
              {ticketInfo.summary && <div>{ticketInfo.summary}</div>}
              {ticketInfo.engineer && <div>Engineer: {ticketInfo.engineer}</div>}
            </div>

            <div className="hd-card p-4 space-y-5">
              <div>
                <label className="block text-sm font-medium mb-2">Overall service experience <RequiredIndicator /></label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setOverall(n)}
                      aria-label={`Rate overall ${n} stars`}
                      className={[
                        'flex-1 rounded-lg border py-2.5 text-xl transition-colors',
                        n <= overall
                          ? 'border-[#f0d08a] bg-[#fffaf0] text-[#f0a500]'
                          : 'border-[var(--border)] bg-white text-[#d6d6d2]',
                      ].join(' ')}
                    >
                      ★
                    </button>
                  ))}
                </div>
                <div className="mt-1 text-xs text-[var(--text-secondary)] min-h-[16px]">
                  {overall ? STAR_LABELS[overall] : ''}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">
                  Engineer rating <span className="text-xs font-normal text-[var(--text-secondary)]">(optional)</span>
                </label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setEngineerRating(n)}
                      aria-label={`Rate engineer ${n} stars`}
                      className={[
                        'flex-1 rounded-lg border py-2.5 text-xl transition-colors',
                        n <= engineerRating
                          ? 'border-[#f0d08a] bg-[#fffaf0] text-[#f0a500]'
                          : 'border-[var(--border)] bg-white text-[#d6d6d2]',
                      ].join(' ')}
                    >
                      ★
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium mb-2">Was the issue resolved?</label>
                <div className="flex gap-2">
                  {(
                    [
                      ['yes', 'Yes, fully'],
                      ['partly', 'Partly'],
                      ['no', 'No'],
                    ] as const
                  ).map(([val, lbl]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => setResolved(val)}
                      className={[
                        'flex-1 rounded-lg border py-2.5 text-xs font-medium',
                        resolved === val
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent-dark)]'
                          : 'border-[var(--border)] bg-white text-[var(--text-primary)]',
                      ].join(' ')}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="pub-fb-comments" className="block text-sm font-medium mb-1">
                  Additional comments
                </label>
                <textarea
                  id="pub-fb-comments"
                  className="hd-textarea min-h-[90px]"
                  value={comments}
                  onChange={e => setComments(e.target.value)}
                  placeholder="Share what went well or what we could improve..."
                />
              </div>

              {submitErr && <p className="text-xs text-[var(--text-danger)]">{submitErr}</p>}

              <button type="submit" disabled={submitting} className="hd-btn hd-btn-primary w-full py-3 text-sm">
                {submitting ? 'Submitting…' : 'Submit Feedback'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
