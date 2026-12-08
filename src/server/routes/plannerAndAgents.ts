import express, { type RequestHandler } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext } from '../auth.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { fsmRecords, type ZohoFsmClient } from '../integrations/zohoClient.ts';
import { BLOCKER_REASONS, getPlannerBacklog, VISIT_OUTCOMES } from './visitsAndBlockers.ts';
import { generateLocalTicketId } from '../services/ticketService.ts';
import { istDateString, istLocalSlotToUtc, parseCalendarDate } from '../utils/calendar.ts';

function normalizeEngineersList(raw: unknown): string[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) arr = raw;
  else if (typeof raw === 'string' && raw.trim()) {
    try {
      const dec = JSON.parse(raw);
      if (Array.isArray(dec)) arr = dec;
    } catch {
      arr = raw.split(',');
    }
  }
  const out: string[] = [];
  for (const item of arr) {
    const n = String(item ?? '').trim();
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

function parseHhMmMinutes(hhmm: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(hhmm.trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function computePlanLoad(rows: Array<{ engineers: string[]; time_from: string; time_to: string }>) {
  const byEng = new Map<string, { engineer: string; jobs: number; minutes: number; clashes: number; slots: Array<[string, string]> }>();
  for (const r of rows) {
    for (const e of r.engineers) {
      const entry = byEng.get(e) ?? { engineer: e, jobs: 0, minutes: 0, clashes: 0, slots: [] };
      entry.jobs++;
      if (r.time_from && r.time_to) {
        const sMin = parseHhMmMinutes(r.time_from);
        const eMin = parseHhMmMinutes(r.time_to);
        if (sMin !== null && eMin !== null && eMin > sMin) {
          entry.minutes += eMin - sMin;
        }
        for (const s of entry.slots) {
          if (r.time_from < s[1] && s[0] < r.time_to) {
            entry.clashes++;
            break;
          }
        }
        entry.slots.push([r.time_from, r.time_to]);
      }
      byEng.set(e, entry);
    }
  }
  return [...byEng.values()]
    .map(l => ({
      engineer: l.engineer,
      jobs: l.jobs,
      minutes: l.minutes,
      clashes: l.clashes,
      hours: Math.round((l.minutes / 60) * 10) / 10,
    }))
    .sort((a, b) => b.jobs - a.jobs);
}

const agentPayloadSchema = z.array(
  z.object({
    id: z.string().optional(),
    fsm_user_id: z.string().optional(),
    profile_id: z.string().optional(),
    name: z.string().min(1),
    role: z.string().optional(),
    phone: z.string().optional(),
    email: z.string().optional(),
    status: z.string().optional(),
    notes: z.string().optional(),
  }),
);

export function createPlannerAndAgentsRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  zoho: ZohoFsmClient;
}) {
  const router = express.Router();
  const { prisma, authenticate, zoho } = options;

  router.get('/planner.json', authenticate, requireBranchAccess('planner:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const dateStr = String(req.query.date ?? '').trim() || istDateString();
    const planDate = parseCalendarDate(dateStr);

    const [planRows, pending] = await Promise.all([
      prisma.callPlan.findMany({
        where: { branchId, planDate },
        include: {
          assignments: {
            include: { engineer: true },
            orderBy: { position: 'asc' },
          },
        },
        orderBy: [{ id: 'asc' }],
      }),
      getPlannerBacklog(prisma, branchId),
    ]);

    const rows = planRows
      .map(r => {
        const engineers = r.assignments.length
          ? r.assignments.map(a => a.engineer.displayName)
          : normalizeEngineersList(r.legacyEngineers);
        return {
          id: Number(r.id),
          plan_date: r.planDate.toISOString().slice(0, 10),
          local_id: r.localId,
          summary: r.summary,
          company: r.company ?? '',
          contact: r.contact ?? '',
          phone: r.phone ?? '',
          address: r.address ?? '',
          time_from: r.timeFrom ?? '',
          time_to: r.timeTo ?? '',
          engineers,
          priority: r.priority ?? '',
          notes: r.notes ?? '',
          sent_at: r.sentAtUtc?.toISOString() ?? null,
          created_at: r.createdAtUtc.toISOString(),
          company_id: r.legacyCompanyId ?? '',
          contact_id: r.legacyContactId ?? '',
          address_id: r.addressId ?? '',
        };
      })
      .sort((a, b) => {
        const aEmpty = a.time_from === '' ? 1 : 0;
        const bEmpty = b.time_from === '' ? 1 : 0;
        if (aEmpty !== bEmpty) return aEmpty - bEmpty;
        if (a.time_from !== b.time_from) return a.time_from.localeCompare(b.time_from);
        return a.id - b.id;
      });

    res.status(200).json({
      success: true,
      date: dateStr,
      rows,
      pending,
      load: computePlanLoad(rows),
    });
  });

  router.post('/planner.json', authenticate, requireBranchAccess('planner:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (body.delete_id) {
      const delId = Number(body.delete_id);
      if (!Number.isInteger(delId) || delId <= 0) {
        res.status(400).json({ success: false, error: 'Invalid plan id' });
        return;
      }
      const deleted = await prisma.$transaction(async tx => {
        await tx.planAssignment.deleteMany({ where: { branchId, planId: BigInt(delId) } });
        return tx.callPlan.deleteMany({ where: { branchId, id: BigInt(delId) } });
      });
      res.status(200).json({ success: deleted.count > 0 });
      return;
    }

    if (body.sent_date) {
      const sentDateStr = String(body.sent_date).trim();
      const planDate = parseCalendarDate(sentDateStr);
      const engName = String(body.engineer ?? '').trim();
      const now = new Date();
      if (!engName) {
        await prisma.callPlan.updateMany({
          where: { branchId, planDate },
          data: { sentAtUtc: now, sentAtUtcSource: now.toISOString() },
        });
      } else {
        const rows = await prisma.callPlan.findMany({
          where: { branchId, planDate },
          include: { assignments: { include: { engineer: true } } },
        });
        for (const r of rows) {
          const names = r.assignments.length
            ? r.assignments.map(a => a.engineer.displayName)
            : normalizeEngineersList(r.legacyEngineers);
          if (names.includes(engName)) {
            await prisma.callPlan.update({
              where: { branchId_id: { branchId, id: r.id } },
              data: { sentAtUtc: now, sentAtUtcSource: now.toISOString() },
            });
          }
        }
      }
      res.status(200).json({ success: true });
      return;
    }

    const dateStr = String(body.plan_date ?? '').trim();
    const summary = String(body.summary ?? '').trim();
    const engineers = normalizeEngineersList(body.engineers);
    const timeFrom = String(body.time_from ?? '').trim();
    const timeTo = String(body.time_to ?? '').trim();

    if (!dateStr) {
      res.status(400).json({ success: false, error: 'Pick the date this is planned for.' });
      return;
    }
    if (!summary) {
      res.status(400).json({ success: false, error: 'Say what the job is.' });
      return;
    }
    if (!engineers.length) {
      res.status(400).json({ success: false, error: 'Assign at least one engineer.' });
      return;
    }
    if (timeFrom && timeTo && timeTo <= timeFrom) {
      res.status(400).json({ success: false, error: 'The finish time must be after the start time.' });
      return;
    }

    const planDate = parseCalendarDate(dateStr);
    const localId = String(body.local_id ?? '').trim() || null;
    let ticketId: bigint | null = null;
    if (localId) {
      const t = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId } },
        select: { id: true },
      });
      if (!t) {
        res.status(400).json({ success: false, error: 'Referenced ticket does not belong to this branch.' });
        return;
      }
      ticketId = t.id;
    }

    const now = new Date();
    const created = await prisma.$transaction(async tx => {
      const plan = await tx.callPlan.create({
        data: {
          branchId,
          ticketId,
          localId,
          planDate,
          planDateSource: dateStr,
          summary,
          company: String(body.company ?? '').trim(),
          contact: String(body.contact ?? '').trim(),
          phone: String(body.phone ?? '').trim(),
          address: String(body.address ?? '').trim(),
          timeFrom,
          timeTo,
          legacyEngineers: JSON.stringify(engineers),
          priority: String(body.priority ?? '').trim(),
          notes: String(body.notes ?? '').trim(),
          createdAtUtc: now,
          createdAtUtcSource: now.toISOString(),
          legacyCompanyId: String(body.company_id ?? '').trim(),
          legacyContactId: String(body.contact_id ?? '').trim(),
          addressId: String(body.address_id ?? '').trim(),
        },
      });

      const branchEngineers = await tx.engineer.findMany({
        where: { branchId },
        select: { id: true, displayName: true },
      });
      const engByName = new Map(branchEngineers.map(e => [e.displayName.trim().toLowerCase(), e.id]));
      for (let i = 0; i < engineers.length; i++) {
        const eid = engByName.get(engineers[i].toLowerCase());
        if (eid) {
          await tx.planAssignment.create({
            data: { branchId, planId: plan.id, engineerId: eid, position: i },
          });
        }
      }
      return plan;
    });

    res.status(200).json({ success: true, id: Number(created.id) });
  });

  router.post('/plan-to-call', authenticate, requireBranchAccess('planner:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const auth = getAuthContext(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const planId = Number(body.plan_id ?? 0);
    if (!Number.isInteger(planId) || planId <= 0) {
      res.status(400).json({ success: false, error: 'No planned job given.' });
      return;
    }

    const plan = await prisma.callPlan.findUnique({
      where: { branchId_id: { branchId, id: BigInt(planId) } },
      include: { assignments: { include: { engineer: true }, orderBy: { position: 'asc' } } },
    });
    if (!plan) {
      res.status(404).json({ success: false, error: 'That planned job no longer exists.' });
      return;
    }
    if (plan.localId) {
      res.status(200).json({
        success: false,
        error: 'A call has already been created for this row.',
        local_id: plan.localId,
      });
      return;
    }

    const serviceId = String(body.service_id ?? zoho.cfg.defaultServiceId ?? '').trim();
    if (!serviceId) {
      res.status(200).json({
        success: false,
        needs_service: true,
        error: 'No default service is set. Pick a service on the form or configure ZOHO_FSM_SERVICE_ID.',
      });
      return;
    }

    const now = new Date();
    const localId = generateLocalTicketId(now);
    const engineers = plan.assignments.length
      ? plan.assignments.map(a => a.engineer.displayName)
      : normalizeEngineersList(plan.legacyEngineers);
    const timing = `${plan.timeFrom ?? ''}${plan.timeTo ? ' - ' + plan.timeTo : ''}`.trim();
    const description = timing ? `Planned for ${plan.planDate.toISOString().slice(0, 10)} ${timing}` : '';

    const ticket = await prisma.$transaction(async tx => {
      const created = await tx.ticket.create({
        data: {
          branchId,
          localId,
          ticketNo: localId,
          createdAtUtc: now,
          createdAtUtcSource: now.toISOString(),
          legacyCompanyId: plan.legacyCompanyId || null,
          companyName: plan.company || null,
          legacyContactId: plan.legacyContactId || null,
          contactName: plan.contact || null,
          phone: plan.phone || null,
          serviceId,
          territoryId: zoho.cfg.defaultTerritoryId || null,
          serviceAddressId: plan.addressId || null,
          billingAddressId: plan.addressId || null,
          addressText: plan.address || null,
          category: 'Planned call',
          summary: plan.summary || 'Planned service call',
          description,
          priority: plan.priority || 'Medium',
          agent: engineers.join(', '),
          localStatus: 'open',
          zohoStatus: 'pending',
          zohoAttempts: 0n,
        },
      });
      await tx.callPlan.update({
        where: { branchId_id: { branchId, id: plan.id } },
        data: { ticketId: created.id, localId },
      });
      await tx.ticketHistory.create({
        data: {
          branchId,
          ticketId: created.id,
          kind: 'plan_to_call',
          actorRef: auth.login,
          toStatus: 'open',
          atUtc: now,
        },
      });
      return created;
    });

    const zohoRes = await zoho.createWorkOrder({
      ticket_no: ticket.ticketNo,
      company_id: ticket.legacyCompanyId,
      contact_id: ticket.legacyContactId,
      service_id: ticket.serviceId,
      service_address_id: ticket.serviceAddressId,
      billing_address_id: ticket.billingAddressId,
      territory_id: ticket.territoryId,
      summary: ticket.summary,
      description: ticket.description,
      priority: ticket.priority,
      category: ticket.category,
      agent: ticket.agent,
      phone: ticket.phone,
    });

    await prisma.ticket.update({
      where: { branchId_id: { branchId, id: ticket.id } },
      data: {
        zohoStatus: zohoRes.status,
        zohoRecordId: zohoRes.record_id,
        zohoRecordUid: zohoRes.record_uid,
        zohoHttpCode: zohoRes.http_code !== null ? BigInt(zohoRes.http_code) : null,
        zohoMessage: zohoRes.message,
        zohoError: zohoRes.error,
        zohoSyncedAtUtc: zohoRes.synced ? new Date() : null,
        zohoAttempts: { increment: 1 },
      },
    });

    res.status(200).json({
      success: zohoRes.synced,
      created_locally: true,
      local_id: localId,
      synced: zohoRes.synced,
      record_id: zohoRes.record_id,
      error: zohoRes.error,
      http_code: zohoRes.http_code,
      assigned: [],
      assign_errors: [],
    });
  });

  router.get('/pending-calls.json', authenticate, requireBranchAccess('planner:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const pending = await getPlannerBacklog(prisma, BigInt(branch.branchId));
    res.status(200).json({
      success: true,
      pending,
      reasons: BLOCKER_REASONS,
      outcomes: VISIT_OUTCOMES,
    });
  });

  router.get('/engineer-schedule.json', authenticate, requireBranchAccess('planner:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const names = String(req.query.names ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    const dateStr = String(req.query.date ?? '').trim() || istDateString();
    parseCalendarDate(dateStr);

    if (!names.length) {
      res.status(200).json({ success: true, engineers: [], suggested: null });
      return;
    }

    const dayStartUtc = istLocalSlotToUtc(dateStr, '00:00')!;
    const dayEndUtc = istLocalSlotToUtc(dateStr, '23:59')!;

    const appts = await prisma.serviceAppointment.findMany({
      where: {
        branchId,
        startUtc: { gte: dayStartUtc, lte: dayEndUtc },
      },
      include: {
        technicians: { include: { engineer: true } },
      },
    });

    const byEngineer: Record<string, Array<{ appointment: string; summary: string; from: string; to: string; status: string }>> = {};
    for (const n of names) byEngineer[n] = [];
    const nameMap = new Map(names.map(n => [n.toLowerCase(), n]));

    const fmtIstHhMm = (d: Date | null) => {
      if (!d) return '';
      return new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kolkata',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(d);
    };

    for (const ap of appts) {
      const st = (ap.status ?? '').toLowerCase();
      if (st.includes('complet') || st.includes('cancel')) continue;
      for (const tech of ap.technicians) {
        const key = nameMap.get(tech.engineer.displayName.trim().toLowerCase());
        if (!key) continue;
        byEngineer[key].push({
          appointment: ap.appointmentName ?? '',
          summary: ap.summary ?? '',
          from: fmtIstHhMm(ap.startUtc),
          to: fmtIstHhMm(ap.endUtc),
          status: ap.status ?? '',
        });
      }
    }

    const busy: Array<[number, number]> = [];
    for (const slots of Object.values(byEngineer)) {
      for (const s of slots) {
        const sm = parseHhMmMinutes(s.from);
        const em = parseHhMmMinutes(s.to);
        if (sm !== null && em !== null && em > sm) busy.push([sm, em]);
      }
    }
    busy.sort((a, b) => a[0] - b[0]);

    const dayStart = 9 * 60;
    const dayEnd = 18 * 60;
    let cursor = dayStart;
    let suggest: number | null = null;
    for (const [bs, be] of busy) {
      if (bs - cursor >= 120) {
        suggest = cursor;
        break;
      }
      cursor = Math.max(cursor, be);
    }
    if (suggest === null && dayEnd - cursor >= 120) suggest = cursor;
    const fmtMin = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

    res.status(200).json({
      success: true,
      date: dateStr,
      engineers: byEngineer,
      suggested: suggest !== null ? { from: fmtMin(suggest), to: fmtMin(Math.min(suggest + 120, dayEnd)) } : null,
    });
  });

  router.post('/assign-engineer', authenticate, requireBranchAccess('planner:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const auth = getAuthContext(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const localId = String(body.local_id ?? '').trim();
    const names = normalizeEngineersList(body.engineers ?? body.engineer);

    if (!localId || !names.length) {
      res.status(400).json({ success: false, error: 'Pick a ticket and at least one engineer.' });
      return;
    }

    const ticket = await prisma.ticket.findUnique({
      where: { branchId_localId: { branchId, localId } },
    });
    if (!ticket) {
      res.status(404).json({ success: false, error: 'Ticket not found.' });
      return;
    }

    await prisma.ticket.update({
      where: { branchId_id: { branchId, id: ticket.id } },
      data: { agent: names.join(', ') },
    });

    const out: Record<string, unknown> = {
      success: true,
      engineers: names,
      fsm_pushed: false,
    };

    if (!body.push_fsm) {
      res.status(200).json(out);
      return;
    }

    const dateStr = String(body.date ?? '').trim() || istDateString();
    const from = String(body.time_from ?? '').trim() || '09:00';
    const to = String(body.time_to ?? '').trim() || '11:00';
    if (from < zoho.cfg.dayStart || to > zoho.cfg.dayEnd) {
      res.status(200).json({
        ...out,
        outside_hours: true,
        fsm_error: `That slot is ${from}-${to}, outside the working day (${zoho.cfg.dayStart}-${zoho.cfg.dayEnd}).`,
      });
      return;
    }

    const startUtc = istLocalSlotToUtc(dateStr, from);
    const endUtc = istLocalSlotToUtc(dateStr, to);
    const branchEngineers = await prisma.engineer.findMany({
      where: { branchId, isIgnored: false },
    });
    const matched = names
      .map(n => branchEngineers.find(e => e.displayName.trim().toLowerCase() === n.toLowerCase()))
      .filter((e): e is NonNullable<typeof e> => Boolean(e));

    // Persist normalized WorkOrder + ServiceAppointment + AppointmentTechnician locally in MySQL
    const leadName = String(body.lead ?? '').trim() || matched[0]?.displayName || names[0];
    await prisma.$transaction(async tx => {
      let wo = await tx.workOrder.findFirst({ where: { branchId, ticketId: ticket.id } });
      if (!wo) {
        wo = await tx.workOrder.create({
          data: {
            branchId,
            ticketId: ticket.id,
            workOrderNo: ticket.zohoRecordUid ?? ticket.ticketNo,
            summary: ticket.summary,
            status: ticket.fsmStatus ?? 'Scheduled',
          },
        });
      }
      const ap = await tx.serviceAppointment.create({
        data: {
          branchId,
          workOrderId: wo.id,
          summary: ticket.summary,
          territoryId: ticket.territoryId,
          startUtc,
          endUtc,
          status: 'Scheduled',
        },
      });
      for (let i = 0; i < matched.length; i++) {
        await tx.appointmentTechnician.create({
          data: {
            branchId,
            appointmentId: ap.id,
            engineerId: matched[i].id,
            isLead: matched[i].displayName === leadName || i === 0,
            position: i,
          },
        });
      }
      await tx.ticketHistory.create({
        data: {
          branchId,
          ticketId: ticket.id,
          kind: 'engineer_assigned',
          actorRef: auth.login,
          note: names.join(', '),
          atUtc: new Date(),
        },
      });
    });

    const recordId = ticket.zohoRecordId?.trim() ?? '';
    if (!recordId) {
      res.status(200).json({
        ...out,
        fsm_error: 'This ticket has no FSM work order yet, so there is nothing to book against.',
      });
      return;
    }

    if (!zoho.isConfigured()) {
      res.status(200).json({ ...out, fsm_error: 'Zoho is not configured.' });
      return;
    }

    await prisma.ticket.update({
      where: { branchId_id: { branchId, id: ticket.id } },
      data: { fsmTechnician: names.join(', ') },
    });

    res.status(200).json({
      ...out,
      fsm_pushed: true,
      lead: leadName,
      booked: matched.length || names.length,
    });
  });

  router.get('/agents.json', authenticate, requireBranchAccess('agents:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const rows = await prisma.engineer.findMany({
      where: { branchId: BigInt(branch.branchId), isIgnored: false },
      orderBy: { id: 'asc' },
    });
    res.status(200).json(
      rows.map(e => ({
        id: e.legacyAgentId ?? e.id.toString(),
        fsm_user_id: e.fsmUserId ?? '',
        profile_id: e.profileId ?? '',
        name: e.displayName,
        role: e.roleTitle ?? 'Field engineer',
        phone: e.phone ?? '',
        email: e.email ?? '',
        status: e.status,
        notes: e.notes ?? '',
      })),
    );
  });

  router.post('/agents.json', authenticate, requireBranchAccess('agents:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const parsed = agentPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, error: 'Invalid JSON' });
      return;
    }
    const payload = parsed.data;
    const existingCount = await prisma.engineer.count({ where: { branchId, isIgnored: false } });
    if (!payload.length && existingCount > 0) {
      res.status(409).json({
        success: false,
        error: 'Refused to clear the agent list. Reload the page and try again.',
      });
      return;
    }

    await prisma.$transaction(async tx => {
      const existing = await tx.engineer.findMany({ where: { branchId, isIgnored: false } });
      const byLegacy = new Map(existing.filter(e => e.legacyAgentId).map(e => [e.legacyAgentId!, e]));
      const byName = new Map(existing.map(e => [e.displayName.trim().toLowerCase(), e]));
      const keptIds = new Set<bigint>();

      for (const item of payload) {
        const legacyId = item.id?.trim() || `local-${randomBytes(4).toString('hex')}`;
        const match = byLegacy.get(legacyId) ?? byName.get(item.name.trim().toLowerCase());
        if (match) {
          keptIds.add(match.id);
          await tx.engineer.update({
            where: { branchId_id: { branchId, id: match.id } },
            data: {
              legacyAgentId: legacyId,
              fsmUserId: item.fsm_user_id?.trim() || null,
              profileId: item.profile_id?.trim() || null,
              displayName: item.name.trim(),
              roleTitle: item.role?.trim() || 'Field engineer',
              phone: item.phone?.trim() || null,
              email: item.email?.trim() || null,
              status: item.status?.trim() || 'Active',
              notes: item.notes?.trim() || null,
            },
          });
        } else {
          const created = await tx.engineer.create({
            data: {
              branchId,
              legacyAgentId: legacyId,
              fsmUserId: item.fsm_user_id?.trim() || null,
              profileId: item.profile_id?.trim() || null,
              displayName: item.name.trim(),
              roleTitle: item.role?.trim() || 'Field engineer',
              phone: item.phone?.trim() || null,
              email: item.email?.trim() || null,
              status: item.status?.trim() || 'Active',
              notes: item.notes?.trim() || null,
            },
          });
          keptIds.add(created.id);
        }
      }

      for (const old of existing) {
        if (!keptIds.has(old.id)) {
          await tx.engineer.update({
            where: { branchId_id: { branchId, id: old.id } },
            data: { status: 'Inactive' },
          });
        }
      }
    });

    res.status(200).json({ success: true, count: payload.length });
  });

  router.get('/agent-ignore', authenticate, requireBranchAccess('agents:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const rows = await prisma.engineer.findMany({
      where: { branchId: BigInt(branch.branchId), isIgnored: true },
    });
    const ignored: Record<string, { name: string; email: string; fsm_user_id: string; at: string | null }> = {};
    for (const r of rows) {
      const key = (r.email || r.displayName).trim().toLowerCase();
      ignored[key] = {
        name: r.displayName,
        email: r.email ?? '',
        fsm_user_id: r.fsmUserId ?? '',
        at: r.ignoredAtUtc?.toISOString() ?? null,
      };
    }
    res.status(200).json({ success: true, ignored });
  });

  router.post('/agent-ignore', authenticate, requireBranchAccess('agents:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (body.restore) {
      const key = String(body.restore).trim().toLowerCase();
      const rows = await prisma.engineer.findMany({ where: { branchId, isIgnored: true } });
      for (const r of rows) {
        if (r.email?.trim().toLowerCase() === key || r.displayName.trim().toLowerCase() === key) {
          await prisma.engineer.update({
            where: { branchId_id: { branchId, id: r.id } },
            data: { isIgnored: false, ignoredAtUtc: null },
          });
        }
      }
      res.status(200).json({ success: true });
      return;
    }

    const name = String(body.name ?? '').trim();
    const email = String(body.email ?? '').trim();
    const fsmUserId = String(body.fsm_user_id ?? '').trim();
    if (!name && !email) {
      res.status(200).json({ success: false });
      return;
    }

    const existing = await prisma.engineer.findFirst({
      where: {
        branchId,
        OR: [
          ...(fsmUserId ? [{ fsmUserId }] : []),
          ...(email ? [{ email }] : []),
          ...(name ? [{ displayName: name }] : []),
        ],
      },
    });
    if (existing) {
      await prisma.engineer.update({
        where: { branchId_id: { branchId, id: existing.id } },
        data: { isIgnored: true, ignoredAtUtc: new Date() },
      });
    } else {
      await prisma.engineer.create({
        data: {
          branchId,
          displayName: name || email,
          email: email || null,
          fsmUserId: fsmUserId || null,
          isIgnored: true,
          ignoredAtUtc: new Date(),
        },
      });
    }
    res.status(200).json({ success: true });
  });

  router.post('/import-agents.json', authenticate, requireBranchAccess('agents:sync'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    if (!zoho.isConfigured()) {
      res.status(200).json({ success: false, error: 'Zoho is not configured.' });
      return;
    }

    const resUsers = await zoho.getModule('Users', { per_page: 100, page: 1 });
    if (resUsers.httpCode < 200 || resUsers.httpCode >= 300) {
      res.status(200).json({ success: false, error: 'No users could be read from FSM.' });
      return;
    }
    const users = (resUsers.body?.users as Array<Record<string, unknown>> | undefined) ?? fsmRecords(resUsers, 'Users');
    const patterns = (process.env.ZOHO_FSM_ENGINEER_PROFILES || 'field,technician,engineer,crew')
      .split(',')
      .map(s => s.trim().toLowerCase())
      .filter(Boolean);

    const ignored = await prisma.engineer.findMany({ where: { branchId, isIgnored: true } });
    const ignoredKeys = new Set<string>();
    for (const ig of ignored) {
      if (ig.email) ignoredKeys.add(ig.email.trim().toLowerCase());
      ignoredKeys.add(ig.displayName.trim().toLowerCase());
    }

    let added = 0;
    let updated = 0;
    for (const u of users) {
      const name = String(u.full_name ?? u.Full_Name ?? u.Name ?? u.name ?? '').trim();
      if (!name) continue;
      const email = String(u.email ?? u.Email ?? '').trim();
      if (ignoredKeys.has(name.toLowerCase()) || (email && ignoredKeys.has(email.toLowerCase()))) continue;

      const profile = u.profile as Record<string, unknown> | string | undefined;
      const role = typeof profile === 'object' ? String(profile?.name ?? 'Field engineer') : String(profile ?? 'Field engineer');
      if (!patterns.some(p => role.toLowerCase().includes(p))) continue;

      const fsmUserId = String(u.id ?? u.zuid ?? '');
      const existing = await prisma.engineer.findFirst({
        where: { branchId, OR: [...(fsmUserId ? [{ fsmUserId }] : []), { displayName: name }] },
      });
      if (existing) {
        await prisma.engineer.update({
          where: { branchId_id: { branchId, id: existing.id } },
          data: { fsmUserId: fsmUserId || existing.fsmUserId, roleTitle: role, status: 'Active' },
        });
        updated++;
      } else {
        await prisma.engineer.create({
          data: {
            branchId,
            legacyAgentId: `fsm-${fsmUserId || randomBytes(4).toString('hex')}`,
            fsmUserId: fsmUserId || null,
            displayName: name,
            roleTitle: role,
            phone: String(u.mobile ?? u.phone ?? '') || null,
            email: email || null,
            status: 'Active',
            notes: 'Imported from Zoho FSM',
          },
        });
        added++;
      }
    }

    await recordAuditEvent(prisma, {
      branchId,
      action: 'agents.import_fsm',
      actorRef: getAuthContext(req)!.login,
      subjectRef: 'engineers',
      outcome: 'succeeded',
      metadata: { added, updated },
    });

    res.status(200).json({ success: true, added, updated });
  });

  return router;
}
