import express, { type RequestHandler } from 'express';
import QRCode from 'qrcode';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { ErpNextClient } from '../integrations/erpnextClient.ts';
import { normalizeIndianMobile, syncAllErpNextMasters, syncErpNextStream, type ErpNextStreamName } from '../services/erpnextSyncService.ts';
import { getActor, parseBigIntId, parsePagination, serializeJson } from '../utils/httpHelpers.ts';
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
  const erpnextClient = deps.erpnextClient ?? new ErpNextClient();

  // â”€â”€ Integration Status & Simulated ERPNext Sync â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  router.get('/api/integrations/status', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const [syncStates, recentEvents, itemCount] = await Promise.all([
        prisma.syncState.findMany({ where: { branchId }, orderBy: { stream: 'asc' } }),
        prisma.integrationEvent.findMany({
          where: { branchId },
          orderBy: { createdAt: 'desc' },
          take: 25,
        }),
        prisma.erpnextItem.count({ where: { branchId, isDeleted: false } }),
      ]);
      res.json(serializeJson({
        mode: {
          zohoEnabled: false,
          erpnext: process.env.ERPNEXT_MODE ?? 'simulated',
          lystloc: process.env.LYSTLOC_MODE ?? 'simulated',
          telegram: process.env.TELEGRAM_MODE ?? 'simulated',
          whatsapp: process.env.WHATSAPP_MODE ?? 'simulated',
          email: process.env.EMAIL_MODE ?? 'simulated',
          sms: process.env.SMS_MODE ?? 'simulated',
        },
        simulatedLabel: 'Simulated Prototype Adapter â€” Zero Live External API Calls',
        cachedItemCount: itemCount,
        syncStates,
        recentEvents,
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
        stream: z.enum(['all', 'erpnext_customers', 'erpnext_contacts', 'erpnext_items', 'erpnext_employees', 'erpnext_holidays']).default('all'),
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
          })
        : [
            await syncErpNextStream(prisma, {
              branchId,
              stream: parsed.stream as ErpNextStreamName,
              client: erpnextClient,
              actorRef: actor.actorRef,
              actorId: actor.userId,
              incremental: parsed.incremental,
            }),
          ];
      res.json(serializeJson({ simulated: true, results }));
    } catch (err) {
      next(err);
    }
  });

  // â”€â”€ Customers (ERPNext-Owned, Read-Only in HelpDesk Pro) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

  // â”€â”€ Contacts â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
      const mobile = normalizeIndianMobile(body.phone);
      const whatsapp = body.whatsapp?.trim() ? normalizeIndianMobile(body.whatsapp) : mobile;

      const created = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
        if (body.siteId) {
          const site = await tx.site.findFirst({ where: { id: body.siteId, branchId, customerId: body.customerId, isDeleted: false } });
          if (!site) throw new BadRequestError('Site does not belong to customer in this branch');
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
          const site = await tx.site.findFirst({ where: { id: patch.siteId, branchId, customerId: existing.customerId, isDeleted: false } });
          if (!site) throw new BadRequestError('Site does not belong to contact customer');
        }
        if (patch.isPrimary) {
          await tx.contact.updateMany({
            where: { branchId, customerId: existing.customerId, isPrimary: true, isDeleted: false, id: { not: id } },
            data: { isPrimary: false, ...updateAuditFields(actor.userId) },
          });
        }
        const mobile = patch.phone ? normalizeIndianMobile(patch.phone) : undefined;
        const whatsapp = patch.whatsapp !== undefined
          ? (patch.whatsapp ? normalizeIndianMobile(patch.whatsapp) : mobile ?? existing.phone)
          : undefined;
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

  // â”€â”€ Sites â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  const siteSchema = z.object({
    customerId: z.coerce.bigint(),
    siteName: z.string().trim().min(1).max(191),
    address: z.string().trim().min(1).max(1000),
    city: z.string().trim().min(1).max(191),
    state: z.string().trim().min(1).max(191),
    zipCode: z.string().trim().regex(/^\d{6}$/, 'PIN code must be 6 digits'),
    zone: z.string().trim().min(1).max(64),
    latitude: z.coerce.number().min(-90).max(90).nullable().optional(),
    longitude: z.coerce.number().min(-180).max(180).nullable().optional(),
    geofenceM: z.coerce.number().int().min(10).max(50000).default(200),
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

      const site = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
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
            zipCode: body.zipCode,
            zone: body.zone,
            latitude: body.latitude !== null && body.latitude !== undefined ? String(body.latitude) : null,
            longitude: body.longitude !== null && body.longitude !== undefined ? String(body.longitude) : null,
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

  // â”€â”€ Assets â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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

      const asset = await prisma.$transaction(async tx => {
        const site = await tx.site.findFirst({
          where: { id: body.siteId, branchId, customerId: body.customerId, isDeleted: false },
        });
        if (!site) throw new BadRequestError('Site does not belong to customer in this branch');
        if (body.parentAssetId) {
          const parent = await tx.asset.findFirst({
            where: { id: body.parentAssetId, branchId, siteId: body.siteId, isDeleted: false },
          });
          if (!parent) throw new BadRequestError('Parent asset must belong to the same site and branch');
        }
        if (body.brand && body.serialNumber) {
          const dup = await tx.asset.findFirst({
            where: { branchId, brand: body.brand, serialNumber: body.serialNumber, isDeleted: false },
          });
          if (dup) throw new ConflictError('Duplicate serial number for this brand');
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
      await prisma.asset.update({ where: { id }, data: { isDeleted: true, status: 'Inactive', ...updateAuditFields(actor.userId) } });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  // â”€â”€ AMC Contracts â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
    renewalAlertDays: z.coerce.number().int().min(1).max(365).default(30),
    status: z.enum(['Active', 'Expiring', 'Expired', 'Cancelled']).default('Active'),
  });

  router.get('/api/amc-contracts', authenticate, requireBranchAccess('masters:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.contract.findMany({
        where: { branchId, isDeleted: false },
        include: {
          customer: { select: { id: true, name: true } },
          slaPolicy: { select: { id: true, policyName: true, priority: true } },
          amcContractSites: { include: { site: { select: { id: true, siteCode: true, siteName: true } } } },
          amcContractCategories: true,
        },
        orderBy: { id: 'desc' },
      });
      const nowMs = Date.now();
      const enriched = items.map(c => ({
        ...c,
        daysLeft: c.endDate ? Math.ceil((c.endDate.getTime() - nowMs) / (24 * 60 * 60 * 1000)) : null,
      }));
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
      if (body.endDate <= body.startDate) {
        throw new BadRequestError('endDate must be after startDate');
      }

      const contract = await prisma.$transaction(async tx => {
        const cust = await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } });
        if (!cust) throw new BadRequestError('Customer not found in branch');
        const validSites = await tx.site.count({
          where: { id: { in: body.siteIds }, branchId, customerId: body.customerId, isDeleted: false },
        });
        if (validSites !== new Set(body.siteIds.map(String)).size) {
          throw new BadRequestError('One or more sites do not belong to customer in this branch');
        }
        const seq = await nextSequenceCode(tx, branchId, 'amc');
        const created = await tx.contract.create({
          data: {
            branchId,
            customerId: body.customerId,
            contractCode: seq.code,
            kind: body.kind,
            title: body.title,
            companyName: cust.name,
            startDate: new Date(`${body.startDate}T00:00:00.000Z`),
            endDate: new Date(`${body.endDate}T00:00:00.000Z`),
            value: body.value.toFixed(2),
            pmVisitsPerYear: body.pmVisitsPerYear,
            partsCovered: body.partsCovered,
            slaPolicyId: body.slaPolicyId ?? null,
            erpnextSalesOrder: body.erpnextSalesOrder ?? null,
            renewalAlertDays: body.renewalAlertDays,
            status: body.status,
            createdAtUtc: new Date(),
            ...createAuditFields(actor.userId),
          },
        });
        for (const siteId of new Set(body.siteIds)) {
          await tx.amcContractSite.create({
            data: { branchId, contractId: created.id, siteId, createdBy: actor.userId },
          });
        }
        for (const category of new Set(body.categories)) {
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
        return created;
      });
      res.status(201).json(serializeJson({ contract }));
    } catch (err) {
      next(err);
    }
  });

  // â”€â”€ Engineers & Skills â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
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
      const items = await prisma.engineer.findMany({
        where: { branchId, isDeleted: false },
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
            lystlocId: body.lystlocId ?? null,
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
