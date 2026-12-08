import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext } from '../auth.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import type { ZohoFsmClient } from '../integrations/zohoClient.ts';
import { setTicketStatusForBranch } from '../services/ticketService.ts';
import { istDateString, parseCalendarDate } from '../utils/calendar.ts';
import { validateBody } from '../validate.ts';

export const VISIT_OUTCOMES = {
  completed: 'Completed — job done',
  partial: 'Partially done — more work needed',
  not_started: 'Could not start — blocked',
  cancelled: 'Cancelled before reaching site',
} as const;

export const BLOCKER_REASONS: Record<string, Record<string, string>> = {
  'Site access': {
    access_denied: 'Site access denied / gate pass not issued',
    security_clearance: 'Security clearance or permission pending',
    contact_absent: 'Site contact / caller not available',
    area_occupied: 'Work area occupied or in use',
    no_permission_work: 'Work permit (hot work / height) not approved',
  },
  'Site readiness': {
    civil_pending: 'Civil work not ready (conduit, ceiling, trench)',
    power_unavailable: 'Power not available at site',
    network_unavailable: 'Network / ISP link down or IP not provided',
    existing_infra_fault: 'Existing infrastructure faulty (cable, port, DB)',
    environment_unsafe: 'Site conditions unsafe to work',
  },
  'Material & tools': {
    material_unavailable: 'Material not available at site',
    material_short: 'Material short-supplied against BOQ',
    wrong_material: 'Wrong material / model delivered',
    tools_unavailable: 'Tools or instruments not available',
    height_access: 'Ladder / scaffolding / harness not available',
    awaiting_procurement: 'Awaiting purchase or OEM replacement',
    vehicle_issue: 'Vehicle or transport not available',
  },
  People: {
    engineer_unavailable: 'Engineer unavailable or reassigned',
    skill_mismatch: 'Task needs a different skill set',
    accident_injury: 'Accident or injury at site',
    third_party_pending: 'Waiting on vendor / OEM / third party',
  },
  'Commercial & scope': {
    scope_mismatch: 'Scope differs from BOQ / work order',
    approval_pending: 'Client approval or sign-off pending',
    po_pending: 'PO or payment clearance pending',
    rate_not_agreed: 'Rate for extra work not agreed',
    customer_postponed: 'Customer postponed the visit',
  },
  External: {
    weather: 'Weather (rain, storm, heat)',
    strike_bandh: 'Strike, bandh or local disruption',
    holiday_closure: 'Site closed / holiday',
    other: 'Other (explain below)',
  },
};

export const BLOCKER_RESPONSIBLE_PARTIES: Record<string, string> = {
  us: 'Dreamzcraft',
  customer: 'Customer / site',
  vendor: 'Vendor / OEM',
  consultant: 'Consultant / PMC',
  external: 'External / nobody',
};

export function blockerReasonLabel(code: string): string {
  for (const group of Object.values(BLOCKER_REASONS)) {
    if (code in group) return group[code];
  }
  return code;
}

const logVisitSchema = z.object({
  local_id: z.string().min(1),
  outcome: z.enum(['completed', 'partial', 'not_started', 'cancelled']),
  visit_date: z.string().optional().default(''),
  engineer: z.string().optional().default(''),
  blocker_id: z.coerce.number().int().positive().optional().nullable(),
  notes: z.string().optional().default(''),
  next_visit_on: z.string().optional().default(''),
});

const visitOutcomeSchema = logVisitSchema.extend({
  reason_code: z.string().optional().default(''),
  responsible: z.string().optional().default(''),
  severity: z.string().optional().default('medium'),
  details: z.string().optional().default(''),
  billable: z.boolean().optional().default(false),
  batch_id: z.string().optional().default(''),
});

const createBlockerSchema = z.object({
  local_id: z.string().min(1),
  reason_code: z.string().min(1),
  responsible: z.string().optional().default(''),
  severity: z.string().optional().default('medium'),
  details: z.string().optional().default(''),
  reported_by: z.string().optional().default(''),
  expected_clear_on: z.string().optional().default(''),
  revisit_on: z.string().optional().default(''),
  billable: z.boolean().optional().default(false),
  batch_id: z.string().optional().default(''),
});

const resolveBlockerSchema = z.object({
  id: z.coerce.number().int().positive(),
  note: z.string().optional().default(''),
});

export async function getPlannerBacklog(prisma: PrismaClient, branchId: bigint) {
  const todayStr = istDateString();
  const tickets = await prisma.ticket.findMany({
    where: { branchId },
    include: {
      blockers: { where: { status: 'open' }, orderBy: { id: 'desc' } },
      visits: { orderBy: { number: 'asc' } },
    },
    orderBy: { id: 'desc' },
    take: 400,
  });

  const out: Array<Record<string, unknown>> = [];
  for (const t of tickets) {
    const ls = t.localStatus ?? '';
    if (ls === 'closed' || ls === 'cancelled') continue;

    const reasons: string[] = [];
    const openBlocker = t.blockers[0] ?? null;
    if (openBlocker) reasons.push('blocker');
    if (ls === 'pending') reasons.push('pending');

    const hasCompletedVisit = t.visits.some(v => v.outcome === 'completed');
    if (t.visits.length > 0 && !hasCompletedVisit && ls !== 'completed') {
      if (!reasons.includes('pending')) reasons.push('pending');
    }

    const assigned = Boolean(t.agent?.trim());
    if (!assigned && ls !== 'completed') {
      reasons.push('new');
    }
    if (!reasons.length) continue;

    if (assigned && !reasons.includes('blocker') && !reasons.includes('pending')) continue;

    let maxNext: string | null = null;
    for (const v of t.visits) {
      if (v.nextVisitOn && (!maxNext || v.nextVisitOn > maxNext)) maxNext = v.nextVisitOn;
    }
    const nextVisit = openBlocker?.revisitOn || openBlocker?.expectedClearOn || maxNext || null;
    const jobStatus = reasons.includes('blocker')
      ? 'blocker'
      : reasons.includes('pending')
        ? 'pending'
        : 'new';

    out.push({
      local_id: t.localId,
      ticket_no: t.ticketNo,
      company_name: t.companyName,
      contact_name: t.contactName,
      phone: t.phone,
      summary: t.summary,
      priority: t.priority,
      sla: t.sla,
      agent: t.agent,
      local_status: t.localStatus ?? 'open',
      zoho_record_id: t.zohoRecordId,
      address_text: t.addressText,
      company_id: t.legacyCompanyId,
      contact_id: t.legacyContactId,
      service_id: t.serviceId,
      service_name: t.serviceName,
      territory_id: t.territoryId,
      service_address_id: t.serviceAddressId,
      charge_lines: t.chargeLines,
      blocker: openBlocker?.reasonLabel ?? null,
      next_visit: nextVisit,
      visits: t.visits.length,
      in_fsm: Boolean(t.zohoRecordId?.trim()),
      assigned,
      overdue: Boolean(nextVisit && nextVisit < todayStr),
      due_today: Boolean(nextVisit && nextVisit === todayStr),
      reasons,
      job_status: jobStatus,
    });
  }

  const rank: Record<string, number> = { blocker: 0, pending: 1, new: 2 };
  out.sort((a, b) => {
    const ra = rank[String(a.job_status)] ?? 3;
    const rb = rank[String(b.job_status)] ?? 3;
    if (ra !== rb) return ra - rb;
    return String(a.next_visit ?? '9999').localeCompare(String(b.next_visit ?? '9999'));
  });

  return out.slice(0, 200);
}

export function createVisitsAndBlockersRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  zoho: ZohoFsmClient;
}) {
  const router = express.Router();
  const { prisma, authenticate, zoho } = options;

  const visitCost = Number(process.env.VISIT_COST || '800') || 800;

  async function insertVisit(branchId: bigint, body: z.infer<typeof logVisitSchema>) {
    const ticket = await prisma.ticket.findUnique({
      where: { branchId_localId: { branchId, localId: body.local_id.trim() } },
      select: { id: true, localId: true },
    });
    if (!ticket) return { success: false, error: 'Ticket not found.' };

    const dateStr = body.visit_date.trim() || istDateString();
    const visitDate = parseCalendarDate(dateStr);

    const agg = await prisma.visit.aggregate({
      where: { branchId, ticketId: ticket.id },
      _max: { number: true },
    });
    const nextNo = (agg._max.number ?? 0n) + 1n;

    await prisma.visit.create({
      data: {
        branchId,
        ticketId: ticket.id,
        localId: ticket.localId,
        number: nextNo,
        date: visitDate,
        dateSource: dateStr,
        engineer: body.engineer.trim(),
        outcome: body.outcome,
        blockerId: body.blocker_id ? BigInt(body.blocker_id) : null,
        notes: body.notes.trim(),
        nextVisitOn: body.next_visit_on.trim(),
        loggedAtUtc: new Date(),
        loggedAtUtcSource: new Date().toISOString(),
      },
    });

    return { success: true, visit_no: Number(nextNo), repeat: nextNo > 1n };
  }

  router.get('/visits.json', authenticate, requireBranchAccess('visits:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);

    const [visits, blockers] = await Promise.all([
      prisma.visit.findMany({
        where: { branchId },
        include: { ticket: true },
        orderBy: [{ ticketId: 'asc' }, { number: 'asc' }],
      }),
      prisma.blocker.findMany({
        where: { branchId },
        select: { ticketId: true, reasonLabel: true, responsible: true },
      }),
    ]);

    const counts: Record<string, { visits: number; done: number; next_visit: string | null }> = {};
    const perTicket = new Map<bigint, typeof visits>();

    for (const v of visits) {
      const list = perTicket.get(v.ticketId) ?? [];
      list.push(v);
      perTicket.set(v.ticketId, list);

      const c = counts[v.localId] ?? { visits: 0, done: 0, next_visit: null };
      c.visits++;
      if (v.outcome === 'completed') c.done++;
      if (v.nextVisitOn && (!c.next_visit || v.nextVisitOn > c.next_visit)) c.next_visit = v.nextVisitOn;
      counts[v.localId] = c;
    }

    let closed = 0;
    let firstTimeFixed = 0;
    let repeatTickets = 0;
    let wastedVisits = 0;
    const openRepeat: Array<{ local_id: string; visits: number }> = [];
    const watchlist: Array<Record<string, unknown>> = [];
    const repeatTicketIds = new Set<bigint>();

    for (const [tid, rows] of perTicket.entries()) {
      for (const r of rows) {
        if (r.outcome !== 'completed') wastedVisits++;
      }
      const completed = rows.find(r => r.outcome === 'completed');
      if (completed) {
        closed++;
        if (completed.number === 1n) firstTimeFixed++;
      }
      if (rows.length > 1) {
        repeatTickets++;
        repeatTicketIds.add(tid);
        if (!completed) {
          openRepeat.push({ local_id: rows[0].localId, visits: rows.length });
          const t = rows[0].ticket;
          watchlist.push({
            local_id: t.localId,
            visits: rows.length,
            last_visit: rows[rows.length - 1].date.toISOString().slice(0, 10),
            next_visit: counts[t.localId]?.next_visit ?? null,
            ticket_no: t.ticketNo,
            company_name: t.companyName,
            summary: t.summary,
            agent: t.agent,
            priority: t.priority,
          });
        }
      }
    }

    watchlist.sort((a, b) => Number(b.visits) - Number(a.visits));

    const reasonCounts = new Map<string, number>();
    const respCounts = new Map<string, number>();
    for (const b of blockers) {
      const respKey = b.responsible ?? '';
      respCounts.set(respKey, (respCounts.get(respKey) ?? 0) + 1);
      if (repeatTicketIds.has(b.ticketId)) {
        const lbl = b.reasonLabel ?? 'Unspecified';
        reasonCounts.set(lbl, (reasonCounts.get(lbl) ?? 0) + 1);
      }
    }

    const ticketsWithVisits = perTicket.size;
    res.status(200).json({
      success: true,
      outcomes: VISIT_OUTCOMES,
      kpis: {
        tickets_with_visits: ticketsWithVisits,
        total_visits: visits.length,
        closed,
        first_time_fixed: firstTimeFixed,
        ftfr: closed > 0 ? Math.round((firstTimeFixed / closed) * 100) : null,
        repeat_tickets: repeatTickets,
        open_repeat: openRepeat,
        wasted_visits: wastedVisits,
        wasted_cost: Math.round(wastedVisits * visitCost),
        avg_visits: ticketsWithVisits > 0 ? Math.round((visits.length / ticketsWithVisits) * 100) / 100 : 0,
        revisit_reasons: [...reasonCounts.entries()]
          .map(([label, count]) => ({ label, count }))
          .sort((a, b) => b.count - a.count),
        responsibility: [...respCounts.entries()]
          .map(([code, count]) => ({ code, count }))
          .sort((a, b) => b.count - a.count),
        visit_cost: visitCost,
      },
      watchlist: watchlist.slice(0, 50),
      counts,
    });
  });

  router.post(
    '/visits.json',
    authenticate,
    requireBranchAccess('visits:write'),
    validateBody(logVisitSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const body = (req as unknown as { validatedBody: z.infer<typeof logVisitSchema> }).validatedBody;
      const out = await insertVisit(BigInt(branch.branchId), body);
      res.status(out.success ? 200 : 400).json(out);
    },
  );

  router.post(
    '/visit-outcome',
    authenticate,
    requireBranchAccess('visits:write'),
    validateBody(visitOutcomeSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof visitOutcomeSchema> }).validatedBody;
      const needsBlocker = body.outcome !== 'completed';

      if (needsBlocker) {
        if (!body.reason_code.trim()) {
          res.status(400).json({
            success: false,
            needs_blocker: true,
            error: 'Pick the reason the job was not completed.',
          });
          return;
        }
        if (body.notes.trim().length < 5) {
          res.status(400).json({
            success: false,
            needs_blocker: true,
            needs_note: true,
            error: 'Write briefly what happened and what is needed to finish it.',
          });
          return;
        }
      }

      const ticket = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId: body.local_id.trim() } },
        select: { id: true, localId: true },
      });
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket not found.' });
        return;
      }

      let createdBlockerId: bigint | null = null;
      if (needsBlocker) {
        const reason = body.reason_code.trim();
        if (reason === 'other' && !body.details.trim()) {
          res.status(400).json({ success: false, error: 'Describe the reason when choosing Other.' });
          return;
        }
        const b = await prisma.blocker.create({
          data: {
            branchId,
            ticketId: ticket.id,
            localId: ticket.localId,
            reason,
            reasonLabel: blockerReasonLabel(reason),
            responsible: body.responsible.trim(),
            severity: body.severity.trim() || 'medium',
            details: body.details.trim(),
            reportedBy: body.engineer.trim() || auth.login,
            reportedAtUtc: new Date(),
            reportedAtUtcSource: new Date().toISOString(),
            expectedClearOn: body.next_visit_on.trim(),
            revisitOn: body.next_visit_on.trim(),
            billable: body.billable ? 1n : 0n,
            status: 'open',
            batchId: body.batch_id.trim(),
          },
        });
        createdBlockerId = b.id;
        if (body.batch_id.trim()) {
          await prisma.attachment.updateMany({
            where: { branchId, batchId: body.batch_id.trim() },
            data: { ticketId: ticket.id, localId: ticket.localId },
          });
        }
      }

      const visit = await insertVisit(branchId, {
        ...body,
        blocker_id: createdBlockerId ? Number(createdBlockerId) : body.blocker_id,
      });
      if (!visit.success) {
        res.status(400).json(visit);
        return;
      }

      const newStatus =
        body.outcome === 'completed'
          ? 'completed'
          : body.outcome === 'cancelled'
            ? 'cancelled'
            : 'pending';

      const statusRes = await setTicketStatusForBranch(prisma, zoho, {
        branchId,
        localId: ticket.localId,
        status: newStatus,
        note: body.notes,
        by: body.engineer || auth.login,
      });

      let needsFeedback = false;
      if (body.outcome === 'completed') {
        const fb = await prisma.feedback.findFirst({
          where: { branchId, ticketId: ticket.id, submittedAtUtc: { not: null } },
          select: { id: true },
        });
        needsFeedback = !fb;
      }

      await recordAuditEvent(prisma, {
        branchId,
        action: 'visit.outcome',
        actorRef: auth.login,
        subjectRef: ticket.localId,
        outcome: 'succeeded',
        metadata: { outcome: body.outcome, visitNo: visit.visit_no },
      });

      res.status(200).json({
        success: true,
        visit_no: visit.visit_no,
        repeat: visit.repeat,
        outcome: body.outcome,
        local_status: newStatus,
        ...(createdBlockerId ? { blocker: { success: true, id: Number(createdBlockerId) } } : {}),
        ...(needsBlocker ? { pending: body.next_visit_on.trim() !== '' } : {}),
        ...(body.outcome === 'completed'
          ? { fsm_pushed: Boolean(statusRes.fsm?.ok), fsm_error: statusRes.fsm?.error ?? null, needs_feedback: needsFeedback }
          : {}),
      });
    },
  );

  router.get('/blockers.json', authenticate, requireBranchAccess('blockers:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const todayMs = Date.parse(istDateString() + 'T00:00:00Z');

    const [allBlockers, openRows] = await Promise.all([
      prisma.blocker.findMany({ where: { branchId } }),
      prisma.blocker.findMany({
        where: { branchId, status: 'open' },
        include: { ticket: true },
        orderBy: { id: 'desc' },
        take: 200,
      }),
    ]);

    const byReason = new Map<string, number>();
    const byResp = new Map<string, number>();
    let openCount = 0;
    let clearedCount = 0;

    for (const b of allBlockers) {
      if (b.status === 'open') openCount++;
      else if (b.status === 'cleared') clearedCount++;
      const lbl = b.reasonLabel || b.reason;
      byReason.set(lbl, (byReason.get(lbl) ?? 0) + 1);
      if (b.status === 'open') {
        const key = b.responsible ?? '';
        const partyLabel = BLOCKER_RESPONSIBLE_PARTIES[key] ?? (key || 'Unspecified');
        byResp.set(partyLabel, (byResp.get(partyLabel) ?? 0) + 1);
      }
    }

    const open = openRows.map(b => {
      const daysOpen = Math.max(0, Math.floor((Date.now() - b.reportedAtUtc.getTime()) / 86400_000));
      const exp = (b.expectedClearOn ?? '').trim();
      const overdue = Boolean(exp && Date.parse(exp + 'T00:00:00Z') < todayMs);
      return {
        id: Number(b.id),
        local_id: b.localId,
        reason_code: b.reason,
        reason_label: b.reasonLabel,
        responsible: b.responsible,
        severity: b.severity,
        details: b.details,
        reported_by: b.reportedBy,
        reported_at: b.reportedAtUtc.toISOString(),
        expected_clear_on: b.expectedClearOn,
        revisit_on: b.revisitOn,
        billable: Number(b.billable ?? 0n),
        status: b.status,
        ticket_no: b.ticket.ticketNo,
        company_name: b.ticket.companyName,
        contact_name: b.ticket.contactName,
        summary: b.ticket.summary,
        agent: b.ticket.agent,
        days_open: daysOpen,
        overdue,
      };
    });

    res.status(200).json({
      success: true,
      reasons: BLOCKER_REASONS,
      responsible: BLOCKER_RESPONSIBLE_PARTIES,
      open,
      stats: {
        open: openCount,
        cleared: clearedCount,
        by_reason: [...byReason.entries()].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count),
        by_responsible: [...byResp.entries()].map(([label, count]) => ({ label, count })),
      },
    });
  });

  router.post(
    '/blockers.json',
    authenticate,
    requireBranchAccess('blockers:write'),
    validateBody(createBlockerSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof createBlockerSchema> }).validatedBody;

      if (body.reason_code.trim() === 'other' && !body.details.trim()) {
        res.status(400).json({ success: false, error: 'Describe the reason when choosing Other.' });
        return;
      }

      const ticket = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId: body.local_id.trim() } },
        select: { id: true, localId: true },
      });
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket not found.' });
        return;
      }

      const created = await prisma.blocker.create({
        data: {
          branchId,
          ticketId: ticket.id,
          localId: ticket.localId,
          reason: body.reason_code.trim(),
          reasonLabel: blockerReasonLabel(body.reason_code.trim()),
          responsible: body.responsible.trim(),
          severity: body.severity.trim() || 'medium',
          details: body.details.trim(),
          reportedBy: body.reported_by.trim() || auth.login,
          reportedAtUtc: new Date(),
          reportedAtUtcSource: new Date().toISOString(),
          expectedClearOn: body.expected_clear_on.trim(),
          revisitOn: body.revisit_on.trim(),
          billable: body.billable ? 1n : 0n,
          status: 'open',
          batchId: body.batch_id.trim(),
        },
      });

      if (body.batch_id.trim()) {
        await prisma.attachment.updateMany({
          where: { branchId, batchId: body.batch_id.trim() },
          data: { ticketId: ticket.id, localId: ticket.localId },
        });
      }

      res.status(200).json({ success: true, id: Number(created.id) });
    },
  );

  router.post(
    '/blocker-resolve',
    authenticate,
    requireBranchAccess('blockers:write'),
    validateBody(resolveBlockerSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof resolveBlockerSchema> }).validatedBody;

      const updated = await prisma.blocker.updateMany({
        where: { branchId, id: BigInt(body.id), status: 'open' },
        data: {
          status: 'cleared',
          resolvedAtUtc: new Date(),
          resolvedAtUtcSource: new Date().toISOString(),
          resolutionNote: body.note.trim(),
        },
      });

      res.status(200).json({ success: updated.count > 0 });
    },
  );

  return router;
}
