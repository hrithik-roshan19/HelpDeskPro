import { ForbiddenError } from '../errors.ts';
import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import {
  adjustTravelClaim,
  createCallTrackLink,
  createLocationRequest,
  decideTravelClaims,
  getEngineerTrail,
  getLiveMapSnapshot,
  getPublicLocationRequest,
  getTravelSettings,
  listTravelClaims,
  markCallOnTheWay,
  markCallReached,
  publicTrackCall,
  recordLystlocPush,
  recordMyLocations,
  saveSiteLocationFromDevice,
  saveTravelSettings,
  submitPublicLocation,
  travelClaimsToCsv,
} from '../services/mapsTrackingService.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';

export function createMapsTrackingRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  // ── Public Tile Configuration (0e39591) ──
  router.get('/api/public/map-config', (_req, res) => {
    res.json({
      url: process.env.MAP_TILE_URL?.trim() || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution:
        process.env.MAP_TILE_ATTRIBUTION?.trim() ||
        '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors',
      maxZoom: Number(process.env.MAP_TILE_MAX_ZOOM) || 19,
    });
  });

  // ── Live Map & Engineer Tracking ──
  router.get('/api/maps/live', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const dateStr = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
      const snap = await getLiveMapSnapshot(prisma, branchId, dateStr);
      res.json(serializeJson(snap));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/maps/engineers/:id/trail', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const engineerId = parseBigIntId(req.params.id, 'engineerId');
      const dateStr = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date) ? req.query.date : undefined;
      const trail = await getEngineerTrail(prisma, branchId, engineerId, dateStr);
      res.json(serializeJson(trail));
    } catch (err) {
      next(err);
    }
  });

  const pointSchema = z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracyM: z.number().nonnegative().max(100_000).nullable().optional(),
    speedKmh: z.number().min(0).max(400).nullable().optional(),
    heading: z.number().min(0).max(360).nullable().optional(),
    recordedAt: z.string().datetime({ offset: true }),
  });

  router.post('/api/maps/my-locations', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        points: z.array(pointSchema).min(1).max(500),
        callId: z.coerce.bigint().nullable().optional(),
      }).parse(req.body);
      const out = await recordMyLocations(prisma, branchId, actor.userId!, body);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/integrations/lystloc/push', async (req, res, next) => {
    try {
      const key = String(req.headers['x-lystloc-key'] ?? '');
      const branchId = BigInt(z.string().regex(/^[1-9]\d{0,17}$/).parse(req.headers['x-branch-id']));
      const body = z.object({
        points: z.array(pointSchema.extend({ lystlocId: z.string().trim().min(1).max(191) })).min(1).max(500),
      }).parse(req.body);
      const out = await recordLystlocPush(prisma, branchId, key, body.points);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  // ── Site Location Links & Device Capture ──
  router.post('/api/maps/sites/:siteId/location-request', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const siteId = parseBigIntId(req.params.siteId, 'siteId');
      const actor = getActor(req);
      const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0].trim();
      const baseUrl = `${proto}://${req.headers.host ?? 'localhost'}`;
      const out = await createLocationRequest(prisma, branchId, siteId, actor.userId, baseUrl);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'maps.location_request.create',
        actorRef: actor.actorRef,
        subjectRef: siteId.toString(),
        outcome: 'succeeded',
      });
      res.status(201).json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/maps/sites/:siteId/device-location', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const siteId = parseBigIntId(req.params.siteId, 'siteId');
      const actor = getActor(req);
      const body = z.object({
        latitude: z.union([z.number(), z.string()]),
        longitude: z.union([z.number(), z.string()]),
        accuracyM: z.number().nonnegative().max(100_000),
        replace: z.boolean().optional(),
      }).parse(req.body);
      const canEditSites = branch.permissions.includes('*') || branch.permissions.includes('masters:write');
      const site = await saveSiteLocationFromDevice(prisma, branchId, siteId, body, { userId: actor.userId, canEditSites });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'maps.site_device_location.save',
        actorRef: actor.actorRef,
        subjectRef: siteId.toString(),
        outcome: 'succeeded',
      });
      res.json(serializeJson({ site }));
    } catch (err) {
      next(err);
    }
  });

  // ── Trip Lifecycle & Customer Tracking Link ──
  router.post('/api/maps/calls/:callId/on-the-way', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.callId, 'callId');
      const actor = getActor(req);
      const out = await markCallOnTheWay(prisma, branchId, callId, actor.userId!);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/maps/calls/:callId/reached', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.callId, 'callId');
      const actor = getActor(req);
      const body = z.object({
        latitude: z.number().min(-90).max(90),
        longitude: z.number().min(-180).max(180),
      }).optional().parse(req.body && Object.keys(req.body).length > 0 ? req.body : undefined);
      const out = await markCallReached(prisma, branchId, callId, actor.userId!, body);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/maps/calls/:callId/track-link', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.callId, 'callId');
      const proto = String(req.headers['x-forwarded-proto'] ?? 'http').split(',')[0].trim();
      const baseUrl = `${proto}://${req.headers.host ?? 'localhost'}`;
      const out = await createCallTrackLink(prisma, branchId, callId, baseUrl);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  // ── Travel Allowance Settings & Claims ──
  router.get('/api/travel/settings', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const settings = await getTravelSettings(prisma, branchId);
      res.json(serializeJson(settings));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/travel/settings', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        officeLabel: z.string().trim().min(1).max(140),
        officeLatitude: z.union([z.number(), z.string()]),
        officeLongitude: z.union([z.number(), z.string()]),
        ratePerKm: z.union([z.number(), z.string()]),
        officePhone: z.string().optional(),
      }).parse(req.body);
      const settings = await saveTravelSettings(prisma, branchId, body);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'travel.settings.update',
        actorRef: actor.actorRef,
        subjectRef: branchId.toString(),
        outcome: 'succeeded',
      });
      res.json(serializeJson(settings));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/travel/claims', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = z.object({
        status: z.string().optional(),
        engineerId: z.coerce.bigint().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
      }).parse(req.query);
      const out = await listTravelClaims(prisma, branchId, q);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/travel/claims.csv', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = z.object({
        status: z.string().optional(),
        engineerId: z.coerce.bigint().optional(),
        from: z.string().optional(),
        to: z.string().optional(),
      }).parse(req.query);
      const out = await listTravelClaims(prisma, branchId, q);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="travel-claims.csv"');
      res.send(travelClaimsToCsv(out.items));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/travel/claims/:id/adjust', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'claimId');
      const actor = getActor(req);
      const body = z.object({
        oneWayKm: z.coerce.number().min(0).max(2000),
        reason: z.string().trim().min(5).max(500),
      }).parse(req.body);
      if (getAuthorizedBranch(req)!.roleCode.toLowerCase() === 'engineer') {
        const engineer = actor.userId && await prisma.engineer.findFirst({
          where: { branchId, userId: actor.userId, isDeleted: false, status: 'Active' },
        });
        if (!engineer || !await prisma.travelClaim.findFirst({ where: { id, branchId, engineerId: engineer.id } }))
          throw new ForbiddenError('Only your own travel claims may be adjusted.');
      }
      const claim = await adjustTravelClaim(prisma, branchId, id, body);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'travel.claim.adjust',
        actorRef: actor.actorRef,
        subjectRef: id.toString(),
        outcome: 'succeeded',
      });
      res.json(serializeJson({ claim }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/travel/claims/decide', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        ids: z.array(z.coerce.bigint()).min(1).max(500),
        status: z.enum(['Pending', 'Approved', 'Rejected', 'Paid']),
        note: z.string().optional(),
      }).parse(req.body);
      const out = await decideTravelClaims(prisma, branchId, body, actor.userId!);
      await recordAuditEvent(prisma, {
        branchId,
        action: `travel.claims.${body.status.toLowerCase()}`,
        actorRef: actor.actorRef,
        subjectRef: `${body.ids.length} claims`,
        outcome: 'succeeded',
      });
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  // ── Public Token-Gated Location & Tracking Endpoints ──
  router.get('/api/public/location-request/:token', async (req, res, next) => {
    try {
      const out = await getPublicLocationRequest(prisma, req.params.token);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/public/location-request/:token', async (req, res, next) => {
    try {
      const body = z.object({
        latitude: z.union([z.number(), z.string()]),
        longitude: z.union([z.number(), z.string()]),
        accuracyM: z.number().nonnegative().max(100_000).nullable().optional(),
        method: z.enum(['current', 'map']),
      }).parse(req.body);
      const out = await submitPublicLocation(prisma, req.params.token, body);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/public/track/:token', async (req, res, next) => {
    try {
      const out = await publicTrackCall(prisma, req.params.token);
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
