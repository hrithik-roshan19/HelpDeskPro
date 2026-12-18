import express, { type RequestHandler, type Request } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, requireBranchAccess } from '../authorize.ts';
import { ForbiddenError, NotFoundError } from '../errors.ts';
import {
  addReportEvidence,
  assertEngineerOrCoordinatorAccess,
  captureReportAcknowledgement,
  createOrGetServiceReport,
  getReportEvidenceFile,
  getServiceReportCounts,
  listEligibleCallsForServiceReports,
  performEngineerJobAction,
  reviewServiceReport,
  submitServiceReport,
  updateServiceReportDraft,
} from '../services/fieldServiceReportService.ts';
import { generateAndStoreFsrPdf } from '../services/fieldServiceReportPdfService.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';

export function createFieldServiceReportRouter(
  prisma: PrismaClient,
  authenticate: RequestHandler,
  attachmentsDir: string,
) {
  async function reportScope(req: Request, branchId: bigint, readOnly = false) {
    const grant = getAuthorizedBranch(req)!;
    if (grant.permissions.includes('*') || grant.permissions.includes('tickets:close')) return {};
    if (readOnly && grant.permissions.includes('reports:read')) return {};
    const userId = getActor(req).userId;
    if (!userId || grant.roleCode?.toLowerCase() !== 'engineer') throw new ForbiddenError();
    const engineer = await prisma.engineer.findFirst({ where: { branchId, userId, isDeleted: false } });
    if (!engineer) throw new ForbiddenError();
    const assignments = await prisma.callEngineer.findMany({
      where: { engineerId: engineer.id }, select: { callId: true },
    });
    return { callId: { in: assignments.map(a => a.callId) } };
  }
  const router = express.Router();
  const fieldAccess: RequestHandler = (req, _res, next) => {
    const grant = getAuthorizedBranch(req)!;
    if (
      grant.permissions.includes('*')
      || grant.permissions.includes('tickets:close')
      || grant.permissions.includes('calls:approve')
      || grant.permissions.includes('reports:approve')
      || grant.roleCode.toLowerCase() === 'engineer'
    ) return next();
    next(new ForbiddenError('Field service access required.'));
  };
  const fieldReadAccess: RequestHandler = (req, _res, next) => {
    const grant = getAuthorizedBranch(req)!;
    if (
      grant.permissions.includes('*')
      || grant.permissions.includes('tickets:close')
      || grant.permissions.includes('calls:approve')
      || grant.permissions.includes('reports:approve')
      || grant.permissions.includes('reports:read')
      || grant.roleCode.toLowerCase() === 'engineer'
    ) return next();
    next(new ForbiddenError('Field service read access required.'));
  };

  // ── 1. Engineer Job Lifecycle Actions ──
  router.post('/api/calls/:id/job-action', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        action: z.enum(['accept', 'on_the_way', 'reached', 'start_work', 'depart']),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
        manualReason: z.string().trim().max(300).nullable().optional(),
      }).parse(req.body ?? {});

      const call = await performEngineerJobAction(prisma, {
        branchId,
        callId,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        ...body,
      });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  // ── 2. Create or Get Visit Report for Service Call ──
  router.post('/api/service-reports/from-call/:callId', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.callId, 'callId');
      const actor = getActor(req);
      const body = z.object({
        visitDayId: z.coerce.bigint().nullable().optional(),
        visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
      }).parse(req.body ?? {});

      const report = await createOrGetServiceReport(prisma, {
        branchId,
        callId,
        visitDayId: body.visitDayId ?? null,
        visitDate: body.visitDate ?? null,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
      });
      res.json(serializeJson({ report }));
    } catch (err) {
      next(err);
    }
  });

  // ── 3. List Service Reports (Scoped by Role & Branch) ──
  router.get('/api/service-reports', authenticate, requireBranchAccess('tickets:read'), fieldReadAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = typeof req.query.q === 'string' && req.query.q.trim() ? req.query.q.trim() : undefined;
      const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
      const customerId = typeof req.query.customerId === 'string' && req.query.customerId.trim() ? BigInt(req.query.customerId) : undefined;
      const engineerId = typeof req.query.engineerId === 'string' && req.query.engineerId.trim() ? BigInt(req.query.engineerId) : undefined;
      const from = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? new Date(`${req.query.from}T00:00:00.000Z`) : undefined;
      const to = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? new Date(`${req.query.to}T00:00:00.000Z`) : undefined;

      const [items, counts] = await Promise.all([
        prisma.serviceReport.findMany({
          where: {
            branchId,
            isDeleted: false,
            ...(status ? { status } : {}),
            ...(customerId ? { customerId } : {}),
            ...(engineerId ? { primaryEngineerId: engineerId } : {}),
            ...((from || to) ? { visitDate: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}),
            ...(q ? {
              OR: [
                { reportNo: { contains: q, mode: 'insensitive' } },
                { actualIssue: { contains: q, mode: 'insensitive' } },
                { workPerformed: { contains: q, mode: 'insensitive' } },
              ],
            } : {}),
            ...await reportScope(req, branchId, true),
          },
          include: {
            acknowledgements: { select: { outcome: true, capturedAt: true, repName: true }, where: { isInvalidated: false }, orderBy: { capturedAt: 'desc' }, take: 1 },
            _count: { select: { evidences: true, tasks: true, parts: true } },
          },
          orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
          take: 200,
        }),
        getServiceReportCounts(prisma, {
          branchId,
          actorUserId: getActor(req).userId,
          roleCode: getAuthorizedBranch(req)?.roleCode ?? '',
          permissions: getAuthorizedBranch(req)?.permissions ?? [],
        }),
      ]);

      res.json(serializeJson({ items, counts }));
    } catch (err) {
      next(err);
    }
  });

  // ── 3b. List Eligible Assigned Calls for Create Service Report ──
  router.get('/api/service-reports/eligible-calls', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const grant = getAuthorizedBranch(req)!;
      const branchId = BigInt(grant.branchId);
      const actor = getActor(req);
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const result = await listEligibleCallsForServiceReports(prisma, {
        branchId,
        actorUserId: actor.userId,
        roleCode: grant.roleCode,
        permissions: grant.permissions,
        q,
      });
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  // ── 4. Get Single Service Report ──
  router.get('/api/service-reports/:id', authenticate, requireBranchAccess('tickets:read'), fieldReadAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);

      const report = await prisma.serviceReport.findFirst({
        where: { id: reportId, branchId, isDeleted: false },
        include: {
          tasks: { orderBy: { sortOrder: 'asc' } },
          parts: { orderBy: { id: 'asc' } },
          evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
          acknowledgements: { orderBy: { capturedAt: 'desc' } },
          revisions: { orderBy: { revisionNo: 'desc' } },
        },
      });
      if (!report) throw new NotFoundError('Service report not found');

      const perms = getAuthorizedBranch(req)?.permissions ?? [];
      if (!perms.includes('reports:read')) {
        await assertEngineerOrCoordinatorAccess(prisma, branchId, report.callId, actor.userId, perms, false);
      }
      res.json(serializeJson({ report }));
    } catch (err) {
      next(err);
    }
  });

  // ── 5. Save Draft / Update Report ──
  router.put('/api/service-reports/:id', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);

      const body = z.object({
        resolutionStatus: z.string().max(40).optional(),
        reportedProblem: z.string().max(4000).optional(),
        actualIssue: z.string().max(4000).optional(),
        inspectionFindings: z.string().max(4000).optional(),
        rootCause: z.string().max(4000).optional(),
        diagnosticObservations: z.string().max(4000).optional(),
        conditionBefore: z.string().max(2000).optional(),
        technicalReadings: z.string().max(2000).optional(),
        workPerformed: z.string().max(6000).optional(),
        repairDetails: z.string().max(4000).optional(),
        maintenanceActivities: z.string().max(4000).optional(),
        configurationChanges: z.string().max(4000).optional(),
        replacedComponents: z.string().max(4000).optional(),
        testingPerformed: z.string().max(4000).optional(),
        conditionAfter: z.string().max(2000).optional(),
        finalResolutionNotes: z.string().max(4000).optional(),
        recommendations: z.string().max(4000).optional(),
        tasks: z.array(z.object({
          id: z.string().optional(),
          title: z.string().min(1).max(200),
          instructions: z.string().max(1000).optional(),
          status: z.enum(['Pending', 'Completed', 'Not Applicable']),
          remarks: z.string().max(1000).optional(),
          isMandatory: z.boolean().optional(),
        })).optional(),
        parts: z.array(z.object({
          itemId: z.string().nullable().optional(),
          itemCode: z.string().max(120).optional(),
          itemName: z.string().min(1).max(200),
          description: z.string().max(1000).optional(),
          qty: z.number().positive(),
          unit: z.string().max(32).optional(),
          serialNumber: z.string().max(120).optional(),
          oldComponentDetails: z.string().max(1000).optional(),
          replacementDetails: z.string().max(1000).optional(),
          coverageType: z.enum(['Warranty', 'AMC', 'Chargeable']).optional(),
          isEstimated: z.boolean().optional(),
          unitRate: z.number().nonnegative().nullable().optional(),
          remarks: z.string().max(500).optional(),
        })).optional(),
      }).parse(req.body ?? {});

      const result = await updateServiceReportDraft(prisma, {
        branchId,
        reportId,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        body,
      });
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  // ── 6. Evidence Upload, Authorized View & Delete ──
  router.post('/api/service-reports/:id/evidence', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);
      const body = z.object({
        originalName: z.string().min(1).max(200),
        mimeType: z.string().min(1).max(120),
        category: z.enum(['before', 'during', 'after', 'faulty', 'replaced', 'document']),
        caption: z.string().max(250).optional(),
        base64Data: z.string().min(1),
      }).parse(req.body ?? {});

      const evidence = await addReportEvidence(prisma, {
        branchId,
        reportId,
        attachmentsDir,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        ...body,
      });
      res.status(201).json(serializeJson({ evidence }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/service-reports/:id/evidence/:evidenceId', authenticate, requireBranchAccess('tickets:read'), fieldReadAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const evidenceId = parseBigIntId(req.params.evidenceId, 'evidenceId');
      const actor = getActor(req);

      const { evidence, bytes } = await getReportEvidenceFile(prisma, {
        branchId,
        reportId,
        evidenceId,
        attachmentsDir,
        actorUserId: actor.userId,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
      });
      res.setHeader('Content-Type', evidence.mimeType);
      res.setHeader('Content-Disposition', `inline; filename="${evidence.originalName.replace(/"/g, '')}"`);
      res.send(bytes);
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/service-reports/:id/evidence/:evidenceId', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const evidenceId = parseBigIntId(req.params.evidenceId, 'evidenceId');
      const actor = getActor(req);

      const report = await prisma.serviceReport.findFirst({ where: { id: reportId, branchId, isDeleted: false } });
      if (!report) throw new NotFoundError('Service report not found');
      const perms = getAuthorizedBranch(req)?.permissions ?? [];
      if (!perms.includes('reports:read')) {
        await assertEngineerOrCoordinatorAccess(prisma, branchId, report.callId, actor.userId, perms, false);
      }
      if (!['Draft', 'Correction Requested'].includes(report.status)) throw new ForbiddenError('Report is locked.');

      await prisma.serviceReportEvidence.updateMany({
        where: { id: evidenceId, reportId, branchId },
        data: { isDeleted: true },
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── 7. Customer Digital Signature / Exception ──
  router.post('/api/service-reports/:id/acknowledgement', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);
      const body = z.object({
        outcome: z.enum(['signed', 'customer_unavailable', 'signature_refused']),
        repName: z.string().max(160).optional(),
        repDesignation: z.string().max(120).optional(),
        customerRemarks: z.string().max(1000).optional(),
        acknowledgementText: z.string().max(1000).optional(),
        acknowledgedCheckbox: z.boolean().optional(),
        signatureDataUrl: z.string().max(500_000).optional(),
        exceptionReason: z.string().max(1000).optional(),
      }).parse(req.body ?? {});

      const acknowledgement = await captureReportAcknowledgement(prisma, {
        branchId,
        reportId,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        ...body,
      });
      res.status(201).json(serializeJson({ acknowledgement }));
    } catch (err) {
      next(err);
    }
  });

  // ── 8. Engineer Submit & Coordinator Review ──
  router.post('/api/service-reports/:id/submit', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);
      const body = z.object({
        engineerAckName: z.string().max(160).optional(),
        engineerSigData: z.string().max(500_000).nullable().optional(),
      }).parse(req.body ?? {});

      const report = await submitServiceReport(prisma, {
        branchId,
        reportId,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        ...body,
      });
      res.json(serializeJson({ report }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/service-reports/:id/review', authenticate, requireBranchAccess('tickets:close'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);
      const body = z.object({
        decision: z.enum(['Under Review', 'Correction Requested', 'Approved']),
        reviewNotes: z.string().max(2000).optional(),
        correctionReason: z.string().max(2000).optional(),
      }).parse(req.body ?? {});

      const report = await reviewServiceReport(prisma, {
        branchId,
        reportId,
        actorUserId: actor.userId,
        actorRef: actor.actorRef,
        permissions: getAuthorizedBranch(req)?.permissions ?? [],
        ...body,
      });

      if (body.decision === 'Approved') {
        await generateAndStoreFsrPdf(prisma, { branchId, reportId, attachmentsDir });
      }

      res.json(serializeJson({ report }));
    } catch (err) {
      next(err);
    }
  });

  // ── 9. Backend PDF Generation & Download/Preview ──
  router.get('/api/service-reports/:id/pdf', authenticate, requireBranchAccess('tickets:read'), fieldReadAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const reportId = parseBigIntId(req.params.id, 'reportId');
      const actor = getActor(req);

      const report = await prisma.serviceReport.findFirst({ where: { id: reportId, branchId, isDeleted: false } });
      if (!report) throw new NotFoundError('Service report not found');
      const perms = getAuthorizedBranch(req)?.permissions ?? [];
      if (!perms.includes('reports:read')) {
        await assertEngineerOrCoordinatorAccess(prisma, branchId, report.callId, actor.userId, perms, false);
      }

      const { buffer, filename } = await generateAndStoreFsrPdf(prisma, { branchId, reportId, attachmentsDir });
      const disposition = req.query.download === '1' ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="${filename}"`);
      res.send(buffer);
    } catch (err) {
      next(err);
    }
  });

  // ── 10. Customer & Asset Chronological Service History ──
  router.get('/api/service-history/customer/:customerId', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const customerId = parseBigIntId(req.params.customerId, 'customerId');
      const items = await prisma.serviceReport.findMany({
        where: { branchId, customerId, isDeleted: false, ...await reportScope(req, branchId) },
        include: {
          parts: true,
          evidences: { where: { isDeleted: false }, select: { id: true, category: true, originalName: true, mimeType: true } },
          acknowledgements: { where: { isInvalidated: false }, select: { outcome: true, repName: true, capturedAt: true } },
        },
        orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
        take: 100,
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/service-history/asset/:assetId', authenticate, requireBranchAccess('tickets:read'), fieldAccess, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const assetId = parseBigIntId(req.params.assetId, 'assetId');
      const linkedTickets = await prisma.ticketAsset.findMany({
        where: { branchId, assetId },
        select: { ticketId: true },
      });
      const ticketIds = linkedTickets.map(t => t.ticketId);
      const items = ticketIds.length
        ? await prisma.serviceReport.findMany({
            where: { branchId, ticketId: { in: ticketIds }, isDeleted: false, ...await reportScope(req, branchId) },
            include: {
              parts: true,
              evidences: { where: { isDeleted: false }, select: { id: true, category: true, originalName: true, mimeType: true } },
              acknowledgements: { where: { isInvalidated: false }, select: { outcome: true, repName: true, capturedAt: true } },
            },
            orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
            take: 100,
          })
        : [];
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
