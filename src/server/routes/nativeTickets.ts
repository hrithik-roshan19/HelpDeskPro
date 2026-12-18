import express, { type RequestHandler } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { ticketScope, getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import {
  evaluateTicketCoverage,
  overrideTicketCoverage,
  updateTicketCharges,
} from '../services/coverageService.ts';
import {
  ALLOWED_TRANSITIONS,
  checkTicketCloseReports,
  createNativeTicket,
  NATIVE_TICKET_STATUSES,
  TICKET_SOURCES,
  transitionNativeTicketStatus,
  type NativeTicketStatus,
} from '../services/nativeTicketService.ts';
import { assignTicketEngineers, getTicketAssignView } from '../services/ticketAssignService.ts';
import { computeSlaMetrics, loadBranchSlaCalendar, previewSlaDeadlines, recalculateSlaForPriority } from '../services/slaEngine.ts';
import { getActor, parseBigIntId, parsePagination, serializeJson } from '../utils/httpHelpers.ts';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024; // 25 MB

function detectMimeSignature(buf: Buffer, ext: string): { mime: string; fileType: 'Photo' | 'Video' | 'Document' } | null {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) {
    return { mime: 'application/pdf', fileType: 'Document' };
  }
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return { mime: 'image/png', fileType: 'Photo' };
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: 'image/jpeg', fileType: 'Photo' };
  }
  if (buf.length >= 6 && buf.subarray(0, 6).toString('ascii') === 'GIF89a') {
    return { mime: 'image/gif', fileType: 'Photo' };
  }
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { mime: 'image/webp', fileType: 'Photo' };
  }
  if (buf.length >= 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { mime: 'video/mp4', fileType: 'Video' };
  }
  if (['.txt', '.csv', '.log'].includes(ext.toLowerCase()) && !buf.includes(0x00)) {
    return { mime: ext.toLowerCase() === '.csv' ? 'text/csv' : 'text/plain', fileType: 'Document' };
  }
  return null;
}

export function createNativeTicketsRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  attachmentsDir: string;
}) {
  const router = express.Router();
  const { prisma, authenticate, attachmentsDir } = deps;
  const checkTicket: RequestHandler = async (req, _res, next) => {
    const branch = getAuthorizedBranch(req)!;
    if (branch.roleCode === 'Support Agent') {
      const ticket = await prisma.ticket.findFirst({ where: {
        branchId: BigInt(branch.branchId), id: parseBigIntId(req.params.id, 'ticketId'),
        isDeleted: false, ...ticketScope(req),
      }, select: { id: true } });
      if (!ticket) throw new NotFoundError('Ticket not found');
    }
    next();
  };

  // ── Native Dashboard Metrics ──────────────────────────────────────────────
  router.get('/api/native/dashboard', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [tickets, recentActivities] = await Promise.all([
        prisma.ticket.findMany({
          where: { branchId, isDeleted: false, ...ticketScope(req) },
          select: { id: true, localStatus: true, priority: true, slaStatus: true },
        }),
        prisma.ticketHistory.findMany({
          where: { branchId, ticket: ticketScope(req) },
          orderBy: { atUtc: 'desc' },
          take: 12,
          include: { ticket: { select: { id: true, ticketNumber: true, localId: true, subject: true } } },
        }),
      ]);

      const byStatus: Record<string, number> = {};
      for (const s of NATIVE_TICKET_STATUSES) byStatus[s] = 0;
      const byPriority: Record<string, number> = { P1: 0, P2: 0, P3: 0, P4: 0 };
      let slaAtRisk = 0;
      let slaBreached = 0;

      for (const t of tickets) {
        const st = t.localStatus ?? 'New';
        byStatus[st] = (byStatus[st] ?? 0) + 1;
        if (t.priority && t.priority in byPriority) byPriority[t.priority] += 1;
        if (t.slaStatus === 'At risk') slaAtRisk += 1;
        if (t.slaStatus === 'Breached') slaBreached += 1;
      }

      res.json(serializeJson({
        totalTickets: tickets.length,
        byStatus,
        byPriority,
        slaAtRisk,
        slaBreached,
        recentActivities,
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── Coverage Preview ──────────────────────────────────────────────────────
  router.post('/api/native/tickets/coverage-preview', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const body = z.object({
        customerId: z.coerce.bigint(),
        siteId: z.coerce.bigint(),
        categoryId: z.coerce.bigint(),
        assetIds: z.array(z.coerce.bigint()).optional(),
      }).parse(req.body);
      const coverage = await evaluateTicketCoverage(prisma, { branchId, ...body });
      res.json(serializeJson({ coverage }));
    } catch (err) {
      next(err);
    }
  });

  // ── SLA Due-Time Preview ──────────────────────────────────────────────────
  router.post('/api/native/sla-preview', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const body = z.object({
        priority: z.enum(['P1', 'P2', 'P3', 'P4']),
        amcContractId: z.coerce.bigint().nullable().optional(),
      }).parse(req.body);
      const slaPreview = await previewSlaDeadlines(prisma, { branchId, ...body }).catch(error => {
        // A branch can legitimately lack a policy. Never fabricate deadlines.
        if (error instanceof NotFoundError && !body.amcContractId) return null;
        throw error;
      });
      res.json(serializeJson({ slaPreview }));
    } catch (err) {
      next(err);
    }
  });

  // ── Ticket List ───────────────────────────────────────────────────────────
  router.get('/api/native/tickets', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const { page, pageSize, skip, search, sortDir } = parsePagination(req);
      const status = typeof req.query.status === 'string' && req.query.status && req.query.status !== 'all' ? req.query.status : undefined;
      const priority = typeof req.query.priority === 'string' && req.query.priority ? req.query.priority : undefined;
      const slaStatus = typeof req.query.slaStatus === 'string' && req.query.slaStatus ? req.query.slaStatus : undefined;
      const coverageType = typeof req.query.coverageType === 'string' && req.query.coverageType ? req.query.coverageType : undefined;

      const where = {
        ...ticketScope(req),
        branchId,
        isDeleted: false,
        ...(status ? { localStatus: status } : {}),
        ...(priority ? { priority } : {}),
        ...(slaStatus ? { slaStatus } : {}),
        ...(coverageType ? { coverageType } : {}),
        ...(search
          ? {
              OR: [
                { ticketNumber: { contains: search, mode: 'insensitive' as const } },
                { subject: { contains: search, mode: 'insensitive' as const } },
                { companyName: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        prisma.ticket.findMany({
          where,
          include: {
            customer: { select: { id: true, name: true, status: true } },
            serviceSite: { select: { id: true, siteCode: true, siteName: true, zone: true } },
            ticketCategory: { select: { id: true, name: true } },
          },
          orderBy: { createdAt: sortDir },
          skip,
          take: pageSize,
        }),
        prisma.ticket.count({ where }),
      ]);

      res.json(serializeJson({ items, total, page, pageSize }));
    } catch (err) {
      next(err);
    }
  });

  // ── Native Ticket Creation ────────────────────────────────────────────────
  router.post('/api/native/tickets', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        source: z.enum(TICKET_SOURCES),
        customerId: z.coerce.bigint(),
        siteId: z.coerce.bigint(),
        contactId: z.coerce.bigint().nullable().optional(),
        callerName: z.string().trim().max(191).nullable().optional(),
        callerPhone: z.string().trim().max(32).nullable().optional(),
        assetIds: z.array(z.coerce.bigint()).optional(),
        categoryId: z.coerce.bigint(),
        subcategoryId: z.coerce.bigint().nullable().optional(),
        subject: z.string().trim().min(1).max(120),
        description: z.string().trim().max(4000).nullable().optional(),
        priority: z.enum(['P1', 'P2', 'P3', 'P4']).nullable().optional(),
        assignedAgentId: z.coerce.bigint().nullable().optional(),
        visitNeeded: z.boolean().optional(),
        parentTicketId: z.coerce.bigint().nullable().optional(),
        visitingCharge: z.union([z.string(), z.number()]).nullable().optional(),
        quotedCharge: z.union([z.string(), z.number()]).nullable().optional(),
        serviceCharge: z.union([z.string(), z.number()]).nullable().optional(),
        confirmDuplicate: z.boolean().optional(),
        acknowledgeBlockedCustomer: z.boolean().optional(),
        diagnosticAnswers: z.array(z.object({
          questionId: z.coerce.bigint().nullable().optional(),
          question: z.string().optional(),
          answer: z.string(),
        })).default([]),
      }).parse(req.body);

      if (body.parentTicketId && !await prisma.ticket.findFirst({ where: { branchId, id: body.parentTicketId, isDeleted: false, ...ticketScope(req) } }))
        throw new NotFoundError('Parent ticket unavailable');
      const result = await createNativeTicket(prisma, {
        branchId,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.status(201).json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  // ── Native Ticket Detail Workspace ────────────────────────────────────────
  router.get('/api/native/tickets/:id', authenticate, requireBranchAccess('tickets:read'), checkTicket, async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      const branchId = BigInt(authBranch.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const ticket = await prisma.ticket.findFirst({
        where: { id, branchId, isDeleted: false },
        include: {
          customer: true,
          serviceSite: true,
          contact: true,
          contract: true,
          slaPolicy: true,
          ticketCategory: true,
          ticketSubcategory: true,
          parentTicket: { select: { id: true, ticketNumber: true, localId: true, subject: true, localStatus: true } },
          childTickets: { where: { isDeleted: false, ...ticketScope(req) }, select: { id: true, ticketNumber: true, localId: true, subject: true, localStatus: true, createdAt: true } },
          ticketAssets: { include: { asset: true } },
          diagnosticResponses: { orderBy: { position: 'asc' } },
          history: { orderBy: { atUtc: 'desc' } },
          attachments: { where: { isDeleted: false }, orderBy: { uploadedAtUtc: 'desc' } },
          feedback: { orderBy: { createdAtUtc: 'desc' } },
          slaHoldLogs: { orderBy: { startedAt: 'desc' } },
        },
      });
      if (!ticket) throw new NotFoundError('Ticket not found');

      let slaMetrics = null;
      if (ticket.slaPolicy && ticket.resolutionDueAt) {
        const calendar = await loadBranchSlaCalendar(prisma, branchId, ticket.slaPolicy.businessHoursOnly);
        slaMetrics = computeSlaMetrics({
          now: new Date(),
          createdAt: ticket.createdAtUtc ?? ticket.createdAt,
          resolutionDueAt: ticket.resolutionDueAt,
          resolvedAt: ticket.resolvedAt,
          status: ticket.localStatus ?? 'New',
          holdStartedAt: ticket.holdStartedAt,
          customerHoldMs: ticket.customerHoldMs,
          resolutionTargetMs: Math.round(Number(ticket.slaPolicy.resolutionHrs) * 3600_000),
          calendar,
        });
      }

      const currentStatus = (ticket.localStatus ?? 'New') as NativeTicketStatus;
      const allowedTransitions = ALLOWED_TRANSITIONS[currentStatus] ?? [];
      const [linkedCalls, closeCheck] = await Promise.all([
        prisma.serviceCall.findMany({
          where: { branchId, ticketId: ticket.id, isDeleted: false },
          select: {
            id: true,
            callNo: true,
            callType: true,
            status: true,
            scheduledDate: true,
            slotStart: true,
          },
          orderBy: { id: 'desc' },
        }),
        checkTicketCloseReports(prisma, branchId, ticket.id),
      ]);
      const callReports = linkedCalls.length > 0
        ? await prisma.serviceReport.findMany({
            where: {
              branchId,
              callId: { in: linkedCalls.map(c => c.id) },
              isDeleted: false,
              status: { not: 'Superseded' },
            },
            select: { id: true, callId: true, reportNo: true, status: true, visitDate: true },
            orderBy: { id: 'desc' },
          })
        : [];
      const reportByCall = new Map<string, (typeof callReports)[number]>();
      for (const r of callReports) {
        const k = r.callId.toString();
        if (!reportByCall.has(k)) reportByCall.set(k, r);
      }

      const serviceCalls = linkedCalls.map(sc => {
        const r = reportByCall.get(sc.id.toString());
        return {
          id: sc.id,
          callNo: sc.callNo,
          callType: sc.callType,
          status: sc.status,
          scheduledDate: sc.scheduledDate,
          slotStart: sc.slotStart,
          reportId: r?.id ?? null,
          reportNo: r?.reportNo ?? null,
          reportStatus: r?.status ?? null,
        };
      });

      res.json(serializeJson({
        ticket,
        slaMetrics,
        allowedTransitions,
        isPermanentlyClosed: currentStatus === 'Closed',
        serviceCalls,
        closeCheck,
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── Status Transition (9 Statuses + Revised Q12 Permanent Closure) ────────
  router.post('/api/native/tickets/:id/transition', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      const branchId = BigInt(authBranch.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        toStatus: z.enum(NATIVE_TICKET_STATUSES),
        resolutionType: z.string().trim().max(64).nullable().optional(),
        resolutionNotes: z.string().trim().max(2000).nullable().optional(),
        cancellationReason: z.string().trim().max(1000).nullable().optional(),
        exceptionNote: z.string().trim().max(1000).nullable().optional(),
        note: z.string().trim().max(1000).nullable().optional(),
      }).parse(req.body);

      const updated = await transitionNativeTicketStatus(prisma, {
        branchId,
        ticketId: id,
        permissions: authBranch.permissions,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson({ ticket: updated }));
    } catch (err) {
      next(err);
    }
  });

  // ── Upstream Assign Engineer View & Action (Ticket -> Open ServiceCall -> Engineers) ──
  router.get('/api/native/tickets/:id/assign', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const date = typeof req.query.date === 'string' ? req.query.date : undefined;
      res.json(serializeJson(await getTicketAssignView(prisma, branchId, id, date)));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/native/tickets/:id/assign-engineer', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        engineerIds: z.array(z.coerce.bigint()).min(1).max(11),
        leadEngineerId: z.coerce.bigint().nullable().optional(),
        scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        slotStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
        slotEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
        callType: z.string().trim().max(60).optional(),
        note: z.string().trim().max(5000).optional(),
        allowOverbook: z.boolean().default(false),
        overbookReason: z.string().trim().max(300).optional(),
        confirmSlotClash: z.boolean().default(false),
        requestedBy: z.enum(['Customer', 'Engineer', 'Office']).optional(),
        reason: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const result = await assignTicketEngineers(prisma, {
        branchId,
        ticketId: id,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  // ── Assignment, Priority, Coverage Override, Charges ──────────────────────
  router.post('/api/native/tickets/:id/assign', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        assignedAgentId: z.coerce.bigint().nullable(),
        visitNeeded: z.boolean().optional(),
      }).parse(req.body);

      const existing = await prisma.ticket.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Ticket not found');
      if (existing.localStatus === 'Closed') throw new ConflictError('Closed tickets cannot be modified');

      const updated = await prisma.ticket.update({
        where: { id },
        data: {
          assignedAgentId: body.assignedAgentId,
          ...(body.visitNeeded !== undefined ? { visitNeeded: body.visitNeeded } : {}),
          updatedBy: actor.userId,
        },
      });
      await prisma.ticketHistory.create({
        data: {
          branchId,
          ticketId: id,
          kind: 'assignment',
          activityType: 'Assignment',
          isPublic: false,
          userId: actor.userId,
          actorRef: actor.actorRef,
          note: body.assignedAgentId ? `Assigned to user ${body.assignedAgentId.toString()}` : 'Assignment cleared',
          atUtc: new Date(),
        },
      });
      res.json(serializeJson({ ticket: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/native/tickets/:id/priority', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        priority: z.enum(['P1', 'P2', 'P3', 'P4']),
        reason: z.string().trim().min(1).max(500),
      }).parse(req.body);
      const existing = await prisma.ticket.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Ticket not found');
      if (existing.localStatus === 'Closed') throw new ConflictError('Closed tickets cannot be modified');

      const updated = await recalculateSlaForPriority(prisma, {
        branchId,
        ticketId: id,
        newPriority: body.priority,
        reason: body.reason,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson({ ticket: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/native/tickets/:id/coverage-override', authenticate, requireBranchAccess('tickets:close'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        newCoverageType: z.enum(['Free Warranty', 'Free AMC', 'Chargeable']),
        overrideReason: z.string().trim().min(3).max(500),
        visitingCharge: z.union([z.string(), z.number()]).nullable().optional(),
        quotedCharge: z.union([z.string(), z.number()]).nullable().optional(),
        serviceCharge: z.union([z.string(), z.number()]).nullable().optional(),
      }).parse(req.body);
      const ticket = await overrideTicketCoverage(prisma, {
        branchId,
        ticketId: id,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson({ ticket }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/native/tickets/:id/charges', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        visitingCharge: z.union([z.string(), z.number()]).nullable().optional(),
        quotedCharge: z.union([z.string(), z.number()]).nullable().optional(),
        serviceCharge: z.union([z.string(), z.number()]).nullable().optional(),
      }).parse(req.body);
      const ticket = await updateTicketCharges(prisma, {
        branchId,
        ticketId: id,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson({ ticket }));
    } catch (err) {
      next(err);
    }
  });

  // ── Activity Timeline ─────────────────────────────────────────────────────
  router.post('/api/native/tickets/:id/activities', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        activityType: z.enum(['Note', 'Call', 'WhatsApp', 'Email']),
        note: z.string().trim().min(1).max(2000),
        isPublic: z.boolean().default(false),
      }).parse(req.body);
      const existing = await prisma.ticket.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Ticket not found');

      const activity = await prisma.ticketHistory.create({
        data: {
          branchId,
          ticketId: id,
          kind: body.activityType.toLowerCase(),
          activityType: body.activityType,
          isPublic: body.isPublic,
          userId: actor.userId,
          actorRef: actor.actorRef,
          note: body.note,
          atUtc: new Date(),
        },
      });
      res.status(201).json(serializeJson({ activity }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/native/tickets/:id/activities/:activityId', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (_req, _res, next) => {
    next(new ForbiddenError('System and audit timeline entries are immutable'));
  });

  // ── Feedback Recording (Enables Closure) ──────────────────────────────────
  router.post('/api/native/tickets/:id/feedback', authenticate, requireBranchAccess('tickets:write'), checkTicket, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'ticketId');
      const actor = getActor(req);
      const body = z.object({
        overall: z.coerce.number().int().min(1).max(5),
        engineer: z.coerce.number().int().min(1).max(5).optional(),
        resolved: z.enum(['Yes', 'No', 'Partial']).default('Yes'),
        comments: z.string().trim().max(1000).optional(),
      }).parse(req.body);

      const ticket = await prisma.ticket.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!ticket) throw new NotFoundError('Ticket not found');
      if (ticket.localStatus === 'Closed') throw new ConflictError('Ticket is already closed');
      const existingFb = await prisma.feedback.findFirst({
        where: { branchId, ticketId: id, submittedAtUtc: { not: null } },
      });
      if (existingFb) throw new ConflictError('Feedback already submitted for this ticket');

      const now = new Date();
      const tokenHash = Buffer.from(randomUUID().replace(/-/g, '').padEnd(64, '0').slice(0, 64), 'hex');
      const fb = await prisma.feedback.create({
        data: {
          branchId,
          ticketId: id,
          tokenHash,
          expiresAtUtc: new Date(now.getTime() + 7 * 24 * 3600_000),
          submittedAtUtc: now,
          createdAtUtc: now,
          localId: ticket.localId,
          overall: BigInt(body.overall),
          engineer: body.engineer ? BigInt(body.engineer) : null,
          resolved: body.resolved,
          comments: body.comments ?? null,
          source: 'internal',
          recordedBy: actor.actorRef,
        },
      });
      await prisma.ticketHistory.create({
        data: {
          branchId,
          ticketId: id,
          kind: 'feedback',
          activityType: 'System',
          isPublic: true,
          userId: actor.userId,
          actorRef: actor.actorRef,
          note: `Customer feedback recorded (${body.overall}/5, resolved=${body.resolved})`,
          atUtc: now,
        },
      });
      res.status(201).json(serializeJson({ feedback: fb }));
    } catch (err) {
      next(err);
    }
  });

  // ── Secure Polymorphic Attachments (25 MB) ────────────────────────────────
  router.get('/api/native/attachments', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : undefined;
      const entityId = typeof req.query.entityId === 'string' && req.query.entityId ? parseBigIntId(req.query.entityId, 'entityId') : undefined;
      const items = await prisma.attachment.findMany({
        where: { branchId, isDeleted: false, ...(getAuthorizedBranch(req)?.roleCode === 'Support Agent' ? { createdBy: getActor(req).userId } : {}), ...(entityType ? { entityType } : {}), ...(entityId ? { entityId } : {}) },
        orderBy: { uploadedAtUtc: 'desc' },
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/native/attachments', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    let writtenPath: string | null = null;
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        entityType: z.enum(['Ticket', 'Asset', 'AMC', 'Site']),
        entityId: z.coerce.bigint(),
        filename: z.string().trim().min(1).max(255),
        contentBase64: z.string().min(1),
        caption: z.string().trim().max(500).nullable().optional(),
      }).parse(req.body);

      const cleanName = basename(body.filename);
      if (cleanName.includes('..') || cleanName !== body.filename.replace(/^.*[/\\]/, '')) {
        throw new BadRequestError('Invalid filename');
      }
      const extMatch = /\.([a-zA-Z0-9]+)$/.exec(cleanName);
      const ext = extMatch ? `.${extMatch[1]}` : '';
      const buf = Buffer.from(body.contentBase64, 'base64');
      if (buf.length === 0 || buf.length > MAX_ATTACHMENT_BYTES) {
        throw new BadRequestError('Attachment must be between 1 byte and 25 MB');
      }
      const sig = detectMimeSignature(buf, ext);
      if (!sig) {
        throw new BadRequestError('Unsupported or spoofed file signature');
      }

      // Verify entity belongs to branch
      if (body.entityType === 'Ticket') {
        const t = await prisma.ticket.findFirst({ where: { id: body.entityId, branchId, isDeleted: false, ...ticketScope(req) } });
        if (!t) throw new NotFoundError('Ticket not found in branch');
        if (t.localStatus === 'Closed' || t.localStatus === 'Cancelled' || t.isClosed === 1n) {
          throw new ConflictError(`Cannot upload attachments to a ${t.localStatus ?? 'Closed'} ticket`);
        }
      } else if (body.entityType === 'Asset') {
        const a = await prisma.asset.findFirst({ where: { id: body.entityId, branchId, isDeleted: false } });
        if (!a) throw new NotFoundError('Asset not found in branch');
      } else if (body.entityType === 'AMC') {
        const c = await prisma.contract.findFirst({ where: { id: body.entityId, branchId, isDeleted: false } });
        if (!c) throw new NotFoundError('AMC contract not found in branch');
      } else if (body.entityType === 'Site') {
        const s = await prisma.site.findFirst({ where: { id: body.entityId, branchId, isDeleted: false } });
        if (!s) throw new NotFoundError('Site not found in branch');
      }

      const existingAttCount = await prisma.attachment.count({
        where: { branchId, entityType: body.entityType, entityId: body.entityId, isDeleted: false },
      });
      if (existingAttCount >= 100) {
        throw new ConflictError('Maximum 100 attachments per record reached');
      }

      const branchDir = resolve(attachmentsDir, `branch-${branchId.toString()}`);
      await mkdir(branchDir, { recursive: true });
      const storedName = `${randomUUID()}${ext.toLowerCase()}`;
      writtenPath = join(branchDir, storedName);
      await writeFile(writtenPath, buf);

      const att = await prisma.attachment.create({
        data: {
          branchId,
          ticketId: body.entityType === 'Ticket' ? body.entityId : null,
          entityType: body.entityType,
          entityId: body.entityId,
          batchId: `native-${body.entityType.toLowerCase()}-${body.entityId.toString()}`,
          storedName,
          originalName: cleanName,
          mimeType: sig.mime,
          kind: sig.fileType,
          fileType: sig.fileType,
          sizeBytes: BigInt(buf.length),
          caption: body.caption ?? null,
          uploadedAtUtc: new Date(),
          createdBy: actor.userId,
          updatedBy: actor.userId,
          isDeleted: false,
        },
      });

      if (body.entityType === 'Ticket') {
        await prisma.ticketHistory.create({
          data: {
            branchId,
            ticketId: body.entityId,
            kind: 'attachment',
            activityType: 'System',
            isPublic: false,
            userId: actor.userId,
            actorRef: actor.actorRef,
            note: `Uploaded ${sig.fileType}: ${cleanName} (${buf.length} bytes)`,
            atUtc: new Date(),
          },
        });
      }

      await recordAuditEvent(prisma, {
        branchId,
        action: 'attachment.upload',
        actorRef: actor.actorRef,
        subjectRef: `${body.entityType}:${body.entityId.toString()}`,
        outcome: 'succeeded',
      });

      res.status(201).json(serializeJson({ attachment: att }));
    } catch (err) {
      if (writtenPath) {
        await unlink(writtenPath).catch(() => {});
      }
      next(err);
    }
  });

  router.get('/api/native/attachments/:id/download', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'attachmentId');
      const att = await prisma.attachment.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!att) throw new NotFoundError('Attachment not found');
      if (getAuthorizedBranch(req)?.roleCode === 'Support Agent' && att.createdBy !== getActor(req).userId)
        throw new ForbiddenError('Attachment access denied');
      const filePath = resolve(attachmentsDir, `branch-${branchId.toString()}`, basename(att.storedName));
      const data = await readFile(filePath);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Content-Type', att.mimeType ?? 'application/octet-stream');
      res.setHeader('Content-Disposition', `attachment; filename="${att.originalName.replace(/"/g, '')}"`);
      res.send(data);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/native/attachments/:id', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'attachmentId');
      const actor = getActor(req);
      const att = await prisma.attachment.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!att) throw new NotFoundError('Attachment not found');
      if (getAuthorizedBranch(req)?.roleCode === 'Support Agent' && att.createdBy !== getActor(req).userId)
        throw new ForbiddenError('Attachment access denied');
      await prisma.attachment.update({
        where: { id },
        data: { isDeleted: true, updatedBy: actor.userId },
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
