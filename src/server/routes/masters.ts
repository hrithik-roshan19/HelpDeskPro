import { reviewVisit, visitReview } from '../services/visitReview.ts';
import { queueLystlocSimulation } from '../workers/jobRunner.ts';
import {
  isLystlocLiveAuthorized,
  isLystlocLiveGpsEnabled,
  LiveLystlocHttpTransport,
  resolveLystlocCustomerApiKey,
  resolveLystlocLiveApiKey,
  SimulatedLystlocTransport,
} from '../integrations/lystlocClient.ts';
import { getLystlocRetentionDays, ingestLiveLystlocVisits, purgeExpiredLocations } from '../services/mapsTrackingService.ts';
import {
  bulkConfirmLystlocMappings,
  classifyLystlocStaff,
  createAndLinkEngineerFromLystloc,
  getAttendanceBoard,
  getLystlocCustomerContacts,
  getLystlocMappingHistory,
  getLystlocStaffDirectory,
  linkLystlocCustomerToSite,
  linkLystlocStaff,
  listLystlocCustomers,
  refreshLystlocAttendance,
  syncLystlocCustomers,
  syncLystlocLiveTracking,
} from '../services/lystlocFieldService.ts';
import { istDateString as simulationDay } from '../utils/calendar.ts';
import express, { type RequestHandler } from 'express';
import { isIP } from 'node:net';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { createErpNextClientFromEnv, ErpNextClient, isErpNextLiveAuthorized } from '../integrations/erpnextClient.ts';
import {
  activateAmcContract,
  assertLinkedAssetsStayCovered,
  assertNoOverlappingAmc,
  computeAmcStatus,
  linkMatchingAssetsToAmc,
  renewAmcContract,
} from '../services/amcLifecycleService.ts';
import { getRetryableSyncLog, getSyncLogSummary, listSyncLogs } from '../services/erpnextSyncLogService.ts';
import {
  normalizeIndianMobile,
  syncAllErpNextMasters,
  syncErpNextStream,
  testErpNextConnection,
  type ErpNextStreamName,
} from '../services/erpnextSyncService.ts';
import { istDateString } from '../utils/calendar.ts';
import { getActor, parseBigIntId, parsePagination, serializeJson } from '../utils/httpHelpers.ts';
import {
  GEOFENCE_RANGE,
  isValidIndiaCoordinates,
  isValidIndianPin,
  isValidMobile,
  normalizePhone,
  parseGpsCoordinates,
} from '../utils/phone.ts';
import { nextSequenceCode } from '../utils/sequences.ts';
import { createAuditFields, updateAuditFields } from '../utils/softDelete.ts';

function deriveWarrantyStatus(warrantyEnd: Date | null): string {
  if (!warrantyEnd) return 'No Warranty';
  const now = new Date();
  const diffDays = Math.ceil((warrantyEnd.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) return 'Expired';
  if (diffDays <= 30) return 'Expiring Soon';
  return 'In Warranty';
}

export function createMastersRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  erpnextClient?: ErpNextClient;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;
  const erpnextClient = deps.erpnextClient ?? createErpNextClientFromEnv();

  // ── Integration Status & ERPNext Sync ──
  router.get('/api/integrations/lystloc/visits', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      res.json(serializeJson(await visitReview(prisma, BigInt(getAuthorizedBranch(req)!.branchId))));
    } catch (err) { next(err); }
  });
  router.put('/api/integrations/lystloc/visits/:id', authenticate, requireBranchAccess('reports:read'), requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const { callId } = z.object({ callId: z.coerce.bigint().positive() }).parse(req.body);
      await reviewVisit(prisma, BigInt(getAuthorizedBranch(req)!.branchId), parseBigIntId(req.params.id, 'visitId'), callId, getActor(req).actorRef);
      res.json({ success: true });
    } catch (err) { next(err); }
  });

  router.post('/api/integrations/lystloc/action', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const liveAuth = isLystlocLiveAuthorized();
      if (!liveAuth && process.env.LYSTLOC_MODE !== 'simulated') {
        throw new ForbiddenError('Live contract unverified or disabled');
      }
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const { action, date } = z.object({
        action: z.enum(['test', 'sync', 'retry', 'purge']),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }).parse(req.body);
      const targetDay = date || simulationDay();

      if (liveAuth) {
        if (action === 'test') {
          const raw = await new LiveLystlocHttpTransport().dayRaw(targetDay);
          const checkinsTotal = raw.employees.reduce((s, e) => s + e.checkinCount, 0);
          res.json({
            ok: true,
            mode: 'live-readonly',
            message: `Live Lystloc API verified (${raw.employees.length} directory employees, ${checkinsTotal} site check-ins on ${targetDay}).`,
            employeeCount: raw.employees.length,
            checkinCount: checkinsTotal,
          });
          return;
        }
        if (action === 'purge') {
          const purged = await purgeExpiredLocations(prisma, branchId, undefined, new Date(), actor.actorRef);
          res.json({ ok: true, message: `Purged ${purged.deleted} location record(s) older than ${purged.retentionDays} days.` });
          return;
        }
        if (action === 'retry') {
          const failed = await prisma.backgroundJob.findFirst({ where: { branchId, kind: 'lystloc_sync', status: 'dead_letter' }, orderBy: { id: 'desc' } });
          if (!failed) throw new ConflictError('No failed Lystloc sync to retry');
          const result = await prisma.backgroundJob.updateMany({ where: { id: failed.id, branchId, status: 'dead_letter' },
            data: { status: 'pending', attempts: 0, finishedAtUtc: null, scheduledAtUtc: new Date() } });
          if (!result.count) throw new ConflictError('Retry already requested');
          res.json({ ok: true, message: 'Live Lystloc retry queued' });
          return;
        }
        const raw = await new LiveLystlocHttpTransport().dayRaw(targetDay);
        const ingested = await ingestLiveLystlocVisits(prisma, branchId, raw.points);
        await recordAuditEvent(prisma, {
          branchId,
          actorRef: actor.actorRef,
          action: 'lystloc.live.sync',
          subjectRef: `${targetDay}: saved=${ingested.saved}, unmatched=${ingested.unmatched}`,
          outcome: 'succeeded',
        });
        res.json({
          ok: true,
          mode: 'live-readonly',
          message: `Synced ${ingested.saved} site check-in point(s) for mapped engineers on ${targetDay} (${ingested.unmatched} unmatched, ${ingested.skippedOffHours} outside working hours).`,
          ...ingested,
        });
        return;
      }

      if (action === 'test') {
        await new SimulatedLystlocTransport().day(targetDay);
        res.json({ message: 'Simulation passed. No provider connection was made.' });
        return;
      }
      if (action === 'purge') {
        const purged = await purgeExpiredLocations(prisma, branchId, undefined, new Date(), actor.actorRef);
        res.json({ message: `Purged ${purged.deleted} simulated/historical location record(s) older than ${purged.retentionDays} days.` });
        return;
      }
      if (action === 'retry') {
        const failed = await prisma.backgroundJob.findFirst({ where: { branchId, kind: 'lystloc_sync', status: 'dead_letter' }, orderBy: { id: 'desc' } });
        if (!failed) throw new ConflictError('No failed simulation to retry');
        const result = await prisma.backgroundJob.updateMany({ where: { id: failed.id, branchId, status: 'dead_letter' },
          data: { status: 'pending', attempts: 0, finishedAtUtc: null, scheduledAtUtc: new Date() } });
        if (!result.count) throw new ConflictError('Retry already requested');
      } else {
        const job = await queueLystlocSimulation(prisma, branchId);
        res.json({ message: 'Simulation for this interval is ' + job.status });
        return;
      }
      res.json({ message: 'Simulation retry queued' });
    } catch (err) { next(err); }
  });

  router.get('/api/integrations/lystloc/employees', authenticate, requireBranchAccess('masters:write'), async (_req, res, next) => {
    try {
      if (!isLystlocLiveAuthorized()) {
        res.json({ liveAuthorized: false, employees: [] });
        return;
      }
      const raw = await new LiveLystlocHttpTransport().dayRaw(simulationDay());
      res.json({
        liveAuthorized: true,
        employees: raw.employees.map(e => ({ empId: e.empId, name: e.name })),
      });
    } catch (err) { next(err); }
  });

  router.put('/api/integrations/lystloc/mapping/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'engineerId');
      const { externalId, previous } = z.object({
        externalId: z.string().trim().min(1).max(191).nullable(),
        previous: z.string().nullable(),
      }).parse(req.body);
      const actor = getActor(req);
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "Branch" WHERE id = ${branchId} FOR UPDATE`;
        if (externalId && await tx.engineer.findFirst({ where: { branchId, isDeleted: false, lystlocId: externalId, id: { not: id } } }))
          throw new ConflictError('This account is already mapped in this branch');
        const changed = await tx.engineer.updateMany({
          where: { branchId, id, isDeleted: false, lystlocId: previous },
          data: { lystlocId: externalId, updatedBy: actor.userId },
        });
        if (!changed.count) throw new ConflictError('Mapping unavailable or changed. Refresh and retry.');
        if (externalId) {
          await tx.lystlocAttendance.updateMany({ where: { branchId, empId: externalId }, data: { engineerId: id } });
        } else if (previous) {
          await tx.lystlocAttendance.updateMany({ where: { branchId, empId: previous }, data: { engineerId: null } });
        }
        await recordAuditEvent(tx as unknown as PrismaClient, { branchId, actorRef: actor.actorRef,
          action: 'lystloc.mapping', subjectRef: 'engineer:' + id, outcome: 'succeeded',
          metadata: { before: previous, after: externalId } });
      });
      res.json({ success: true });
    } catch (err) { next(err); }
  });

  // ── Lystloc Field Attendance, Staff Links & Customers (4753d79..50d67d0) ──
  router.get('/api/lystloc/attendance', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      const branch = getAuthorizedBranch(req)!;
      const isAdmin = branch.permissions.includes('*') || branch.permissions.includes('admin:write');
      const day = typeof req.query.date === 'string' && req.query.date ? req.query.date : undefined;
      res.json(serializeJson({
        ...(await getAttendanceBoard(prisma, BigInt(branch.branchId), day, isAdmin)),
        configured: Boolean(process.env.LYSTLOC_API_KEY?.trim()),
        liveAuthorized: isLystlocLiveAuthorized(),
      }));
    } catch (err) { next(err); }
  });

  router.post('/api/lystloc/attendance/refresh', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const body = (req.body ?? {}) as { date?: unknown };
      const day = typeof body.date === 'string' ? body.date : undefined;
      const transport = isLystlocLiveAuthorized()
        ? new LiveLystlocHttpTransport()
        : new SimulatedLystlocTransport();
      const result = await refreshLystlocAttendance(prisma, branchId, transport, day);
      await recordAuditEvent(prisma, {
        branchId,
        actorRef: getActor(req).actorRef,
        action: 'lystloc.attendance.refresh',
        subjectRef: `${result.day}: employees=${result.employees}`,
        outcome: 'succeeded',
      });
      res.json(serializeJson(result));
    } catch (err) { next(err); }
  });

  router.post('/api/lystloc/live/refresh', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const transport = isLystlocLiveGpsEnabled()
        ? new LiveLystlocHttpTransport(globalThis.fetch, resolveLystlocLiveApiKey())
        : new SimulatedLystlocTransport();
      const result = await syncLystlocLiveTracking(prisma, branchId, transport);
      await recordAuditEvent(prisma, {
        branchId,
        actorRef: getActor(req).actorRef,
        action: 'lystloc.live.refresh',
        subjectRef: `moved=${result.moved}, ok=${result.ok}`,
        outcome: result.ok ? 'succeeded' : 'failed',
      });
      res.json(serializeJson(result));
    } catch (err) { next(err); }
  });

  router.get('/api/lystloc/staff', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      let liveEmps: Array<{ empId: string; name: string }> | undefined;
      if (req.query.refresh === '1' && isLystlocLiveAuthorized()) {
        try {
          const raw = await new LiveLystlocHttpTransport().dayRaw(simulationDay());
          liveEmps = raw.employees.map(e => ({ empId: e.empId, name: e.name }));
        } catch {
          // keep local staff directory usable if live lookup is temporarily unreachable
        }
      }
      res.json(serializeJson({
        ...(await getLystlocStaffDirectory(prisma, branchId, liveEmps)),
        liveAuthorized: isLystlocLiveAuthorized(),
        canWrite: branch.permissions.includes('*') || branch.permissions.includes('masters:write'),
      }));
    } catch (err) { next(err); }
  });

  router.put('/api/lystloc/staff/:empId', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const parsed = z.object({ engineerId: z.coerce.bigint().positive().nullable() }).parse(req.body ?? {});
      const out = await linkLystlocStaff(
        prisma,
        branchId,
        String(req.params.empId),
        parsed.engineerId,
        getActor(req).actorRef,
      );
      res.json(serializeJson(out));
    } catch (err) { next(err); }
  });

  router.post('/api/lystloc/staff/:empId/create-engineer', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const parsed = z.object({
        displayName: z.string().trim().min(1).max(160),
        erpnextEmployeeId: z.string().trim().max(191).nullable().optional(),
        email: z.string().trim().email().max(191).nullable().optional(),
        phone: z.string().trim().max(64).nullable().optional(),
        designation: z.string().trim().max(128).nullable().optional(),
        baseZone: z.string().trim().max(64).nullable().optional(),
        createInvite: z.boolean().optional(),
        loginEmail: z.string().trim().email().max(191).nullable().optional(),
      }).parse(req.body ?? {});
      const out = await createAndLinkEngineerFromLystloc(
        prisma,
        branchId,
        String(req.params.empId),
        parsed,
        actor.userId,
        actor.actorRef,
      );
      res.status(201).json(serializeJson(out));
    } catch (err) { next(err); }
  });

  router.put('/api/lystloc/staff/:empId/classify', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const parsed = z.object({
        classification: z.enum(['unclassified', 'field_engineer', 'not_field_engineer']),
      }).parse(req.body ?? {});
      const out = await classifyLystlocStaff(
        prisma,
        branchId,
        String(req.params.empId),
        parsed.classification,
        getActor(req).actorRef,
      );
      res.json(serializeJson(out));
    } catch (err) { next(err); }
  });

  router.post('/api/lystloc/staff/bulk-link', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const parsed = z.object({
        mappings: z.array(z.object({
          empId: z.string().trim().min(1).max(140),
          engineerId: z.coerce.bigint().positive(),
        })).min(1).max(50),
      }).parse(req.body ?? {});
      const out = await bulkConfirmLystlocMappings(
        prisma,
        branchId,
        parsed.mappings,
        getActor(req).actorRef,
      );
      res.json(serializeJson(out));
    } catch (err) { next(err); }
  });

  router.get('/api/lystloc/mapping-history', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      res.json(serializeJson({ items: await getLystlocMappingHistory(prisma, branchId) }));
    } catch (err) { next(err); }
  });

  router.get('/api/lystloc/customers', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branch = getAuthorizedBranch(req)!;
      res.json(serializeJson({
        ...(await listLystlocCustomers(prisma, BigInt(branch.branchId), {
          search: typeof req.query.search === 'string' ? req.query.search : '',
          linked: typeof req.query.linked === 'string' ? req.query.linked : '',
          page: Number(req.query.page) || 1,
        })),
        configured: Boolean(process.env.LYSTLOC_API_KEY?.trim()),
        liveAuthorized: isLystlocLiveAuthorized(),
        canSync: branch.permissions.includes('*') || branch.permissions.includes('integrations:sync'),
        canLink: branch.permissions.includes('*') || branch.permissions.includes('masters:write'),
      }));
    } catch (err) { next(err); }
  });

  router.post('/api/lystloc/customers/refresh', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const transport = isLystlocLiveAuthorized()
        ? new LiveLystlocHttpTransport(globalThis.fetch, resolveLystlocCustomerApiKey())
        : new SimulatedLystlocTransport();
      const result = await syncLystlocCustomers(prisma, branchId, transport);
      res.json(serializeJson(result));
    } catch (err) { next(err); }
  });

  router.get('/api/lystloc/customers/:id/contacts', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'customerId');
      const transport = isLystlocLiveAuthorized()
        ? new LiveLystlocHttpTransport(globalThis.fetch, resolveLystlocCustomerApiKey())
        : new SimulatedLystlocTransport();
      res.json(serializeJson(await getLystlocCustomerContacts(prisma, branchId, transport, id, req.query.refresh === '1')));
    } catch (err) { next(err); }
  });

  router.put('/api/lystloc/customers/:id/site', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'customerId');
      const parsed = z.object({
        siteId: z.coerce.bigint().positive().nullable(),
        usePin: z.boolean().optional().default(false),
      }).parse(req.body ?? {});
      res.json(serializeJson(await linkLystlocCustomerToSite(
        prisma,
        branchId,
        id,
        parsed.siteId,
        parsed.usePin,
        getActor(req).actorRef,
      )));
    } catch (err) { next(err); }
  });

  router.get('/api/integrations/status', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [syncStates, recentEvents, itemCount, syncSummary] = await Promise.all([
        prisma.syncState.findMany({ where: { branchId }, orderBy: { stream: 'asc' } }),
        prisma.integrationEvent.findMany({
          where: { branchId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.erpnextItem.count({ where: { branchId, isDeleted: false } }),
        getSyncLogSummary(prisma, branchId),
      ]);
      const people = await prisma.engineer.findMany({
        where: { branchId, isDeleted: false }, orderBy: { displayName: 'asc' },
        select: { id: true, displayName: true, lystlocId: true, lastSeenAt: true, lastSource: true },
      });
      const fixes = people.filter(e => e.lystlocId && e.lastSource === 'Lystloc' && e.lastSeenAt);
      const erpnextUrlRaw = (process.env.ERPNEXT_URL ?? process.env.ERPNEXT_BASE_URL ?? '').trim();
      let urlHost: string | null = null;
      if (erpnextUrlRaw) {
        try { urlHost = new URL(erpnextUrlRaw).host; } catch { urlHost = null; }
      }
      const liveAuthorized = isErpNextLiveAuthorized();
      const modeName = liveAuthorized ? 'live-readonly' : (process.env.ERPNEXT_MODE === 'disabled' ? 'disabled' : 'simulated');
      res.json(serializeJson({
        mode: {
          nativeFsm: true,
          erpnext: modeName,
          lystloc: isLystlocLiveAuthorized()
            ? 'live-readonly'
            : process.env.LYSTLOC_MODE === 'live-readonly'
              ? 'blocked'
              : process.env.LYSTLOC_MODE ?? 'simulated',
          telegram: process.env.TELEGRAM_MODE ?? 'simulated',
          whatsapp: process.env.WHATSAPP_MODE ?? 'simulated',
          email: process.env.EMAIL_MODE ?? 'simulated',
          sms: process.env.SMS_MODE ?? 'simulated',
        },
        lystlocStatus: {
          scheduled: isLystlocLiveAuthorized() || (process.env.LYSTLOC_MODE === 'simulated' && process.env.LYSTLOC_SIMULATED_SCHEDULE === 'true'),
          intervalMinutes: Math.max(5, Math.min(1440, Number(process.env.LYSTLOC_SYNC_INTERVAL_MINUTES) || 5)),
          retentionDays: getLystlocRetentionDays(),
          workingHoursOnly: process.env.LYSTLOC_WORKING_HOURS_ONLY !== 'false',
          history: await prisma.backgroundJob.findMany({ where: { branchId, kind: 'lystloc_sync' },
            orderBy: { id: 'desc' }, take: 20, select: { id: true, status: true, scheduledAtUtc: true, finishedAtUtc: true, lastFailureCode: true } }),
          configured: Boolean(process.env.LYSTLOC_API_KEY?.trim()),
          liveAuthorized: isLystlocLiveAuthorized(),
          liveGpsEnabled: isLystlocLiveGpsEnabled(),
          liveGpsStatus: isLystlocLiveGpsEnabled()
            ? 'Live GPS Enabled'
            : 'Live GPS API access pending from Lystloc.',
          mapped: people.filter(e => e.lystlocId).length,
          unmapped: people.filter(e => !e.lystlocId).length,
          locations: fixes.length,
          stale: fixes.filter(e => Date.now() - e.lastSeenAt!.getTime() > 300000).length,
          engineers: getAuthorizedBranch(req)!.permissions.some(p => p === '*' || p === 'masters:write')
            ? people.map(({ id, displayName, lystlocId }) => ({ id, displayName, lystlocId })) : [],
        },
        erpnextConfig: {
          urlConfigured: Boolean(erpnextUrlRaw),
          urlHost,
          credentialsConfigured: Boolean(process.env.ERPNEXT_API_KEY?.trim() && process.env.ERPNEXT_API_SECRET?.trim()),
          overlapMinutes: Number(process.env.ERPNEXT_SYNC_OVERLAP_MINUTES ?? 5),
          pageSize: Number(process.env.ERPNEXT_PAGE_SIZE ?? 200),
          syncIntervalMinutes: Math.max(5, Number(process.env.ERPNEXT_SYNC_INTERVAL_MINUTES ?? 60)),
          liveAuthorized,
        },
        simulatedLabel:
          liveAuthorized
            ? 'Live Read-Only ERPNext Adapter (GET Only)'
            : 'Simulated Prototype Adapter - Zero Live External API Calls',
        localPricing: {
          enabled: true,
          mode: 'local-rate-card',
          erpnextPricingSync: false,
          note: 'Local Rate Card & Price Book manage service, visiting, and spare part pricing independently; ERPNext sync never overwrites local prices.',
        },
        cachedItemCount: itemCount,
        syncStates,
        syncSummary,
        recentEvents,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/integrations/erpnext/test', authenticate, requireBranchAccess('integrations:sync'), async (_req, res, next) => {
    try {
      const result = await testErpNextConnection(erpnextClient);
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/integrations/erpnext/sync-logs', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = z.object({
        entity: z.string().optional(),
        status: z.string().optional(),
        page: z.coerce.number().int().min(1).default(1),
        pageSize: z.coerce.number().int().min(1).max(100).default(25),
      }).parse(req.query);
      const result = await listSyncLogs(prisma, branchId, q);
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/integrations/erpnext/sync-logs/:id/retry', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const logId = parseBigIntId(req.params.id, 'syncLogId');
      const log = await getRetryableSyncLog(prisma, branchId, logId);
      const result = await syncErpNextStream(prisma, {
        branchId,
        stream: log.entity as ErpNextStreamName,
        client: erpnextClient,
        actorRef: actor.actorRef,
        actorId: actor.userId,
        incremental: log.mode === 'incremental',
        trigger: 'retry',
        retryOfId: log.id,
      });
      res.json(serializeJson({
        simulated: erpnextClient.transport.mode !== 'live-readonly',
        mode: erpnextClient.transport.mode,
        result,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/integrations/erpnext/sync', authenticate, requireBranchAccess('integrations:sync'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const bodySchema = z.object({
        stream: z.enum(['all', 'erpnext_customers', 'erpnext_addresses', 'erpnext_contacts', 'erpnext_items', 'erpnext_employees', 'erpnext_holidays']).default('all'),
        incremental: z.boolean().default(false),
      });
      const parsed = bodySchema.parse(req.body ?? {});
      const results = parsed.stream === 'all'
        ? await syncAllErpNextMasters(prisma, {
            branchId,
            client: erpnextClient,
            actorRef: actor.actorRef,
            actorId: actor.userId,
            incremental: parsed.incremental,
            trigger: 'manual',
          })
        : [
            await syncErpNextStream(prisma, {
              branchId,
              stream: parsed.stream as ErpNextStreamName,
              client: erpnextClient,
              actorRef: actor.actorRef,
              actorId: actor.userId,
              incremental: parsed.incremental,
              trigger: 'manual',
            }),
          ];
      res.json(serializeJson({
        simulated: erpnextClient.transport.mode !== 'live-readonly',
        mode: erpnextClient.transport.mode,
        results,
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── Customers (ERPNext-Owned, Read-Only in HelpDesk Pro) ──
  router.get('/api/customers', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const { page, pageSize, skip, search, sortDir } = parsePagination(req);
      const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
      const customerGroup = typeof req.query.customerGroup === 'string' && req.query.customerGroup.trim() ? req.query.customerGroup.trim() : undefined;

      const where = {
        branchId,
        isDeleted: false,
        ...(status ? { status } : {}),
        ...(customerGroup ? { customerGroup } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' as const } },
                { erpnextId: { contains: search, mode: 'insensitive' as const } },
                { gstin: { contains: search, mode: 'insensitive' as const } },
                { contacts: { some: { isDeleted: false, phone: { contains: normalizePhone(search) || search } } } },
              ],
            }
          : {}),
      };

      const [items, total] = await Promise.all([
        prisma.customer.findMany({
          where,
          orderBy: { name: sortDir === 'asc' ? 'asc' : 'desc' },
          skip,
          take: pageSize,
          include: {
            _count: { select: { contacts: true, sites: true, assets: true, contracts: true, tickets: true } },
          },
        }),
        prisma.customer.count({ where }),
      ]);

      res.json(serializeJson({ items, total, page, pageSize, erpnextOwned: true }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/customers/:id', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'customerId');
      const customer = await prisma.customer.findFirst({
        where: { id, branchId, isDeleted: false },
        include: {
          contacts: { where: { isDeleted: false }, orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }] },
          addresses: { where: { disabled: false }, orderBy: [{ isPrimary: 'desc' }, { isShipping: 'desc' }, { id: 'asc' }] },
          sites: { where: { isDeleted: false }, orderBy: { id: 'asc' } },
          assets: { where: { isDeleted: false }, orderBy: { id: 'asc' } },
          contracts: { where: { isDeleted: false }, orderBy: { endDate: 'desc' } },
          tickets: {
            where: { isDeleted: false },
            orderBy: { createdAt: 'desc' },
            take: 25,
            select: {
              id: true,
              localId: true,
              ticketNumber: true,
              summary: true,
              localStatus: true,
              priority: true,
              createdAtUtc: true,
            },
          },
        },
      });
      if (!customer) throw new NotFoundError('Customer not found');
      res.json(serializeJson({ customer, erpnextOwned: true }));
    } catch (err) {
      next(err);
    }
  });

  const blockErpNextCustomerMutation: RequestHandler = (_req, _res, next) => {
    next(new ForbiddenError('Customers are ERPNext-owned master records and cannot be created, edited, or deleted locally'));
  };
  router.post('/api/customers', authenticate, requireBranchAccess('masters:read'), blockErpNextCustomerMutation);
  router.put('/api/customers/:id', authenticate, requireBranchAccess('masters:read'), blockErpNextCustomerMutation);
  router.delete('/api/customers/:id', authenticate, requireBranchAccess('masters:read'), blockErpNextCustomerMutation);

  router.get('/api/erpnext-items', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.erpnextItem.findMany({
        where: { branchId, isDeleted: false, disabled: false },
        orderBy: { itemCode: 'asc' },
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  // ── Contacts ──
  router.get('/api/contacts', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const { page, pageSize, skip, search } = parsePagination(req);
      const customerId = typeof req.query.customerId === 'string' && req.query.customerId ? parseBigIntId(req.query.customerId, 'customerId') : undefined;
      const where = {
        branchId,
        isDeleted: false,
        ...(customerId ? { customerId } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' as const } },
                { phone: { contains: search, mode: 'insensitive' as const } },
                { email: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        prisma.contact.findMany({
          where,
          include: {
            customer: { select: { id: true, name: true, erpnextId: true } },
            site: { select: { id: true, siteCode: true, siteName: true } },
          },
          orderBy: [{ isPrimary: 'desc' }, { id: 'desc' }],
          skip,
          take: pageSize,
        }),
        prisma.contact.count({ where }),
      ]);
      res.json(serializeJson({ items, total, page, pageSize }));
    } catch (err) {
      next(err);
    }
  });

  const contactSchema = z.object({
    customerId: z.coerce.bigint(),
    siteId: z.coerce.bigint().nullable().optional(),
    name: z.string().trim().min(1).max(191),
    designation: z.string().trim().max(128).nullable().optional(),
    phone: z.string().trim().min(10).max(20),
    whatsapp: z.string().trim().max(20).nullable().optional(),
    email: z.string().trim().email().nullable().optional().or(z.literal('')),
    isPrimary: z.boolean().default(false),
  });

  router.post('/api/contacts', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = contactSchema.parse(req.body);
      const mobile = normalizePhone(body.phone);
      if (!isValidMobile(mobile)) {
        throw new BadRequestError('Enter a valid 10-digit Indian mobile number');
      }
      const whatsapp = body.whatsapp?.trim() ? normalizePhone(body.whatsapp) : mobile;
      if (whatsapp && !isValidMobile(whatsapp)) {
        throw new BadRequestError('Enter a valid 10-digit Indian WhatsApp number');
      }

      const created = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
        const dupMobile = await tx.contact.findFirst({
          where: { branchId, customerId: body.customerId, phone: mobile, isDeleted: false },
          select: { id: true },
        });
        if (dupMobile) throw new ConflictError('This customer already has a contact with this mobile number');
        if (body.siteId) {
          const site = await tx.site.findFirst({ where: { id: body.siteId, branchId, customerId: body.customerId, isDeleted: false, status: 'Active' } });
          if (!site) throw new BadRequestError('Site must be an Active site belonging to this customer');
        }
        if (body.isPrimary) {
          await tx.contact.updateMany({
            where: { branchId, customerId: body.customerId, isPrimary: true, isDeleted: false },
            data: { isPrimary: false, ...updateAuditFields(actor.userId) },
          });
        }
        const contact = await tx.contact.create({
          data: {
            branchId,
            customerId: body.customerId,
            siteId: body.siteId ?? null,
            name: body.name,
            designation: body.designation ?? null,
            phone: mobile,
            whatsapp,
            email: body.email || null,
            isPrimary: body.isPrimary,
            isErpnextSynced: false,
            ...createAuditFields(actor.userId),
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'contact.create',
          actorRef: actor.actorRef,
          subjectRef: `contact:${contact.id.toString()}`,
          outcome: 'succeeded',
        });
        return contact;
      });
      res.status(201).json(serializeJson({ contact: created }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/contacts/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contactId');
      const actor = getActor(req);
      const patch = contactSchema.partial().omit({ customerId: true }).parse(req.body);

      const updated = await prisma.$transaction(async tx => {
        const existing = await tx.contact.findFirst({ where: { id, branchId, isDeleted: false } });
        if (!existing) throw new NotFoundError('Contact not found');
        if (existing.isErpnextSynced && (patch.name !== undefined || patch.phone !== undefined || patch.email !== undefined)) {
          throw new ForbiddenError('ERPNext-synced contact identity fields are read-only locally');
        }
        if (patch.siteId) {
          const site = await tx.site.findFirst({ where: { id: patch.siteId, branchId, customerId: existing.customerId, isDeleted: false, status: 'Active' } });
          if (!site) throw new BadRequestError('Site must be an Active site belonging to contact customer');
        }
        if (patch.isPrimary) {
          await tx.contact.updateMany({
            where: { branchId, customerId: existing.customerId, isPrimary: true, isDeleted: false, id: { not: id } },
            data: { isPrimary: false, ...updateAuditFields(actor.userId) },
          });
        }
        const mobile = patch.phone ? normalizePhone(patch.phone) : undefined;
        if (mobile !== undefined) {
          if (!isValidMobile(mobile)) throw new BadRequestError('Enter a valid 10-digit Indian mobile number');
          const dupMobile = await tx.contact.findFirst({
            where: { branchId, customerId: existing.customerId, phone: mobile, isDeleted: false, id: { not: id } },
            select: { id: true },
          });
          if (dupMobile) throw new ConflictError('This customer already has a contact with this mobile number');
        }
        const whatsapp = patch.whatsapp !== undefined
          ? (patch.whatsapp ? normalizePhone(patch.whatsapp) : mobile ?? existing.phone)
          : undefined;
        if (whatsapp !== undefined && whatsapp && !isValidMobile(whatsapp)) {
          throw new BadRequestError('Enter a valid 10-digit Indian WhatsApp number');
        }
        return tx.contact.update({
          where: { id },
          data: {
            ...(patch.siteId !== undefined ? { siteId: patch.siteId } : {}),
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.designation !== undefined ? { designation: patch.designation } : {}),
            ...(mobile !== undefined ? { phone: mobile } : {}),
            ...(whatsapp !== undefined ? { whatsapp } : {}),
            ...(patch.email !== undefined ? { email: patch.email || null } : {}),
            ...(patch.isPrimary !== undefined ? { isPrimary: patch.isPrimary } : {}),
            ...updateAuditFields(actor.userId),
          },
        });
      });
      res.json(serializeJson({ contact: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/contacts/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contactId');
      const actor = getActor(req);
      const existing = await prisma.contact.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Contact not found');
      if (existing.isErpnextSynced) {
        throw new ForbiddenError('ERPNext-synced contacts cannot be deleted locally');
      }
      if (existing.isPrimary) {
        const otherCount = await prisma.contact.count({
          where: { branchId, customerId: existing.customerId, isDeleted: false, id: { not: id } },
        });
        if (otherCount > 0) {
          throw new ConflictError('Cannot remove the primary contact while other contacts exist; assign another primary contact first');
        }
      }
      await prisma.contact.update({
        where: { id },
        data: { isDeleted: true, isPrimary: false, ...updateAuditFields(actor.userId) },
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'contact.soft_delete',
        actorRef: actor.actorRef,
        subjectRef: `contact:${id.toString()}`,
        outcome: 'succeeded',
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Sites ──
  const siteSchema = z.object({
    customerId: z.coerce.bigint(),
    siteName: z.string().trim().min(1).max(191),
    address: z.string().trim().min(1).max(1000),
    city: z.string().trim().min(1).max(191),
    state: z.string().trim().min(1).max(191),
    zipCode: z.string().trim().refine(v => isValidIndianPin(v), 'Enter a valid 6-digit Indian PIN code (not starting with 0)'),
    zone: z.string().trim().min(1).max(64),
    gpsPaste: z.string().trim().optional(),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    geofenceM: z.coerce.number().int().min(GEOFENCE_RANGE[0]).max(GEOFENCE_RANGE[1]).default(200),
    siteContact: z.string().trim().max(191).nullable().optional(),
    accessInstructions: z.string().trim().max(1000).nullable().optional(),
    status: z.enum(['Active', 'Inactive']).default('Active'),
  });

  router.get('/api/sites', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const { page, pageSize, skip, search } = parsePagination(req);
      const customerId = typeof req.query.customerId === 'string' && req.query.customerId ? parseBigIntId(req.query.customerId, 'customerId') : undefined;
      const where = {
        branchId,
        isDeleted: false,
        ...(customerId ? { customerId } : {}),
        ...(search
          ? {
              OR: [
                { siteCode: { contains: search, mode: 'insensitive' as const } },
                { siteName: { contains: search, mode: 'insensitive' as const } },
                { city: { contains: search, mode: 'insensitive' as const } },
                { zone: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        prisma.site.findMany({
          where,
          include: { customer: { select: { id: true, name: true } }, _count: { select: { assets: true } } },
          orderBy: { id: 'desc' },
          skip,
          take: pageSize,
        }),
        prisma.site.count({ where }),
      ]);
      res.json(serializeJson({ items, total, page, pageSize }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/sites', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = siteSchema.parse(req.body);
      const parsedGps = body.gpsPaste ? parseGpsCoordinates(body.gpsPaste) : null;
      const lat = parsedGps?.lat ?? body.latitude ?? null;
      const lng = parsedGps?.lng ?? body.longitude ?? null;
      if ((lat !== null || lng !== null) && (lat === null || lng === null || !isValidIndiaCoordinates(lat, lng))) {
        throw new BadRequestError('Coordinates must be valid GPS points inside India (lat 6..38, lng 68..98)');
      }

      const site = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
        const dupSite = await tx.site.findFirst({
          where: { branchId, customerId: body.customerId, siteName: { equals: body.siteName, mode: 'insensitive' }, isDeleted: false },
          select: { id: true },
        });
        if (dupSite) throw new ConflictError(`Customer already has a site named '${body.siteName}'`);
        const zoneRow = await tx.serviceZone.findFirst({ where: { branchId, zoneName: body.zone, isDeleted: false, isActive: true } });
        if (!zoneRow) throw new BadRequestError(`Invalid or inactive service zone '${body.zone}'`);
        const seq = await nextSequenceCode(tx, branchId, 'site');
        const created = await tx.site.create({
          data: {
            branchId,
            customerId: body.customerId,
            siteCode: seq.code,
            siteName: body.siteName,
            address: body.address,
            city: body.city,
            state: body.state,
            zipCode: body.zipCode.replace(/\s+/g, ''),
            zone: body.zone,
            latitude: lat !== null ? String(lat) : null,
            longitude: lng !== null ? String(lng) : null,
            geofenceM: body.geofenceM,
            siteContact: body.siteContact ?? null,
            accessInstructions: body.accessInstructions ?? null,
            status: body.status,
            ...createAuditFields(actor.userId),
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'site.create',
          actorRef: actor.actorRef,
          subjectRef: seq.code,
          outcome: 'succeeded',
        });
        return created;
      });
      res.status(201).json(serializeJson({ site }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/sites/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'siteId');
      const actor = getActor(req);
      const patch = siteSchema.partial().omit({ customerId: true }).parse(req.body);
      const existing = await prisma.site.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Site not found');
      if (patch.siteName) {
        const dupSite = await prisma.site.findFirst({
          where: { branchId, customerId: existing.customerId, siteName: { equals: patch.siteName, mode: 'insensitive' }, isDeleted: false, id: { not: id } },
          select: { id: true },
        });
        if (dupSite) throw new ConflictError(`Customer already has a site named '${patch.siteName}'`);
      }
      if (patch.zone) {
        const zoneRow = await prisma.serviceZone.findFirst({ where: { branchId, zoneName: patch.zone, isDeleted: false, isActive: true } });
        if (!zoneRow) throw new BadRequestError(`Invalid or inactive service zone '${patch.zone}'`);
      }
      const updated = await prisma.site.update({
        where: { id },
        data: {
          ...(patch.siteName !== undefined ? { siteName: patch.siteName } : {}),
          ...(patch.address !== undefined ? { address: patch.address } : {}),
          ...(patch.city !== undefined ? { city: patch.city } : {}),
          ...(patch.state !== undefined ? { state: patch.state } : {}),
          ...(patch.zipCode !== undefined ? { zipCode: patch.zipCode } : {}),
          ...(patch.zone !== undefined ? { zone: patch.zone } : {}),
          ...(patch.latitude !== undefined ? { latitude: patch.latitude !== null ? String(patch.latitude) : null } : {}),
          ...(patch.longitude !== undefined ? { longitude: patch.longitude !== null ? String(patch.longitude) : null } : {}),
          ...(patch.geofenceM !== undefined ? { geofenceM: patch.geofenceM } : {}),
          ...(patch.siteContact !== undefined ? { siteContact: patch.siteContact } : {}),
          ...(patch.accessInstructions !== undefined ? { accessInstructions: patch.accessInstructions } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...updateAuditFields(actor.userId),
        },
      });
      res.json(serializeJson({ site: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/sites/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'siteId');
      const actor = getActor(req);
      const existing = await prisma.site.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Site not found');
      const [depContacts, depAssets] = await Promise.all([
        prisma.contact.count({ where: { branchId, siteId: id, isDeleted: false } }),
        prisma.asset.count({ where: { branchId, siteId: id, isDeleted: false } }),
      ]);
      if (depContacts > 0 || depAssets > 0) {
        throw new ConflictError(`Cannot remove site while ${depContacts} contact(s) and ${depAssets} asset(s) are linked; mark it Inactive instead`);
      }
      await prisma.site.update({ where: { id }, data: { isDeleted: true, status: 'Inactive', ...updateAuditFields(actor.userId) } });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'site.soft_delete',
        actorRef: actor.actorRef,
        subjectRef: existing.siteCode ?? `site:${id.toString()}`,
        outcome: 'succeeded',
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Assets ──
  const assetSchema = z.object({
    customerId: z.coerce.bigint(),
    siteId: z.coerce.bigint(),
    label: z.string().trim().min(1).max(255),
    category: z.string().trim().min(1).max(64),
    erpnextItemCode: z.string().trim().max(191).nullable().optional(),
    brand: z.string().trim().max(128).nullable().optional(),
    modelName: z.string().trim().max(191).nullable().optional(),
    serialNumber: z.string().trim().max(191).nullable().optional(),
    installLocation: z.string().trim().max(191).nullable().optional(),
    parentAssetId: z.coerce.bigint().nullable().optional(),
    ipAddress: z.string().trim().max(64).nullable().optional(),
    installationDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    erpnextSalesOrder: z.string().trim().max(191).nullable().optional(),
    warrantyExpiry: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    contractId: z.coerce.bigint().nullable().optional(),
    status: z.enum(['Active', 'Inactive', 'Decommissioned']).default('Active'),
  });

  async function assertNoCircularAssetParent(branchId: bigint, assetId: bigint, parentId: bigint) {
    if (assetId === parentId) {
      throw new BadRequestError('Asset cannot be its own parent');
    }
    let current: bigint | null = parentId;
    const visited = new Set<string>([assetId.toString()]);
    while (current !== null) {
      if (visited.has(current.toString())) {
        throw new BadRequestError('Circular asset hierarchy detected');
      }
      visited.add(current.toString());
      const row: { parentAssetId: bigint | null } | null = await prisma.asset.findFirst({
        where: { id: current, branchId, isDeleted: false },
        select: { parentAssetId: true },
      });
      current = row?.parentAssetId ?? null;
    }
  }

  router.get('/api/assets', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const { page, pageSize, skip, search } = parsePagination(req);
      const siteId = typeof req.query.siteId === 'string' && req.query.siteId ? parseBigIntId(req.query.siteId, 'siteId') : undefined;
      const where = {
        branchId,
        isDeleted: false,
        ...(siteId ? { siteId } : {}),
        ...(search
          ? {
              OR: [
                { assetCode: { contains: search, mode: 'insensitive' as const } },
                { qrCode: { contains: search, mode: 'insensitive' as const } },
                { label: { contains: search, mode: 'insensitive' as const } },
                { serialNumber: { contains: search, mode: 'insensitive' as const } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        prisma.asset.findMany({
          where,
          include: {
            customer: { select: { id: true, name: true } },
            site: { select: { id: true, siteCode: true, siteName: true } },
            parentAsset: { select: { id: true, assetCode: true, label: true } },
            contract: { select: { id: true, contractCode: true, status: true } },
          },
          orderBy: { id: 'desc' },
          skip,
          take: pageSize,
        }),
        prisma.asset.count({ where }),
      ]);
      res.json(serializeJson({ items, total, page, pageSize }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/assets/:id/qr', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'assetId');
      const asset = await prisma.asset.findFirst({
        where: { id, branchId, isDeleted: false },
        include: { site: { select: { siteCode: true, siteName: true } }, customer: { select: { name: true } } },
      });
      if (!asset) throw new NotFoundError('Asset not found');
      const qrPayload = asset.qrCode ?? asset.assetCode ?? `AST-${asset.id.toString()}`;
      const svg = await QRCode.toString(qrPayload, { type: 'svg', margin: 1, width: 180 });
      res.json(serializeJson({
        id: asset.id,
        assetCode: asset.assetCode,
        qrCode: qrPayload,
        label: asset.label,
        serialNumber: asset.serialNumber,
        siteName: asset.site?.siteName ?? asset.site?.siteCode,
        customerName: asset.customer?.name,
        svg,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/assets', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = assetSchema.parse(req.body);
      if (body.ipAddress && isIP(body.ipAddress) === 0) {
        throw new BadRequestError('Enter a valid IPv4 or IPv6 address');
      }
      const todayIso = istDateString();
      if (body.installationDate && body.installationDate > todayIso) {
        throw new BadRequestError('Installation date cannot be in the future');
      }
      if (body.installationDate && body.warrantyExpiry && body.warrantyExpiry < body.installationDate) {
        throw new BadRequestError('Warranty expiry cannot be before installation date');
      }

      const asset = await prisma.$transaction(async tx => {
        const site = await tx.site.findFirst({
          where: { id: body.siteId, branchId, customerId: body.customerId, isDeleted: false, status: 'Active' },
        });
        if (!site) throw new BadRequestError('Site must be an Active site belonging to this customer');
        if (body.parentAssetId) {
          const parent = await tx.asset.findFirst({
            where: { id: body.parentAssetId, branchId, siteId: body.siteId, isDeleted: false },
          });
          if (!parent) throw new BadRequestError('Parent asset must belong to the same site and branch');
        }
        if (body.brand && body.serialNumber) {
          const dup = await tx.asset.findFirst({
            where: {
              branchId,
              brand: { equals: body.brand, mode: 'insensitive' },
              serialNumber: { equals: body.serialNumber, mode: 'insensitive' },
              isDeleted: false,
            },
            include: { customer: { select: { name: true } } },
          });
          if (dup) {
            throw new ConflictError(
              `Duplicate serial number '${body.serialNumber}' for brand '${body.brand}' (already registered on ${dup.assetCode ?? dup.id.toString()} for ${dup.customer?.name ?? 'another customer'})`,
            );
          }
        }
        const seq = await nextSequenceCode(tx, branchId, 'asset');
        const warrantyEnd = body.warrantyExpiry ? new Date(`${body.warrantyExpiry}T00:00:00.000Z`) : null;
        const created = await tx.asset.create({
          data: {
            branchId,
            customerId: body.customerId,
            siteId: body.siteId,
            assetCode: seq.code,
            qrCode: `QR-${seq.code}`,
            label: body.label,
            category: body.category,
            erpnextItemCode: body.erpnextItemCode ?? null,
            brand: body.brand ?? null,
            modelName: body.modelName ?? null,
            serialNumber: body.serialNumber ?? null,
            installLocation: body.installLocation ?? null,
            parentAssetId: body.parentAssetId ?? null,
            ipAddress: body.ipAddress ?? null,
            installationDate: body.installationDate ? new Date(`${body.installationDate}T00:00:00.000Z`) : null,
            erpnextSalesOrder: body.erpnextSalesOrder ?? null,
            warrantyEnd,
            warrantyExpiry: body.warrantyExpiry ?? null,
            warrantyStatus: deriveWarrantyStatus(warrantyEnd),
            contractId: body.contractId ?? null,
            status: body.status,
            ...createAuditFields(actor.userId),
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'asset.create',
          actorRef: actor.actorRef,
          subjectRef: seq.code,
          outcome: 'succeeded',
        });
        return created;
      });
      res.status(201).json(serializeJson({ asset }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/assets/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'assetId');
      const actor = getActor(req);
      const patch = assetSchema.partial().omit({ customerId: true }).parse(req.body);
      const existing = await prisma.asset.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Asset not found');

      if (patch.parentAssetId) {
        await assertNoCircularAssetParent(branchId, id, patch.parentAssetId);
      }

      const warrantyEnd = patch.warrantyExpiry !== undefined
        ? (patch.warrantyExpiry ? new Date(`${patch.warrantyExpiry}T00:00:00.000Z`) : null)
        : existing.warrantyEnd;

      const updated = await prisma.asset.update({
        where: { id },
        data: {
          ...(patch.label !== undefined ? { label: patch.label } : {}),
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.brand !== undefined ? { brand: patch.brand } : {}),
          ...(patch.modelName !== undefined ? { modelName: patch.modelName } : {}),
          ...(patch.serialNumber !== undefined ? { serialNumber: patch.serialNumber } : {}),
          ...(patch.installLocation !== undefined ? { installLocation: patch.installLocation } : {}),
          ...(patch.parentAssetId !== undefined ? { parentAssetId: patch.parentAssetId } : {}),
          ...(patch.ipAddress !== undefined ? { ipAddress: patch.ipAddress } : {}),
          ...(patch.warrantyExpiry !== undefined ? { warrantyExpiry: patch.warrantyExpiry, warrantyEnd, warrantyStatus: deriveWarrantyStatus(warrantyEnd) } : {}),
          ...(patch.status !== undefined ? { status: patch.status } : {}),
          ...updateAuditFields(actor.userId),
        },
      });
      res.json(serializeJson({ asset: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/assets/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'assetId');
      const actor = getActor(req);
      const existing = await prisma.asset.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Asset not found');
      const childCount = await prisma.asset.count({ where: { branchId, parentAssetId: id, isDeleted: false } });
      if (childCount > 0) {
        throw new ConflictError(`Cannot remove asset while ${childCount} child asset(s) reference it`);
      }
      await prisma.asset.update({ where: { id }, data: { isDeleted: true, status: 'Inactive', ...updateAuditFields(actor.userId) } });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── AMC Contracts ──
  const amcSchema = z.object({
    customerId: z.coerce.bigint(),
    title: z.string().trim().min(1).max(255),
    kind: z.enum(['Comprehensive', 'Non-Comprehensive', 'Labour Only']),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    value: z.coerce.number().min(0),
    siteIds: z.array(z.coerce.bigint()).min(1),
    categories: z.array(z.string().trim().min(1)).min(1),
    pmVisitsPerYear: z.coerce.number().int().min(0).max(52).default(4),
    partsCovered: z.boolean().default(false),
    slaPolicyId: z.coerce.bigint().nullable().optional(),
    erpnextSalesOrder: z.string().trim().max(191).nullable().optional(),
    renewalAlertDays: z.coerce.number().int().min(0).max(365).default(30),
    isDraft: z.boolean().default(false),
    notes: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(['Draft', 'Upcoming', 'Active', 'Expiring', 'Expired', 'Renewed', 'Cancelled']).default('Active'),
  });

  router.get('/api/amc-contracts', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const customerIdFilter = typeof req.query.customerId === 'string' && req.query.customerId.trim() ? BigInt(req.query.customerId) : undefined;
      const items = await prisma.contract.findMany({
        where: { branchId, isDeleted: false, ...(customerIdFilter ? { customerId: customerIdFilter } : {}) },
        include: {
          customer: { select: { id: true, name: true } },
          slaPolicy: { select: { id: true, policyName: true, priority: true } },
          amcContractSites: { include: { site: { select: { id: true, siteCode: true, siteName: true } } } },
          amcContractCategories: true,
          _count: { select: { assets: true } },
        },
        orderBy: { id: 'desc' },
      });
      const todayIso = istDateString();
      const enriched = items.map(c => {
        const derived = computeAmcStatus(c, todayIso);
        return {
          ...c,
          status: derived.status,
          daysLeft: derived.daysLeft,
        };
      });
      res.json(serializeJson({ items: enriched }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/amc-contracts', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = amcSchema.parse(req.body);
      if (body.endDate < body.startDate) {
        throw new BadRequestError('endDate must be on or after startDate');
      }
      if (body.kind === 'Labour Only' && body.partsCovered) {
        throw new BadRequestError('A Labour Only contract cannot cover parts');
      }

      const startDateObj = new Date(`${body.startDate}T00:00:00.000Z`);
      const endDateObj = new Date(`${body.endDate}T00:00:00.000Z`);
      const uniqueSiteIds = [...new Set(body.siteIds.map(String))].map(s => BigInt(s));
      const uniqueCategories = [...new Set(body.categories)];
      const isDraft = body.isDraft || body.status === 'Draft';

      const contract = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
        const validSites = await tx.site.count({
          where: { id: { in: uniqueSiteIds }, branchId, customerId: body.customerId, isDeleted: false },
        });
        if (validSites !== uniqueSiteIds.length) {
          throw new BadRequestError('One or more sites do not belong to customer in this branch');
        }
        if (!isDraft) {
          await assertNoOverlappingAmc(tx, {
            branchId,
            customerId: body.customerId,
            startDate: startDateObj,
            endDate: endDateObj,
            siteIds: uniqueSiteIds,
            categories: uniqueCategories,
          });
        }
        const seq = await nextSequenceCode(tx, branchId, 'amc');
        const derived = computeAmcStatus({ isDraft, startDate: startDateObj, endDate: endDateObj, renewalAlertDays: body.renewalAlertDays });
        const created = await tx.contract.create({
          data: {
            branchId,
            customerId: body.customerId,
            contractCode: seq.code,
            kind: body.kind,
            title: body.title,
            companyName: cust.name,
            startDate: startDateObj,
            endDate: endDateObj,
            value: body.value.toFixed(2),
            pmVisitsPerYear: body.pmVisitsPerYear,
            partsCovered: body.partsCovered,
            slaPolicyId: body.slaPolicyId ?? null,
            erpnextSalesOrder: body.erpnextSalesOrder ?? null,
            renewalAlertDays: body.renewalAlertDays,
            isDraft,
            notes: body.notes ?? null,
            status: derived.status,
            createdAtUtc: new Date(),
            ...createAuditFields(actor.userId),
          },
        });
        for (const siteId of uniqueSiteIds) {
          await tx.amcContractSite.create({
            data: { branchId, contractId: created.id, siteId, createdBy: actor.userId },
          });
        }
        for (const category of uniqueCategories) {
          await tx.amcContractCategory.create({
            data: { branchId, contractId: created.id, category, createdBy: actor.userId },
          });
        }
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'amc.create',
          actorRef: actor.actorRef,
          subjectRef: seq.code,
          outcome: 'succeeded',
        });
        return { ...created, status: derived.status, daysLeft: derived.daysLeft };
      });
      res.status(201).json(serializeJson({ contract }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/amc-contracts/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contractId');
      const actor = getActor(req);
      const patch = amcSchema.partial().omit({ customerId: true }).parse(req.body);

      const updated = await prisma.$transaction(async tx => {
        const existing = await tx.contract.findFirst({
          where: { id, branchId, isDeleted: false },
          include: { amcContractSites: true, amcContractCategories: true },
        });
        if (!existing) throw new NotFoundError('AMC contract not found');
        const nextIsDraft = patch.isDraft !== undefined ? patch.isDraft : existing.isDraft;
        if (!existing.isDraft && nextIsDraft) {
          throw new ConflictError('An in-force contract cannot revert to Draft');
        }
        const nextKind = patch.kind ?? existing.kind;
        const nextParts = patch.partsCovered ?? existing.partsCovered;
        if (nextKind === 'Labour Only' && nextParts) {
          throw new BadRequestError('A Labour Only contract cannot cover parts');
        }
        const nextStart = patch.startDate ? new Date(`${patch.startDate}T00:00:00.000Z`) : existing.startDate!;
        const nextEnd = patch.endDate ? new Date(`${patch.endDate}T00:00:00.000Z`) : existing.endDate!;
        if (nextEnd < nextStart) throw new BadRequestError('endDate must be on or after startDate');

        const nextSiteIds = patch.siteIds
          ? [...new Set(patch.siteIds.map(String))].map(s => BigInt(s))
          : existing.amcContractSites.map(s => s.siteId);
        const nextCategories = patch.categories
          ? [...new Set(patch.categories)]
          : existing.amcContractCategories.map(c => c.category);

        await assertLinkedAssetsStayCovered(tx, {
          branchId,
          contractId: id,
          siteIds: nextSiteIds,
          categories: nextCategories,
        });

        if (!nextIsDraft && existing.customerId) {
          await assertNoOverlappingAmc(tx, {
            branchId,
            customerId: existing.customerId,
            excludeContractId: id,
            startDate: nextStart,
            endDate: nextEnd,
            siteIds: nextSiteIds,
            categories: nextCategories,
          });
        }

        const derived = computeAmcStatus({
          isDraft: nextIsDraft,
          renewedById: existing.renewedById,
          startDate: nextStart,
          endDate: nextEnd,
          renewalAlertDays: patch.renewalAlertDays ?? existing.renewalAlertDays,
        });

        const row = await tx.contract.update({
          where: { id },
          data: {
            ...(patch.title !== undefined ? { title: patch.title } : {}),
            ...(patch.kind !== undefined ? { kind: patch.kind } : {}),
            ...(patch.startDate !== undefined ? { startDate: nextStart } : {}),
            ...(patch.endDate !== undefined ? { endDate: nextEnd } : {}),
            ...(patch.value !== undefined ? { value: patch.value.toFixed(2) } : {}),
            ...(patch.pmVisitsPerYear !== undefined ? { pmVisitsPerYear: patch.pmVisitsPerYear } : {}),
            ...(patch.partsCovered !== undefined ? { partsCovered: patch.partsCovered } : {}),
            ...(patch.slaPolicyId !== undefined ? { slaPolicyId: patch.slaPolicyId } : {}),
            ...(patch.erpnextSalesOrder !== undefined ? { erpnextSalesOrder: patch.erpnextSalesOrder } : {}),
            ...(patch.renewalAlertDays !== undefined ? { renewalAlertDays: patch.renewalAlertDays } : {}),
            ...(patch.notes !== undefined ? { notes: patch.notes } : {}),
            isDraft: nextIsDraft,
            status: derived.status,
            ...updateAuditFields(actor.userId),
          },
        });

        if (patch.siteIds) {
          await tx.amcContractSite.deleteMany({ where: { branchId, contractId: id } });
          for (const siteId of nextSiteIds) {
            await tx.amcContractSite.create({ data: { branchId, contractId: id, siteId, createdBy: actor.userId } });
          }
        }
        if (patch.categories) {
          await tx.amcContractCategory.deleteMany({ where: { branchId, contractId: id } });
          for (const category of nextCategories) {
            await tx.amcContractCategory.create({ data: { branchId, contractId: id, category, createdBy: actor.userId } });
          }
        }
        return { ...row, status: derived.status, daysLeft: derived.daysLeft };
      });
      res.json(serializeJson({ contract: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/amc-contracts/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contractId');
      const actor = getActor(req);
      const existing = await prisma.contract.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('AMC contract not found');
      if (!existing.isDraft) {
        throw new ConflictError('Only Draft contracts can be removed; an in-force contract must remain on record');
      }
      await prisma.contract.update({
        where: { id },
        data: { isDeleted: true, ...updateAuditFields(actor.userId) },
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/amc-contracts/:id/renew', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contractId');
      const actor = getActor(req);
      const result = await renewAmcContract(prisma, {
        branchId,
        contractId: id,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.status(201).json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/amc-contracts/:id/activate', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contractId');
      const actor = getActor(req);
      const result = await activateAmcContract(prisma, {
        branchId,
        contractId: id,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/amc-contracts/:id/link-matching-assets', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'contractId');
      const actor = getActor(req);
      const result = await linkMatchingAssetsToAmc(prisma, {
        branchId,
        contractId: id,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson(result));
    } catch (err) {
      next(err);
    }
  });

  // ── Engineers & Skills ──
  router.get('/api/skills', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.skill.findMany({
        where: { branchId, isDeleted: false },
        orderBy: { skillName: 'asc' },
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/skills', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({ skillName: z.string().trim().min(1).max(128), category: z.string().trim().max(64).optional() }).parse(req.body);
      const skill = await prisma.skill.create({
        data: { branchId, skillName: body.skillName, category: body.category ?? null, ...createAuditFields(actor.userId) },
      });
      res.status(201).json(serializeJson({ skill }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/engineers', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
      const status = typeof req.query.status === 'string' && req.query.status.trim() ? req.query.status.trim() : undefined;
      const baseZone = typeof req.query.baseZone === 'string' && req.query.baseZone.trim() ? req.query.baseZone.trim() : undefined;
      const canLead = req.query.canLead === 'true' ? true : req.query.canLead === 'false' ? false : undefined;
      const skillId = typeof req.query.skillId === 'string' && /^\d+$/.test(req.query.skillId) ? BigInt(req.query.skillId) : undefined;

      const items = await prisma.engineer.findMany({
        where: {
          branchId,
          isDeleted: false,
          ...(status ? { status } : {}),
          ...(baseZone ? { baseZone } : {}),
          ...(canLead !== undefined ? { canLead } : {}),
          ...(skillId ? { engineerSkills: { some: { skillId } } } : {}),
          ...(search
            ? {
                OR: [
                  { displayName: { contains: search, mode: 'insensitive' } },
                  { erpnextEmployeeId: { contains: search, mode: 'insensitive' } },
                  { phone: { contains: search } },
                ],
              }
            : {}),
        },
        include: { engineerSkills: { include: { skill: true } } },
        orderBy: { id: 'asc' },
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  const engineerSchema = z.object({
    displayName: z.string().trim().min(1).max(191),
    erpnextEmployeeId: z.string().trim().max(191).nullable().optional(),
    lystlocId: z.string().trim().max(191).nullable().optional(),
    phone: z.string().trim().min(10).max(20).nullable().optional(),
    whatsapp: z.string().trim().max(20).nullable().optional(),
    designation: z.string().trim().max(128).nullable().optional(),
    baseZone: z.string().trim().max(64).nullable().optional(),
    canLead: z.boolean().default(false),
    maxJobsPerDay: z.coerce.number().int().min(1).max(20).default(4),
    userId: z.coerce.bigint().nullable().optional(),
    status: z.enum(['Active', 'Inactive']).default('Active'),
    skills: z.array(z.object({ skillId: z.coerce.bigint(), level: z.coerce.number().int().min(1).max(3) })).optional(),
  });

  router.post('/api/engineers', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = engineerSchema.parse(req.body);
      const phone = body.phone ? normalizeIndianMobile(body.phone) : null;
      const whatsapp = body.whatsapp ? normalizeIndianMobile(body.whatsapp) : phone;

      const eng = await prisma.$transaction(async tx => {
        if (body.lystlocId) {
          await tx.$queryRaw`SELECT id FROM "Branch" WHERE id = ${branchId} FOR UPDATE`;
          if (await tx.engineer.findFirst({ where: { branchId, isDeleted: false, lystlocId: body.lystlocId } }))
            throw new ConflictError('This account is already mapped in this branch');
        }
        if (body.skills) {
          const seen = new Set<string>();
          for (const s of body.skills) {
            if (seen.has(s.skillId.toString())) {
              throw new ConflictError('Duplicate skill assignment for engineer');
            }
            seen.add(s.skillId.toString());
          }
        }
        const created = await tx.engineer.create({
          data: {
            branchId,
            displayName: body.displayName,
            erpnextEmployeeId: body.erpnextEmployeeId ?? null,
            lystlocId: body.lystlocId || null,
            phone,
            whatsapp,
            designation: body.designation ?? null,
            baseZone: body.baseZone ?? null,
            canLead: body.canLead,
            maxJobsPerDay: body.maxJobsPerDay,
            userId: body.userId ?? null,
            status: body.status,
            ...createAuditFields(actor.userId),
          },
        });
        for (const s of body.skills ?? []) {
          await tx.engineerSkill.create({
            data: { branchId, engineerId: created.id, skillId: s.skillId, level: s.level, createdBy: actor.userId, updatedBy: actor.userId },
          });
        }
        return created;
      });
      res.status(201).json(serializeJson({ engineer: eng }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/engineers/:id/skills', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'engineerId');
      const actor = getActor(req);
      const body = z.object({
        skills: z.array(z.object({ skillId: z.coerce.bigint(), level: z.coerce.number().int().min(1).max(3) })),
      }).parse(req.body);

      const seen = new Set<string>();
      for (const s of body.skills) {
        if (seen.has(s.skillId.toString())) throw new ConflictError('Duplicate skill assignment');
        seen.add(s.skillId.toString());
      }

      await prisma.$transaction(async tx => {
        const eng = await tx.engineer.findFirst({ where: { id, branchId, isDeleted: false } });
        if (!eng) throw new NotFoundError('Engineer not found');
        await tx.engineerSkill.deleteMany({ where: { branchId, engineerId: id } });
        for (const s of body.skills) {
          await tx.engineerSkill.create({
            data: { branchId, engineerId: id, skillId: s.skillId, level: s.level, createdBy: actor.userId, updatedBy: actor.userId },
          });
        }
      });
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
