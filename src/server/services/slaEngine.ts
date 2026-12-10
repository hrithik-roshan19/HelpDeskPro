import type { PrismaClient } from '../../generated/prisma/client.ts';
import { NotFoundError } from '../errors.ts';

export type BusinessHourRow = {
  dayOfWeek: number; // 0=Sun..6=Sat
  startTime: string; // HH:MM
  endTime: string;   // HH:MM
  isWorking: boolean;
};

export type SlaCalendarContext = {
  businessHoursOnly: boolean;
  businessHours: BusinessHourRow[];
  holidayDates: Set<string>; // YYYY-MM-DD in Asia/Kolkata
};

const IST_OFFSET_MS = 330 * 60 * 1000; // +05:30 fixed offset (India has no DST)

function toIstVirtual(utc: Date): Date {
  return new Date(utc.getTime() + IST_OFFSET_MS);
}

function parseHhMmMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return (h ?? 0) * 60 + (m ?? 0);
}

function istDateKey(istVirtual: Date): string {
  return istVirtual.toISOString().slice(0, 10);
}

function getWorkingWindowMsForIstDay(
  istDayMidnightVirtualMs: number,
  ctx: SlaCalendarContext,
): { startMs: number; endMs: number } | null {
  const d = new Date(istDayMidnightVirtualMs);
  const dateKey = istDateKey(d);
  if (ctx.holidayDates.has(dateKey)) return null;
  const dow = d.getUTCDay();
  const row = ctx.businessHours.find(h => h.dayOfWeek === dow);
  if (!row || !row.isWorking) return null;
  const startMin = parseHhMmMinutes(row.startTime);
  const endMin = parseHhMmMinutes(row.endTime);
  if (endMin <= startMin) return null;
  return {
    startMs: istDayMidnightVirtualMs + startMin * 60_000,
    endMs: istDayMidnightVirtualMs + endMin * 60_000,
  };
}

export function addBusinessMilliseconds(
  startUtc: Date,
  durationMs: number,
  ctx: SlaCalendarContext,
): Date {
  if (durationMs <= 0) return new Date(startUtc.getTime());
  if (!ctx.businessHoursOnly) {
    return new Date(startUtc.getTime() + durationMs);
  }

  let cursorVirtualMs = toIstVirtual(startUtc).getTime();
  let remaining = durationMs;
  let guardDays = 0;

  while (remaining > 0 && guardDays < 730) {
    guardDays += 1;
    const dayStartVirtual = Date.UTC(
      new Date(cursorVirtualMs).getUTCFullYear(),
      new Date(cursorVirtualMs).getUTCMonth(),
      new Date(cursorVirtualMs).getUTCDate(),
    );
    const window = getWorkingWindowMsForIstDay(dayStartVirtual, ctx);
    if (window && cursorVirtualMs < window.endMs) {
      const effectiveStart = Math.max(cursorVirtualMs, window.startMs);
      const available = window.endMs - effectiveStart;
      if (available >= remaining) {
        return new Date(effectiveStart + remaining - IST_OFFSET_MS);
      }
      remaining -= available;
    }
    cursorVirtualMs = dayStartVirtual + 24 * 60 * 60 * 1000;
  }

  return new Date(cursorVirtualMs - IST_OFFSET_MS);
}

export function computeElapsedBusinessMilliseconds(
  startUtc: Date,
  endUtc: Date,
  ctx: SlaCalendarContext,
): number {
  if (endUtc.getTime() <= startUtc.getTime()) return 0;
  if (!ctx.businessHoursOnly) {
    return endUtc.getTime() - startUtc.getTime();
  }

  const startVirtualMs = toIstVirtual(startUtc).getTime();
  const endVirtualMs = toIstVirtual(endUtc).getTime();
  let dayStartVirtual = Date.UTC(
    new Date(startVirtualMs).getUTCFullYear(),
    new Date(startVirtualMs).getUTCMonth(),
    new Date(startVirtualMs).getUTCDate(),
  );

  let total = 0;
  let guardDays = 0;
  while (dayStartVirtual < endVirtualMs && guardDays < 730) {
    guardDays += 1;
    const window = getWorkingWindowMsForIstDay(dayStartVirtual, ctx);
    if (window) {
      const overlapStart = Math.max(startVirtualMs, window.startMs);
      const overlapEnd = Math.min(endVirtualMs, window.endMs);
      if (overlapEnd > overlapStart) {
        total += overlapEnd - overlapStart;
      }
    }
    dayStartVirtual += 24 * 60 * 60 * 1000;
  }
  return total;
}

export async function loadBranchSlaCalendar(
  prisma: PrismaClient,
  branchId: bigint,
  businessHoursOnly: boolean,
): Promise<SlaCalendarContext> {
  const [hours, holidays] = await Promise.all([
    prisma.businessHour.findMany({ where: { branchId }, orderBy: { dayOfWeek: 'asc' } }),
    prisma.erpnextHoliday.findMany({ where: { branchId, isDeleted: false }, select: { holidayDate: true } }),
  ]);

  const fallbackHours: BusinessHourRow[] = hours.length
    ? hours
    : Array.from({ length: 7 }, (_, d) => ({
        dayOfWeek: d,
        startTime: '09:30',
        endTime: '18:00',
        isWorking: d >= 1 && d <= 6,
      }));

  return {
    businessHoursOnly,
    businessHours: fallbackHours,
    holidayDates: new Set(holidays.map(h => h.holidayDate.toISOString().slice(0, 10))),
  };
}

export function computeSlaMetrics(input: {
  now: Date;
  createdAt: Date;
  resolutionDueAt: Date;
  resolvedAt?: Date | null;
  status: string;
  holdStartedAt?: Date | null;
  customerHoldMs: bigint;
  resolutionTargetMs: number;
  calendar: SlaCalendarContext;
}): {
  slaStatus: 'On track' | 'At risk' | 'Breached' | 'Met';
  consumedMs: number;
  remainingMs: number;
  elapsedPct: number;
} {
  const effectiveNow =
    input.status === 'Resolved' || input.status === 'Closed'
      ? input.resolvedAt ?? input.now
      : input.status === 'On Hold: Customer' && input.holdStartedAt
        ? input.holdStartedAt
        : input.now;

  const rawElapsed = computeElapsedBusinessMilliseconds(input.createdAt, effectiveNow, input.calendar);
  const pausedMs = Number(input.customerHoldMs);
  const consumedMs = Math.max(0, rawElapsed - pausedMs);
  const remainingMs = Math.max(0, input.resolutionTargetMs - consumedMs);
  const elapsedPct = input.resolutionTargetMs > 0 ? (consumedMs / input.resolutionTargetMs) * 100 : 0;

  if (input.status === 'Resolved' || input.status === 'Closed') {
    const met = effectiveNow.getTime() <= input.resolutionDueAt.getTime();
    return { slaStatus: met ? 'Met' : 'Breached', consumedMs, remainingMs, elapsedPct };
  }

  if (effectiveNow.getTime() > input.resolutionDueAt.getTime() || elapsedPct > 100) {
    return { slaStatus: 'Breached', consumedMs, remainingMs: 0, elapsedPct };
  }
  if (elapsedPct >= 75) {
    return { slaStatus: 'At risk', consumedMs, remainingMs, elapsedPct };
  }
  return { slaStatus: 'On track', consumedMs, remainingMs, elapsedPct };
}

export async function recalculateSlaForPriority(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    newPriority: 'P1' | 'P2' | 'P3' | 'P4';
    reason: string;
    actorId: bigint | null;
    actorRef: string;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async tx => {
    const ticket = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');

    const policy = await tx.slaPolicy.findFirst({
      where: { branchId: input.branchId, priority: input.newPriority, isDeleted: false, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
    });
    if (!policy) throw new NotFoundError(`No active SLA policy found for priority ${input.newPriority}`);

    const calendar = await loadBranchSlaCalendar(prisma, input.branchId, policy.businessHoursOnly);
    const origin = ticket.createdAtUtc ?? ticket.createdAt;
    const holdMs = Number(ticket.customerHoldMs);
    const respMs = Math.round(Number(policy.responseHrs) * 3600_000) + holdMs;
    const resoMs = Math.round(Number(policy.resolutionHrs) * 3600_000) + holdMs;

    const responseDueAt = addBusinessMilliseconds(origin, respMs, calendar);
    const resolutionDueAt = addBusinessMilliseconds(origin, resoMs, calendar);
    const metrics = computeSlaMetrics({
      now,
      createdAt: origin,
      resolutionDueAt,
      resolvedAt: ticket.resolvedAt,
      status: ticket.localStatus ?? 'New',
      holdStartedAt: ticket.holdStartedAt,
      customerHoldMs: ticket.customerHoldMs,
      resolutionTargetMs: Math.round(Number(policy.resolutionHrs) * 3600_000),
      calendar,
    });

    const prevPriority = ticket.priority ?? 'P3';
    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        priority: input.newPriority,
        slaPolicyId: policy.id,
        responseDueAt,
        resolutionDueAt,
        slaStatus: metrics.slaStatus,
        slaSnapshot: {
          policyId: policy.id.toString(),
          policyName: policy.policyName,
          priority: policy.priority,
          responseHrs: policy.responseHrs.toString(),
          resolutionHrs: policy.resolutionHrs.toString(),
          businessHoursOnly: policy.businessHoursOnly,
        },
        updatedBy: input.actorId,
      },
    });

    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'priority_change',
        activityType: 'System',
        isPublic: false,
        userId: input.actorId,
        actorRef: input.actorRef,
        fromStatus: prevPriority,
        toStatus: input.newPriority,
        note: `Priority changed from ${prevPriority} to ${input.newPriority} (${input.reason}). SLA recalculated from original creation time.`,
        metadata: {
          prevPriority,
          newPriority: input.newPriority,
          reason: input.reason,
          responseDueAt: responseDueAt.toISOString(),
          resolutionDueAt: resolutionDueAt.toISOString(),
        },
        atUtc: now,
      },
    });

    return updated;
  });
}

export async function previewSlaDeadlines(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    priority: 'P1' | 'P2' | 'P3' | 'P4';
    amcContractId?: bigint | null;
    now?: Date;
  },
) {
  const origin = input.now ?? new Date();
  let policy: {
    id: bigint;
    policyName: string;
    priority: string;
    responseHrs: unknown;
    resolutionHrs: unknown;
    businessHoursOnly: boolean;
  } | null = null;

  if (input.amcContractId) {
    const contract = await prisma.contract.findFirst({
      where: { id: input.amcContractId, branchId: input.branchId, isDeleted: false },
      include: { slaPolicy: true },
    });
    if (contract?.slaPolicy && !contract.slaPolicy.isDeleted && contract.slaPolicy.isActive && contract.slaPolicy.priority === input.priority) {
      policy = contract.slaPolicy;
    }
  }

  if (!policy) {
    policy = await prisma.slaPolicy.findFirst({
      where: { branchId: input.branchId, priority: input.priority, isDeleted: false, isActive: true },
      orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
    });
  }

  if (!policy) {
    throw new NotFoundError(`No active SLA policy found for priority ${input.priority}`);
  }

  const calendar = await loadBranchSlaCalendar(prisma, input.branchId, policy.businessHoursOnly);
  const responseDueAt = addBusinessMilliseconds(origin, Math.round(Number(policy.responseHrs) * 3600_000), calendar);
  const resolutionDueAt = addBusinessMilliseconds(origin, Math.round(Number(policy.resolutionHrs) * 3600_000), calendar);

  return {
    policyId: policy.id.toString(),
    policyName: policy.policyName,
    priority: policy.priority,
    businessHoursOnly: policy.businessHoursOnly,
    responseHrs: Number(policy.responseHrs),
    resolutionHrs: Number(policy.resolutionHrs),
    responseDueAt: responseDueAt.toISOString(),
    resolutionDueAt: resolutionDueAt.toISOString(),
  };
}
