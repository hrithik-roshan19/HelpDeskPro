import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';

export type ComboboxOption = {
  value: string;
  label: string;
  sublabel?: string;
  badge?: string;
  keywords?: string;
};

export function SearchableCombobox(props: {
  id?: string;
  ariaLabel?: string;
  value: string;
  onChange: (value: string) => void;
  options: ComboboxOption[];
  placeholder?: string;
  emptyText?: string;
  disabled?: boolean;
  required?: boolean;
  maxVisible?: number;
  clearOnSelect?: boolean;
}) {
  const {
    id,
    ariaLabel,
    value,
    onChange,
    options,
    placeholder = 'Search or select...',
    emptyText = 'No matching options found.',
    disabled = false,
    required = false,
    maxVisible = 80,
    clearOnSelect = false,
  } = props;

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const containerRef = useRef<HTMLDivElement>(null);

  const selected = useMemo(
    () => (value ? options.find(o => o.value === value) ?? null : null),
    [options, value],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options.slice(0, maxVisible);
    return options
      .filter(o =>
        `${o.label} ${o.sublabel ?? ''} ${o.badge ?? ''} ${o.keywords ?? ''}`
          .toLowerCase()
          .includes(q),
      )
      .slice(0, maxVisible);
  }, [options, query, maxVisible]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const handleSelect = (val: string) => {
    onChange(val);
    setOpen(false);
    setQuery('');
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="relative flex items-center">
        <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--text-secondary)]" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-required={required ? 'true' : undefined}
          required={required && !value}
          disabled={disabled}
          className="hd-input pl-8 pr-12 text-xs"
          placeholder={selected && !clearOnSelect ? selected.label : placeholder}
          value={open ? query : selected && !clearOnSelect ? selected.label : ''}
          onFocus={() => {
            if (!disabled) {
              setQuery('');
              setOpen(true);
            }
          }}
          onClick={() => {
            if (!disabled && !open) {
              setQuery('');
              setOpen(true);
            }
          }}
          onChange={e => {
            setQuery(e.target.value);
            if (!open) setOpen(true);
          }}
          onKeyDown={e => {
            if (e.key === 'Escape') {
              setOpen(false);
              setQuery('');
            } else if (e.key === 'Enter' && open && filtered.length > 0) {
              e.preventDefault();
              handleSelect(filtered[0]!.value);
            }
          }}
        />
        {value && !clearOnSelect && !disabled && (
          <button
            type="button"
            aria-label={`Clear ${ariaLabel ?? 'selection'}`}
            className="absolute right-7 rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            onClick={() => {
              onChange('');
              setQuery('');
            }}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          aria-label={`Toggle ${ariaLabel ?? 'options'}`}
          className="absolute right-2 rounded p-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          onClick={() => !disabled && setOpen(v => !v)}
        >
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </div>

      {open && !disabled && (
        <ul
          role="listbox"
          aria-label={ariaLabel ? `${ariaLabel} options` : 'Options'}
          className="absolute z-30 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-[var(--border)] bg-[var(--bg-primary)] py-1 shadow-lg"
        >
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[var(--text-secondary)]">{emptyText}</li>
          ) : (
            filtered.map(opt => {
              const isSelected = opt.value === value && !clearOnSelect;
              return (
                <li
                  key={opt.value}
                  role="option"
                  aria-selected={isSelected}
                  className={[
                    'cursor-pointer px-3 py-1.5 text-xs flex items-center justify-between gap-2 hover:bg-[var(--accent-light)]/50',
                    isSelected ? 'bg-[var(--accent-light)] font-semibold text-[var(--accent-dark)]' : 'text-[var(--text-primary)]',
                  ].join(' ')}
                  onMouseDown={e => {
                    e.preventDefault();
                    handleSelect(opt.value);
                  }}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate">{opt.label}</div>
                    {opt.sublabel && (
                      <div className="truncate text-[10px] text-[var(--text-secondary)]">{opt.sublabel}</div>
                    )}
                  </div>
                  {opt.badge && (
                    <span className="shrink-0 rounded bg-[var(--bg-secondary)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                      {opt.badge}
                    </span>
                  )}
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}
