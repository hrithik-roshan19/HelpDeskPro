import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';
import { createAuditFields, updateAuditFields } from '../utils/softDelete.ts';
import {
  addSelectOption,
  deleteSelectOption,
  getOptionsSnapshot,
  listAdminOptions,
  reorderSelectOptions,
  updateSelectOption,
} from '../services/selectOptionsService.ts';

export function createConfigMastersRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  // ── Service Zones (ed5162f) ──
  const ZONE_NAME_RE = /^[\p{L}\p{N} .,&()'/-]+$/u;
  const cleanZoneStr = (s: string) => s.trim().replace(/\s+/g, ' ');

  function normalizeZoneCities(raw: string[] | string): string[] {
    const parts = (Array.isArray(raw) ? raw : raw.split(/[,;\n]/))
      .map(cleanZoneStr)
      .filter(Boolean);
    const seen = new Set<string>();
    const out: string[] = [];
    for (const p of parts) {
      if (p.length < 2 || p.length > 60 || !ZONE_NAME_RE.test(p)) {
        throw new BadRequestError(`"${p}" is not a valid city/area name (2-60 chars)`);
      }
      const key = p.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(p);
    }
    if (out.length > 200) throw new BadRequestError('At most 200 cities/areas per zone');
    return out;
  }

  async function validateZonePayload(
    branchId: bigint,
    raw: unknown,
    current?: { id: bigint; zoneName: string; state: string | null; isActive: boolean },
  ) {
    const parsed = z.object({
      zoneName: z.string().trim().min(2).max(60),
      state: z.string().max(80).nullable().optional(),
      cities: z.union([z.array(z.string()), z.string()]).default([]),
      sortOrder: z.coerce.number().int().default(0),
      isActive: z.boolean().optional(),
    }).parse(raw);

    const zoneName = cleanZoneStr(parsed.zoneName);
    if (!ZONE_NAME_RE.test(zoneName)) {
      throw new BadRequestError('Zone name may only use letters, numbers, spaces, and - & ( ) . , /');
    }
    const state = parsed.state ? cleanZoneStr(parsed.state) : null;
    const cities = normalizeZoneCities(parsed.cities);
    const isActive = parsed.isActive ?? current?.isActive ?? true;

    const dup = await prisma.serviceZone.findFirst({
      where: {
        branchId,
        zoneName: { equals: zoneName, mode: 'insensitive' },
        isDeleted: false,
        ...(current ? { id: { not: current.id } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new ConflictError(`Service zone '${zoneName}' already exists`);

    if (cities.length > 0 && isActive) {
      const others = await prisma.serviceZone.findMany({
        where: {
          branchId,
          isDeleted: false,
          isActive: true,
          ...(current ? { id: { not: current.id } } : {}),
        },
        select: { zoneName: true, state: true, cities: true },
      });
      for (const o of others) {
        if ((o.state ?? null) !== (state ?? null)) continue;
        const clash = cities.find(c => o.cities.some(x => x.toLowerCase() === c.toLowerCase()));
        if (clash) {
          throw new ConflictError(`"${clash}" is already covered by zone "${o.zoneName}"${state ? ` (${state})` : ''}`);
        }
      }
    }

    return { zoneName, state, cities, sortOrder: parsed.sortOrder, isActive };
  }

  router.get('/api/service-zones', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [zones, siteCounts, engCounts] = await Promise.all([
        prisma.serviceZone.findMany({
          where: { branchId, isDeleted: false },
          orderBy: [{ sortOrder: 'asc' }, { zoneName: 'asc' }],
        }),
        prisma.site.groupBy({
          by: ['zone'],
          where: { branchId, isDeleted: false, zone: { not: null } },
          _count: { id: true },
        }),
        prisma.engineer.groupBy({
          by: ['baseZone'],
          where: { branchId, isDeleted: false, baseZone: { not: null } },
          _count: { id: true },
        }),
      ]);
      const siteMap = new Map(siteCounts.map(r => [r.zone ?? '', r._count.id]));
      const engMap = new Map(engCounts.map(r => [r.baseZone ?? '', r._count.id]));
      res.json(serializeJson({
        items: zones.map(z => ({
          ...z,
          siteCount: siteMap.get(z.zoneName) ?? 0,
          engineerCount: engMap.get(z.zoneName) ?? 0,
        })),
      }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/service-zones', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const data = await validateZonePayload(branchId, req.body);
      const zone = await prisma.serviceZone.create({
        data: { branchId, ...data, ...createAuditFields(actor.userId) },
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'service_zone.create',
        actorRef: actor.actorRef,
        subjectRef: zone.zoneName,
        outcome: 'succeeded',
      });
      res.status(201).json(serializeJson({ zone }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/service-zones/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'zoneId');
      const actor = getActor(req);
      const existing = await prisma.serviceZone.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Service zone not found');
      const data = await validateZonePayload(branchId, req.body, existing);

      const zone = await prisma.$transaction(async tx => {
        const updated = await tx.serviceZone.update({
          where: { id: existing.id },
          data: { ...data, ...updateAuditFields(actor.userId) },
        });
        if (data.zoneName !== existing.zoneName) {
          await tx.site.updateMany({
            where: { branchId, zone: existing.zoneName },
            data: { zone: data.zoneName },
          });
          await tx.engineer.updateMany({
            where: { branchId, baseZone: existing.zoneName },
            data: { baseZone: data.zoneName },
          });
        }
        return updated;
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'service_zone.update',
        actorRef: actor.actorRef,
        subjectRef: zone.zoneName,
        outcome: 'succeeded',
      });
      res.json(serializeJson({ zone }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/service-zones/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'zoneId');
      const actor = getActor(req);
      const zone = await prisma.serviceZone.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!zone) throw new NotFoundError('Service zone not found');

      const [siteRefs, engRefs] = await Promise.all([
        prisma.site.count({ where: { branchId, zone: zone.zoneName, isDeleted: false } }),
        prisma.engineer.count({ where: { branchId, baseZone: zone.zoneName, isDeleted: false } }),
      ]);
      if (siteRefs > 0 || engRefs > 0) {
        throw new ConflictError(`Cannot delete service zone '${zone.zoneName}' referenced by ${siteRefs} sites and ${engRefs} engineers`);
      }

      await prisma.serviceZone.update({
        where: { id },
        data: { isDeleted: true, isActive: false, ...updateAuditFields(actor.userId) },
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'service_zone.soft_delete',
        actorRef: actor.actorRef,
        subjectRef: zone.zoneName,
        outcome: 'succeeded',
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Ticket Categories (Hierarchical, Circular-Protected) ──
  router.get('/api/ticket-categories', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.ticketCategory.findMany({
        where: { branchId, isDeleted: false },
        include: {
          parent: { select: { id: true, name: true } },
          skill: { select: { id: true, skillName: true } },
          _count: { select: { diagnosticQuestions: true, subcategories: true } },
        },
        orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  const categorySchema = z.object({
    name: z.string().trim().min(2).max(80),
    parentId: z.coerce.bigint().nullable().optional(),
    defaultPriority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
    skillId: z.coerce.bigint().nullable().optional(),
    estHours: z.coerce.number().min(0.25).max(200).nullable().optional(),
    isActive: z.boolean().default(true),
  });

  function assertQuarterHour(estHours: number | null | undefined) {
    if (estHours === null || estHours === undefined) return;
    if (estHours <= 0 || estHours > 200 || Math.round(estHours * 4) !== estHours * 4) {
      throw new BadRequestError('estHours must be > 0, <= 200, and in quarter-hour increments (e.g. 1.5, 2.25)');
    }
  }

  async function assertNoCircularCategoryParent(branchId: bigint, categoryId: bigint, parentId: bigint) {
    if (categoryId === parentId) throw new BadRequestError('Category cannot be its own parent');
    let cur: bigint | null = parentId;
    const seen = new Set<string>([categoryId.toString()]);
    while (cur !== null) {
      if (seen.has(cur.toString())) throw new BadRequestError('Circular category hierarchy detected');
      seen.add(cur.toString());
      const row: { parentId: bigint | null } | null = await prisma.ticketCategory.findFirst({
        where: { id: cur, branchId, isDeleted: false },
        select: { parentId: true },
      });
      cur = row?.parentId ?? null;
    }
  }

  router.post('/api/ticket-categories', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = categorySchema.parse(req.body);
      assertQuarterHour(body.estHours);

      let parent: { id: bigint; parentId: bigint | null; defaultPriority: string; skillId: bigint | null; estHours: Prisma.Decimal | null; isActive: boolean } | null = null;
      if (body.parentId) {
        parent = await prisma.ticketCategory.findFirst({
          where: { id: body.parentId, branchId, isDeleted: false },
          select: { id: true, parentId: true, defaultPriority: true, skillId: true, estHours: true, isActive: true },
        });
        if (!parent) throw new BadRequestError('Parent category not found in branch');
        if (parent.parentId !== null) throw new BadRequestError('Only two category levels are allowed (parent must be top-level)');
        if (body.isActive && !parent.isActive) throw new ConflictError('Cannot create an active subcategory under an inactive parent');
      }

      const dup = await prisma.ticketCategory.findFirst({
        where: { branchId, parentId: body.parentId ?? null, name: { equals: body.name, mode: 'insensitive' }, isDeleted: false },
        select: { id: true },
      });
      if (dup) throw new ConflictError(`Category '${body.name}' already exists at this level`);

      const defaultPriority = body.defaultPriority ?? (parent?.defaultPriority as 'P1' | 'P2' | 'P3' | 'P4' | undefined) ?? 'P3';
      const skillId = body.skillId !== undefined ? body.skillId : parent?.skillId ?? null;
      const estHours = body.estHours !== undefined
        ? (body.estHours !== null ? body.estHours.toFixed(2) : null)
        : (parent?.estHours ? parent.estHours.toFixed(2) : null);

      const category = await prisma.ticketCategory.create({
        data: {
          branchId,
          name: body.name,
          parentId: body.parentId ?? null,
          defaultPriority,
          skillId,
          estHours,
          isActive: body.isActive,
          ...createAuditFields(actor.userId),
        },
      });
      res.status(201).json(serializeJson({ category }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/ticket-categories/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'categoryId');
      const actor = getActor(req);
      const patch = categorySchema.partial().parse(req.body);
      assertQuarterHour(patch.estHours);
      const existing = await prisma.ticketCategory.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Ticket category not found');
      if (patch.parentId) {
        await assertNoCircularCategoryParent(branchId, id, patch.parentId);
        const parent = await prisma.ticketCategory.findFirst({ where: { id: patch.parentId, branchId, isDeleted: false } });
        if (!parent || parent.parentId !== null) throw new BadRequestError('Parent must be a top-level category');
        const subCount = await prisma.ticketCategory.count({ where: { branchId, parentId: id, isDeleted: false } });
        if (subCount > 0) throw new ConflictError('A category with subcategories must remain top-level');
      }
      const nextParentId = patch.parentId !== undefined ? patch.parentId : existing.parentId;
      if (patch.isActive === true && nextParentId) {
        const parent = await prisma.ticketCategory.findFirst({ where: { id: nextParentId, branchId, isDeleted: false } });
        if (parent && !parent.isActive) throw new ConflictError('Activate the parent category before activating this subcategory');
      }
      const updated = await prisma.$transaction(async tx => {
        const row = await tx.ticketCategory.update({
          where: { id },
          data: {
            ...(patch.name !== undefined ? { name: patch.name } : {}),
            ...(patch.parentId !== undefined ? { parentId: patch.parentId } : {}),
            ...(patch.defaultPriority !== undefined ? { defaultPriority: patch.defaultPriority } : {}),
            ...(patch.skillId !== undefined ? { skillId: patch.skillId } : {}),
            ...(patch.estHours !== undefined ? { estHours: patch.estHours !== null ? patch.estHours.toFixed(2) : null } : {}),
            ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
            ...updateAuditFields(actor.userId),
          },
        });
        if (patch.isActive === false && row.parentId === null) {
          await tx.ticketCategory.updateMany({
            where: { branchId, parentId: id, isDeleted: false },
            data: { isActive: false, ...updateAuditFields(actor.userId) },
          });
        }
        return row;
      });
      res.json(serializeJson({ category: updated }));
    } catch (err) {
      next(err);
    }
  });

  // ── SLA Policies ──
  router.get('/api/sla-policies', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.slaPolicy.findMany({
        where: { branchId, isDeleted: false },
        include: {
          escalateL1User: { select: { id: true, fullName: true, login: true } },
          escalateL2User: { select: { id: true, fullName: true, login: true } },
        },
        orderBy: [{ policyName: 'asc' }, { priority: 'asc' }],
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  const slaSchema = z.object({
    policyName: z.string().trim().min(1).max(128),
    priority: z.enum(['P1', 'P2', 'P3', 'P4']),
    responseHrs: z.coerce.number().positive().max(720),
    resolutionHrs: z.coerce.number().positive().max(2160),
    businessHoursOnly: z.boolean().default(true),
    l1ThresholdPct: z.coerce.number().int().min(50).max(200).default(100),
    l2ThresholdPct: z.coerce.number().int().min(50).max(300).default(150),
    escalateL1UserId: z.coerce.bigint().nullable().optional(),
    escalateL2UserId: z.coerce.bigint().nullable().optional(),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
  });

  router.post('/api/sla-policies', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = slaSchema.parse(req.body);
      if (body.resolutionHrs < body.responseHrs) {
        throw new BadRequestError('resolutionHrs must be >= responseHrs');
      }
      const policy = await prisma.slaPolicy.create({
        data: {
          branchId,
          policyName: body.policyName,
          priority: body.priority,
          responseHrs: body.responseHrs.toFixed(2),
          resolutionHrs: body.resolutionHrs.toFixed(2),
          businessHoursOnly: body.businessHoursOnly,
          l1ThresholdPct: body.l1ThresholdPct,
          l2ThresholdPct: body.l2ThresholdPct,
          escalateL1UserId: body.escalateL1UserId ?? null,
          escalateL2UserId: body.escalateL2UserId ?? null,
          isDefault: body.isDefault,
          isActive: body.isActive,
          ...createAuditFields(actor.userId),
        },
      });
      res.status(201).json(serializeJson({ policy }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/sla-policies/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'slaPolicyId');
      const actor = getActor(req);
      const patch = slaSchema.partial().parse(req.body);
      const existing = await prisma.slaPolicy.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('SLA policy not found');
      const updated = await prisma.slaPolicy.update({
        where: { id },
        data: {
          ...(patch.responseHrs !== undefined ? { responseHrs: patch.responseHrs.toFixed(2) } : {}),
          ...(patch.resolutionHrs !== undefined ? { resolutionHrs: patch.resolutionHrs.toFixed(2) } : {}),
          ...(patch.businessHoursOnly !== undefined ? { businessHoursOnly: patch.businessHoursOnly } : {}),
          ...(patch.l1ThresholdPct !== undefined ? { l1ThresholdPct: patch.l1ThresholdPct } : {}),
          ...(patch.l2ThresholdPct !== undefined ? { l2ThresholdPct: patch.l2ThresholdPct } : {}),
          ...(patch.isDefault !== undefined ? { isDefault: patch.isDefault } : {}),
          ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
          ...updateAuditFields(actor.userId),
        },
      });
      res.json(serializeJson({ policy: updated }));
    } catch (err) {
      next(err);
    }
  });

  // ── Business Hours & Holidays ──
  router.get('/api/business-hours', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [hours, holidays] = await Promise.all([
        prisma.businessHour.findMany({ where: { branchId }, orderBy: { dayOfWeek: 'asc' } }),
        prisma.erpnextHoliday.findMany({ where: { branchId, isDeleted: false }, orderBy: { holidayDate: 'asc' } }),
      ]);
      res.json(serializeJson({ timezone: 'Asia/Kolkata', hours, holidays }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/business-hours', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const daySchema = z.object({
        dayOfWeek: z.coerce.number().int().min(0).max(6),
        startTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
        endTime: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
        isWorking: z.boolean(),
      });
      const body = z.object({ days: z.array(daySchema).min(1).max(7) }).parse(req.body);
      const seenDays = new Set<number>();
      for (const d of body.days) {
        if (seenDays.has(d.dayOfWeek)) throw new BadRequestError('Duplicate dayOfWeek in schedule');
        seenDays.add(d.dayOfWeek);
        if (d.isWorking && d.endTime <= d.startTime) {
          throw new BadRequestError(`Invalid time range on day ${d.dayOfWeek}: endTime must be after startTime`);
        }
      }
      await prisma.$transaction(async tx => {
        for (const d of body.days) {
          await tx.businessHour.upsert({
            where: { branchId_dayOfWeek: { branchId, dayOfWeek: d.dayOfWeek } },
            create: { branchId, ...d, createdBy: actor.userId, updatedBy: actor.userId },
            update: { startTime: d.startTime, endTime: d.endTime, isWorking: d.isWorking, updatedBy: actor.userId },
          });
        }
      });
      const hours = await prisma.businessHour.findMany({ where: { branchId }, orderBy: { dayOfWeek: 'asc' } });
      res.json(serializeJson({ timezone: 'Asia/Kolkata', hours }));
    } catch (err) {
      next(err);
    }
  });

  // ── Diagnostic Questions ──
  router.get('/api/diagnostic-questions', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.diagnosticQuestion.findMany({
        where: { branchId, isDeleted: false },
        include: { category: { select: { id: true, name: true } } },
        orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }],
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  const questionSchema = z.object({
    categoryId: z.coerce.bigint().nullable().optional(),
    questionText: z.string().trim().min(3).max(500),
    answerType: z.enum(['Yes-No', 'Text', 'Select']),
    options: z.array(z.string().trim().min(1)).nullable().optional(),
    isMandatory: z.boolean().default(false),
    sortOrder: z.coerce.number().int().min(0).max(9999).default(0),
    isActive: z.boolean().default(true),
  });

  router.post('/api/diagnostic-questions', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = questionSchema.parse(req.body);
      if (body.answerType === 'Select' && (!body.options || body.options.length < 2)) {
        throw new BadRequestError('Select diagnostic questions require at least 2 options');
      }
      if (body.categoryId) {
        const cat = await prisma.ticketCategory.findFirst({ where: { id: body.categoryId, branchId, isDeleted: false } });
        if (!cat) throw new BadRequestError('Category not found in branch');
      }
      const question = await prisma.diagnosticQuestion.create({
        data: {
          branchId,
          categoryId: body.categoryId ?? null,
          questionText: body.questionText,
          answerType: body.answerType,
          options: (body.options ?? null) as Prisma.InputJsonValue,
          isMandatory: body.isMandatory,
          sortOrder: body.sortOrder,
          isActive: body.isActive,
          ...createAuditFields(actor.userId),
        },
      });
      res.status(201).json(serializeJson({ question }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/diagnostic-questions/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'questionId');
      const actor = getActor(req);
      const existing = await prisma.diagnosticQuestion.findFirst({ where: { id, branchId, isDeleted: false } });
      if (!existing) throw new NotFoundError('Diagnostic question not found');
      await prisma.diagnosticQuestion.update({
        where: { id },
        data: { isDeleted: true, isActive: false, ...updateAuditFields(actor.userId) },
      });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Dropdown Options (1af53a5) ──
  router.get('/api/options', authenticate, async (_req, res, next) => {
    try {
      const snapshot = await getOptionsSnapshot(prisma);
      res.json(serializeJson(snapshot));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/options', authenticate, requireBranchAccess('admin:write'), async (_req, res, next) => {
    try {
      const data = await listAdminOptions(prisma);
      res.json(serializeJson(data));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/options/:listKey', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({ value: z.string().trim().min(1).max(80) }).parse(req.body);
      const option = await addSelectOption(prisma, req.params.listKey, body.value);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'dropdown_option.create',
        actorRef: actor.actorRef,
        subjectRef: `${req.params.listKey}:${option.value}`,
        outcome: 'succeeded',
      });
      res.status(201).json(serializeJson({ option }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/admin/options/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const id = parseBigIntId(req.params.id, 'optionId');
      const body = z.object({
        value: z.string().trim().min(1).max(80).optional(),
        isHidden: z.boolean().optional(),
      }).parse(req.body);
      const option = await updateSelectOption(prisma, id, body);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'dropdown_option.update',
        actorRef: actor.actorRef,
        subjectRef: `${option.listKey}:${option.id.toString()}`,
        outcome: 'succeeded',
      });
      res.json(serializeJson({ option }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/options/:listKey/reorder', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const body = z.object({ ids: z.array(z.coerce.bigint()).min(1) }).parse(req.body);
      const items = await reorderSelectOptions(prisma, req.params.listKey, body.ids);
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/admin/options/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const id = parseBigIntId(req.params.id, 'optionId');
      const out = await deleteSelectOption(prisma, id);
      await recordAuditEvent(prisma, {
        branchId,
        action: 'dropdown_option.delete',
        actorRef: actor.actorRef,
        subjectRef: id.toString(),
        outcome: 'succeeded',
      });
      res.json(out);
    } catch (err) {
      next(err);
    }
  });

  return router;
}
