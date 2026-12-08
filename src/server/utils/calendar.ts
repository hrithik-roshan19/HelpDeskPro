const IST_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kolkata',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const IST_OFFSET = '+05:30';

export function istDateString(date: Date = new Date()): string {
  return IST_FORMATTER.format(date);
}

export function parseCalendarDate(value: string): Date {
  const trimmed = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  const d = new Date(`${trimmed}T00:00:00.000Z`);
  if (!Number.isFinite(d.valueOf()) || d.toISOString().slice(0, 10) !== trimmed) {
    throw new Error(`Invalid calendar date: ${value}`);
  }
  return d;
}

export function formatDateOnly(d: Date | null | undefined): string {
  if (!d) return '';
  return d.toISOString().slice(0, 10);
}

export function formatUtcIso(d: Date | null | undefined): string | null {
  return d ? d.toISOString() : null;
}

export function parseTimestampToUtc(value: string): Date | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const d = new Date(trimmed);
  return Number.isFinite(d.valueOf()) ? d : null;
}

export function istDayBoundsUtc(dateStr: string): { startUtc: Date; endUtc: Date } {
  parseCalendarDate(dateStr);
  const startUtc = new Date(`${dateStr}T00:00:00.000${IST_OFFSET}`);
  const endUtc = new Date(`${dateStr}T23:59:59.999${IST_OFFSET}`);
  return { startUtc, endUtc };
}

export function istLocalSlotToUtc(dateStr: string, hhmm: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || !/^\d{2}:\d{2}$/.test(hhmm)) {
    return null;
  }
  const d = new Date(`${dateStr}T${hhmm}:00.000${IST_OFFSET}`);
  return Number.isFinite(d.valueOf()) ? d : null;
}

export function slaHours(sla: string | null | undefined): number {
  if (!sla) return 8;
  const m = /(\d+)\s*hr/i.exec(sla);
  return m ? Math.max(1, Number(m[1])) : 8;
}

export function slaDueAt(createdAtUtc: Date | null | undefined, sla: string | null | undefined): Date | null {
  if (!createdAtUtc) return null;
  return new Date(createdAtUtc.getTime() + slaHours(sla) * 3600_000);
}
