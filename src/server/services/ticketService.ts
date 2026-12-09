import { randomBytes } from 'node:crypto';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import type { ZohoFsmClient } from '../integrations/zohoClient.ts';
import { istDateString } from '../utils/calendar.ts';

export const TICKET_STATUSES = {
  open: 'Open',
  in_progress: 'In progress',
  pending: 'Pending',
  completed: 'Completed',
  cancelled: 'Cancelled',
  closed: 'Closed',
} as const;

export type TicketRowShape = {
  id: bigint;
  localId: string;
  ticketNo: string | null;
  createdAtUtc: Date | null;
  createdAtUtcSource: string | null;
  legacyCompanyId: string | null;
  companyName: string | null;
  legacyContactId: string | null;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  serviceId: string | null;
  serviceName: string | null;
  territoryId: string | null;
  territoryName: string | null;
  serviceAddressId: string | null;
  billingAddressId: string | null;
  addressText: string | null;
  category: string | null;
  subcategory: string | null;
  summary: string | null;
  description: string | null;
  priority: string | null;
  sla: string | null;
  agent: string | null;
  device: string | null;
  affected: string | null;
  warranty: string | null;
  warrantyProvider: string | null;
  warrantyExpiry: string | null;
  warrantyRef: string | null;
  diagnostics: string | null;
  chargeLines: string | null;
  altContactName: string | null;
  altContactPhone: string | null;
  legacyAmcId: string | null;
  zohoStatus: string | null;
  zohoRecordId: string | null;
  zohoRecordUid: string | null;
  zohoHttpCode: bigint | null;
  zohoMessage: string | null;
  zohoError: string | null;
  zohoSyncedAtUtc: Date | null;
  zohoAttempts: bigint | null;
  localStatus: string | null;
  statusNote: string | null;
  statusBy: string | null;
  statusAtUtc: Date | null;
  closedAtUtc: Date | null;
  closedWithoutFeedback: bigint | null;
  fsmStatus: string | null;
  fsmStatusAtUtc: Date | null;
  isClosed: bigint | null;
  fsmTechnician: string | null;
};

export function generateLocalTicketId(now = new Date()): string {
  const istDay = istDateString(now).replace(/-/g, '');
  const timePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(now)
    .replace(/:/g, '');
  return `LOCAL-${istDay}-${timePart}-${randomBytes(3).toString('hex')}`;
}

export function ticketRowToSummaryView(r: TicketRowShape) {
  return {
    local_id: r.localId,
    saved_at: r.createdAtUtc?.toISOString() ?? r.createdAtUtcSource ?? '',
    local_status: r.localStatus ?? 'open',
    ticket: {
      ticket_id: r.ticketNo,
      company: r.companyName,
      full_name: r.contactName,
      first_name: r.contactName,
      summary: r.summary,
      priority: r.priority,
      category: r.category,
      assigned_agent: r.agent,
    },
  };
}

export function ticketRowToListView(
  r: TicketRowShape,
  visitMeta?: { visits: number; next_visit: string | null },
) {
  const base = ticketRowToSummaryView(r);
  return {
    ...base,
    ticket: {
      ...base.ticket,
      last_name: '',
      phone: r.phone,
      subcategory: r.subcategory,
    },
    visit_count: visitMeta?.visits ?? 0,
    next_visit: visitMeta?.next_visit ?? null,
    fsm_status: r.fsmStatus ?? null,
    is_closed: Number(r.isClosed ?? 0n),
    local_status: r.localStatus ?? 'open',
    imported: r.zohoStatus === 'imported',
  };
}

export function ticketRowToView(r: TicketRowShape) {
  return {
    local_id: r.localId,
    saved_at: r.createdAtUtc?.toISOString() ?? r.createdAtUtcSource ?? '',
    ticket: {
      ticket_id: r.ticketNo,
      company: r.companyName,
      full_name: r.contactName,
      first_name: r.contactName,
      phone: r.phone,
      alt_contact_name: r.altContactName ?? '',
      alt_contact_phone: r.altContactPhone ?? '',
      email: r.email,
      category: r.category,
      subcategory: r.subcategory,
      summary: r.summary,
      description: r.description,
      priority: r.priority,
      sla: r.sla,
      assigned_agent: r.agent,
      device: r.device,
      affected: r.affected,
      service: r.serviceName,
      territory: r.territoryName,
      address: r.addressText,
      warranty: r.warranty,
      warranty_provider: r.warrantyProvider,
      warranty_expiry: r.warrantyExpiry,
      warranty_ref: r.warrantyRef,
      diagnostics: r.diagnostics ?? null,
    },
    zoho: {
      attempted: Number(r.zohoAttempts ?? 0n) > 0,
      synced: r.zohoStatus === 'success',
      status: r.zohoStatus,
      record_id: r.zohoRecordId,
      record_uid: r.zohoRecordUid,
      request_id: r.zohoRecordId,
      request_uid: r.zohoRecordUid,
      http_code: r.zohoHttpCode ? Number(r.zohoHttpCode) : null,
      message: r.zohoMessage,
      error: r.zohoError,
      synced_at: r.zohoSyncedAtUtc?.toISOString() ?? null,
    },
  };
}

export function summarySimilarity(a: string, b: string): number {
  const norm = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9 ]/gi, ' ')
        .split(' ')
        .filter(w => w.length > 3),
    );
  const wa = norm(a);
  const wb = norm(b);
  if (!wa.size || !wb.size) return 0;
  let common = 0;
  for (const w of wa) {
    if (wb.has(w)) common++;
  }
  return common / Math.min(wa.size, wb.size);
}

export async function setTicketStatusForBranch(
  prisma: PrismaClient,
  zoho: ZohoFsmClient,
  input: { branchId: bigint; localId: string; status: string; note: string; by: string },
) {
  if (!(input.status in TICKET_STATUSES)) {
    return { success: false, statusCode: 400, error: 'Unknown status.' };
  }

  const ticket = await prisma.ticket.findUnique({
    where: { branchId_localId: { branchId: input.branchId, localId: input.localId } },
  });
  if (!ticket) {
    return { success: false, statusCode: 404, error: 'Ticket not found.' };
  }
  if (ticket.localStatus === 'Closed' || ticket.localStatus === 'closed') {
    return {
      success: false,
      statusCode: 403,
      error: 'Revised Q12: Closed tickets are permanently closed and cannot be reopened.',
    };
  }

  let closedWithoutFeedback = 0n;
  if (input.status === 'closed') {
    const submittedFb = await prisma.feedback.findFirst({
      where: {
        branchId: input.branchId,
        ticketId: ticket.id,
        submittedAtUtc: { not: null },
      },
      select: { id: true },
    });
    if (!submittedFb) {
      if (input.note.trim().length < 10) {
        return {
          success: false,
          statusCode: 400,
          needs_feedback: true,
          error:
            'No customer feedback on this ticket. Either collect it, or write a short note explaining why it is being closed without any.',
        };
      }
      closedWithoutFeedback = 1n;
    }
  }

  let fsmPush: { ok: boolean; status?: string; error?: string } | null = null;
  const now = new Date();

  if (['completed', 'cancelled', 'closed'].includes(input.status) && ticket.zohoRecordId?.trim()) {
    const targetFsm = input.status === 'cancelled' ? zoho.cfg.statusCancelled : zoho.cfg.statusCompleted;
    const push = await zoho.updateWorkOrderStatus(ticket.zohoRecordId.trim(), targetFsm);
    fsmPush = { ok: push.ok, status: targetFsm, error: push.error };
    if (push.ok) {
      await prisma.ticket.update({
        where: { branchId_id: { branchId: input.branchId, id: ticket.id } },
        data: { fsmStatus: targetFsm, fsmStatusAtUtc: now },
      });
    }
  }

  await prisma.$transaction(async tx => {
    await tx.ticket.update({
      where: { branchId_id: { branchId: input.branchId, id: ticket.id } },
      data: {
        localStatus: input.status,
        statusNote: input.note.trim(),
        statusBy: input.by.trim(),
        statusAtUtc: now,
        closedAtUtc: input.status === 'closed' ? now : null,
        closedWithoutFeedback,
      },
    });
    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'status_change',
        actorRef: input.by.trim() || null,
        fromStatus: ticket.localStatus ?? 'open',
        toStatus: input.status,
        note: input.note.trim() || null,
        atUtc: now,
      },
    });
  });

  return {
    success: true,
    statusCode: 200,
    status: input.status,
    label: TICKET_STATUSES[input.status as keyof typeof TICKET_STATUSES],
    closed_without_feedback: closedWithoutFeedback === 1n,
    fsm: fsmPush,
  };
}
