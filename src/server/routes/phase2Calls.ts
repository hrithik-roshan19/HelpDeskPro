import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import {
  APPROVAL_METHODS,
  approveServiceCallCharges,
  assignScheduleServiceCall,
  CALL_STATUSES,
  CALL_TYPES,
  CHARGE_LINE_TYPES,
  createServiceCall,
  leaveForTodayCall,
  rescheduleCall,
  transitionServiceCall,
  updateServiceCallBilling,
  updateServiceCallCharges,
} from '../services/serviceCallService.ts';
import { unassignServiceCall } from '../services/ticketAssignService.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';

const BILLING_ROLES = new Set(['Admin', 'administrator', 'Manager', 'Service Coordinator', 'Accounts Team']);

export function createPhase2CallsRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  router.get('/api/calls', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : '';
      const status = rawStatus && rawStatus !== 'all' ? rawStatus : undefined;
      const date = typeof req.query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date)
        ? new Date(`${req.query.date}T00:00:00.000Z`)
        : undefined;
      const rawItems = await prisma.serviceCall.findMany({
        where: { branchId, isDeleted: false, ...(status ? { status } : {}), ...(date ? { scheduledDate: date } : {}) },
        include: {
          engineers: true,
          chargeLines: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: { id: 'desc' },
        take: 150,
      });
      const customerIds = [...new Set(rawItems.map(c => c.customerId))];
      const siteIds = [...new Set(rawItems.map(c => c.siteId))];
      const [customers, sites] = await Promise.all([
        customerIds.length > 0
          ? prisma.customer.findMany({ where: { id: { in: customerIds } }, select: { id: true, name: true } })
          : Promise.resolve([]),
        siteIds.length > 0
          ? prisma.site.findMany({
              where: { id: { in: siteIds } },
              select: { id: true, siteCode: true, siteName: true, city: true, latitude: true, longitude: true, zone: true },
            })
          : Promise.resolve([]),
      ]);
      const customerMap = new Map(customers.map(c => [c.id.toString(), c]));
      const siteMap = new Map(sites.map(s => [s.id.toString(), s]));
      const items = rawItems.map(c => ({
        ...c,
        customer: customerMap.get(c.customerId.toString()) ?? null,
        site: siteMap.get(c.siteId.toString()) ?? null,
      }));
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/calls/reschedules', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = z.object({
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().or(z.literal('').transform(() => undefined)),
        requestedBy: z.enum(['Customer', 'Engineer', 'Office']).optional().or(z.literal('').transform(() => undefined)),
        page: z.coerce.number().int().min(1).max(10_000).default(1),
      }).parse(req.query);
      const size = 50;
      const createdAtFilter: { gte?: Date; lte?: Date } = {};
      if (q.from) createdAtFilter.gte = new Date(`${q.from}T00:00:00.000Z`);
      if (q.to) createdAtFilter.lte = new Date(`${q.to}T23:59:59.999Z`);
      const where = {
        branchId,
        call: { branchId, isDeleted: false },
        ...(q.requestedBy ? { requestedBy: q.requestedBy } : {}),
        ...(q.from || q.to ? { createdAt: createdAtFilter } : {}),
      };
      const [total, rows, byWhoRaw] = await Promise.all([
        prisma.callReschedule.count({ where }),
        prisma.callReschedule.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (q.page - 1) * size,
          take: size,
        }),
        prisma.callReschedule.groupBy({
          by: ['requestedBy'],
          where,
          _count: { _all: true },
        }),
      ]);
      const callIds = [...new Set(rows.map(r => r.callId))];
      const userIds = [...new Set(rows.map(r => r.userId).filter((u): u is bigint => u !== null))];
      const [calls, users] = await Promise.all([
        callIds.length > 0
          ? prisma.serviceCall.findMany({
              where: { id: { in: callIds } },
              select: { id: true, callNo: true, subject: true, status: true, customerId: true, siteId: true },
            })
          : Promise.resolve([]),
        userIds.length > 0
          ? prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
          : Promise.resolve([]),
      ]);
      const cIds = [...new Set(calls.map(c => c.customerId))];
      const sIds = [...new Set(calls.map(c => c.siteId))];
      const [customers, sites] = await Promise.all([
        cIds.length > 0 ? prisma.customer.findMany({ where: { id: { in: cIds } }, select: { id: true, name: true } }) : Promise.resolve([]),
        sIds.length > 0 ? prisma.site.findMany({ where: { id: { in: sIds } }, select: { id: true, siteName: true } }) : Promise.resolve([]),
      ]);
      const callMap = new Map(calls.map(c => [c.id.toString(), c]));
      const customerMap = new Map(customers.map(c => [c.id.toString(), c.name]));
      const siteMap = new Map(sites.map(s => [s.id.toString(), s.siteName]));
      const userMap = new Map(users.map(u => [u.id.toString(), u.fullName]));
      const items = rows.map(r => {
        const call = callMap.get(r.callId.toString());
        return {
          id: r.id.toString(),
          callId: r.callId.toString(),
          callNo: call?.callNo ?? '',
          subject: call?.subject ?? '',
          status: call?.status ?? '',
          customerName: call ? (customerMap.get(call.customerId.toString()) ?? '') : '',
          siteName: call ? (siteMap.get(call.siteId.toString()) ?? '') : '',
          fromDate: r.fromDate ? r.fromDate.toISOString().slice(0, 10) : null,
          fromSlot: r.fromSlot,
          toDate: r.toDate.toISOString().slice(0, 10),
          toSlot: r.toSlot,
          requestedBy: r.requestedBy,
          reason: r.reason,
          byName: r.userId ? (userMap.get(r.userId.toString()) ?? null) : null,
          createdAt: r.createdAt.toISOString(),
        };
      });
      const byWho = byWhoRaw.map(g => ({ requestedBy: g.requestedBy, n: g._count._all }));
      res.json(serializeJson({ items, total, page: q.page, pages: Math.max(1, Math.ceil(total / size)), byWho }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/calls/board/dispatch', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [calls, engineers] = await Promise.all([
        prisma.serviceCall.findMany({
          where: { branchId, isDeleted: false, status: { not: 'Cancelled' } },
          include: { engineers: true },
          orderBy: [{ scheduledDate: 'asc' }, { id: 'desc' }],
          take: 150,
        }),
        prisma.engineer.findMany({
          where: { branchId, isDeleted: false, status: 'Active' },
          select: { id: true, displayName: true, canLead: true, maxJobsPerDay: true, status: true,
            lastSeenAt: true, lastSource: true },
          orderBy: { displayName: 'asc' },
        }),
      ]);
      res.json(serializeJson({
        unassigned: calls.filter(c => c.status === 'Pending Assignment'),
        scheduled: calls.filter(c => c.status !== 'Pending Assignment'),
        engineers,
      }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/calls/board/calendar', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.serviceCall.findMany({
        where: { branchId, isDeleted: false, scheduledDate: { not: null } },
        include: { engineers: true },
        orderBy: [{ scheduledDate: 'asc' }, { slotStart: 'asc' }],
        take: 200,
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/calls/board/kanban', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.serviceCall.findMany({
        where: { branchId, isDeleted: false },
        include: { engineers: true },
        orderBy: { id: 'desc' },
        take: 200,
      });
      const columns = Object.fromEntries(CALL_STATUSES.map(s => [s, items.filter(i => i.status === s)]));
      res.json(serializeJson({ columns }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        ticketId: z.coerce.bigint().nullable().optional(),
        parentCallId: z.coerce.bigint().nullable().optional(),
        callType: z.enum(CALL_TYPES),
        customerId: z.coerce.bigint(),
        siteId: z.coerce.bigint(),
        contactId: z.coerce.bigint().nullable().optional(),
        categoryId: z.coerce.bigint(),
        subject: z.string().trim().min(1).max(120),
        description: z.string().trim().max(2000).optional(),
        priority: z.enum(['P1', 'P2', 'P3', 'P4']).default('P3'),
        coverage: z.enum(['Warranty', 'AMC', 'Chargeable']),
        amcId: z.coerce.bigint().nullable().optional(),
        chargeType: z.enum(['Free (AMC)', 'Free (Warranty)', 'Visit charge', 'Quoted']),
        estHours: z.coerce.number().min(0.25).max(200).nullable().optional(),
      }).parse(req.body);

      const call = await createServiceCall(prisma, { branchId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.status(201).json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/calls/:id', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'callId');
      const isEngineer = getAuthorizedBranch(req)!.roleCode.toLowerCase() === 'engineer';
      const userId = getActor(req).userId;
      const assigned = isEngineer && userId ? await prisma.engineer.findFirst({ where: { branchId, userId, isDeleted: false } }) : null;
      const call = await prisma.serviceCall.findFirst({
        where: { id, branchId, isDeleted: false, ...(isEngineer ? { engineers: { some: { engineerId: assigned?.id ?? -1n } } } : {}) },
        include: {
          engineers: true,
          chargeLines: { orderBy: { sortOrder: 'asc' } },
          activities: { orderBy: { createdAt: 'desc' } },
          reschedules: { orderBy: { createdAt: 'desc' } },
          visitDays: { orderBy: { visitDate: 'desc' } },
        },
      });
      if (!call) throw new NotFoundError('Service call not found');
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/assign', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        slotStart: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
        slotEnd: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable().optional(),
        engineerIds: z.array(z.coerce.bigint()).min(1),
        leadEngineerId: z.coerce.bigint().nullable().optional(),
        allowOverbook: z.boolean().default(false),
        overbookReason: z.string().trim().max(300).optional(),
        confirmSlotClash: z.boolean().default(false),
      }).parse(req.body);
      const call = await assignScheduleServiceCall(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/unassign', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({ reason: z.string().trim().max(500).optional() }).parse(req.body ?? {});
      const call = await unassignServiceCall(prisma, { branchId, callId, reason: body.reason, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/transition', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        toStatus: z.enum(CALL_STATUSES),
        workDone: z.string().trim().max(2000).optional(),
        actualCharge: z.coerce.number().min(0).nullable().optional(),
        cancelReason: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const call = await transitionServiceCall(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/calls/:id/charges', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        taxRate: z.coerce.number().min(0).max(50).optional(),
        lines: z.array(z.object({
          lineType: z.enum(CHARGE_LINE_TYPES),
          description: z.string().trim().max(200).default(''),
          qty: z.coerce.number().positive(),
          rate: z.coerce.number().min(0),
        })),
      }).parse(req.body);
      const call = await updateServiceCallCharges(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/approve', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      if (!['Admin', 'administrator', 'Manager', 'Service Coordinator'].includes(authBranch.roleCode)) {
        throw new ForbiddenError('Only Admin, Manager, or Service Coordinator may record customer charge approval');
      }
      const branchId = BigInt(authBranch.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        decision: z.enum(['Approved', 'Rejected']),
        approvedAmount: z.coerce.number().min(0).optional(),
        approvedByName: z.string().trim().min(1).max(140),
        approvalMethod: z.enum(APPROVAL_METHODS),
        approvalNote: z.string().trim().max(500).optional(),
      }).parse(req.body);
      const call = await approveServiceCallCharges(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/calls/:id/billing', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      if (!BILLING_ROLES.has(authBranch.roleCode)) {
        throw new ForbiddenError('Billing updates require Accounts Team, Manager, Service Coordinator, or Admin role');
      }
      const branchId = BigInt(authBranch.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        invoiceStatus: z.enum(['Not invoiced', 'Invoiced', 'Not billable']),
        invoiceRef: z.string().trim().max(140).optional(),
        paymentStatus: z.enum(['Unpaid', 'Part paid', 'Paid', 'Not applicable']),
        actualCharge: z.coerce.number().min(0).optional(),
      }).parse(req.body);
      const call = await updateServiceCallBilling(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson({ call }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/leave-for-today', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        workDone: z.string().trim().max(2000).optional(),
        pendingWork: z.string().trim().min(1).max(2000),
        reason: z.string().trim().max(40).optional(),
        note: z.string().trim().max(1000).optional(),
      }).parse(req.body);
      const out = await leaveForTodayCall(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/calls/:id/reschedule', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const callId = parseBigIntId(req.params.id, 'callId');
      const actor = getActor(req);
      const body = z.object({
        toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        toSlot: z.string().trim().max(20).optional(),
        requestedBy: z.enum(['Customer', 'Engineer', 'Office']).default('Office'),
        reason: z.string().trim().min(1).max(1000),
      }).parse(req.body);
      const out = await rescheduleCall(prisma, { branchId, callId, ...body, actorId: actor.userId, actorRef: actor.actorRef });
      res.json(serializeJson(out));
    } catch (err) {
      next(err);
    }
  });

  // ── Rate Card & Default Tax Rate ──────────────────────────────────────────
  router.get('/api/rate-card', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [items, erpItems, taxSetting] = await Promise.all([
        prisma.chargeRate.findMany({ where: { branchId }, orderBy: [{ lineType: 'asc' }, { name: 'asc' }] }),
        prisma.erpnextItem.findMany({
          where: { branchId, isDeleted: false, disabled: false },
          select: { id: true, itemCode: true, itemName: true, itemGroup: true, brand: true },
          orderBy: { itemName: 'asc' },
        }),
        prisma.appSetting.findUnique({ where: { key: 'default_tax_rate' } }),
      ]);
      const configuredCodes = new Set(items.filter(i => i.itemCode).map(i => i.itemCode!.trim().toLowerCase()));
      const catalogItems = erpItems.map(it => ({
        itemCode: it.itemCode,
        itemName: it.itemName,
        itemGroup: it.itemGroup ?? 'General',
        brand: it.brand ?? '',
        kind: ['service', 'services'].includes((it.itemGroup ?? '').trim().toLowerCase()) ? 'Service' : 'Material',
        hasConfiguredRate: configuredCodes.has(it.itemCode.trim().toLowerCase()),
      }));
      res.json(serializeJson({
        items,
        catalogItems,
        defaultTaxRate: Number(taxSetting?.value ?? 18),
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/rate-card', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        lineType: z.enum(CHARGE_LINE_TYPES),
        itemCode: z.string().trim().max(191).nullable().optional(),
        name: z.string().trim().min(1).max(100),
        unit: z.string().trim().min(1).max(32).default('per visit'),
        rate: z.coerce.number().min(0),
        taxRate: z.coerce.number().min(0).max(50).nullable().optional(),
        isZeroAuthorized: z.boolean().default(false),
        isActive: z.boolean().default(true),
      }).parse(req.body);

      if (body.rate === 0 && !body.isZeroAuthorized) {
        throw new BadRequestError('Zero-price Rate Card items require explicit zero-price authorization (isZeroAuthorized=true)');
      }

      const normCode = body.itemCode?.trim() || null;
      const dupName = await prisma.chargeRate.findFirst({ where: { branchId, name: { equals: body.name, mode: 'insensitive' } } });
      if (dupName) throw new ConflictError(`Rate '${body.name}' already exists`);
      if (normCode) {
        const dupCode = await prisma.chargeRate.findFirst({ where: { branchId, itemCode: { equals: normCode, mode: 'insensitive' } } });
        if (dupCode) throw new ConflictError(`Rate for item code '${normCode}' already exists`);
      }

      const rateItem = await prisma.$transaction(async tx => {
        const created = await tx.chargeRate.create({
          data: {
            branchId,
            lineType: body.lineType,
            itemCode: normCode,
            name: body.name,
            unit: body.unit,
            rate: new Prisma.Decimal(body.rate.toFixed(2)),
            taxRate: body.taxRate !== null && body.taxRate !== undefined ? new Prisma.Decimal(body.taxRate.toFixed(2)) : null,
            isZeroAuthorized: body.isZeroAuthorized,
            isActive: body.isActive,
            updatedBy: actor.userId,
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'rate_card.create',
          actorRef: actor.actorRef,
          subjectRef: normCode ?? body.name,
          outcome: 'succeeded',
        });
        return created;
      });
      res.status(201).json(serializeJson({ rate: rateItem }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/rate-card/:id', authenticate, requireBranchAccess('masters:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'rateId');
      const actor = getActor(req);
      const existing = await prisma.chargeRate.findFirst({ where: { id, branchId } });
      if (!existing) throw new NotFoundError('Rate card item not found');

      const body = z.object({
        lineType: z.enum(CHARGE_LINE_TYPES).optional(),
        itemCode: z.string().trim().max(191).nullable().optional(),
        name: z.string().trim().min(1).max(100).optional(),
        unit: z.string().trim().min(1).max(32).optional(),
        rate: z.coerce.number().min(0).optional(),
        taxRate: z.coerce.number().min(0).max(50).nullable().optional(),
        isZeroAuthorized: z.boolean().optional(),
        isActive: z.boolean().optional(),
      }).parse(req.body);

      const nextRate = body.rate !== undefined ? body.rate : Number(existing.rate);
      const nextZeroAuth = body.isZeroAuthorized !== undefined ? body.isZeroAuthorized : existing.isZeroAuthorized;
      if (nextRate === 0 && !nextZeroAuth) {
        throw new BadRequestError('Zero-price Rate Card items require explicit zero-price authorization (isZeroAuthorized=true)');
      }

      if (body.name && body.name.toLowerCase() !== existing.name.toLowerCase()) {
        const dupName = await prisma.chargeRate.findFirst({
          where: { branchId, id: { not: id }, name: { equals: body.name, mode: 'insensitive' } },
        });
        if (dupName) throw new ConflictError(`Rate '${body.name}' already exists`);
      }
      const nextCode = body.itemCode !== undefined ? (body.itemCode?.trim() || null) : existing.itemCode;
      if (nextCode && nextCode.toLowerCase() !== (existing.itemCode ?? '').toLowerCase()) {
        const dupCode = await prisma.chargeRate.findFirst({
          where: { branchId, id: { not: id }, itemCode: { equals: nextCode, mode: 'insensitive' } },
        });
        if (dupCode) throw new ConflictError(`Rate for item code '${nextCode}' already exists`);
      }

      const updated = await prisma.$transaction(async tx => {
        const row = await tx.chargeRate.update({
          where: { id },
          data: {
            ...(body.lineType !== undefined ? { lineType: body.lineType } : {}),
            ...(body.itemCode !== undefined ? { itemCode: nextCode } : {}),
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.unit !== undefined ? { unit: body.unit } : {}),
            ...(body.rate !== undefined ? { rate: new Prisma.Decimal(body.rate.toFixed(2)) } : {}),
            ...(body.taxRate !== undefined ? { taxRate: body.taxRate !== null ? new Prisma.Decimal(body.taxRate.toFixed(2)) : null } : {}),
            ...(body.isZeroAuthorized !== undefined ? { isZeroAuthorized: body.isZeroAuthorized } : {}),
            ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
            updatedBy: actor.userId,
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'rate_card.update',
          actorRef: actor.actorRef,
          subjectRef: nextCode ?? row.name,
          outcome: 'succeeded',
        });
        return row;
      });
      res.json(serializeJson({ rate: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/rate-card/settings/tax-rate', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({ defaultTaxRate: z.coerce.number().min(0).max(50) }).parse(req.body);
      await prisma.$transaction(async tx => {
        await tx.appSetting.upsert({
          where: { key: 'default_tax_rate' },
          create: { key: 'default_tax_rate', value: String(body.defaultTaxRate) },
          update: { value: String(body.defaultTaxRate) },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'rate_card.tax_rate_update',
          actorRef: actor.actorRef,
          subjectRef: `${body.defaultTaxRate}%`,
          outcome: 'succeeded',
        });
      });
      res.json({ defaultTaxRate: body.defaultTaxRate });
    } catch (err) {
      next(err);
    }
  });

  // ── My Jobs & In-App Notifications / Push Subscriptions (1605bdc) ─────────
  router.get('/api/my-jobs', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const eng = actor.userId
        ? await prisma.engineer.findFirst({ where: { branchId, userId: actor.userId, isDeleted: false } })
        : null;
      const rawItems = eng
        ? await prisma.serviceCall.findMany({
            where: { branchId, isDeleted: false, engineers: { some: { engineerId: eng.id } } },
            include: {
              engineers: true,
              visitDays: { orderBy: [{ visitDate: 'asc' }, { id: 'asc' }] },
            },
            orderBy: [{ scheduledDate: 'asc' }, { id: 'desc' }],
          })
        : [];
      const callIds = rawItems.map(c => c.id);
      const customerIds = [...new Set(rawItems.map(c => c.customerId))];
      const siteIds = [...new Set(rawItems.map(c => c.siteId))];
      const ticketIds = [...new Set(rawItems.map(c => c.ticketId).filter((id): id is bigint => id !== null))];
      const [customers, sites, tickets, reports] = await Promise.all([
        customerIds.length ? prisma.customer.findMany({ where: { branchId, id: { in: customerIds } }, select: { id: true, name: true } }) : [],
        siteIds.length
          ? prisma.site.findMany({
              where: { branchId, id: { in: siteIds } },
              select: { id: true, siteCode: true, siteName: true, address: true, city: true, state: true, latitude: true, longitude: true },
            })
          : [],
        ticketIds.length
          ? prisma.ticket.findMany({
              where: { branchId, id: { in: ticketIds } },
              select: { id: true, ticketNumber: true, localId: true, summary: true, localStatus: true },
            })
          : [],
        callIds.length
          ? prisma.serviceReport.findMany({
              where: { branchId, callId: { in: callIds }, isDeleted: false, isConsolidated: false },
              select: { id: true, callId: true, reportNo: true, status: true, resolutionStatus: true, visitDayId: true, visitDate: true },
              orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
            })
          : [],
      ]);
      const customerMap = new Map(customers.map(c => [c.id.toString(), c]));
      const siteMap = new Map(sites.map(s => [s.id.toString(), s]));
      const ticketMap = new Map(tickets.map(t => [t.id.toString(), t]));
      const reportMap = new Map<string, typeof reports>();
      for (const r of reports) {
        const k = r.callId.toString();
        const arr = reportMap.get(k) ?? [];
        arr.push(r);
        reportMap.set(k, arr);
      }
      const items = rawItems.map(c => ({
        ...c,
        customer: customerMap.get(c.customerId.toString()) ?? null,
        site: siteMap.get(c.siteId.toString()) ?? null,
        ticket: c.ticketId ? (ticketMap.get(c.ticketId.toString()) ?? null) : null,
        serviceReports: reportMap.get(c.id.toString()) ?? [],
      }));
      res.json(serializeJson({ items, currentEngineerId: eng?.id ?? null }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/app-notifications', authenticate, requireBranchAccess(), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      if (!actor.userId) {
        res.json({ unread: 0, items: [] });
        return;
      }
      const [items, unread] = await Promise.all([
        prisma.appNotification.findMany({
          where: { branchId, userId: actor.userId },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        prisma.appNotification.count({ where: { branchId, userId: actor.userId, readAt: null } }),
      ]);
      res.json(serializeJson({ unread, items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/app-notifications/read', authenticate, requireBranchAccess(), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      if (!actor.userId) throw new BadRequestError('User session required');
      const body = z.object({ all: z.boolean().optional(), ids: z.array(z.coerce.bigint()).optional() }).parse(req.body ?? {});
      await prisma.appNotification.updateMany({
        where: {
          branchId,
          userId: actor.userId,
          readAt: null,
          ...(body.all ? {} : body.ids?.length ? { id: { in: body.ids } } : { id: -1n }),
        },
        data: { readAt: new Date() },
      });
      const unread = await prisma.appNotification.count({ where: { branchId, userId: actor.userId, readAt: null } });
      res.json({ unread });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/push-subscriptions', authenticate, requireBranchAccess(), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      if (!actor.userId) throw new BadRequestError('User session required');
      const body = z.object({
        endpoint: z.string().url().max(2000),
        p256dh: z.string().min(10).max(200),
        auth: z.string().min(4).max(100),
        deviceLabel: z.string().max(200).default(''),
      }).parse(req.body);
      const sub = await prisma.pushSubscription.upsert({
        where: { endpoint: body.endpoint },
        create: { branchId, userId: actor.userId, ...body },
        update: { userId: actor.userId, p256dh: body.p256dh, auth: body.auth, deviceLabel: body.deviceLabel, failedCount: 0 },
      });
      res.status(201).json(serializeJson({ subscription: sub }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
