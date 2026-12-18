import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';
import { istDateString } from '../utils/calendar.ts';

export const CALL_TYPES = ['Complaint', 'AMC Visit', 'Warranty', 'Installation', 'Inspection', 'Preventive Maintenance'] as const;
export const CALL_STATUSES = ['Pending Assignment', 'Scheduled', 'In Progress', 'Reschedule Required', 'Awaiting Material', 'Awaiting Approval', 'Completed', 'Cancelled'] as const;
export const CHARGE_LINE_TYPES = ['Visit charge', 'Special service', 'Labour', 'Travel', 'Transportation', 'Material', 'Additional visit', 'Discount'] as const;
export const APPROVAL_METHODS = ['Phone', 'WhatsApp', 'Email', 'In Person', 'Portal'] as const;

export type CallStatus = (typeof CALL_STATUSES)[number];

// Use the stored coverage decision for both immediate and deferred dispatch.
// Imported tickets may have a non-JSON payload. It cannot authorize a free visit.
export function visitTerms(ticket: { coverageType: string | null; rawPayload: string | null }) {
  if (['AMC', 'Free AMC'].includes(ticket.coverageType ?? '')) {
    return { coverage: 'AMC', chargeType: 'Free (AMC)' } as const;
  }
  if (['Warranty', 'Free Warranty'].includes(ticket.coverageType ?? '')) {
    return { coverage: 'Warranty', chargeType: 'Free (Warranty)' } as const;
  }
  let quoted = false;
  try {
    quoted = JSON.parse(ticket.rawPayload ?? '{}')?.chargeType === 'Quoted';
  } catch {
    // Legacy text-only record.
  }
  return { coverage: 'Chargeable', chargeType: quoted ? 'Quoted' : 'Visit charge' } as const;
}

const ALLOWED_CALL_MOVES: Record<CallStatus, CallStatus[]> = {
  'Pending Assignment': ['Cancelled'],
  Scheduled: ['In Progress', 'Reschedule Required', 'Awaiting Material', 'Awaiting Approval', 'Cancelled'],
  'In Progress': ['Reschedule Required', 'Awaiting Material', 'Awaiting Approval', 'Completed', 'Cancelled'],
  'Reschedule Required': ['Scheduled', 'Cancelled'],
  'Awaiting Material': ['Scheduled', 'In Progress', 'Cancelled'],
  'Awaiting Approval': ['Scheduled', 'In Progress', 'Cancelled'],
  Completed: [], // Preserves permanent terminal completion consistent with Q12
  Cancelled: [],
};

async function nextCallNumber(tx: Prisma.TransactionClient, branchId: bigint, now = new Date()): Promise<string> {
  const ist = istDateString(now);
  const scopeKey = `CALL-${ist.slice(2, 4)}${ist.slice(5, 7)}`;
  const rows = await tx.$queryRaw<Array<{ last_value: bigint }>>`
    INSERT INTO "number_sequences" ("branch_id", "scope_key", "last_value", "updated_at")
    VALUES (${branchId}, ${scopeKey}, 1, NOW())
    ON CONFLICT ("branch_id", "scope_key")
    DO UPDATE SET "last_value" = "number_sequences"."last_value" + 1, "updated_at" = NOW()
    RETURNING "last_value"
  `;
  const seq = Number(rows[0]!.last_value);
  return `${scopeKey}-${String(seq).padStart(4, '0')}`;
}

async function getDefaultTaxRate(tx: Prisma.TransactionClient | PrismaClient): Promise<number> {
  const row = await tx.appSetting.findUnique({ where: { key: 'default_tax_rate' } });
  const n = Number(row?.value ?? 18);
  return Number.isFinite(n) && n >= 0 && n <= 50 ? n : 18;
}

export async function createServiceCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId?: bigint | null;
    parentCallId?: bigint | null;
    callType: (typeof CALL_TYPES)[number];
    customerId: bigint;
    siteId: bigint;
    contactId?: bigint | null;
    categoryId: bigint;
    subject: string;
    description?: string;
    priority: 'P1' | 'P2' | 'P3' | 'P4';
    coverage: 'Warranty' | 'AMC' | 'Chargeable';
    amcId?: bigint | null;
    chargeType: 'Free (AMC)' | 'Free (Warranty)' | 'Visit charge' | 'Quoted';
    estHours?: number | null;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(tx => createServiceCallInTransaction(tx, input));
}

export async function createServiceCallInTransaction(
  tx: Prisma.TransactionClient, input: Parameters<typeof createServiceCall>[1],
): Promise<import('../../generated/prisma/client.ts').ServiceCall> {
    if (input.callType === 'Complaint' && !input.ticketId) {
      throw new BadRequestError('A Complaint service call must be linked to an open ticket');
    }

    let customerId = input.customerId;
    let siteId = input.siteId;
    let contactId = input.contactId ?? null;
    let categoryId = input.categoryId;
    let subject = input.subject.trim();
    let priority = input.priority;
    let coverage = input.coverage;
    let amcId = input.amcId ?? null;
    let chargeType = input.chargeType;

    if (input.ticketId) {
      const ticket = await tx.ticket.findFirst({
        where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
      });
      if (!ticket) throw new NotFoundError('Linked ticket not found in branch');
      if (ticket.localStatus === 'Closed' || ticket.localStatus === 'Cancelled' || ticket.isClosed === 1n) {
        throw new ConflictError(`Cannot create a service call for a ${ticket.localStatus ?? 'Closed'} ticket`);
      }
      if (ticket.customerId) customerId = ticket.customerId;
      if (ticket.serviceSiteId) siteId = ticket.serviceSiteId;
      if (ticket.contactId) contactId = ticket.contactId;
      if (ticket.categoryId) categoryId = ticket.categoryId;
      if (!subject && ticket.summary) subject = ticket.summary.slice(0, 120);
      if (ticket.priority === 'P1' || ticket.priority === 'P2' || ticket.priority === 'P3' || ticket.priority === 'P4') {
        priority = ticket.priority;
      }
      if (ticket.contractId) amcId = ticket.contractId;
      if (ticket.warranty === 'Warranty' || ticket.warranty === 'Free Warranty') {
        coverage = 'Warranty';
        chargeType = 'Free (Warranty)';
      } else if (ticket.warranty === 'AMC' || ticket.warranty === 'Free AMC') {
        coverage = 'AMC';
        chargeType = 'Free (AMC)';
      }
    }

    const site = await tx.site.findFirst({
      where: { id: siteId, branchId: input.branchId, customerId, isDeleted: false },
    });
    if (!site) throw new BadRequestError('Site does not belong to customer in this branch');

    const taxRate = await getDefaultTaxRate(tx);
    const callNo = await nextCallNumber(tx, input.branchId);
    const approvalStatus = coverage === 'Chargeable' ? 'Pending' : 'Not needed';

    const created = await tx.serviceCall.create({
      data: {
        branchId: input.branchId,
        callNo,
        ticketId: input.ticketId ?? null,
        parentCallId: input.parentCallId ?? null,
        callType: input.callType,
        customerId,
        siteId,
        contactId,
        categoryId,
        subject: subject.slice(0, 120),
        description: input.description ?? '',
        priority,
        coverage,
        amcId,
        status: 'Pending Assignment',
        estHours: input.estHours !== null && input.estHours !== undefined ? new Prisma.Decimal(input.estHours.toFixed(2)) : null,
        coordinatorId: input.actorId,
        chargeType,
        taxRate: new Prisma.Decimal(taxRate.toFixed(2)),
        approvalStatus,
        createdBy: input.actorId,
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: created.id,
        activityType: 'Created',
        message: `Service call ${callNo} created (${input.callType}, ${coverage})`,
        userId: input.actorId,
      },
    });

    if (input.ticketId) {
      await tx.ticket.updateMany({
        where: {
          id: input.ticketId,
          branchId: input.branchId,
          localStatus: { in: ['New', 'Open', 'Acknowledged', 'In Progress'] },
          OR: [{ isClosed: null }, { isClosed: { not: 1n } }],
        },
        data: { localStatus: 'Visit Required', updatedBy: input.actorId },
      });
      await tx.ticketHistory.create({
        data: {
          branchId: input.branchId,
          ticketId: input.ticketId,
          kind: 'service_call',
          activityType: 'System',
          isPublic: false,
          userId: input.actorId,
          actorRef: input.actorRef,
          note: `Service call ${callNo} created (${input.callType})`,
          atUtc: new Date(),
        },
      });
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.create',
      actorRef: input.actorRef,
      subjectRef: callNo,
      outcome: 'succeeded',
    });

    return created;
}

export async function assignScheduleServiceCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    scheduledDate: string; // YYYY-MM-DD
    slotStart?: string | null;
    slotEnd?: string | null;
    engineerIds: bigint[];
    leadEngineerId?: bigint | null;
    allowOverbook?: boolean;
    overbookReason?: string;
    confirmSlotClash?: boolean;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(tx => scheduleInTransaction(tx, input));
}

export async function scheduleInTransaction(
  tx: Prisma.TransactionClient,
  input: Parameters<typeof assignScheduleServiceCall>[1],
) {
  const date = new Date(input.scheduledDate + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== input.scheduledDate) {
    throw new BadRequestError('Invalid scheduled date');
  }
  const todayIso = istDateString();
  if (input.scheduledDate < todayIso) {
    throw new BadRequestError('Scheduled date must be today or later');
  }
  if ((input.slotStart && !input.slotEnd) || (!input.slotStart && input.slotEnd)) {
    throw new BadRequestError('Provide both slotStart and slotEnd, or omit both');
  }
  if (input.slotStart && input.slotEnd && input.slotEnd <= input.slotStart) {
    throw new BadRequestError('slotEnd must be after slotStart');
  }

  const uniqueEngIds = [...new Set(input.engineerIds.map(String))].map(s => BigInt(s));
  if (uniqueEngIds.length === 0) throw new BadRequestError('Assign at least one engineer');

  // Serialize competing dispatches before reading capacity or replacing the team.
  await tx.$queryRaw`SELECT id FROM "ServiceCall" WHERE id = ${input.callId} AND branch_id = ${input.branchId} FOR UPDATE`;
  await tx.$queryRaw`SELECT id FROM "Engineer" WHERE "branchId" = ${input.branchId} AND id = ANY(${uniqueEngIds}::bigint[]) ORDER BY id FOR UPDATE`;
  const call = await tx.serviceCall.findFirst({
    where: { id: input.callId, branchId: input.branchId, isDeleted: false },
  });
  if (!call) throw new NotFoundError('Service call not found');
  if (call.status === 'Completed' || call.status === 'Cancelled') {
    throw new ConflictError(`Cannot reschedule a ${call.status} service call`);
  }

  if (call.ticketId) {
    const ticket = await tx.ticket.findFirst({
      where: { id: call.ticketId, branchId: input.branchId, isDeleted: false },
      select: { isClosed: true, localStatus: true },
    });
    if (!ticket || ticket.isClosed === 1n || ['Closed', 'Resolved', 'Cancelled'].includes(ticket.localStatus ?? '')) {
      throw new ConflictError('The linked ticket is no longer open for assignment');
    }
  }

  const engineers = await tx.engineer.findMany({
    where: { id: { in: uniqueEngIds }, branchId: input.branchId, isDeleted: false, status: 'Active' },
  });
  if (engineers.length !== uniqueEngIds.length) {
    throw new BadRequestError('All assigned engineers must be Active in this branch');
  }

  const leadId = input.leadEngineerId ?? uniqueEngIds[0]!;
  if (!uniqueEngIds.some(id => id === leadId)) {
    throw new BadRequestError('Lead engineer must be one of the assigned engineers');
  }
  const leadEng = engineers.find(e => e.id === leadId)!;
  if (uniqueEngIds.length > 1 && !leadEng.canLead) {
    throw new BadRequestError(`Engineer '${leadEng.displayName}' is not marked as eligible to lead multi-engineer jobs`);
  }

  const targetDate = date;
  const otherCalls = await tx.serviceCall.findMany({
    where: {
      branchId: input.branchId,
      id: { not: call.id },
      scheduledDate: targetDate,
      isDeleted: false,
      status: { not: 'Cancelled' },
      engineers: { some: { engineerId: { in: uniqueEngIds } } },
    },
    select: {
      callNo: true, slotStart: true, slotEnd: true,
      engineers: { select: { engineerId: true } },
    },
  });
  for (const eng of engineers) {
    const dayCalls = otherCalls.filter(other => other.engineers.some(e => e.engineerId === eng.id));
    if (dayCalls.length >= eng.maxJobsPerDay) {
      if (!input.allowOverbook || !input.overbookReason?.trim()) {
        throw new ConflictError(
          `Engineer '${eng.displayName}' already has ${dayCalls.length}/${eng.maxJobsPerDay} jobs on ${input.scheduledDate}; overbook approval and reason required`,
        );
      }
    }

    if (input.slotStart && input.slotEnd && !input.confirmSlotClash) {
      const clash = dayCalls.find(
        dc => dc.slotStart && dc.slotEnd && !(dc.slotEnd <= input.slotStart! || dc.slotStart >= input.slotEnd!),
      );
      if (clash) {
        throw new ConflictError(
          `Time slot ${input.slotStart}-${input.slotEnd} clashes with ${clash.callNo} (${clash.slotStart}-${clash.slotEnd}) for ${eng.displayName}`,
        );
      }
    }
  }

  // Preserve original assignment and GPS timestamps for retained engineers.
  await tx.callEngineer.deleteMany({ where: { callId: call.id, engineerId: { notIn: uniqueEngIds } } });
  for (const engineerId of uniqueEngIds) {
    const isLead = engineerId === leadId;
    await tx.callEngineer.upsert({
      where: { callId_engineerId: { callId: call.id, engineerId } },
      create: { callId: call.id, engineerId, isLead },
      update: { isLead },
    });
  }

  const nextStatus = ['Pending Assignment', 'Reschedule Required'].includes(call.status) ? 'Scheduled' : call.status;
  const updated = await tx.serviceCall.update({
    where: { id: call.id },
    data: {
      status: nextStatus,
      scheduledDate: targetDate,
      slotStart: input.slotStart ?? null,
      slotEnd: input.slotEnd ?? null,
      updatedBy: input.actorId,
    },
    include: { engineers: true },
  });

  await tx.callActivity.create({
    data: {
      callId: call.id,
      activityType: 'Assigned',
      message: `Scheduled ${input.scheduledDate}${input.slotStart ? ` ${input.slotStart}-${input.slotEnd}` : ''} (${engineers.map(e => e.displayName).join(', ')})${input.allowOverbook ? ` [Overbooked: ${input.overbookReason}]` : ''}`,
      userId: input.actorId,
    },
  });

  // Notify assigned engineers in-app (never notify the actor)
  for (const eng of engineers) {
    if (eng.userId && eng.userId !== input.actorId) {
      await tx.appNotification.create({
        data: {
          branchId: input.branchId,
          userId: eng.userId,
          kind: 'call_assigned',
          title: `Assigned ${call.callNo} (${input.scheduledDate})`,
          body: `${call.subject}`,
          link: `/calls/${call.id.toString()}`,
          refModule: 'Call',
          refId: call.id,
          actorId: input.actorId,
        },
      });
    }
  }

  await recordAuditEvent(tx as unknown as PrismaClient, {
    branchId: input.branchId,
    action: 'service_call.assign',
    actorRef: input.actorRef,
    subjectRef: call.callNo,
    outcome: 'succeeded',
  });

  return updated;
}

export async function transitionServiceCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    toStatus: CallStatus;
    workDone?: string;
    actualCharge?: number | null;
    cancelReason?: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');

    const current = call.status as CallStatus;
    if (!(ALLOWED_CALL_MOVES[current] ?? []).includes(input.toStatus)) {
      throw new ConflictError(`Invalid service call transition: ${current} -> ${input.toStatus}`);
    }

    if (input.toStatus === 'In Progress' && call.coverage === 'Chargeable' && call.approvalStatus !== 'Approved') {
      throw new ConflictError('Chargeable service call requires customer charge approval before starting work');
    }
    if (input.toStatus === 'Completed') {
      if (!input.workDone?.trim()) throw new BadRequestError('workDone notes are required to complete a service call');
      if (call.coverage === 'Chargeable' && (input.actualCharge === undefined || input.actualCharge === null)) {
        throw new BadRequestError('actualCharge is required when completing a chargeable service call');
      }
    }
    if (input.toStatus === 'Cancelled' && !input.cancelReason?.trim()) {
      throw new BadRequestError('cancelReason is required to cancel a service call');
    }

    const now = new Date();
    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        status: input.toStatus,
        ...(input.toStatus === 'In Progress' && !call.startedAt ? { startedAt: now } : {}),
        ...(input.toStatus === 'Completed'
          ? {
              completedAt: now,
              completedById: input.actorId,
              workDone: input.workDone!.trim(),
              ...(input.actualCharge !== undefined && input.actualCharge !== null
                ? { actualCharge: new Prisma.Decimal(input.actualCharge.toFixed(2)) }
                : {}),
            }
          : {}),
        ...(input.toStatus === 'Cancelled' ? { cancelReason: input.cancelReason!.trim() } : {}),
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Status',
        message: `${current} -> ${input.toStatus}`,
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.transition',
      actorRef: input.actorRef,
      subjectRef: `${call.callNo}:${current}->${input.toStatus}`,
      outcome: 'succeeded',
    });

    return updated;
  });
}

export async function updateServiceCallCharges(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    taxRate?: number;
    lines: Array<{ lineType: (typeof CHARGE_LINE_TYPES)[number]; description: string; qty: number; rate: number }>;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');
    if (call.invoiceStatus === 'Invoiced') {
      throw new ConflictError('Charges are locked once a service call has been invoiced');
    }

    const taxRate = input.taxRate ?? Number(call.taxRate);
    let subtotal = new Prisma.Decimal(0);

    await tx.serviceChargeLine.deleteMany({ where: { callId: call.id } });
    for (let idx = 0; idx < input.lines.length; idx++) {
      const l = input.lines[idx]!;
      const qtyDec = new Prisma.Decimal(l.qty.toFixed(2));
      const rateDec = new Prisma.Decimal(l.rate.toFixed(2));
      const amtDec = qtyDec.mul(rateDec).toDecimalPlaces(2);
      subtotal = l.lineType === 'Discount' ? subtotal.sub(amtDec) : subtotal.add(amtDec);

      await tx.serviceChargeLine.create({
        data: {
          callId: call.id,
          lineType: l.lineType,
          description: l.description.trim().slice(0, 200),
          qty: qtyDec,
          rate: rateDec,
          amount: amtDec,
          sortOrder: idx,
        },
      });
    }

    const clampedSub = subtotal.lessThan(0) ? new Prisma.Decimal(0) : subtotal;
    const taxMult = new Prisma.Decimal(1).add(new Prisma.Decimal(taxRate).div(100));
    const estimatedTotal = clampedSub.mul(taxMult).toDecimalPlaces(2);
    const nextApprovalStatus = call.approvalStatus === 'Approved' ? 'Pending' : call.approvalStatus;

    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        taxRate: new Prisma.Decimal(taxRate.toFixed(2)),
        estimatedTotal,
        approvalStatus: nextApprovalStatus,
        updatedBy: input.actorId,
      },
      include: { chargeLines: { orderBy: { sortOrder: 'asc' } } },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Charges',
        message: `Charges updated: total INR ${estimatedTotal.toFixed(2)} (incl. ${taxRate}% tax)`,
        userId: input.actorId,
      },
    });

    return updated;
  });
}

export async function approveServiceCallCharges(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    decision: 'Approved' | 'Rejected';
    approvedAmount?: number;
    approvedByName: string;
    approvalMethod: (typeof APPROVAL_METHODS)[number];
    approvalNote?: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');

    const approvedAmt = input.approvedAmount ?? Number(call.estimatedTotal);
    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        approvalStatus: input.decision,
        approvedAmount: new Prisma.Decimal(approvedAmt.toFixed(2)),
        approvedByName: input.approvedByName.trim(),
        approvalMethod: input.approvalMethod,
        approvedAt: new Date(),
        approvalNote: input.approvalNote?.trim() ?? '',
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Approval',
        message: `Customer ${input.decision} INR ${approvedAmt.toFixed(2)} via ${input.approvalMethod} (${input.approvedByName})`,
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.approve',
      actorRef: input.actorRef,
      subjectRef: `${call.callNo}:${input.decision}`,
      outcome: 'succeeded',
    });

    return updated;
  });
}

export async function updateServiceCallBilling(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    invoiceStatus: 'Not invoiced' | 'Invoiced' | 'Not billable';
    invoiceRef?: string;
    paymentStatus: 'Unpaid' | 'Part paid' | 'Paid' | 'Not applicable';
    actualCharge?: number;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');

    if (input.invoiceStatus === 'Invoiced') {
      if (!input.invoiceRef?.trim()) throw new BadRequestError('invoiceRef is required when marking Invoiced');
      if (call.invoiceStatus === 'Invoiced' && call.invoiceRef && call.invoiceRef !== input.invoiceRef.trim()) {
        throw new ConflictError(`Service call is already invoiced under '${call.invoiceRef}'; duplicate invoicing blocked`);
      }
    }

    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        invoiceStatus: input.invoiceStatus,
        invoiceRef: input.invoiceRef?.trim() ?? call.invoiceRef,
        paymentStatus: input.paymentStatus,
        ...(input.actualCharge !== undefined ? { actualCharge: new Prisma.Decimal(input.actualCharge.toFixed(2)) } : {}),
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Billing',
        message: `Billing updated: ${input.invoiceStatus}${input.invoiceRef ? ` (${input.invoiceRef})` : ''}, payment: ${input.paymentStatus}`,
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.billing',
      actorRef: input.actorRef,
      subjectRef: `${call.callNo}:${input.invoiceStatus}`,
      outcome: 'succeeded',
    });

    return updated;
  });
}

export async function leaveForTodayCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    workDone?: string;
    pendingWork: string;
    reason?: string;
    note?: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
      include: { engineers: true },
    });
    if (!call) throw new NotFoundError('Service call not found');
    if (call.status === 'Completed' || call.status === 'Cancelled') {
      throw new ConflictError(`Cannot pause a ${call.status} service call`);
    }
    if (!input.pendingWork.trim()) throw new BadRequestError('pendingWork is required when leaving for today');

    const engIds = call.engineers.map(e => e.engineerId);
    const engs = engIds.length
      ? await tx.engineer.findMany({ where: { id: { in: engIds }, branchId: input.branchId }, select: { displayName: true } })
      : [];
    const visitDate = call.scheduledDate ?? new Date(`${istDateString()}T00:00:00.000Z`);
    const reachedAt = call.engineers.find(e => e.reachedAt)?.reachedAt ?? null;

    const visitDay = await tx.callVisitDay.create({
      data: {
        branchId: input.branchId,
        callId: call.id,
        visitDate,
        engineerNames: engs.map(e => e.displayName).join(', '),
        reachedAt,
        workDone: input.workDone?.trim() ?? '',
        pendingWork: input.pendingWork.trim(),
        reason: input.reason?.trim() ?? 'Pending work',
        note: input.note?.trim() ?? '',
        userId: input.actorId,
      },
    });

    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        status: 'Reschedule Required',
        workDone: input.workDone?.trim() || call.workDone,
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Reschedule',
        message: `Left for today (${input.reason?.trim() || 'Pending work'}): ${input.pendingWork.trim()}`,
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.leave_for_today',
      actorRef: input.actorRef,
      subjectRef: call.callNo,
      outcome: 'succeeded',
    });

    return { call: updated, visitDay };
  });
}

export async function rescheduleCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    toDate: string;
    toSlot?: string;
    requestedBy: 'Customer' | 'Engineer' | 'Office';
    reason: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');
    if (call.status === 'Completed' || call.status === 'Cancelled') {
      throw new ConflictError(`Cannot reschedule a ${call.status} service call`);
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.toDate)) {
      throw new BadRequestError('toDate must be YYYY-MM-DD');
    }
    if (!input.reason.trim()) throw new BadRequestError('reason is required to reschedule');

    const [slotStartRaw, slotEndRaw] = (input.toSlot ?? '').split('-').map(s => s.trim());
    const fromSlot = call.slotStart && call.slotEnd ? `${call.slotStart}-${call.slotEnd}` : '';

    const reschedule = await tx.callReschedule.create({
      data: {
        branchId: input.branchId,
        callId: call.id,
        fromDate: call.scheduledDate,
        fromSlot,
        toDate: new Date(`${input.toDate}T00:00:00.000Z`),
        toSlot: input.toSlot?.trim() ?? '',
        requestedBy: input.requestedBy,
        reason: input.reason.trim(),
        userId: input.actorId,
      },
    });

    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        status: 'Scheduled',
        scheduledDate: new Date(`${input.toDate}T00:00:00.000Z`),
        ...(slotStartRaw && /^\d{2}:\d{2}$/.test(slotStartRaw) ? { slotStart: slotStartRaw } : {}),
        ...(slotEndRaw && /^\d{2}:\d{2}$/.test(slotEndRaw) ? { slotEnd: slotEndRaw } : {}),
        updatedBy: input.actorId,
      },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Reschedule',
        message: `Rescheduled to ${input.toDate}${input.toSlot ? ` (${input.toSlot})` : ''} by ${input.requestedBy}: ${input.reason.trim()}`,
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.reschedule',
      actorRef: input.actorRef,
      subjectRef: `${call.callNo}:${input.toDate}`,
      outcome: 'succeeded',
    });

    return { call: updated, reschedule };
  });
}
