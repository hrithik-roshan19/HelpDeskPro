import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { nextSequenceCode } from '../utils/sequences.ts';
import { createAuditFields } from '../utils/softDelete.ts';
import { evaluateTicketCoverage, toDecimalString } from './coverageService.ts';
import {
  addBusinessMilliseconds,
  computeSlaMetrics,
  loadBranchSlaCalendar,
} from './slaEngine.ts';

export const NATIVE_TICKET_STATUSES = [
  'New',
  'Acknowledged',
  'In Progress',
  'Visit Required',
  'On Hold: Customer',
  'On Hold: Material',
  'Resolved',
  'Closed',
  'Cancelled',
] as const;

export type NativeTicketStatus = (typeof NATIVE_TICKET_STATUSES)[number];

export const TICKET_SOURCES = ['Phone', 'WhatsApp', 'Email', 'Walk-in', 'Portal', 'Internal'] as const;

export const ALLOWED_TRANSITIONS: Record<NativeTicketStatus, ReadonlyArray<NativeTicketStatus>> = {
  New: ['Acknowledged', 'In Progress', 'Visit Required', 'Cancelled'],
  Acknowledged: ['In Progress', 'Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Cancelled'],
  'In Progress': ['Visit Required', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Cancelled'],
  'Visit Required': ['In Progress', 'On Hold: Customer', 'On Hold: Material', 'Resolved', 'Cancelled'],
  'On Hold: Customer': ['In Progress', 'Visit Required', 'On Hold: Material', 'Resolved', 'Cancelled'],
  'On Hold: Material': ['In Progress', 'Visit Required', 'On Hold: Customer', 'Resolved', 'Cancelled'],
  Resolved: ['Closed', 'In Progress'],
  Closed: [], // Revised Q12: Permanently closed. No transitions permitted.
  Cancelled: [],
};

export function canCloseOrCancel(permissions: string[]): boolean {
  return permissions.includes('*') || permissions.includes('tickets:close');
}

export async function createNativeTicket(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    source: (typeof TICKET_SOURCES)[number];
    customerId: bigint;
    siteId: bigint;
    contactId?: bigint | null;
    callerName?: string | null;
    callerPhone?: string | null;
    assetIds?: bigint[];
    categoryId: bigint;
    subcategoryId?: bigint | null;
    subject: string;
    description?: string | null;
    priority?: 'P1' | 'P2' | 'P3' | 'P4' | null;
    assignedAgentId?: bigint | null;
    visitNeeded?: boolean;
    parentTicketId?: bigint | null;
    visitingCharge?: string | number | null;
    quotedCharge?: string | number | null;
    serviceCharge?: string | number | null;
    confirmDuplicate?: boolean;
    acknowledgeBlockedCustomer?: boolean;
    diagnosticAnswers: Array<{ questionId?: bigint | null; question?: string; answer: string }>;
    actorId: bigint | null;
    actorRef: string;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  const subject = input.subject.trim();
  if (!subject || subject.length > 120) {
    throw new BadRequestError('Subject is required and must be at most 120 characters');
  }

  return prisma.$transaction(async tx => {
    const customer = await tx.customer.findFirst({
      where: { id: input.customerId, branchId: input.branchId, isDeleted: false },
    });
    if (!customer) throw new BadRequestError('Customer not found in branch');

    const site = await tx.site.findFirst({
      where: { id: input.siteId, branchId: input.branchId, customerId: input.customerId, isDeleted: false },
    });
    if (!site) throw new BadRequestError('Site does not belong to customer in this branch');

    let contactName = input.callerName?.trim() || null;
    let phone = input.callerPhone?.trim() || null;
    if (input.contactId) {
      const contact = await tx.contact.findFirst({
        where: { id: input.contactId, branchId: input.branchId, customerId: input.customerId, isDeleted: false },
      });
      if (!contact) throw new BadRequestError('Contact does not belong to customer in this branch');
      contactName = contactName ?? contact.name;
      phone = phone ?? contact.phone;
    }

    const category = await tx.ticketCategory.findFirst({
      where: { id: input.categoryId, branchId: input.branchId, isDeleted: false, isActive: true },
    });
    if (!category) throw new BadRequestError('Active ticket category not found in branch');

    let subcategoryName: string | null = null;
    if (input.subcategoryId) {
      const sub = await tx.ticketCategory.findFirst({
        where: { id: input.subcategoryId, branchId: input.branchId, parentId: input.categoryId, isDeleted: false, isActive: true },
      });
      if (!sub) throw new BadRequestError('Subcategory does not belong to selected category');
      subcategoryName = sub.name;
    }

    const uniqueAssetIds = [...new Set((input.assetIds ?? []).map(a => a.toString()))].map(BigInt);
    if (uniqueAssetIds.length > 0) {
      const assetCount = await tx.asset.count({
        where: {
          id: { in: uniqueAssetIds },
          branchId: input.branchId,
          siteId: input.siteId,
          customerId: input.customerId,
          isDeleted: false,
        },
      });
      if (assetCount !== uniqueAssetIds.length) {
        throw new BadRequestError('One or more assets do not belong to the selected site/customer');
      }
    }

    if (input.parentTicketId) {
      const parentTicket = await tx.ticket.findFirst({
        where: { id: input.parentTicketId, branchId: input.branchId, isDeleted: false },
      });
      if (!parentTicket) throw new BadRequestError('Parent ticket not found in branch');
    }

    // 48-hour duplicate check: same site + same category + open status
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 3600_000);
    const duplicates = await tx.ticket.findMany({
      where: {
        branchId: input.branchId,
        serviceSiteId: input.siteId,
        categoryId: input.categoryId,
        isDeleted: false,
        localStatus: { notIn: ['Resolved', 'Closed', 'Cancelled', 'completed', 'closed', 'cancelled'] },
        createdAt: { gte: fortyEightHoursAgo },
      },
      select: { id: true, localId: true, ticketNumber: true, subject: true, localStatus: true, createdAt: true },
      take: 5,
    });
    if (duplicates.length > 0 && !input.confirmDuplicate) {
      throw new ConflictError(
        `Potential duplicate open ticket(s) found for this site & category within 48h: ${duplicates.map(d => d.ticketNumber ?? d.localId).join(', ')}`,
      );
    }

    // Mandatory DB-driven Diagnostic Questions (universal + category + subcategory)
    const applicableQuestions = await tx.diagnosticQuestion.findMany({
      where: {
        branchId: input.branchId,
        isDeleted: false,
        isActive: true,
        OR: [
          { categoryId: null },
          { categoryId: input.categoryId },
          ...(input.subcategoryId ? [{ categoryId: input.subcategoryId }] : []),
        ],
      },
      orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
    });

    const answerByQId = new Map<string, string>();
    for (const ans of input.diagnosticAnswers) {
      if (ans.questionId) {
        answerByQId.set(ans.questionId.toString(), ans.answer.trim());
      }
    }

    const applicableIds = new Set(applicableQuestions.map(q => q.id.toString()));
    for (const ans of input.diagnosticAnswers) {
      if (ans.questionId && !applicableIds.has(ans.questionId.toString())) {
        throw new BadRequestError(`Diagnostic question ${ans.questionId.toString()} is inactive or not applicable to this category`);
      }
    }

    for (const q of applicableQuestions) {
      const provided = answerByQId.get(q.id.toString());
      if (q.isMandatory && (!provided || provided.length === 0)) {
        throw new BadRequestError(`Mandatory diagnostic question unanswered: '${q.questionText}'`);
      }
      if (provided) {
        if (q.answerType === 'Yes-No' && !['Yes', 'No'].includes(provided)) {
          throw new BadRequestError(`Diagnostic question '${q.questionText}' requires 'Yes' or 'No'`);
        }
        if (q.answerType === 'Select' && Array.isArray(q.options)) {
          const allowed = q.options.map(String);
          if (!allowed.includes(provided)) {
            throw new BadRequestError(`Invalid option '${provided}' for diagnostic question '${q.questionText}'`);
          }
        }
      }
    }

    // Coverage evaluation (Warranty -> Active AMC -> Chargeable)
    const coverage = await evaluateTicketCoverage(tx, {
      branchId: input.branchId,
      customerId: input.customerId,
      siteId: input.siteId,
      categoryId: input.categoryId,
      assetIds: uniqueAssetIds,
      visitingCharge: input.visitingCharge,
      quotedCharge: input.quotedCharge,
      serviceCharge: input.serviceCharge,
      now,
    });

    const priority = (input.priority ?? (category.defaultPriority as 'P1' | 'P2' | 'P3' | 'P4') ?? 'P3');
    let slaPolicy = coverage.slaPolicyId
      ? await tx.slaPolicy.findFirst({ where: { id: BigInt(coverage.slaPolicyId), branchId: input.branchId, isDeleted: false, isActive: true } })
      : null;
    if (!slaPolicy) {
      slaPolicy = await tx.slaPolicy.findFirst({
        where: { branchId: input.branchId, priority, isDeleted: false, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { id: 'asc' }],
      });
    }
    if (!slaPolicy) {
      throw new BadRequestError(`No active SLA policy configured for priority ${priority}`);
    }

    const calendar = await loadBranchSlaCalendar(prisma, input.branchId, slaPolicy.businessHoursOnly);
    const responseDueAt = addBusinessMilliseconds(now, Math.round(Number(slaPolicy.responseHrs) * 3600_000), calendar);
    const resolutionDueAt = addBusinessMilliseconds(now, Math.round(Number(slaPolicy.resolutionHrs) * 3600_000), calendar);

    const seq = await nextSequenceCode(tx, input.branchId, 'ticket', { now });
    const ticket = await tx.ticket.create({
      data: {
        branchId: input.branchId,
        localId: seq.code,
        ticketNumber: seq.code,
        source: input.source,
        customerId: input.customerId,
        companyName: customer.name,
        serviceSiteId: input.siteId,
        addressText: site.address,
        contactId: input.contactId ?? null,
        contactName,
        phone,
        categoryId: input.categoryId,
        category: category.name,
        subcategoryId: input.subcategoryId ?? null,
        subcategory: subcategoryName,
        subject,
        summary: subject,
        description: input.description ?? null,
        priority,
        localStatus: 'New',
        visitNeeded: input.visitNeeded ?? false,
        assignedAgentId: input.assignedAgentId ?? null,
        parentTicketId: input.parentTicketId ?? null,
        coverageType: coverage.chargeType,
        contractId: coverage.matchedContractId ? BigInt(coverage.matchedContractId) : null,
        visitingCharge: toDecimalString(coverage.visitingCharge),
        quotedCharge: toDecimalString(coverage.quotedCharge),
        serviceCharge: toDecimalString(coverage.serviceCharge),
        coverageSnapshot: coverage as unknown as Prisma.InputJsonValue,
        slaPolicyId: slaPolicy.id,
        responseDueAt,
        resolutionDueAt,
        slaStatus: 'On track',
        slaSnapshot: {
          policyId: slaPolicy.id.toString(),
          policyName: slaPolicy.policyName,
          priority: slaPolicy.priority,
          responseHrs: slaPolicy.responseHrs.toString(),
          resolutionHrs: slaPolicy.resolutionHrs.toString(),
          businessHoursOnly: slaPolicy.businessHoursOnly,
        } as Prisma.InputJsonValue,
        createdAtUtc: now,
        ...createAuditFields(input.actorId),
      },
    });

    for (const assetId of uniqueAssetIds) {
      await tx.ticketAsset.create({
        data: { branchId: input.branchId, ticketId: ticket.id, assetId, createdBy: input.actorId },
      });
    }

    let pos = 1;
    for (const q of applicableQuestions) {
      const ans = answerByQId.get(q.id.toString());
      if (ans !== undefined) {
        await tx.diagnosticResponse.create({
          data: {
            branchId: input.branchId,
            ticketId: ticket.id,
            position: pos++,
            questionId: q.id,
            isMandatory: q.isMandatory,
            kind: q.answerType,
            question: q.questionText,
            answer: ans,
          },
        });
      }
    }

    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'ticket_created',
        activityType: 'System',
        isPublic: true,
        userId: input.actorId,
        actorRef: input.actorRef,
        toStatus: 'New',
        note: `Ticket ${seq.code} created (${coverage.chargeType}; priority ${priority})`,
        metadata: {
          source: input.source,
          coverageType: coverage.chargeType,
          duplicateConfirmed: Boolean(duplicates.length > 0 && input.confirmDuplicate),
          blockedCustomerAcknowledged: customer.status === 'Blocked' ? Boolean(input.acknowledgeBlockedCustomer) : false,
        },
        atUtc: now,
      },
    });

    if (input.parentTicketId) {
      await tx.ticketHistory.create({
        data: {
          branchId: input.branchId,
          ticketId: input.parentTicketId,
          kind: 'related_ticket_created',
          activityType: 'System',
          isPublic: false,
          userId: input.actorId,
          actorRef: input.actorRef,
          note: `New repeat ticket ${seq.code} linked to this closed ticket`,
          atUtc: now,
        },
      });
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'ticket.native_create',
      actorRef: input.actorRef,
      subjectRef: seq.code,
      outcome: 'succeeded',
      metadata: { coverageType: coverage.chargeType, priority, assetCount: uniqueAssetIds.length },
    });

    return { ticket, coverage, blockedCustomerWarning: customer.status === 'Blocked' };
  });
}

export async function checkTicketCloseReports(
  db: PrismaClient | Prisma.TransactionClient,
  branchId: bigint,
  ticketId: bigint,
) {
  const completedVisits = await db.serviceCall.findMany({
    where: { branchId, ticketId, isDeleted: false, status: 'Completed' },
    select: { id: true, callNo: true },
    orderBy: { id: 'asc' },
  });
  const reports = completedVisits.length > 0
    ? await db.serviceReport.findMany({
        where: {
          branchId,
          callId: { in: completedVisits.map(v => v.id) },
          isDeleted: false,
          status: { not: 'Superseded' },
        },
        select: { id: true, callId: true, reportNo: true, status: true },
        orderBy: { id: 'desc' },
      })
    : [];
  const reportByCall = new Map<string, { id: bigint; reportNo: string; status: string }>();
  for (const r of reports) {
    const k = r.callId.toString();
    if (!reportByCall.has(k)) reportByCall.set(k, r);
  }
  const waiting: Array<{ callId: string; callNo: string; reportNo: string | null; status: string }> = [];
  const unverified: Array<{ callId: string; callNo: string }> = [];
  for (const visit of completedVisits) {
    const latest = reportByCall.get(visit.id.toString()) ?? null;
    if (!latest) {
      unverified.push({ callId: visit.id.toString(), callNo: visit.callNo });
    } else if (latest.status !== 'Approved') {
      waiting.push({
        callId: visit.id.toString(),
        callNo: visit.callNo,
        reportNo: latest.reportNo,
        status: latest.status,
      });
    }
  }
  return { waiting, unverified };
}

export async function transitionNativeTicketStatus(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    toStatus: NativeTicketStatus;
    permissions: string[];
    resolutionType?: string | null;
    resolutionNotes?: string | null;
    cancellationReason?: string | null;
    exceptionNote?: string | null;
    note?: string | null;
    actorId: bigint | null;
    actorRef: string;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async tx => {
    const ticket = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
      include: { slaPolicy: true },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');

    const fromStatus = (ticket.localStatus ?? 'New') as NativeTicketStatus;

    // Revised Q12: Permanent closure guard (even Admin cannot transition out of Closed)
    if (fromStatus === 'Closed') {
      throw new ForbiddenError('Revised Q12: Closed tickets are permanently closed and cannot be reopened by any user');
    }

    const allowed = ALLOWED_TRANSITIONS[fromStatus] ?? [];
    if (!allowed.includes(input.toStatus)) {
      throw new BadRequestError(`Transition from '${fromStatus}' to '${input.toStatus}' is not permitted`);
    }

    if ((input.toStatus === 'Closed' || input.toStatus === 'Cancelled') && !canCloseOrCancel(input.permissions)) {
      throw new ForbiddenError('Only Service Coordinator, Manager, or Admin may close or cancel a ticket');
    }

    if (input.toStatus === 'Resolved') {
      if (!input.resolutionType?.trim() || !input.resolutionNotes?.trim()) {
        throw new BadRequestError('Resolving a ticket requires both resolutionType and resolutionNotes');
      }
    }

    if (input.toStatus === 'Cancelled' && !input.cancellationReason?.trim()) {
      throw new BadRequestError('Cancelling a ticket requires a cancellationReason');
    }

    let closeExceptionSuffix = '';
    if (input.toStatus === 'Closed') {
      const fbCount = await tx.feedback.count({
        where: { branchId: input.branchId, ticketId: ticket.id, submittedAtUtc: { not: null } },
      });
      if (fbCount === 0) {
        throw new BadRequestError('Ticket cannot be Closed until customer feedback has been recorded');
      }
      const { waiting, unverified } = await checkTicketCloseReports(tx, input.branchId, ticket.id);
      if (waiting.length > 0) {
        throw new ConflictError(
          `Service report${waiting.length > 1 ? 's' : ''} for ${waiting.map(w => w.callNo).join(', ')} must be verified (approved) before closing.`,
        );
      }
      if (unverified.length > 0) {
        const exNote = input.exceptionNote?.trim() ?? '';
        if (exNote.length < 10) {
          throw new ConflictError(
            `Completed visit${unverified.length > 1 ? 's' : ''} ${unverified.map(w => w.callNo).join(', ')} ha${unverified.length > 1 ? 've' : 's'} no verified service report. Write an exception note (at least 10 characters) to close anyway.`,
          );
        }
        closeExceptionSuffix = ` Closed without verified service report (${unverified.map(w => w.callNo).join(', ')}): ${exNote}`;
      }
    }

    // Handle Customer Hold SLA pause/resume atomically
    let holdStartedAt = ticket.holdStartedAt;
    let customerHoldMs = ticket.customerHoldMs;
    let responseDueAt = ticket.responseDueAt;
    let resolutionDueAt = ticket.resolutionDueAt;

    if (input.toStatus === 'On Hold: Customer' && fromStatus !== 'On Hold: Customer') {
      holdStartedAt = now;
      await tx.slaHoldLog.create({
        data: {
          branchId: input.branchId,
          ticketId: ticket.id,
          holdReason: input.note?.trim() || 'Customer Hold',
          startedAt: now,
          createdBy: input.actorId,
        },
      });
    } else if (fromStatus === 'On Hold: Customer' && input.toStatus !== 'On Hold: Customer') {
      const openHold = await tx.slaHoldLog.findFirst({
        where: { branchId: input.branchId, ticketId: ticket.id, endedAt: null },
        orderBy: { startedAt: 'desc' },
      });
      const started = openHold?.startedAt ?? holdStartedAt ?? now;
      const pausedDelta = Math.max(0, now.getTime() - started.getTime());
      customerHoldMs = customerHoldMs + BigInt(pausedDelta);
      holdStartedAt = null;
      if (openHold) {
        await tx.slaHoldLog.update({
          where: { id: openHold.id },
          data: { endedAt: now, pausedMs: BigInt(pausedDelta) },
        });
      }
      if (ticket.slaPolicy) {
        const calendar = await loadBranchSlaCalendar(prisma, input.branchId, ticket.slaPolicy.businessHoursOnly);
        if (resolutionDueAt) {
          resolutionDueAt = addBusinessMilliseconds(resolutionDueAt, pausedDelta, calendar);
        }
        if (responseDueAt && !ticket.firstRespondedAt) {
          responseDueAt = addBusinessMilliseconds(responseDueAt, pausedDelta, calendar);
        }
      }
    }

    const firstRespondedAt =
      !ticket.firstRespondedAt && fromStatus === 'New' && input.toStatus !== 'Cancelled'
        ? now
        : ticket.firstRespondedAt;

    const resolvedAt =
      input.toStatus === 'Resolved'
        ? now
        : input.toStatus === 'In Progress' && fromStatus === 'Resolved'
          ? null
          : ticket.resolvedAt;

    let slaStatus = ticket.slaStatus;
    if ((input.toStatus === 'Resolved' || input.toStatus === 'Closed') && resolutionDueAt && ticket.slaPolicy) {
      const calendar = await loadBranchSlaCalendar(prisma, input.branchId, ticket.slaPolicy.businessHoursOnly);
      const m = computeSlaMetrics({
        now,
        createdAt: ticket.createdAtUtc ?? ticket.createdAt,
        resolutionDueAt,
        resolvedAt: resolvedAt ?? now,
        status: input.toStatus,
        holdStartedAt,
        customerHoldMs,
        resolutionTargetMs: Math.round(Number(ticket.slaPolicy.resolutionHrs) * 3600_000),
        calendar,
      });
      slaStatus = m.slaStatus;
    }

    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        localStatus: input.toStatus,
        visitNeeded: input.toStatus === 'Visit Required' ? true : ticket.visitNeeded,
        firstRespondedAt,
        holdStartedAt,
        customerHoldMs,
        responseDueAt,
        resolutionDueAt,
        resolvedAt,
        slaStatus,
        ...(input.toStatus === 'Resolved'
          ? { resolutionType: input.resolutionType!.trim(), resolutionNotes: input.resolutionNotes!.trim() }
          : {}),
        ...(input.toStatus === 'Closed'
          ? { isClosed: 1n, closedAtUtc: now, closedBy: input.actorId }
          : {}),
        ...(input.toStatus === 'Cancelled'
          ? { cancellationReason: input.cancellationReason!.trim() }
          : {}),
        statusBy: input.actorRef,
        statusAtUtc: now,
        statusNote: input.note ?? null,
        updatedBy: input.actorId,
      },
    });

    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'status_change',
        activityType: 'Status change',
        isPublic: true,
        userId: input.actorId,
        actorRef: input.actorRef,
        fromStatus,
        toStatus: input.toStatus,
        note: (input.note?.trim() || input.cancellationReason?.trim() || input.resolutionNotes?.trim() || `Status changed ${fromStatus} -> ${input.toStatus}`) + closeExceptionSuffix,
        atUtc: now,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: `ticket.transition.${input.toStatus.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
      actorRef: input.actorRef,
      subjectRef: ticket.ticketNumber ?? ticket.localId,
      outcome: 'succeeded',
      metadata: { fromStatus, toStatus: input.toStatus },
    });

    return updated;
  });
}
