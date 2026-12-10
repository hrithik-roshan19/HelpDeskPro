import React, { useEffect } from 'react';

export type BadgeTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'urgent';

export function RequiredIndicator() {
  return <span className="ml-1 font-semibold text-[#dc2626]" aria-hidden="true">*</span>;
}

export function Field(props: { label: string; required?: boolean; children: React.ReactElement<{ required?: boolean; "aria-required"?: boolean }> }) {
  return <label className="block min-w-0">
    <span className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">{props.label}{props.required && <RequiredIndicator />}</span>
    {React.cloneElement(props.children, { required: props.required, 'aria-required': props.required })}
  </label>;
}

export function FormLabel(props: { htmlFor?: string; children: React.ReactNode; required?: boolean; className?: string }) {
  return <label htmlFor={props.htmlFor} className={`block text-xs font-medium text-[var(--text-secondary)] mb-1 ${props.className ?? ''}`}>
    {props.children}{props.required && <RequiredIndicator />}
  </label>;
}

export function formatInr(value: number | string | null | undefined, options?: Intl.NumberFormatOptions): string {
  const numeric = typeof value === 'string' ? Number(value) : value;
  if (numeric === null || numeric === undefined || !Number.isFinite(numeric)) return '₹0.00';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2, maximumFractionDigits: 2, ...options }).format(numeric);
}

const BADGE_CLASSES: Record<BadgeTone, string> = {
  neutral: 'bg-[var(--bg-secondary)] text-[var(--text-secondary)]',
  info: 'bg-[var(--bg-info)] text-[var(--text-info)]',
  success: 'bg-[var(--bg-success)] text-[var(--text-success)]',
  warning: 'bg-[var(--bg-warning)] text-[var(--text-warning)]',
  danger: 'bg-[var(--bg-danger)] text-[var(--text-danger)]',
  urgent: 'bg-[var(--urgent-soft)] text-[var(--urgent)]',
};

export function Badge(props: { tone?: BadgeTone; children: React.ReactNode; className?: string }) {
  const tone = props.tone ?? 'neutral';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-medium ${BADGE_CLASSES[tone]} ${props.className ?? ''}`}>
      {props.children}
    </span>
  );
}

export function PageHeader(props: {
  title: string;
  subtitle?: string;
  breadcrumbs?: string[];
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        {props.breadcrumbs && props.breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="mb-1 text-[11px] text-[var(--text-secondary)]">
            {props.breadcrumbs.join(' / ')}
          </nav>
        )}
        <h2 className="text-base font-semibold text-[var(--text-primary)]">{props.title}</h2>
        {props.subtitle && <p className="text-xs text-[var(--text-secondary)]">{props.subtitle}</p>}
      </div>
      {props.actions && <div className="flex flex-wrap items-center gap-2">{props.actions}</div>}
    </div>
  );
}

export function MetricCard(props: {
  label: string;
  value: string | number;
  tone?: BadgeTone;
  onClick?: () => void;
}) {
  const content = (
    <div className="hd-card p-4 text-left transition-colors hover:border-[var(--accent)]">
      <div className="text-xs text-[var(--text-secondary)]">{props.label}</div>
      <div className="mt-1 text-2xl font-semibold mono">{props.value}</div>
    </div>
  );
  if (props.onClick) {
    return (
      <button type="button" onClick={props.onClick} className="w-full text-left">
        {content}
      </button>
    );
  }
  return content;
}

export function EmptyState(props: { title: string; description?: string; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed border-[var(--border-md)] bg-[var(--bg-secondary)] p-6 text-center">
      <div className="text-sm font-medium text-[var(--text-primary)]">{props.title}</div>
      {props.description && <p className="mt-1 text-xs text-[var(--text-secondary)]">{props.description}</p>}
      {props.action && <div className="mt-3">{props.action}</div>}
    </div>
  );
}

export function ErrorState(props: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-[var(--text-danger)] bg-[var(--bg-danger)] p-4 text-xs text-[var(--text-danger)] flex flex-wrap items-center justify-between gap-2">
      <span>{props.message}</span>
      {props.onRetry && (
        <button type="button" className="hd-btn text-xs" onClick={props.onRetry}>Retry</button>
      )}
    </div>
  );
}

export function Skeleton(props: { lines?: number }) {
  const count = props.lines ?? 4;
  return (
    <div className="space-y-2 animate-pulse" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="h-7 rounded-lg bg-[var(--bg-secondary)]" />
      ))}
    </div>
  );
}

export function Pagination(props: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
}) {
  const totalPages = Math.max(1, Math.ceil(props.total / props.pageSize));
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
      <span>
        Showing page <strong className="mono">{props.page}</strong> of <strong className="mono">{totalPages}</strong> ({props.total} records)
      </span>
      <div className="flex gap-2">
        <button type="button" className="hd-btn text-xs" disabled={props.page <= 1} onClick={() => props.onPageChange(props.page - 1)}>
          Previous
        </button>
        <button type="button" className="hd-btn text-xs" disabled={props.page >= totalPages} onClick={() => props.onPageChange(props.page + 1)}>
          Next
        </button>
      </div>
    </div>
  );
}

export function ConfirmDialog(props: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  useEffect(() => {
    if (!props.open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') props.onCancel();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [props.open, props.onCancel]);

  if (!props.open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4" role="dialog" aria-modal="true" aria-label={props.title}>
      <div className="hd-card w-full max-w-md p-5 space-y-3 shadow-[var(--shadow-md)]">
        <h3 className="text-base font-semibold">{props.title}</h3>
        <p className="text-xs text-[var(--text-secondary)]">{props.message}</p>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className="hd-btn text-xs" onClick={props.onCancel}>Cancel</button>
          <button type="button" className={`hd-btn text-xs ${props.danger ? 'hd-btn-danger' : 'hd-btn-primary'}`} onClick={props.onConfirm}>
            {props.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  );
}
