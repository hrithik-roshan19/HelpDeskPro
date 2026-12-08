import express, { type RequestHandler } from 'express';
import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext } from '../auth.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import type { ZohoFsmClient } from '../integrations/zohoClient.ts';
import {
  generateLocalTicketId,
  setTicketStatusForBranch,
  summarySimilarity,
  TICKET_STATUSES,
  ticketRowToListView,
  ticketRowToSummaryView,
  ticketRowToView,
} from '../services/ticketService.ts';
import { validateBody, validateQuery } from '../validate.ts';

const submitTicketSchema = z.object({
  is_draft: z.boolean().optional().default(false),
  existing_local_id: z.string().optional().default(''),
  ticket_no: z.string().optional().default(''),
  company_id: z.string().optional().default(''),
  company_name: z.string().optional().default(''),
  contact_id: z.string().optional().default(''),
  contact_name: z.string().optional().default(''),
  phone: z.string().optional().default(''),
  alt_contact_name: z.string().optional().default(''),
  alt_contact_phone: z.string().optional().default(''),
  email: z.string().optional().default(''),
  service_id: z.string().optional().default(''),
  service_name: z.string().optional().default(''),
  territory_id: z.string().optional().default(''),
  territory_name: z.string().optional().default(''),
  service_address_id: z.string().optional().default(''),
  billing_address_id: z.string().optional().default(''),
  address_text: z.string().optional().default(''),
  category: z.string().optional().default(''),
  subcategory: z.string().optional().default(''),
  summary: z.string().optional().default(''),
  description: z.string().optional().default(''),
  priority: z.string().optional().default('Medium'),
  sla: z.string().optional().default(''),
  agent: z.string().optional().default(''),
  device: z.string().optional().default(''),
  affected: z.string().optional().default(''),
  warranty: z.string().optional().default(''),
  warranty_provider: z.string().optional().default(''),
  warranty_expiry: z.string().optional().default(''),
  warranty_ref: z.string().optional().default(''),
  diagnostics: z.string().optional().default(''),
  charge_lines: z.string().optional().default(''),
  amc_id: z.string().optional().default(''),
  batch_id: z.string().optional().default(''),
  plan_id: z.coerce.number().int().nonnegative().optional().default(0),
});

const ticketStatusBodySchema = z.object({
  local_id: z.string().min(1).max(191),
  status: z.enum(['open', 'in_progress', 'pending', 'completed', 'cancelled', 'closed']),
  note: z.string().max(4000).optional().default(''),
  by: z.string().max(191).optional().default(''),
});

const ticketDeleteSchema = z.object({
  local_id: z.string().optional().default(''),
  local_ids: z.array(z.string()).optional(),
  also_fsm: z.boolean().optional().default(false),
});

const createInFsmSchema = z.object({
  local_id: z.string().min(1),
  summary: z.string().optional(),
  description: z.string().optional(),
  priority: z.string().optional(),
  service_id: z.string().optional(),
  service_name: z.string().optional(),
  territory_id: z.string().optional(),
  contact_id: z.string().optional(),
  company_id: z.string().optional(),
});

const duplicateCheckQuery = z.object({
  company_id: z.string().optional().default(''),
  summary: z.string().optional().default(''),
});

function parseDiagnosticsItems(raw: string) {
  if (!raw.trim()) return [];
  try {
    const arr = JSON.parse(raw) as Array<Record<string, unknown>>;
    if (!Array.isArray(arr)) return [];
    const seen = new Set<number>();
    const out: Array<{
      position: number;
      equipmentType: string | null;
      choice: string | null;
      kind: string | null;
      reportedProblem: string | null;
      question: string;
      answer: string | null;
    }> = [];
    for (let idx = 0; idx < arr.length; idx++) {
      const item = arr[idx];
      if (!item || typeof item !== 'object') continue;
      let pos = Number.isInteger(item.n) ? Number(item.n) : idx + 1;
      while (seen.has(pos)) pos++;
      seen.add(pos);
      out.push({
        position: pos,
        equipmentType: typeof item.equipment_type === 'string' ? item.equipment_type : null,
        choice: typeof item.choice === 'string' ? item.choice : null,
        kind: typeof item.kind === 'string' ? item.kind : null,
        reportedProblem: typeof item.reported_problem === 'string' ? item.reported_problem : null,
        question: typeof item.q === 'string' ? item.q : '',
        answer: typeof item.a === 'string' ? item.a : null,
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function createTicketsRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  zoho: ZohoFsmClient;
  attachmentsDir: string;
}) {
  const router = express.Router();
  const { prisma, authenticate, zoho, attachmentsDir } = options;

  router.post(
    '/submit_ticket.php',
    authenticate,
    requireBranchAccess('tickets:write'),
    validateBody(submitTicketSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const branchId = BigInt(branch.branchId);
      const data = (req as unknown as { validatedBody: z.infer<typeof submitTicketSchema> }).validatedBody;
      const isDraft = Boolean(data.is_draft);

      const required: Array<[keyof typeof data, string]> = isDraft
        ? [
            ['company_id', 'Company'],
            ['summary', 'Issue summary'],
          ]
        : [
            ['company_id', 'Company'],
            ['contact_id', 'Contact person'],
            ['service_id', 'Service'],
            ['summary', 'Issue summary'],
          ];

      const missing: string[] = [];
      for (const [k, label] of required) {
        if (!String(data[k] ?? '').trim()) missing.push(label);
      }
      if (missing.length) {
        res.status(400).json({ success: false, error: `Please select: ${missing.join(', ')}` });
        return;
      }

      if (!isDraft) {
        if (data.service_name.toLowerCase().includes('amc') && !data.amc_id.trim()) {
          res.status(400).json({
            success: false,
            needs_amc: true,
            error: 'This service is billed under an AMC, so the contract has to be chosen.',
          });
          return;
        }
        if (!data.service_address_id.trim()) {
          res.status(400).json({
            success: false,
            needs_address: true,
            error: `${data.company_name.trim() || 'This customer'} has no service address in Zoho FSM.`,
          });
          return;
        }
      }

      const existingId = data.existing_local_id.trim();
      let existingTicket: { id: bigint; localId: string; zohoRecordId: string | null } | null = null;
      if (existingId) {
        existingTicket = await prisma.ticket.findUnique({
          where: { branchId_localId: { branchId, localId: existingId } },
          select: { id: true, localId: true, zohoRecordId: true },
        });
        if (existingTicket?.zohoRecordId?.trim()) {
          res.status(409).json({ success: false, error: 'That call already exists in FSM.' });
          return;
        }
      }

      let contractId: bigint | null = null;
      if (data.amc_id.trim() && /^[1-9]\d{0,18}$/.test(data.amc_id.trim())) {
        const amc = await prisma.contract.findUnique({
          where: { branchId_id: { branchId, id: BigInt(data.amc_id.trim()) } },
          select: { id: true },
        });
        if (!amc) {
          res.status(400).json({ success: false, error: 'Selected AMC contract does not belong to this branch.' });
          return;
        }
        contractId = amc.id;
      }

      const now = new Date();
      const localId = existingTicket ? existingTicket.localId : generateLocalTicketId(now);
      const ticketNo = data.ticket_no.trim() || localId;
      const diagItems = parseDiagnosticsItems(data.diagnostics);

      const savedTicket = await prisma.$transaction(async tx => {
        const baseFields = {
          legacyCompanyId: data.company_id.trim() || null,
          companyName: data.company_name.trim() || null,
          legacyContactId: data.contact_id.trim() || null,
          contactName: data.contact_name.trim() || null,
          phone: data.phone.trim() || null,
          altContactName: data.alt_contact_name.trim() || null,
          altContactPhone: data.alt_contact_phone.trim() || null,
          email: data.email.trim() || null,
          serviceId: data.service_id.trim() || null,
          serviceName: data.service_name.trim() || null,
          territoryId: data.territory_id.trim() || null,
          territoryName: data.territory_name.trim() || null,
          serviceAddressId: data.service_address_id.trim() || null,
          billingAddressId: (data.billing_address_id.trim() || data.service_address_id.trim()) || null,
          addressText: data.address_text.trim() || null,
          category: data.category.trim() || null,
          subcategory: data.subcategory.trim() || null,
          summary: data.summary.trim() || null,
          description: data.description.trim() || null,
          priority: data.priority.trim() || 'Medium',
          sla: data.sla.trim() || null,
          agent: data.agent.trim() || null,
          device: data.device.trim() || null,
          affected: data.affected.trim() || null,
          warranty: data.warranty.trim() || null,
          warrantyProvider: data.warranty_provider.trim() || null,
          warrantyExpiry: data.warranty_expiry.trim() || null,
          warrantyRef: data.warranty_ref.trim() || null,
          diagnostics: data.diagnostics.trim() || null,
          chargeLines: data.charge_lines.trim() || null,
          legacyAmcId: data.amc_id.trim() || null,
          contractId,
        };

        let ticketId: bigint;
        if (existingTicket) {
          await tx.ticket.update({
            where: { branchId_id: { branchId, id: existingTicket.id } },
            data: baseFields,
          });
          ticketId = existingTicket.id;
          await tx.diagnosticResponse.deleteMany({ where: { branchId, ticketId } });
        } else {
          const created = await tx.ticket.create({
            data: {
              branchId,
              localId,
              ticketNo,
              createdAtUtc: now,
              createdAtUtcSource: now.toISOString(),
              localStatus: 'open',
              zohoStatus: isDraft ? 'draft' : 'pending',
              zohoAttempts: 0n,
              rawPayload: JSON.stringify(data),
              ...baseFields,
            },
          });
          ticketId = created.id;
        }

        if (diagItems.length) {
          await tx.diagnosticResponse.createMany({
            data: diagItems.map(d => ({
              branchId,
              ticketId,
              ...d,
            })),
          });
        }

        if (data.batch_id.trim()) {
          await tx.attachment.updateMany({
            where: { branchId, batchId: data.batch_id.trim() },
            data: { ticketId, localId },
          });
        }

        if (data.plan_id > 0) {
          await tx.callPlan.updateMany({
            where: { branchId, id: BigInt(data.plan_id) },
            data: { ticketId, localId },
          });
        }

        await tx.ticketHistory.create({
          data: {
            branchId,
            ticketId,
            kind: isDraft ? 'draft_saved' : existingTicket ? 'draft_completed' : 'registered',
            actorRef: auth.login,
            toStatus: 'open',
            atUtc: now,
          },
        });

        return { id: ticketId, localId };
      });

      const attachmentCount = data.batch_id.trim()
        ? await prisma.attachment.count({ where: { branchId, ticketId: savedTicket.id } })
        : 0;

      await recordAuditEvent(prisma, {
        branchId,
        action: isDraft ? 'ticket.draft_save' : 'ticket.register',
        actorRef: auth.login,
        subjectRef: savedTicket.localId,
        outcome: 'succeeded',
      });

      if (isDraft) {
        const zohoDraft = {
          attempted: false,
          synced: false,
          status: 'draft',
          record_id: null,
          record_uid: null,
          http_code: null,
          message: 'Draft — not sent to FSM.',
          error: null,
        };
        await prisma.ticket.update({
          where: { branchId_id: { branchId, id: savedTicket.id } },
          data: { zohoStatus: 'draft', zohoMessage: zohoDraft.message },
        });
        res.status(200).json({
          success: true,
          draft: true,
          local_id: savedTicket.localId,
          attachments: attachmentCount,
          message: 'Draft saved. It is waiting in the call planner.',
          zoho: zohoDraft,
        });
        return;
      }

      const zohoRes = await zoho.createWorkOrder({
        ticket_no: ticketNo,
        company_id: data.company_id.trim(),
        contact_id: data.contact_id.trim(),
        service_id: data.service_id.trim(),
        service_address_id: data.service_address_id.trim(),
        billing_address_id: data.billing_address_id.trim() || data.service_address_id.trim(),
        territory_id: data.territory_id.trim(),
        summary: data.summary.trim(),
        description: data.description.trim(),
        priority: data.priority.trim(),
        category: data.category.trim(),
        subcategory: data.subcategory.trim(),
        sla: data.sla.trim(),
        agent: data.agent.trim(),
        device: data.device.trim(),
        affected: data.affected.trim(),
        phone: data.phone.trim(),
        email: data.email.trim(),
        alt_contact_name: data.alt_contact_name.trim(),
        alt_contact_phone: data.alt_contact_phone.trim(),
        warranty: data.warranty.trim(),
        charge_lines: data.charge_lines.trim(),
      });

      await prisma.ticket.update({
        where: { branchId_id: { branchId, id: savedTicket.id } },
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
        success: true,
        local_id: savedTicket.localId,
        attachments: attachmentCount,
        message: zohoRes.synced
          ? 'Call created in Zoho FSM. Assign an engineer in the call planner to book the visit.'
          : 'Call saved here, but FSM did not accept it.',
        zoho: zohoRes,
        assign_error: null,
        appointments: [],
      });
    },
  );

  router.get('/tickets.json', authenticate, requireBranchAccess('tickets:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const view = String(req.query.view ?? '');
    const limit = Math.max(50, Math.min(5000, Number(req.query.limit ?? 2000) || 2000));

    const rows = await prisma.ticket.findMany({
      where: { branchId },
      orderBy: { id: 'desc' },
      take: limit,
    });

    const visitMetaMap = new Map<bigint, { visits: number; next_visit: string | null }>();
    if (view !== 'summary' && rows.length) {
      const visits = await prisma.visit.findMany({
        where: { branchId, ticketId: { in: rows.map(r => r.id) } },
        select: { ticketId: true, nextVisitOn: true },
      });
      for (const v of visits) {
        const cur = visitMetaMap.get(v.ticketId) ?? { visits: 0, next_visit: null };
        cur.visits++;
        if (v.nextVisitOn && (!cur.next_visit || v.nextVisitOn > cur.next_visit)) {
          cur.next_visit = v.nextVisitOn;
        }
        visitMetaMap.set(v.ticketId, cur);
      }
    }

    const out = rows.map(row => {
      const vm = visitMetaMap.get(row.id);
      if (view === 'summary') return ticketRowToSummaryView(row);
      if (view === 'table') return ticketRowToListView(row, vm);
      return {
        ...ticketRowToView(row),
        visit_count: vm?.visits ?? 0,
        next_visit: vm?.next_visit ?? null,
        fsm_status: row.fsmStatus ?? null,
        is_closed: Number(row.isClosed ?? 0n),
        local_status: row.localStatus ?? 'open',
        imported: row.zohoStatus === 'imported',
        fsm_technician: row.fsmTechnician ?? '',
        charge_lines: row.chargeLines ?? '',
        company_id: row.legacyCompanyId ?? '',
        contact_id: row.legacyContactId ?? '',
      };
    });

    res.status(200).json(out);
  });

  router.get('/ticket-detail.json', authenticate, requireBranchAccess('tickets:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const localId = String(req.query.id ?? '').trim();

    if (!localId) {
      res.status(404).json({ success: false, error: 'Ticket not found' });
      return;
    }

    const row = await prisma.ticket.findUnique({
      where: { branchId_localId: { branchId, localId } },
      include: {
        blockers: { orderBy: { id: 'desc' } },
        visits: { orderBy: { number: 'asc' } },
        feedback: { orderBy: { id: 'desc' }, take: 1 },
        fsmFeedback: { orderBy: { id: 'desc' }, take: 1 },
        attachments: { orderBy: { id: 'asc' } },
      },
    });

    if (!row) {
      res.status(404).json({ success: false, error: 'Ticket not found' });
      return;
    }

    const recordId = row.zohoRecordId?.trim() ?? '';
    const fsmUrl = recordId
      ? zoho.cfg.recordUrlTemplate
        ? zoho.cfg.recordUrlTemplate.replace('{id}', encodeURIComponent(recordId))
        : zoho.cfg.baseUrl
      : '';

    const fb = row.feedback[0] ?? null;
    const fsmFb = row.fsmFeedback[0] ?? null;

    res.status(200).json({
      success: true,
      ticket: {
        ...ticketRowToView(row),
        blockers: row.blockers.map(b => ({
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
          resolved_at: b.resolvedAtUtc?.toISOString() ?? null,
          resolution_note: b.resolutionNote,
        })),
        visits: row.visits.map(v => ({
          id: Number(v.id),
          local_id: v.localId,
          visit_no: Number(v.number),
          visit_date: v.date.toISOString().slice(0, 10),
          engineer: v.engineer,
          outcome: v.outcome,
          blocker_id: v.blockerId ? Number(v.blockerId) : null,
          notes: v.notes,
          next_visit_on: v.nextVisitOn,
          logged_at: v.loggedAtUtc.toISOString(),
        })),
        feedback: fb
          ? {
              id: Number(fb.id),
              local_id: fb.localId,
              created_at: fb.createdAtUtc.toISOString(),
              expires_at: fb.expiresAtUtc.toISOString(),
              sent_at: fb.sentAtUtc?.toISOString() ?? null,
              submitted_at: fb.submittedAtUtc?.toISOString() ?? null,
              overall: fb.overall ? Number(fb.overall) : null,
              engineer: fb.engineer ? Number(fb.engineer) : null,
              resolved: fb.resolved,
              comments: fb.comments,
              engineer_name: fb.engineerName,
              source: fb.source,
              recorded_by: fb.recordedBy,
            }
          : null,
        fsm_feedback: fsmFb
          ? {
              id: Number(fsmFb.id),
              report_id: fsmFb.reportId,
              local_id: fsmFb.localId,
              work_order_id: fsmFb.externalWorkOrderId,
              appointment_id: fsmFb.externalAppointmentId,
              appointment_name: fsmFb.appointmentName,
              rating: fsmFb.rating ? Number(fsmFb.rating) : null,
              comments: fsmFb.comments,
              signed_by: fsmFb.signedBy,
              technician_notes: fsmFb.technicianNotes,
              report_time: fsmFb.reportTimeUtc?.toISOString() ?? null,
              fetched_at: fsmFb.fetchedAtUtc.toISOString(),
            }
          : null,
        attachments: row.attachments.map(a => ({
          id: Number(a.id),
          original_name: a.originalName,
          kind: a.kind,
          mime_type: a.mimeType,
          size_bytes: a.sizeBytes ? Number(a.sizeBytes) : null,
          caption: a.caption,
          uploaded_at: a.uploadedAtUtc.toISOString(),
          fsm_status: a.fsmStatus,
          url: `/attachment?id=${a.id.toString()}`,
        })),
        local_status: row.localStatus ?? 'open',
        status_note: row.statusNote ?? '',
        closed_at: row.closedAtUtc?.toISOString() ?? '',
        closed_without_feedback: Number(row.closedWithoutFeedback ?? 0n),
        fsm_technician: row.fsmTechnician ?? '',
        charge_lines: row.chargeLines ?? '',
        company_id: row.legacyCompanyId ?? '',
        contact_id: row.legacyContactId ?? '',
        fsm_url: fsmUrl,
      },
    });
  });

  router.get('/ticket-status', authenticate, requireBranchAccess('tickets:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const grouped = await prisma.ticket.groupBy({
      by: ['localStatus'],
      where: { branchId: BigInt(branch.branchId) },
      _count: { _all: true },
    });
    const counts: Record<string, number> = {
      open: 0,
      in_progress: 0,
      pending: 0,
      completed: 0,
      cancelled: 0,
      closed: 0,
    };
    for (const row of grouped) {
      const key = row.localStatus && row.localStatus in counts ? row.localStatus : 'open';
      counts[key] += row._count._all;
    }
    res.status(200).json({
      success: true,
      branchId: branch.branchId,
      statuses: TICKET_STATUSES,
      counts,
    });
  });

  router.post(
    '/ticket-status',
    authenticate,
    requireBranchAccess('tickets:write'),
    validateBody(ticketStatusBodySchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const body = (req as unknown as { validatedBody: z.infer<typeof ticketStatusBodySchema> }).validatedBody;
      const result = await setTicketStatusForBranch(prisma, zoho, {
        branchId: BigInt(branch.branchId),
        localId: body.local_id,
        status: body.status,
        note: body.note,
        by: body.by || auth.login,
      });
      await recordAuditEvent(prisma, {
        branchId: BigInt(branch.branchId),
        action: 'ticket.status_update',
        actorRef: auth.login,
        subjectRef: body.local_id,
        outcome: result.success ? 'succeeded' : 'failed',
        metadata: { status: body.status },
      });
      const { statusCode, ...payload } = result;
      res.status(statusCode).json(payload);
    },
  );

  router.post(
    '/ticket-delete',
    authenticate,
    requireBranchAccess('tickets:delete'),
    validateBody(ticketDeleteSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof ticketDeleteSchema> }).validatedBody;
      const ids = body.local_ids?.length
        ? body.local_ids.map(s => s.trim()).filter(Boolean)
        : body.local_id.trim()
          ? [body.local_id.trim()]
          : [];

      const deleteOne = async (localId: string) => {
        const ticket = await prisma.ticket.findUnique({
          where: { branchId_localId: { branchId, localId } },
          include: { attachments: true },
        });
        if (!ticket) return { success: false, error: 'Ticket not found.' };

        let fsmDeleted = 0n;
        const recordId = ticket.zohoRecordId?.trim() ?? '';
        if (body.also_fsm && recordId) {
          const delRes = await zoho.requestJson('DELETE', `Work_Orders/${encodeURIComponent(recordId)}`);
          if (delRes.httpCode < 200 || delRes.httpCode >= 300) {
            return {
              success: false,
              fsm_only: true,
              error: `FSM refused to delete work order ${recordId}. HTTP ${delRes.httpCode}`,
            };
          }
          fsmDeleted = 1n;
        }

        let purgedFiles = 0;
        for (const a of ticket.attachments) {
          try {
            await unlink(join(attachmentsDir, branch.branchId, a.batchId, a.storedName));
            purgedFiles++;
          } catch {
            // File already absent on disk
          }
        }

        const now = new Date();
        await prisma.$transaction(async tx => {
          await tx.deletedTicket.create({
            data: {
              branchId,
              localId: ticket.localId,
              ticketNo: ticket.ticketNo,
              companyName: ticket.companyName,
              summary: ticket.summary,
              createdAtUtc: ticket.createdAtUtc,
              createdAtUtcSource: ticket.createdAtUtcSource,
              zohoRecordId: recordId || null,
              fsmDeleted,
              deletedAtUtc: now,
              deletedAtUtcSource: now.toISOString(),
              snapshot: JSON.stringify(ticket, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)),
            },
          });
          await tx.attachment.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.visit.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.blocker.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.diagnosticResponse.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.ticketHistory.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.feedback.deleteMany({ where: { branchId, ticketId: ticket.id } });
          await tx.fsmFeedback.updateMany({ where: { branchId, ticketId: ticket.id }, data: { ticketId: null } });
          await tx.callPlan.updateMany({ where: { branchId, ticketId: ticket.id }, data: { ticketId: null } });

          const workOrders = await tx.workOrder.findMany({
            where: { branchId, ticketId: ticket.id },
            select: { id: true },
          });
          const workOrderIds = workOrders.map(w => w.id);
          const appointments = workOrderIds.length
            ? await tx.serviceAppointment.findMany({
                where: { branchId, workOrderId: { in: workOrderIds } },
                select: { id: true },
              })
            : [];
          const appointmentIds = appointments.map(a => a.id);

          await tx.externalMapping.deleteMany({
            where: {
              branchId,
              OR: [
                { ticketId: ticket.id },
                ...(workOrderIds.length ? [{ workOrderId: { in: workOrderIds } }] : []),
                ...(appointmentIds.length ? [{ appointmentId: { in: appointmentIds } }] : []),
              ],
            },
          });
          if (appointmentIds.length) {
            await tx.appointmentTechnician.deleteMany({
              where: { branchId, appointmentId: { in: appointmentIds } },
            });
            await tx.serviceAppointment.deleteMany({
              where: { branchId, id: { in: appointmentIds } },
            });
          }
          if (workOrderIds.length) {
            await tx.workOrder.deleteMany({ where: { branchId, id: { in: workOrderIds } } });
          }

          await tx.ticket.delete({ where: { branchId_id: { branchId, id: ticket.id } } });
        });

        await recordAuditEvent(prisma, {
          branchId,
          action: 'ticket.delete',
          actorRef: auth.login,
          subjectRef: localId,
          outcome: 'succeeded',
          metadata: { alsoFsm: body.also_fsm, fsmDeleted: fsmDeleted === 1n },
        });

        return {
          success: true,
          local_id: localId,
          files: purgedFiles,
          fsm_deleted: fsmDeleted === 1n,
          fsm_left: Boolean(recordId) && fsmDeleted === 0n,
          fsm_record: recordId,
        };
      };

      if (body.local_ids?.length) {
        const done: string[] = [];
        const failed: Array<{ local_id: string; error: string }> = [];
        let fsmLeft = 0;
        for (const id of ids) {
          const r = await deleteOne(id);
          if (r.success) {
            done.push(id);
            if (r.fsm_left) fsmLeft++;
          } else {
            failed.push({ local_id: id, error: r.error ?? 'Delete failed' });
          }
        }
        res.status(200).json({ success: true, deleted: done.length, failed, fsm_left: fsmLeft });
        return;
      }

      if (!ids.length) {
        res.status(400).json({ success: false, error: 'Ticket not found.' });
        return;
      }
      const single = await deleteOne(ids[0]);
      res.status(single.success ? 200 : 400).json(single);
    },
  );

  router.get(
    '/duplicate-check.json',
    authenticate,
    requireBranchAccess('tickets:read'),
    validateQuery(duplicateCheckQuery),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const { company_id, summary } = (req as unknown as { validatedQuery: z.infer<typeof duplicateCheckQuery> })
        .validatedQuery;

      if (!company_id.trim()) {
        res.status(200).json({ success: true, open: [] });
        return;
      }

      const cutoff = new Date(Date.now() - 45 * 86400_000);
      const rows = await prisma.ticket.findMany({
        where: {
          branchId: BigInt(branch.branchId),
          legacyCompanyId: company_id.trim(),
          OR: [{ isClosed: null }, { isClosed: 0n }],
          createdAtUtc: { gte: cutoff },
        },
        orderBy: { id: 'desc' },
        take: 10,
      });

      const nowMs = Date.now();
      const open = rows.map(r => ({
        local_id: r.localId,
        ticket_no: r.ticketNo,
        contact_name: r.contactName,
        summary: r.summary,
        category: r.category,
        priority: r.priority,
        created_at: r.createdAtUtc?.toISOString() ?? null,
        agent: r.agent,
        fsm_status: r.fsmStatus || 'Not yet updated',
        is_closed: Number(r.isClosed ?? 0n),
        zoho_record_id: r.zohoRecordId,
        age_days: r.createdAtUtc ? Math.floor((nowMs - r.createdAtUtc.getTime()) / 86400_000) : 0,
        ...(summary.trim()
          ? { similarity: Math.round(summarySimilarity(summary, r.summary ?? '') * 100) }
          : {}),
      }));

      res.status(200).json({ success: true, open });
    },
  );

  router.post(
    '/create-in-fsm',
    authenticate,
    requireBranchAccess('tickets:write'),
    validateBody(createInFsmSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof createInFsmSchema> }).validatedBody;

      const ticket = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId: body.local_id.trim() } },
      });
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket not found.' });
        return;
      }

      const merged = {
        ticket_no: ticket.ticketNo,
        company_id: body.company_id?.trim() || ticket.legacyCompanyId,
        contact_id: body.contact_id?.trim() || ticket.legacyContactId,
        service_id: body.service_id?.trim() || ticket.serviceId,
        service_name: body.service_name?.trim() || ticket.serviceName,
        service_address_id: ticket.serviceAddressId,
        billing_address_id: ticket.billingAddressId,
        territory_id: body.territory_id?.trim() || ticket.territoryId,
        summary: body.summary?.trim() || ticket.summary,
        description: body.description?.trim() || ticket.description,
        priority: body.priority?.trim() || ticket.priority,
        category: ticket.category,
        subcategory: ticket.subcategory,
        sla: ticket.sla,
        agent: ticket.agent,
        device: ticket.device,
        affected: ticket.affected,
        phone: ticket.phone,
        email: ticket.email,
        alt_contact_name: ticket.altContactName,
        alt_contact_phone: ticket.altContactPhone,
        warranty: ticket.warranty,
        charge_lines: ticket.chargeLines,
      };

      const zohoRes = await zoho.createWorkOrder(merged);
      if (zohoRes.synced) {
        await prisma.ticket.update({
          where: { branchId_id: { branchId, id: ticket.id } },
          data: {
            zohoRecordId: zohoRes.record_id,
            zohoStatus: 'success',
            zohoError: null,
            zohoMessage: zohoRes.message,
            zohoSyncedAtUtc: new Date(),
            zohoAttempts: { increment: 1 },
            summary: merged.summary,
            priority: merged.priority,
            serviceId: merged.service_id,
            serviceName: merged.service_name,
          },
        });
      }

      res.status(200).json({
        success: zohoRes.synced,
        record_id: zohoRes.record_id,
        error: zohoRes.error,
        assigned: [],
        assign_errors: [],
      });
    },
  );

  return router;
}
