import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, NotFoundError } from '../errors.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';

const RECORD_KEYS = ['ticket', 'call', 'customer', 'site', 'asset', 'amc', 'engineer'] as const;
type RecordKey = (typeof RECORD_KEYS)[number];

const MODULE_MAP: Record<RecordKey, string> = {
  ticket: 'Ticket',
  call: 'Call',
  customer: 'Customer',
  site: 'Site',
  asset: 'Asset',
  amc: 'AMC',
  engineer: 'Engineer',
};

const DEFAULT_EMAIL_TEMPLATES = [
  {
    name: 'Service visit scheduled',
    subject: '{{ticket_no}}: Engineer visit scheduled',
    body: '<p>Dear {{contact_name}},</p><p>Our engineer will visit <b>{{site_name}}</b> regarding <b>{{ticket_no}} - {{ticket_subject}}</b> on <b>{{visit_date}}</b>.</p><p>Regards,</p>',
  },
  {
    name: 'Ticket resolved',
    subject: '{{ticket_no}}: Resolved - {{ticket_subject}}',
    body: '<p>Dear {{contact_name}},</p><p>Your request <b>{{ticket_no}} - {{ticket_subject}}</b> has been resolved.</p><p>Regards,</p>',
  },
  {
    name: 'AMC renewal reminder',
    subject: 'AMC renewal - {{customer_name}}',
    body: '<p>Dear {{contact_name}},</p><p>Your Annual Maintenance Contract for <b>{{customer_name}}</b> is due for renewal.</p><p>Regards,</p>',
  },
  {
    name: 'Quotation follow-up',
    subject: 'Follow-up on our quotation - {{customer_name}}',
    body: '<p>Dear {{contact_name}},</p><p>Following up on our quotation for <b>{{customer_name}}</b>. Please let us know if you need any clarification.</p><p>Regards,</p>',
  },
  {
    name: 'Payment reminder',
    subject: 'Payment reminder - {{customer_name}}',
    body: '<p>Dear {{contact_name}},</p><p>Gentle reminder regarding pending invoice payment for <b>{{customer_name}}</b>.</p><p>Regards,</p>',
  },
] as const;

function parseRecordKey(raw: string): RecordKey {
  if ((RECORD_KEYS as readonly string[]).includes(raw)) return raw as RecordKey;
  throw new BadRequestError(`Unsupported record key: ${raw}`);
}

async function resolveRecordId(prisma: PrismaClient, branchId: bigint, key: RecordKey, rawId: string): Promise<bigint> {
  if (!/^\d+$/.test(rawId)) {
    if (key === 'ticket') {
      const t = await prisma.ticket.findFirst({
        where: { branchId, localId: rawId, isDeleted: false },
        select: { id: true },
      });
      if (t) return t.id;
    }
    throw new NotFoundError('Record not found');
  }
  const id = parseBigIntId(rawId, 'recordId');
  const exists =
    key === 'ticket'
      ? await prisma.ticket.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
      : key === 'call'
        ? await prisma.serviceCall.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
        : key === 'customer'
          ? await prisma.customer.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
          : key === 'site'
            ? await prisma.site.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
            : key === 'asset'
              ? await prisma.asset.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
              : key === 'amc'
                ? await prisma.contract.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } })
                : await prisma.engineer.findFirst({ where: { id, branchId, isDeleted: false }, select: { id: true } });
  if (!exists) throw new NotFoundError('Record not found');
  return exists.id;
}

export function createUpstreamParityRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  // ── 1. Home Multi-Module Dashboard (4807e63) ──────────────────────────────
  router.get('/api/dashboard/home', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const now = new Date();
      const soon = new Date(now.getTime() + 30 * 86_400_000);

      const [
        openTickets,
        breachedTickets,
        totalCalls,
        scheduledCalls,
        rescheduleCalls,
        completedCalls,
        activeAmcs,
        expiringAmcs,
        activeEngineers,
        liveEngineers,
      ] = await Promise.all([
        prisma.ticket.count({ where: { branchId, isDeleted: false, localStatus: { notIn: ['Closed', 'Cancelled', 'Resolved'] } } }),
        prisma.ticket.count({ where: { branchId, isDeleted: false, slaStatus: 'Breached', localStatus: { notIn: ['Closed', 'Cancelled'] } } }),
        prisma.serviceCall.count({ where: { branchId, isDeleted: false } }),
        prisma.serviceCall.count({ where: { branchId, isDeleted: false, status: 'Scheduled' } }),
        prisma.serviceCall.count({ where: { branchId, isDeleted: false, status: 'Reschedule Required' } }),
        prisma.serviceCall.count({ where: { branchId, isDeleted: false, status: 'Completed' } }),
        prisma.contract.count({ where: { branchId, status: 'Active' } }),
        prisma.contract.count({ where: { branchId, status: 'Active', endDate: { gte: now, lte: soon } } }),
        prisma.engineer.count({ where: { branchId, isDeleted: false, status: 'Active' } }),
        prisma.engineer.count({
          where: { branchId, isDeleted: false, status: 'Active', lastSeenAt: { gte: new Date(now.getTime() - 5 * 60_000) } },
        }),
      ]);

      res.json({
        tickets: { open: openTickets, breached: breachedTickets },
        calls: { total: totalCalls, scheduled: scheduledCalls, rescheduleRequired: rescheduleCalls, completed: completedCalls },
        amc: { active: activeAmcs, expiringSoon30d: expiringAmcs },
        engineers: { active: activeEngineers, liveNow: liveEngineers },
      });
    } catch (err) {
      next(err);
    }
  });

  // ── 2. Record Sidebar: Assignments, Comments, Attachments, Activity (9244c7a, f9a388c) ──
  router.get('/api/records/:key/:id/sidebar', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const recordKey = parseRecordKey(req.params.key);
      const recordId = await resolveRecordId(prisma, branchId, recordKey, req.params.id);

      const [assignments, comments, activities, attachments] = await Promise.all([
        prisma.recordAssignment.findMany({ where: { branchId, recordKey, recordId }, orderBy: { createdAt: 'asc' } }),
        prisma.recordComment.findMany({ where: { branchId, recordKey, recordId, deletedAt: null }, orderBy: { createdAt: 'desc' } }),
        prisma.recordActivity.findMany({ where: { branchId, recordKey, recordId }, orderBy: { createdAt: 'desc' }, take: 50 }),
        prisma.attachment.findMany({
          where: { branchId, entityType: MODULE_MAP[recordKey], entityId: recordId, isDeleted: false },
          orderBy: { createdAt: 'desc' },
          select: { id: true, originalName: true, mimeType: true, sizeBytes: true, createdAt: true },
        }),
      ]);

      const userIds = [...new Set([
        ...assignments.map(a => a.userId),
        ...comments.map(c => c.userId).filter((x): x is bigint => x !== null),
        ...activities.map(a => a.userId).filter((x): x is bigint => x !== null),
      ])];
      const users = userIds.length
        ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true, login: true } })
        : [];
      const userMap = new Map(users.map(u => [u.id.toString(), u.fullName || u.login]));

      res.json(serializeJson({
        assignments: assignments.map(a => ({ ...a, userName: userMap.get(a.userId.toString()) ?? `User #${a.userId}` })),
        comments: comments.map(c => ({ ...c, userName: c.userId ? (userMap.get(c.userId.toString()) ?? `User #${c.userId}`) : 'System' })),
        activities: activities.map(a => ({ ...a, userName: a.userId ? (userMap.get(a.userId.toString()) ?? `User #${a.userId}`) : 'System' })),
        attachments: attachments.map(a => ({ ...a, filename: a.originalName })),
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/records/:key/:id/assign', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const recordKey = parseRecordKey(req.params.key);
      const recordId = await resolveRecordId(prisma, branchId, recordKey, req.params.id);
      const actor = getActor(req);
      const body = z.object({
        userId: z.coerce.bigint(),
        note: z.string().trim().max(300).optional(),
      }).parse(req.body);

      const assignment = await prisma.recordAssignment.upsert({
        where: {
          branchId_recordKey_recordId_userId: { branchId, recordKey, recordId, userId: body.userId },
        },
        create: { branchId, recordKey, recordId, userId: body.userId, note: body.note ?? '', assignedBy: actor.userId },
        update: { note: body.note ?? '', assignedBy: actor.userId },
      });
      await prisma.recordActivity.create({
        data: {
          branchId,
          recordKey,
          recordId,
          userId: actor.userId,
          action: 'Assigned',
          message: `Assigned user #${body.userId}${body.note ? ` (${body.note})` : ''}`,
        },
      });
      res.status(201).json(serializeJson({ assignment }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/records/:key/:id/assign/:userId', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const recordKey = parseRecordKey(req.params.key);
      const recordId = await resolveRecordId(prisma, branchId, recordKey, req.params.id);
      const userId = parseBigIntId(req.params.userId, 'userId');
      const actor = getActor(req);

      await prisma.recordAssignment.deleteMany({ where: { branchId, recordKey, recordId, userId } });
      await prisma.recordActivity.create({
        data: { branchId, recordKey, recordId, userId: actor.userId, action: 'Unassigned', message: `Removed user #${userId}` },
      });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/records/:key/:id/comments', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const recordKey = parseRecordKey(req.params.key);
      const recordId = await resolveRecordId(prisma, branchId, recordKey, req.params.id);
      const actor = getActor(req);
      const body = z.object({ body: z.string().trim().min(1).max(4000) }).parse(req.body);

      const comment = await prisma.recordComment.create({
        data: { branchId, recordKey, recordId, userId: actor.userId, body: body.body },
      });
      await prisma.recordActivity.create({
        data: { branchId, recordKey, recordId, userId: actor.userId, action: 'Comment', message: body.body.slice(0, 120) },
      });
      res.status(201).json(serializeJson({ comment }));
    } catch (err) {
      next(err);
    }
  });

  // ── 3. Customer Communications & Email Templates (1a0a7e8, 55de35f, e79558e) ──
  router.get('/api/email-templates', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      let items = await prisma.emailTemplate.findMany({
        where: { branchId, OR: [{ isShared: true }, ...(actor.userId ? [{ createdBy: actor.userId }] : [])] },
        orderBy: [{ isShared: 'desc' }, { name: 'asc' }],
      });
      if (items.length === 0) {
        await prisma.emailTemplate.createMany({
          data: DEFAULT_EMAIL_TEMPLATES.map(t => ({
            branchId,
            name: t.name,
            subject: t.subject,
            body: t.body,
            isShared: true,
          })),
        });
        items = await prisma.emailTemplate.findMany({ where: { branchId }, orderBy: { name: 'asc' } });
      }
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/email-templates', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        name: z.string().trim().min(1).max(100),
        subject: z.string().trim().max(300).default(''),
        body: z.string().max(20000).default(''),
        isShared: z.boolean().default(true),
      }).parse(req.body);
      const template = await prisma.emailTemplate.create({
        data: { branchId, ...body, createdBy: actor.userId },
      });
      res.status(201).json(serializeJson({ template }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/email-templates/:id', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'templateId');
      const body = z.object({
        name: z.string().trim().min(1).max(100).optional(),
        subject: z.string().trim().max(300).optional(),
        body: z.string().max(20000).optional(),
        isShared: z.boolean().optional(),
      }).parse(req.body);
      const existing = await prisma.emailTemplate.findFirst({ where: { id, branchId } });
      if (!existing) throw new NotFoundError('Email template not found');
      const template = await prisma.emailTemplate.update({ where: { id }, data: body });
      res.json(serializeJson({ template }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/email-templates/:id', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'templateId');
      await prisma.emailTemplate.deleteMany({ where: { id, branchId } });
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/customers/:id/communications', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const customerId = parseBigIntId(req.params.id, 'customerId');
      const items = await prisma.communication.findMany({
        where: { branchId, customerId },
        orderBy: { createdAt: 'desc' },
        take: 100,
      });
      res.json(serializeJson({ items, emailMode: process.env.EMAIL_MODE ?? 'simulated' }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/customers/:id/communications', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const customerId = parseBigIntId(req.params.id, 'customerId');
      const actor = getActor(req);
      const body = z.object({
        channel: z.enum(['Email', 'WhatsApp', 'Call']),
        contactId: z.coerce.bigint().nullable().optional(),
        ticketId: z.coerce.bigint().nullable().optional(),
        toAddress: z.string().trim().min(1).max(500),
        cc: z.array(z.string().trim()).optional(),
        bcc: z.array(z.string().trim()).optional(),
        subject: z.string().trim().max(300).optional(),
        body: z.string().max(20000).optional(),
      }).parse(req.body);

      // External email/WhatsApp sending remains disabled/simulated per prototype safety rules
      const status = body.channel === 'Email' ? 'Simulated' : 'Opened';
      const comm = await prisma.communication.create({
        data: {
          branchId,
          channel: body.channel,
          customerId,
          contactId: body.contactId ?? null,
          ticketId: body.ticketId ?? null,
          toAddress: body.toAddress,
          cc: body.cc ?? [],
          bcc: body.bcc ?? [],
          subject: body.subject ?? '',
          body: body.body ?? '',
          status,
          userId: actor.userId,
        },
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: `communication.${body.channel.toLowerCase()}`,
        actorRef: actor.actorRef,
        subjectRef: `Customer:${customerId}`,
        outcome: 'succeeded',
      });
      res.status(201).json(serializeJson({ communication: comm, emailMode: process.env.EMAIL_MODE ?? 'simulated' }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/auth/email-signature', authenticate, async (req, res, next) => {
    try {
      const actor = getActor(req);
      if (!actor.userId) {
        res.json({ emailSignature: '' });
        return;
      }
      const user = await prisma.user.findUnique({ where: { id: actor.userId }, select: { emailSignature: true } });
      res.json({ emailSignature: user?.emailSignature ?? '' });
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/auth/email-signature', authenticate, async (req, res, next) => {
    try {
      const actor = getActor(req);
      if (!actor.userId) throw new BadRequestError('Authenticated user required');
      const body = z.object({ emailSignature: z.string().max(4000) }).parse(req.body);
      const user = await prisma.user.update({
        where: { id: actor.userId },
        data: { emailSignature: body.emailSignature },
        select: { emailSignature: true },
      });
      res.json(user);
    } catch (err) {
      next(err);
    }
  });

  // ── 4. Ticket Engineer Ratings (4a320ee) ──────────────────────────────────
  router.post('/api/tickets/:id/engineer-ratings', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const ticketId = parseBigIntId(req.params.id, 'ticketId');
      const body = z.object({
        ratings: z.array(z.object({ engineerId: z.coerce.bigint(), rating: z.number().int().min(1).max(5) })).min(1),
      }).parse(req.body);

      const saved = await prisma.$transaction(
        body.ratings.map(r =>
          prisma.ticketEngineerRating.upsert({
            where: { ticketId_engineerId: { ticketId, engineerId: r.engineerId } },
            create: { branchId, ticketId, engineerId: r.engineerId, rating: r.rating },
            update: { rating: r.rating },
          }),
        ),
      );
      res.json(serializeJson({ ratings: saved }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
