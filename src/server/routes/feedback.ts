import express, { type RequestHandler } from 'express';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext, hashOpaqueToken } from '../auth.ts';
import { getAuthorizedBranch, requireBranchAccess } from '../authorize.ts';
import { fsmRecords, type ZohoFsmClient } from '../integrations/zohoClient.ts';
import { validateBody, validateQuery } from '../validate.ts';

const feedbackDataQuery = z.object({
  t: z.string().min(1),
});

const feedbackSubmitSchema = z.object({
  t: z.string().min(1),
  overall: z.coerce.number().int().min(1).max(5),
  engineer: z.coerce.number().int().min(0).max(5).optional().default(0),
  resolved: z.enum(['yes', 'partly', 'no', '']).optional().default(''),
  comments: z.string().optional().default(''),
  engineer_name: z.string().optional().default(''),
});

const feedbackRequestSchema = z.object({
  local_id: z.string().min(1),
});

const feedbackRecordPhoneSchema = z.object({
  local_id: z.string().min(1),
  overall: z.coerce.number().int().min(1).max(5),
  engineer: z.coerce.number().int().min(0).max(5).optional().default(0),
  resolved: z.enum(['yes', 'partly', 'no', '']).optional().default(''),
  comments: z.string().optional().default(''),
  engineer_name: z.string().optional().default(''),
  recorded_by: z.string().optional().default(''),
});

function generateFeedbackToken(): string {
  return randomBytes(12).toString('base64url');
}

export function createFeedbackRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  zoho: ZohoFsmClient;
}) {
  const router = express.Router();
  const { prisma, authenticate, zoho } = options;

  router.get('/feedback-data.json', validateQuery(feedbackDataQuery), async (req, res) => {
    const { t } = (req as unknown as { validatedQuery: z.infer<typeof feedbackDataQuery> }).validatedQuery;
    const row = await prisma.feedback.findUnique({
      where: { tokenHash: hashOpaqueToken(t) },
      include: { ticket: true },
    });

    if (!row) {
      res.status(200).json({ success: false, error: 'This feedback link is not valid.' });
      return;
    }
    if (row.submittedAtUtc) {
      res.status(200).json({
        success: false,
        already: true,
        error: 'Thank you — your feedback has already been received.',
      });
      return;
    }
    if (row.expiresAtUtc.getTime() < Date.now()) {
      res.status(200).json({ success: false, error: 'This feedback link has expired.' });
      return;
    }

    res.status(200).json({
      success: true,
      ticket_no: row.ticket.ticketNo,
      company: row.ticket.companyName,
      summary: row.ticket.summary,
      engineer: row.ticket.agent,
      service: row.ticket.serviceName,
    });
  });

  router.post('/feedback-submit', validateBody(feedbackSubmitSchema), async (req, res) => {
    const body = (req as unknown as { validatedBody: z.infer<typeof feedbackSubmitSchema> }).validatedBody;
    const tokenHash = hashOpaqueToken(body.t);
    const row = await prisma.feedback.findUnique({ where: { tokenHash } });

    if (!row) {
      res.status(200).json({ success: false, error: 'This feedback link is not valid.' });
      return;
    }
    if (row.submittedAtUtc) {
      res.status(200).json({ success: false, error: 'Feedback has already been submitted for this ticket.' });
      return;
    }
    if (row.expiresAtUtc.getTime() < Date.now()) {
      res.status(200).json({ success: false, error: 'This feedback link has expired.' });
      return;
    }

    const now = new Date();
    const updated = await prisma.feedback.updateMany({
      where: { id: row.id, submittedAtUtc: null },
      data: {
        submittedAtUtc: now,
        submittedAtUtcSource: now.toISOString(),
        overall: BigInt(body.overall),
        engineer: body.engineer > 0 ? BigInt(body.engineer) : null,
        resolved: body.resolved,
        comments: body.comments.trim().slice(0, 2000),
        engineerName: body.engineer_name.trim(),
        responderIp: req.ip ?? '',
        source: 'link',
      },
    });

    res.status(200).json({ success: updated.count === 1 });
  });

  router.get('/feedback.json', authenticate, requireBranchAccess('feedback:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const now = new Date();

    const [allRows, receivedRows, pendingRows] = await Promise.all([
      prisma.feedback.findMany({ where: { branchId } }),
      prisma.feedback.findMany({
        where: { branchId, submittedAtUtc: { not: null } },
        include: { ticket: true },
        orderBy: { submittedAtUtc: 'desc' },
        take: 200,
      }),
      prisma.feedback.findMany({
        where: { branchId, submittedAtUtc: null, expiresAtUtc: { gt: now } },
        include: { ticket: true },
        orderBy: { id: 'desc' },
        take: 100,
      }),
    ]);

    const sent = allRows.length;
    const count = receivedRows.length;
    let sumO = 0;
    let sumE = 0;
    let nE = 0;
    let happy = 0;
    const dist: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
    const resolved: Record<string, number> = { yes: 0, partly: 0, no: 0 };
    const byEng = new Map<string, { sum: number; n: number }>();

    for (const r of receivedRows) {
      const o = Number(r.overall ?? 0n);
      sumO += o;
      if (o in dist) dist[o]++;
      if (o >= 4) happy++;
      if (r.engineer && r.engineer > 0n) {
        sumE += Number(r.engineer);
        nE++;
      }
      if (r.resolved && r.resolved in resolved) resolved[r.resolved]++;
      const eng = (r.engineerName ?? '').trim();
      if (eng) {
        const cur = byEng.get(eng) ?? { sum: 0, n: 0 };
        cur.sum += o;
        cur.n++;
        byEng.set(eng, cur);
      }
    }

    const stats = !count
      ? {
          responses: 0,
          sent,
          response_rate: 0,
          avg_overall: null,
          avg_engineer: null,
          csat: null,
          resolved: {},
          distribution: {},
          by_engineer: [],
        }
      : {
          responses: count,
          sent,
          response_rate: sent > 0 ? Math.round((count / sent) * 100) : 0,
          avg_overall: Math.round((sumO / count) * 100) / 100,
          avg_engineer: nE ? Math.round((sumE / nE) * 100) / 100 : null,
          csat: Math.round((happy / count) * 100),
          resolved,
          distribution: dist,
          by_engineer: [...byEng.entries()]
            .map(([name, v]) => ({ name, avg: Math.round((v.sum / v.n) * 100) / 100, count: v.n }))
            .sort((a, b) => b.avg - a.avg),
        };

    res.status(200).json({
      success: true,
      stats,
      received: receivedRows.map(r => ({
        id: Number(r.id),
        local_id: r.localId,
        submitted_at: r.submittedAtUtc?.toISOString() ?? null,
        overall: r.overall ? Number(r.overall) : null,
        engineer: r.engineer ? Number(r.engineer) : null,
        resolved: r.resolved,
        comments: r.comments,
        engineer_name: r.engineerName,
        source: r.source,
        recorded_by: r.recordedBy,
        ticket_no: r.ticket.ticketNo,
        company_name: r.ticket.companyName,
        summary: r.ticket.summary,
        agent: r.ticket.agent,
      })),
      pending: pendingRows.map(r => ({
        local_id: r.localId,
        sent_at: r.sentAtUtc?.toISOString() ?? null,
        expires_at: r.expiresAtUtc.toISOString(),
        ticket_no: r.ticket.ticketNo,
        company_name: r.ticket.companyName,
        contact_name: r.ticket.contactName,
        phone: r.ticket.phone,
        summary: r.ticket.summary,
      })),
    });
  });

  router.post(
    '/feedback.json',
    authenticate,
    requireBranchAccess('feedback:write'),
    validateBody(feedbackRequestSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const { local_id } = (req as unknown as { validatedBody: z.infer<typeof feedbackRequestSchema> }).validatedBody;

      const ticket = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId: local_id.trim() } },
        select: { id: true, localId: true },
      });
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket not found.' });
        return;
      }

      const existing = await prisma.feedback.findFirst({
        where: { branchId, ticketId: ticket.id },
        orderBy: { id: 'desc' },
      });

      if (existing?.submittedAtUtc) {
        res.status(200).json({
          success: false,
          error: 'This customer has already given feedback for this ticket.',
        });
        return;
      }

      const token = generateFeedbackToken();
      const tokenHash = hashOpaqueToken(token);
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 30 * 86400_000);

      if (existing && existing.expiresAtUtc.getTime() > now.getTime()) {
        await prisma.feedback.update({
          where: { id: existing.id },
          data: {
            tokenHash,
            expiresAtUtc: expiresAt,
            expiresAtUtcSource: expiresAt.toISOString(),
            sentAtUtc: now,
            sentAtUtcSource: now.toISOString(),
          },
        });
        res.status(200).json({ success: true, token, reused: false, rotated: true });
        return;
      }

      await prisma.feedback.create({
        data: {
          branchId,
          ticketId: ticket.id,
          localId: ticket.localId,
          tokenHash,
          createdAtUtc: now,
          createdAtUtcSource: now.toISOString(),
          expiresAtUtc: expiresAt,
          expiresAtUtcSource: expiresAt.toISOString(),
          sentAtUtc: now,
          sentAtUtcSource: now.toISOString(),
        },
      });
      res.status(200).json({ success: true, token, reused: false });
    },
  );

  router.post(
    '/feedback-record',
    authenticate,
    requireBranchAccess('feedback:write'),
    validateBody(feedbackRecordPhoneSchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const auth = getAuthContext(req)!;
      const branchId = BigInt(branch.branchId);
      const body = (req as unknown as { validatedBody: z.infer<typeof feedbackRecordPhoneSchema> }).validatedBody;

      const ticket = await prisma.ticket.findUnique({
        where: { branchId_localId: { branchId, localId: body.local_id.trim() } },
        select: { id: true, localId: true },
      });
      if (!ticket) {
        res.status(404).json({ success: false, error: 'Ticket not found.' });
        return;
      }

      const existing = await prisma.feedback.findFirst({
        where: { branchId, ticketId: ticket.id },
        orderBy: { id: 'desc' },
      });
      if (existing?.submittedAtUtc) {
        res.status(200).json({ success: false, error: 'Feedback already recorded for this ticket.' });
        return;
      }

      const now = new Date();
      const recordedBy = body.recorded_by.trim() || auth.login;
      const common = {
        submittedAtUtc: now,
        submittedAtUtcSource: now.toISOString(),
        overall: BigInt(body.overall),
        engineer: body.engineer > 0 ? BigInt(body.engineer) : null,
        resolved: body.resolved,
        comments: body.comments.trim().slice(0, 2000),
        engineerName: body.engineer_name.trim(),
        source: 'phone',
        recordedBy,
      };

      if (existing) {
        await prisma.feedback.update({ where: { id: existing.id }, data: common });
      } else {
        const exp = new Date(now.getTime() + 86400_000);
        await prisma.feedback.create({
          data: {
            branchId,
            ticketId: ticket.id,
            localId: ticket.localId,
            tokenHash: hashOpaqueToken(generateFeedbackToken()),
            createdAtUtc: now,
            createdAtUtcSource: now.toISOString(),
            expiresAtUtc: exp,
            expiresAtUtcSource: exp.toISOString(),
            ...common,
          },
        });
      }

      res.status(200).json({ success: true });
    },
  );

  router.get('/fsm-feedback.json', authenticate, requireBranchAccess('feedback:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);

    const [fsmRows, tickets] = await Promise.all([
      prisma.fsmFeedback.findMany({ where: { branchId } }),
      prisma.ticket.findMany({
        where: {
          branchId,
          OR: [
            { feedback: { some: { submittedAtUtc: { not: null } } } },
            { fsmFeedback: { some: {} } },
          ],
        },
        include: {
          feedback: { where: { submittedAtUtc: { not: null } }, orderBy: { id: 'desc' }, take: 1 },
          fsmFeedback: { orderBy: { id: 'desc' }, take: 1 },
        },
        orderBy: { id: 'desc' },
        take: 200,
      }),
    ]);

    const rated = fsmRows.filter(r => r.rating !== null);
    const sum = rated.reduce((acc, r) => acc + Number(r.rating ?? 0n), 0);
    const unmatched = fsmRows.filter(r => !r.localId).length;

    const comparison = tickets
      .map(t => {
        const f = t.feedback[0] ?? null;
        const g = t.fsmFeedback[0] ?? null;
        const ours = f?.overall !== null && f?.overall !== undefined ? Number(f.overall) : null;
        const fsm = g?.rating !== null && g?.rating !== undefined ? Number(g.rating) : null;
        if (ours === null && fsm === null) return null;
        const gap = ours !== null && fsm !== null ? ours - fsm : null;
        return {
          local_id: t.localId,
          ticket_no: t.ticketNo,
          company_name: t.companyName,
          summary: t.summary,
          agent: t.agent,
          our_rating: ours,
          our_comments: f?.comments ?? null,
          our_source: f?.source ?? null,
          our_at: f?.submittedAtUtc?.toISOString() ?? null,
          fsm_rating: fsm,
          fsm_comments: g?.comments ?? null,
          signed_by: g?.signedBy ?? null,
          appointment_name: g?.appointmentName ?? null,
          report_time: g?.reportTimeUtc?.toISOString() ?? null,
          gap,
          mismatch: gap !== null && Math.abs(gap) >= 2,
          only_fsm: ours === null && fsm !== null,
          only_ours: ours !== null && fsm === null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    res.status(200).json({
      success: true,
      stats: !rated.length
        ? { responses: 0, avg: null, unmatched }
        : { responses: rated.length, avg: Math.round((sum / rated.length) * 100) / 100, unmatched },
      comparison,
    });
  });

  router.post('/fsm-feedback.json', authenticate, requireBranchAccess('feedback:sync'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    if (!zoho.isConfigured()) {
      res.status(200).json({ success: false, error: 'Zoho is not configured.' });
      return;
    }

    const [appts, reports, tickets] = await Promise.all([
      zoho.fetchAllPages('Service_Appointments', 4),
      zoho.fetchAllPages('Service_Reports', 4),
      prisma.ticket.findMany({
        where: { branchId, zohoRecordId: { not: null } },
        select: { id: true, localId: true, zohoRecordId: true },
      }),
    ]);

    const apToWo = new Map<string, string>();
    for (const ap of appts) {
      if (!ap.id) continue;
      const wo = ap.Work_Order as Record<string, unknown> | string | undefined;
      const woId = wo && typeof wo === 'object' ? String(wo.id ?? '') : String(wo ?? '');
      if (woId) apToWo.set(String(ap.id), woId);
    }
    const woToTicket = new Map(tickets.filter(t => t.zohoRecordId).map(t => [t.zohoRecordId!, t]));

    let stored = 0;
    let withFeedback = 0;
    let matched = 0;
    const now = new Date();

    for (const rep of reports) {
      if (!rep.id) continue;
      const cf = (rep.$customer_feedback ?? rep.Customer_Feedback_Details) as Record<string, unknown> | undefined;
      const ratingRaw = cf?.Customer_Rating ?? rep.Customer_Rating;
      const comments = String(cf?.Customer_Feedback ?? rep.Customer_Feedback ?? '').trim();
      const rating = ratingRaw === null || ratingRaw === undefined || ratingRaw === '' ? null : Number(ratingRaw);
      if (rating === null && !comments) continue;

      withFeedback++;
      const ap = rep.Appointment as Record<string, unknown> | string | undefined;
      const apId = ap && typeof ap === 'object' ? String(ap.id ?? '') : String(ap ?? '');
      const apName = ap && typeof ap === 'object' ? String(ap.name ?? '') : '';
      const woId = apToWo.get(apId) ?? '';
      const t = woId ? woToTicket.get(woId) : undefined;
      if (t) matched++;

      const reportId = String(rep.id);
      await prisma.fsmFeedback.upsert({
        where: { branchId_reportId: { branchId, reportId } },
        create: {
          branchId,
          reportId,
          ticketId: t?.id ?? null,
          localId: t?.localId ?? null,
          externalWorkOrderId: woId || null,
          externalAppointmentId: apId || null,
          appointmentName: apName || null,
          rating: rating !== null ? BigInt(rating) : null,
          comments,
          fetchedAtUtc: now,
          fetchedAtUtcSource: now.toISOString(),
        },
        update: {
          ticketId: t?.id ?? null,
          localId: t?.localId ?? null,
          externalWorkOrderId: woId || null,
          rating: rating !== null ? BigInt(rating) : null,
          comments,
          fetchedAtUtc: now,
          fetchedAtUtcSource: now.toISOString(),
        },
      });
      stored++;
    }

    res.status(200).json({
      success: true,
      reports_seen: reports.length,
      with_feedback: withFeedback,
      stored,
      matched_ticket: matched,
    });
  });

  return router;
}
