import type { PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';
import { istDateString } from '../utils/calendar.ts';
import {
  scheduleInTransaction,
  CALL_TYPES,
  visitTerms,
  createServiceCallInTransaction,
} from './serviceCallService.ts';

const CLOSED_TICKET = new Set(['Resolved', 'Closed', 'Cancelled']);
const DONE_CALL = ['Completed', 'Cancelled'];

export type EngineerSuggestion = {
  id: string;
  name: string;
  designation: string;
  zone: string;
  status: string;
  canLead: boolean;
  maxJobsPerDay: number;
  jobs: number;
  full: boolean;
  zoneMatch: boolean;
  skillLevel: number;
  score: number;
  slots: { start: string | null; end: string | null }[];
  skills: string[];
  userId: string | null;
};

export async function suggestEngineersForAssign(
  prisma: PrismaClient,
  branchId: bigint,
  opts: { skillId: bigint | null; siteId: bigint | null; date: string; exceptCallId?: bigint | null },
): Promise<EngineerSuggestion[]> {
  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(opts.date)
    ? new Date(`${opts.date}T00:00:00.000Z`)
    : new Date(`${istDateString()}T00:00:00.000Z`);

  if (!Number.isFinite(targetDate.getTime()) || targetDate.toISOString().slice(0, 10) !== opts.date) {
    throw new BadRequestError('Invalid visit date');
  }

  const [site, engineers, dayCalls] = await Promise.all([
    opts.siteId
      ? prisma.site.findFirst({
          where: { id: opts.siteId, branchId },
          select: { zone: true },
        })
      : Promise.resolve(null),
    prisma.engineer.findMany({
      where: { branchId, isDeleted: false, status: { not: 'Left' } },
      include: {
        engineerSkills: {
          include: { skill: { select: { skillName: true } } },
        },
      },
      orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
    }),
    prisma.serviceCall.findMany({
      where: {
        branchId,
        isDeleted: false,
        scheduledDate: targetDate,
        status: { not: 'Cancelled' },
        ...(opts.exceptCallId ? { id: { not: opts.exceptCallId } } : {}),
      },
      select: {
        slotStart: true, slotEnd: true,
        engineers: { select: { engineerId: true } },
      },
    }),
  ]);

  const loadByEng = new Map<string, EngineerSuggestion['slots']>();
  for (const call of dayCalls) {
    for (const ce of call.engineers) {
      const k = ce.engineerId.toString();
      const slots = loadByEng.get(k) ?? [];
      slots.push({ start: call.slotStart, end: call.slotEnd });
      loadByEng.set(k, slots);
    }
  }

  const siteZone = (site?.zone ?? '').trim().toLowerCase();
  const list: EngineerSuggestion[] = engineers.map(e => {
    const slots = loadByEng.get(e.id.toString()) ?? [];
    const jobs = slots.length;
    const skillLevel = e.engineerSkills.find(es => es.skillId === opts.skillId)?.level ?? 0;
    const engZone = (e.baseZone ?? '').trim().toLowerCase();
    const zoneMatch = Boolean(siteZone && engZone && siteZone === engZone);
    return {
      id: e.id.toString(),
      name: e.displayName,
      designation: e.designation ?? 'Field Engineer',
      zone: e.baseZone ?? '',
      status: e.status,
      canLead: e.canLead,
      maxJobsPerDay: e.maxJobsPerDay,
      jobs,
      full: jobs >= e.maxJobsPerDay,
      zoneMatch,
      skillLevel,
      slots,
      score: (e.status === 'Active' ? 100 : 0) + skillLevel * 10 + (zoneMatch ? 8 : 0)
        - jobs * 3 - (jobs >= e.maxJobsPerDay ? 20 : 0),
      skills: e.engineerSkills.map(es => `${es.skill.skillName} (L${es.level})`),
      userId: e.userId ? e.userId.toString() : null,
    };
  });

  return list.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

}

export async function getTicketAssignView(
  prisma: PrismaClient,
  branchId: bigint,
  ticketId: bigint,
  requestedDate?: string,
) {
  const ticket = await prisma.ticket.findFirst({
    where: { id: ticketId, branchId, isDeleted: false },
    include: {
      customer: { select: { name: true } },
      serviceSite: {
        select: {
          id: true,
          customerId: true,
          siteName: true,
          city: true,
          address: true,
          zone: true,
          latitude: true,
          longitude: true,
          geofenceM: true,
          erpnextAddressId: true,
        },
      },
      ticketCategory: { select: { name: true, skillId: true } },
      ticketSubcategory: { select: { name: true } },
    },
  });
  if (!ticket) throw new NotFoundError('Ticket not found');

  const openCall = await prisma.serviceCall.findFirst({
    where: {
      branchId,
      ticketId: ticket.id,
      isDeleted: false,
      status: { notIn: DONE_CALL },
    },
    include: {
      engineers: {
        orderBy: [{ isLead: 'desc' }, { engineerId: 'asc' }],
      },
    },
    orderBy: { id: 'desc' },
  });

  const callEngIds = openCall ? openCall.engineers.map(e => e.engineerId) : [];
  const engRows = callEngIds.length > 0
    ? await prisma.engineer.findMany({
        where: { id: { in: callEngIds } },
        select: { id: true, displayName: true },
      })
    : [];
  const engNameMap = new Map(engRows.map(e => [e.id.toString(), e.displayName]));

  const today = istDateString();
  const callScheduled = openCall?.scheduledDate ? openCall.scheduledDate.toISOString().slice(0, 10) : null;
  const date = requestedDate && /^\d{4}-\d{2}-\d{2}$/.test(requestedDate)
    ? requestedDate
    : (callScheduled ?? today);

  const engineers = await suggestEngineersForAssign(prisma, branchId, {
    skillId: ticket.ticketCategory?.skillId ?? null,
    siteId: ticket.serviceSiteId,
    date,
    exceptCallId: openCall?.id ?? null,
  });

  const site = ticket.serviceSite;
  return {
    ticket: {
      id: ticket.id.toString(),
      ticketNo: ticket.ticketNumber ?? ticket.localId,
      subject: ticket.subject ?? '',
      description: ticket.description ?? '',
      priority: ticket.priority ?? 'P3',
      status: ticket.localStatus ?? 'New',
      coverage: ticket.coverageType ?? 'Chargeable',
      customerName: ticket.customer?.name ?? ticket.companyName ?? '',
      siteName: site?.siteName ?? '',
      city: site?.city ?? '',
      address: site?.address ?? '',
      zoneName: site?.zone ?? '',
      siteId: site ? site.id.toString() : null,
      siteCustomerId: site ? site.customerId.toString() : null,
      hasLocation: site?.latitude != null && site?.longitude != null,
      geofenceM: site?.geofenceM ?? 200,
      fromErpnext: Boolean(site?.erpnextAddressId),
      category: [ticket.ticketCategory?.name, ticket.ticketSubcategory?.name].filter(Boolean).join(' › '),
    },
    closed: ticket.isClosed === 1n || CLOSED_TICKET.has(ticket.localStatus ?? ''),
    call: openCall
      ? {
          id: openCall.id.toString(),
          callNo: openCall.callNo,
          status: openCall.status,
          callType: openCall.callType,
          scheduledDate: callScheduled,
          slotStart: openCall.slotStart,
          slotEnd: openCall.slotEnd,
          engineers: openCall.engineers.map(ce => ({
            id: ce.engineerId.toString(),
            name: engNameMap.get(ce.engineerId.toString()) ?? `Engineer #${ce.engineerId}`,
            isLead: ce.isLead,
          })),
        }
      : null,
    date,
    engineers,
  };
}

export async function unassignServiceCall(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    reason?: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "ServiceCall" WHERE id = ${input.callId} AND branch_id = ${input.branchId} FOR UPDATE`;
    const call = await tx.serviceCall.findFirst({
      where: { id: input.callId, branchId: input.branchId, isDeleted: false },
    });
    if (!call) throw new NotFoundError('Service call not found');
    if (call.status === 'Completed' || call.status === 'Cancelled') {
      throw new ConflictError(`Cannot unassign a ${call.status} service call`);
    }

    await tx.callEngineer.deleteMany({ where: { callId: call.id } });
    const updated = await tx.serviceCall.update({
      where: { id: call.id },
      data: {
        status: 'Pending Assignment',
        scheduledDate: null,
        slotStart: null,
        slotEnd: null,
        updatedBy: input.actorId,
      },
      include: { engineers: true },
    });

    await tx.callActivity.create({
      data: {
        callId: call.id,
        activityType: 'Unassigned',
        message: input.reason?.trim()
          ? `Unassigned engineers: ${input.reason.trim()}`
          : 'Unassigned engineers and returned call to Pending Assignment',
        userId: input.actorId,
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'service_call.unassign',
      actorRef: input.actorRef,
      subjectRef: call.callNo,
      outcome: 'succeeded',
    });

    return updated;
  });
}

export async function assignTicketEngineers(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    engineerIds: bigint[];
    leadEngineerId?: bigint | null;
    scheduledDate: string;
    slotStart?: string | null;
    slotEnd?: string | null;
    callType?: string;
    note?: string;
    allowOverbook?: boolean;
    overbookReason?: string;
    confirmSlotClash?: boolean;
    requestedBy?: 'Customer' | 'Engineer' | 'Office';
    reason?: string;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    // Concurrent first assignments must reuse the same open visit.
    await tx.$queryRaw`SELECT id FROM "Ticket" WHERE id = ${input.ticketId} AND "branchId" = ${input.branchId} FOR UPDATE`;
    const ticket = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    if (ticket.isClosed === 1n || CLOSED_TICKET.has(ticket.localStatus ?? '')) {
      throw new ConflictError(`${ticket.ticketNumber ?? ticket.localId} is ${ticket.localStatus}. Cannot assign engineers.`);
    }
    if (!ticket.customerId || !ticket.serviceSiteId || !ticket.categoryId) {
      throw new BadRequestError('Ticket is missing customer, site, or category required for a service visit.');
    }

    // Lock the existing visit before comparing the previous and requested schedule.
    await tx.$queryRaw`SELECT id FROM "ServiceCall"
      WHERE branch_id = ${input.branchId} AND ticket_id = ${ticket.id}
      AND NOT is_deleted AND status NOT IN ('Completed', 'Cancelled')
      ORDER BY id DESC LIMIT 1 FOR UPDATE`;
    let openCall = await tx.serviceCall.findFirst({
      where: {
        branchId: input.branchId,
        ticketId: ticket.id,
        isDeleted: false,
        status: { notIn: DONE_CALL },
      },
      orderBy: { id: 'desc' },
    });

    const created = !openCall;
    if (!openCall) {
      const candidateCallType = input.callType ?? 'Complaint';
      const callType = CALL_TYPES.find(value => value === candidateCallType);
      if (!callType) throw new BadRequestError('Choose a valid visit type');
      openCall = await createServiceCallInTransaction(tx, {
        branchId: input.branchId,
        ticketId: ticket.id,
        callType,
        customerId: ticket.customerId!,
        siteId: ticket.serviceSiteId!,
        contactId: ticket.contactId,
        categoryId: ticket.categoryId!,
        subject: (ticket.subject ?? 'Service Visit').slice(0, 120),
        description: ticket.description ?? '',
        priority: (['P1', 'P2', 'P3', 'P4'].includes(ticket.priority ?? '') ? ticket.priority : 'P3') as 'P1' | 'P2' | 'P3' | 'P4',
        ...visitTerms(ticket),
        amcId: ticket.contractId,
        actorId: input.actorId,
        actorRef: input.actorRef,
      });
    }

    const fromSlot = openCall.slotStart ? `${openCall.slotStart}-${openCall.slotEnd}` : '';
    const toSlot = input.slotStart ? `${input.slotStart}-${input.slotEnd}` : '';
    const moved = openCall.status === 'Reschedule Required' || (openCall.scheduledDate &&
      (openCall.scheduledDate.toISOString().slice(0, 10) !== input.scheduledDate || fromSlot !== toSlot));
    if (moved && (!input.requestedBy || (input.reason?.trim().length ?? 0) < 5)) {
      throw new BadRequestError('Choose who requested the change and give a reason of at least five characters.');
    }

    const assigned = await scheduleInTransaction(tx, {
      branchId: input.branchId,
      callId: openCall.id,
      scheduledDate: input.scheduledDate,
      slotStart: input.slotStart || null,
      slotEnd: input.slotEnd || null,
      engineerIds: input.engineerIds,
      leadEngineerId: input.leadEngineerId ?? input.engineerIds[0] ?? null,
      allowOverbook: input.allowOverbook,
      overbookReason: input.overbookReason,
      confirmSlotClash: input.confirmSlotClash,
      actorId: input.actorId,
      actorRef: input.actorRef,
    });

    if (moved && input.requestedBy && input.reason) {
      await tx.callReschedule.create({
        data: {
          branchId: input.branchId, callId: openCall.id, userId: input.actorId,
          fromDate: openCall.scheduledDate, fromSlot, toDate: assigned.scheduledDate!, toSlot,
          requestedBy: input.requestedBy, reason: input.reason.trim(),
        },
      });
    }
    if (input.note?.trim()) {
      await tx.callActivity.create({
        data: {
          callId: openCall.id,
          activityType: 'Note',
          message: input.note.trim(),
          userId: input.actorId,
        },
      });
    }

    return { call: assigned, created };
  });
}
