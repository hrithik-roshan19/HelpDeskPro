import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { ticketScope, getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { evaluateTicketCoverage } from '../services/coverageService.ts';
import { getOptionsSnapshot } from '../services/selectOptionsService.ts';
import { createHash } from 'node:crypto';
import { istDateString } from '../utils/calendar.ts';
import { createServiceCallInTransaction, scheduleInTransaction, visitTerms } from '../services/serviceCallService.ts';
import { previewSlaDeadlines } from '../services/slaEngine.ts';
import { generateLocalTicketId } from '../services/ticketService.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';
import { resolveServiceZoneName } from '../services/zoneResolver.ts';

const INDIAN_STATES = [
  'Andaman and Nicobar Islands', 'Andhra Pradesh', 'Arunachal Pradesh', 'Assam', 'Bihar',
  'Chandigarh', 'Chhattisgarh', 'Dadra and Nagar Haveli and Daman and Diu', 'Delhi', 'Goa',
  'Gujarat', 'Haryana', 'Himachal Pradesh', 'Jammu and Kashmir', 'Jharkhand', 'Karnataka',
  'Kerala', 'Ladakh', 'Lakshadweep', 'Madhya Pradesh', 'Maharashtra', 'Manipur', 'Meghalaya',
  'Mizoram', 'Nagaland', 'Odisha', 'Puducherry', 'Punjab', 'Rajasthan', 'Sikkim',
  'Tamil Nadu', 'Telangana', 'Tripura', 'Uttar Pradesh', 'Uttarakhand', 'West Bengal',
] as const;

const PRIORITY_MAP: Record<string, 'P1' | 'P2' | 'P3' | 'P4'> = {
  Critical: 'P1',
  High: 'P2',
  Medium: 'P3',
  Low: 'P4',
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
  P4: 'P4',
};

const lineItemInputSchema = z.object({
  lineKind: z.enum(['service', 'part']),
  itemCode: z.string().trim().max(80).default(''),
  itemName: z.string().trim().min(1).max(200),
  description: z.string().trim().max(2000).default(''),
  unit: z.string().trim().max(32).default('Nos'),
  qty: z.coerce.number().positive().max(10_000),
  unitRate: z.coerce.number().min(0).max(10_000_000),
  taxRate: z.coerce.number().min(0).max(50),
  discountPct: z.coerce.number().min(0).max(100).default(0),
  overrideReason: z.string().trim().max(500).default(''),
});

const taskInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  instructions: z.string().trim().max(2000).default(''),
  assetId: z.coerce.bigint().nullable().optional(),
  serviceRef: z.string().trim().max(120).default(''),
});

const toPaise = (n: number) => Math.round(n * 100);
const fromPaise = (p: number) => Math.round(p) / 100;

export function recalculateCallFinancials(
  items: Array<z.infer<typeof lineItemInputSchema>>,
  discountType: 'percent' | 'fixed',
  discountValue: number,
  adjustmentAmount: number,
) {
  let subtotalPaise = 0;
  let taxPaise = 0;

  const computedLines = items.map((item, idx) => {
    const grossPaise = toPaise(item.qty * item.unitRate);
    const lineDiscPaise = Math.round((grossPaise * item.discountPct) / 100);
    const netSubPaise = Math.max(0, grossPaise - lineDiscPaise);
    const lineTaxPaise = Math.round((netSubPaise * item.taxRate) / 100);
    const lineTotalPaise = netSubPaise + lineTaxPaise;
    subtotalPaise += netSubPaise;
    taxPaise += lineTaxPaise;
    return {
      ...item,
      sortOrder: idx,
      lineSubtotal: fromPaise(netSubPaise),
      lineTax: fromPaise(lineTaxPaise),
      lineTotal: fromPaise(lineTotalPaise),
    };
  });

  let headerDiscountPaise = 0;
  if (discountValue < 0) throw new BadRequestError('Discount cannot be negative');
  if (discountType === 'percent') {
    if (discountValue > 100) throw new BadRequestError('Percentage discount cannot exceed 100%');
    headerDiscountPaise = Math.round((subtotalPaise * discountValue) / 100);
  } else {
    headerDiscountPaise = toPaise(discountValue);
    if (headerDiscountPaise > subtotalPaise) {
      throw new BadRequestError('Fixed discount cannot exceed subtotal');
    }
  }

  const adjPaise = toPaise(adjustmentAmount);
  const grandPaise = subtotalPaise + taxPaise - headerDiscountPaise + adjPaise;
  if (grandPaise < 0) {
    throw new BadRequestError('Grand total cannot be negative');
  }

  return {
    lines: computedLines,
    subtotalAmount: fromPaise(subtotalPaise),
    taxAmount: fromPaise(taxPaise),
    discountAmount: fromPaise(headerDiscountPaise),
    adjustmentAmount: fromPaise(adjPaise),
    grandTotal: fromPaise(grandPaise),
  };
}

export function createCreateCallRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  // ── 1. Unified Create Call Catalog (Services, Parts, PriceBooks, Categories, ChargeTypes) ──
  router.get('/api/create-call/find-customer', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = z.string().trim().max(191).parse(req.query.q ?? '');
      if (q.length < 2) {
        res.json([]);
        return;
      }
      const text = { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const };
      const digits = q.replace(/\D/g, '');
      const rows = await prisma.customer.findMany({
        where: {
          branchId, isDeleted: false,
          OR: [
            { name: text }, { erpnextId: text },
            { contacts: { some: {
              branchId, isDeleted: false,
              OR: [{ name: text }, ...(digits.length >= 2 ? [
                { phone: { contains: digits } }, { whatsapp: { contains: digits } },
              ] : [])],
            } } },
            { sites: { some: { branchId, isDeleted: false, OR: [{ siteName: text }, { siteCode: text }] } } },
          ],
        },
        select: { id: true, name: true, erpnextId: true, status: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
        take: 15,
      });
      res.json(serializeJson(rows));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/create-call/catalog', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);

      const [rates, serviceItems, partItems, categories, optionsSnap, taxSetting] = await Promise.all([
        prisma.chargeRate.findMany({ where: { branchId, isActive: true }, orderBy: { name: 'asc' } }),
        prisma.erpnextItem.findMany({
          where: {
            branchId,
            isDeleted: false,
            disabled: false,
            itemGroup: { in: ['SERVICE', 'Services', 'Service'], mode: 'insensitive' },
          },
          orderBy: { itemName: 'asc' },
        }),
        prisma.erpnextItem.findMany({
          where: {
            branchId,
            isDeleted: false,
            disabled: false,
            OR: [
              { itemGroup: null },
              { itemGroup: { notIn: ['SERVICE', 'Services', 'Service'], mode: 'insensitive' } },
            ],
          },
          orderBy: { itemName: 'asc' },
        }),
        prisma.ticketCategory.findMany({
          where: { branchId, isDeleted: false, isActive: true },
          orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
        }),
        getOptionsSnapshot(prisma),
        prisma.appSetting.findUnique({ where: { key: 'default_tax_rate' } }),
      ]);

      const priceBooks = await prisma.priceBook.findMany({
        where: { branchId, isActive: true },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      const configuredTax = taxSetting?.value.trim() ? Number(taxSetting.value) : NaN;
      const defaultTaxRate = configuredTax >= 0 && configuredTax <= 50 ? configuredTax : null;
      const rateByCode = new Map<string, typeof rates[number]>();
      const rateByName = new Map<string, typeof rates[number]>();
      for (const r of rates) {
        if (r.itemCode) rateByCode.set(r.itemCode.trim().toLowerCase(), r);
        rateByName.set(r.name.trim().toLowerCase(), r);
      }

      const rateServices = rates
        .filter(r => r.lineType !== 'Material')
        .map(r => {
          const numRate = Number(r.rate);
          const pricingStatus = numRate > 0 ? 'configured' : r.isZeroAuthorized ? 'zero_authorized' : 'missing';
          return {
            id: `rate-${r.id}`,
            code: r.itemCode || `RC-${r.id}`,
            name: r.name,
            description: `${r.lineType} (${r.unit})`,
            unit: r.unit || 'per visit',
            rate: numRate,
            pricingConfigured: pricingStatus !== 'missing',
            pricingStatus,
            taxRate: r.taxRate !== null && r.taxRate !== undefined ? Number(r.taxRate) : defaultTaxRate,
            source: 'rate_card' as const,
          };
        });

      const seenSvcKeys = new Set([
        ...rateServices.map(s => s.name.trim().toLowerCase()),
        ...rateServices.map(s => s.code.trim().toLowerCase()),
      ]);
      const erpServices = serviceItems
        .filter(it => !seenSvcKeys.has(it.itemName.trim().toLowerCase()) && !seenSvcKeys.has(it.itemCode.trim().toLowerCase()))
        .map(it => {
          const matched = rateByCode.get(it.itemCode.trim().toLowerCase()) ?? rateByName.get(it.itemName.trim().toLowerCase());
          const numRate = matched ? Number(matched.rate) : 0;
          const pricingStatus = matched
            ? (numRate > 0 ? 'configured' : matched.isZeroAuthorized ? 'zero_authorized' : 'missing')
            : 'missing';
          return {
            id: `erp-${it.id}`,
            code: it.itemCode,
            name: it.itemName,
            description: `Service (${it.itemCode})`,
            unit: matched?.unit || 'Visit',
            rate: numRate,
            pricingConfigured: pricingStatus !== 'missing',
            pricingStatus,
            taxRate: matched?.taxRate !== null && matched?.taxRate !== undefined ? Number(matched.taxRate) : defaultTaxRate,
            source: 'erpnext_service' as const,
          };
        });

      const replacementGroups = new Set(['SPARE PARTS', 'SPARES', 'PARTS', 'TONER & CARTRIDGE', 'RAM', 'BATTERY']);
      const parts = partItems.filter(it =>
        replacementGroups.has(it.itemGroup?.trim().toUpperCase() ?? '') ||
        rateByCode.get(it.itemCode.trim().toLowerCase())?.lineType === 'Material'
      ).map(it => {
        const matched = rateByCode.get(it.itemCode.trim().toLowerCase()) ?? rateByName.get(it.itemName.trim().toLowerCase());
        const numRate = matched ? Number(matched.rate) : 0;
        const pricingStatus = matched
          ? (numRate > 0 ? 'configured' : matched.isZeroAuthorized ? 'zero_authorized' : 'missing')
          : 'missing';
        return {
          id: `part-${it.id}`,
          code: it.itemCode,
          name: it.itemName,
          itemGroup: it.itemGroup ?? 'General',
          brand: it.brand ?? '',
          unit: matched?.unit || 'Nos',
          rate: numRate,
          pricingConfigured: pricingStatus !== 'missing',
          pricingStatus,
          taxRate: matched?.taxRate !== null && matched?.taxRate !== undefined ? Number(matched.taxRate) : defaultTaxRate,
        };
      });

      const branchGrant = getAuthorizedBranch(req)!;
      const canOverridePricing = branchGrant.permissions.some(p => p === '*' || p === 'admin:write' || p === 'masters:write');

      const [branchRow, rawSupportGrants, rawEngineers] = await Promise.all([
        prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } }),
        prisma.branchGrant.findMany({
          where: {
            branchId,
            role: { code: { in: ['Admin', 'administrator', 'Service Coordinator', 'Support Agent', 'Manager'] } },
            user: { isActive: true, disabled: false, isDeleted: false },
          },
          include: {
            role: { select: { code: true } },
            user: { select: { id: true, fullName: true, login: true, employeeCode: true } },
          },
        }),
        prisma.engineer.findMany({
          where: { branchId, isDeleted: false, status: 'Active' },
          orderBy: [{ displayName: 'asc' }, { id: 'asc' }],
          select: {
            id: true,
            displayName: true,
            designation: true,
            erpnextEmployeeId: true,
            lystlocId: true,
            userId: true,
            status: true,
            baseZone: true,
          },
        }),
      ]);

      const supportAgentMap = new Map<string, { id: string; fullName: string; login: string; roleCode: string; employeeCode: string }>();
      for (const g of rawSupportGrants) {
        const uid = g.user.id.toString();
        if (!supportAgentMap.has(uid)) {
          supportAgentMap.set(uid, {
            id: uid,
            fullName: g.user.fullName || g.user.login,
            login: g.user.login,
            roleCode: g.role.code,
            employeeCode: g.user.employeeCode ?? '',
          });
        }
      }

      res.json(serializeJson({
        services: [...rateServices, ...erpServices],
        parts,
        priceBooks,
        categories,
        supportAgents: [...supportAgentMap.values()].sort((a, b) => a.fullName.localeCompare(b.fullName)),
        fieldEngineers: rawEngineers.map(e => ({
          id: e.id.toString(),
          displayName: e.displayName,
          designation: e.designation ?? 'Field Engineer',
          erpnextEmployeeId: e.erpnextEmployeeId ?? '',
          lystlocId: e.lystlocId ?? '',
          userId: e.userId ? e.userId.toString() : null,
          status: e.status,
          baseZone: e.baseZone ?? '',
          branchCode: branchRow?.code ?? '',
        })),
        canOverridePricing,
        chargeTypes: optionsSnap.editable.chargeTypes?.visible ?? ['Visit charge', 'Quoted'],
        ticketSources: optionsSnap.editable.ticketSources?.visible ?? ['Phone', 'Email', 'WhatsApp', 'Portal', 'Walk-in', 'Field'],
        defaultTaxRate,
        indianStates: INDIAN_STATES,
        flags: {
          whatsappEnabled: false,
          whatsappMode: process.env.WHATSAPP_MODE ?? 'simulated',
        },
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── 1b. Local Price Book Management ──
  router.get('/api/price-books', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await prisma.priceBook.findMany({
        where: { branchId },
        orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/price-books', authenticate, requireBranchAccess('rates:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const body = z.object({
        code: z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/, 'Code must be alphanumeric/hyphen/underscore'),
        name: z.string().trim().min(2).max(120),
        isDefault: z.boolean().optional().default(false),
        isActive: z.boolean().optional().default(true),
      }).parse(req.body ?? {});
      const dup = await prisma.priceBook.findUnique({ where: { branchId_code: { branchId, code: body.code.toUpperCase() } } });
      if (dup) throw new ConflictError('A price book with this code already exists in this branch');
      const created = await prisma.$transaction(async tx => {
        if (body.isDefault) {
          await tx.priceBook.updateMany({ where: { branchId, isDefault: true }, data: { isDefault: false } });
        }
        const pb = await tx.priceBook.create({
          data: {
            branchId,
            code: body.code.toUpperCase(),
            name: body.name,
            currency: 'INR',
            isDefault: body.isDefault,
            isActive: body.isActive,
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          actorRef: getActor(req).actorRef,
          action: 'price_book.created',
          subjectRef: `price_book:${pb.id}`,
          outcome: 'succeeded',
          metadata: { code: pb.code, name: pb.name, isDefault: pb.isDefault },
        });
        return pb;
      });
      res.status(201).json(serializeJson({ item: created }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/price-books/:id', authenticate, requireBranchAccess('rates:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'priceBookId');
      const body = z.object({
        name: z.string().trim().min(2).max(120).optional(),
        isDefault: z.boolean().optional(),
        isActive: z.boolean().optional(),
      }).parse(req.body ?? {});
      const existing = await prisma.priceBook.findFirst({ where: { id, branchId } });
      if (!existing) throw new NotFoundError('Price book not found');
      const updated = await prisma.$transaction(async tx => {
        if (body.isDefault) {
          await tx.priceBook.updateMany({ where: { branchId, isDefault: true, id: { not: id } }, data: { isDefault: false } });
        }
        const pb = await tx.priceBook.update({
          where: { id },
          data: {
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
            ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
          },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          actorRef: getActor(req).actorRef,
          action: 'price_book.updated',
          subjectRef: `price_book:${pb.id}`,
          outcome: 'succeeded',
          metadata: { code: pb.code, name: pb.name, isDefault: pb.isDefault, isActive: pb.isActive },
        });
        return pb;
      });
      res.json(serializeJson({ item: updated }));
    } catch (err) {
      next(err);
    }
  });

  // ── 2. Customer Context Loader (Contacts, Sites, Assets, AMCs in one call) ──
  router.get('/api/create-call/customer-context/:customerId', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const customerId = parseBigIntId(req.params.customerId, 'customerId');

      const customer = await prisma.customer.findFirst({
        where: { id: customerId, branchId, isDeleted: false },
      });
      if (!customer) throw new NotFoundError('Customer not found');

      const [contacts, sites, assets, contracts, addresses, serviceZones] = await Promise.all([
        prisma.contact.findMany({ where: { branchId, customerId, isDeleted: false }, orderBy: [{ isPrimary: 'desc' }, { name: 'asc' }] }),
        prisma.site.findMany({ where: { branchId, customerId, isDeleted: false, status: 'Active' }, orderBy: { siteName: 'asc' } }),
        prisma.asset.findMany({ where: { branchId, customerId, isDeleted: false }, orderBy: { assetCode: 'asc' } }),
        prisma.contract.findMany({ where: { branchId, customerId, isDeleted: false }, orderBy: { endDate: 'desc' } }),
        prisma.customerAddress.findMany({
          where: { branchId, customerId, disabled: false },
          orderBy: [{ isPrimary: 'desc' }, { isShipping: 'desc' }, { addressType: 'asc' }, { id: 'asc' }],
        }),
        prisma.serviceZone.findMany({ where: { branchId, isActive: true }, orderBy: { zoneName: 'asc' } }),
      ]);

      const primaryAddress = addresses.find(a => a.isPrimary) ?? addresses[0] ?? null;
      const billingAddress =
        (customer.defaultBillingAddressId ? addresses.find(a => a.erpnextAddressId === customer.defaultBillingAddressId) : undefined)
        ?? addresses.find(a => a.addressType.toLowerCase() === 'billing')
        ?? primaryAddress;
      const designatedServiceAddress =
        (customer.defaultServiceAddressId ? addresses.find(a => a.erpnextAddressId === customer.defaultServiceAddressId) : undefined)
        ?? addresses.find(a => a.isShipping || ['shipping', 'site', 'service'].includes(a.addressType.toLowerCase()))
        ?? null;
      const serviceAddress = designatedServiceAddress ?? primaryAddress;
      const serviceAddressSource = designatedServiceAddress
        ? 'designated'
        : primaryAddress
          ? 'primary_fallback'
          : customer.defaultAddressText
            ? 'customer_default_text'
            : 'none';

      const resolveZoneForLocation = (cityRaw?: string | null, stateRaw?: string | null): string | null =>
        resolveServiceZoneName(serviceZones, cityRaw, stateRaw);

      const defaultSite = sites[0] ?? null;
      const recommendedZone =
        defaultSite?.zone
        || resolveZoneForLocation(defaultSite?.city ?? serviceAddress?.city, defaultSite?.state ?? serviceAddress?.state)
        || null;

      const candidateState = (defaultSite?.state || serviceAddress?.state || billingAddress?.state || '').trim();
      const recommendedPlaceOfSupply =
        INDIAN_STATES.find(st => st.toLowerCase() === candidateState.toLowerCase()) ?? null;

      res.json(serializeJson({
        customer,
        contacts,
        sites,
        assets,
        contracts,
        addresses,
        serviceZones,
        primaryAddress,
        billingAddress,
        serviceAddress,
        serviceAddressSource,
        recommendedZone,
        recommendedPlaceOfSupply,
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── 3. Authoritative Financial Totals Preview ──
  router.post('/api/create-call/preview-totals', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const body = z.object({
        lineItems: z.array(lineItemInputSchema).default([]),
        discountType: z.enum(['percent', 'fixed']).default('percent'),
        discountValue: z.coerce.number().min(0).default(0),
        adjustmentAmount: z.coerce.number().default(0),
      }).parse(req.body);
      res.json(recalculateCallFinancials(body.lineItems, body.discountType, body.discountValue, body.adjustmentAmount));
    } catch (err) {
      next(err);
    }
  });

  // ── 4. Reopen Saved Draft ──
  router.get('/api/create-call/draft/:localId', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const ticket = await prisma.ticket.findFirst({
        where: { branchId, ...ticketScope(req), localId: req.params.localId, isDeleted: false, localStatus: { in: ['draft', 'Draft'] } },
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          serviceTasks: { orderBy: { sortOrder: 'asc' } },
          ticketAssets: true,
          diagnosticResponses: { orderBy: { position: 'asc' } },
          attachments: true,
        },
      });
      if (!ticket) throw new NotFoundError('Draft not found');
      res.json(serializeJson({ ticket }));
    } catch (err) {
      next(err);
    }
  });

  // ── 5. Atomic Create Call / Save Draft ──
  router.post('/api/create-call', authenticate, requireBranchAccess('tickets:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);

      const body = z.object({
        mode: z.enum(['draft', 'create']).default('create'),
        draftLocalId: z.string().trim().max(191).optional(),
        summary: z.string().trim().max(500).default(''),
        priority: z.enum(['Low', 'Medium', 'High', 'Critical', 'P1', 'P2', 'P3', 'P4']).default('Medium'),
        callType: z.string().trim().max(32).default('Service'),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        source: z.string().trim().max(32).default('Phone'),
        customerId: z.coerce.bigint().nullable().optional(),
        contactId: z.coerce.bigint().nullable().optional(),
        contactName: z.string().trim().max(191).default(''),
        email: z.string().trim().max(191).default(''),
        phone: z.string().trim().max(64).default(''),
        mobile: z.string().trim().max(32).default(''),
        assignedAgentId: z.coerce.bigint().nullable().optional(),
        agentName: z.string().trim().max(191).default(''),
        assignedFieldEngineerId: z.coerce.bigint().positive().nullable().optional(),
        siteId: z.coerce.bigint().nullable().optional(),
        assetIds: z.array(z.coerce.bigint()).default([]),
        categoryId: z.coerce.bigint().nullable().optional(),
        coverageOverride: z.enum(['Warranty', 'AMC', 'Chargeable', 'Free Warranty', 'Free AMC']).nullable().optional(),
        coverageOverrideReason: z.string().trim().max(500).optional(),
        chargeType: z.string().trim().max(40).default('Visit charge'),
        territoryName: z.string().trim().max(120).default(''),
        serviceAddressText: z.string().trim().max(1000).default(''),
        billingAddressText: z.string().trim().max(1000).default(''),
        placeOfSupply: z.string().trim().max(64).default(''),
        preferredDate1: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        preferredDate2: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
        preferredTime: z.string().trim().max(32).default(''),
        preferenceNote: z.string().trim().max(1000).default(''),
        description: z.string().trim().max(5000).default(''),
        device: z.string().trim().max(120).default(''),
        diagnostics: z.array(z.object({ question: z.string(), answer: z.string() })).default([]),
        whatsappCustomer: z.boolean().default(false),
        whatsappFeedback: z.boolean().default(false),
        priceBookId: z.coerce.bigint().nullable().optional(),
        lineItems: z.array(lineItemInputSchema).default([]),
        discountType: z.enum(['percent', 'fixed']).default('percent'),
        discountValue: z.coerce.number().min(0).default(0),
        adjustmentAmount: z.coerce.number().default(0),
        serviceTasks: z.array(taskInputSchema).default([]),
        additionalNotes: z.string().trim().max(4000).default(''),
        batchId: z.string().trim().max(191).optional(),
        createServiceCall: z.boolean().default(false),
      }).parse(req.body);

      const mappedPriority = PRIORITY_MAP[body.priority] ?? 'P3';

      if (body.mode === 'create') {
        if (!body.summary.trim()) throw new BadRequestError('Call summary is required');
        if (!body.customerId) throw new BadRequestError('Company / Customer is required to create a call');
        if (body.coverageOverride && !body.coverageOverrideReason?.trim()) {
          throw new BadRequestError('Coverage override reason is required');
        }
      }

      const financials = recalculateCallFinancials(
        body.lineItems,
        body.discountType,
        body.discountValue,
        body.adjustmentAmount,
      );

      const branchGrant = getAuthorizedBranch(req)!;
      const canOverridePricing = branchGrant.permissions.some(p => p === '*' || p === 'admin:write' || p === 'masters:write');

      const result = await prisma.$transaction(async tx => {
        if (body.priceBookId != null && !await tx.priceBook.findFirst({
          where: { id: body.priceBookId, branchId, isActive: true }, select: { id: true },
        })) throw new BadRequestError('Select an active price book for this branch');
        const activeRates = await tx.chargeRate.findMany({ where: { branchId, isActive: true } });
        const rateByCode = new Map<string, typeof activeRates[number]>();
        const rateByName = new Map<string, typeof activeRates[number]>();
        for (const r of activeRates) {
          if (r.itemCode) rateByCode.set(r.itemCode.trim().toLowerCase(), r);
          rateByName.set(r.name.trim().toLowerCase(), r);
        }

        const linePricingMeta = body.lineItems.map(l => {
          const matched =
            (l.itemCode ? rateByCode.get(l.itemCode.trim().toLowerCase()) : undefined)
            ?? rateByName.get(l.itemName.trim().toLowerCase());
          const catalogConfigured = Boolean(matched && (Number(matched.rate) > 0 || matched.isZeroAuthorized));
          const catalogRate = matched ? Number(matched.rate) : 0;
          const isManualOverride = catalogConfigured
            ? Math.abs(l.unitRate - catalogRate) > 0.005
            : l.unitRate > 0;

          if (isManualOverride) {
            if (!canOverridePricing) {
              throw new ForbiddenError('Price override requires Rate Card / Master write permission');
            }
            if (!l.overrideReason.trim()) {
              throw new BadRequestError(`Price override reason is required for "${l.itemName}"`);
            }
            return { pricingStatus: 'manual_override' as const, overrideReason: l.overrideReason.trim() };
          }
          if (catalogConfigured) {
            return {
              pricingStatus: Number(matched!.rate) > 0 ? ('configured' as const) : ('zero_authorized' as const),
              overrideReason: '',
            };
          }
          return { pricingStatus: 'missing' as const, overrideReason: '' };
        });

        const customer = body.customerId
          ? await tx.customer.findFirst({ where: { id: body.customerId, branchId, isDeleted: false } })
          : null;
        if (body.customerId && !customer) throw new NotFoundError('Selected customer not found in active branch');

        const site = body.siteId
          ? await tx.site.findFirst({ where: { id: body.siteId, branchId, isDeleted: false } })
          : null;

        if (body.siteId && (!site || site.customerId !== customer?.id)) throw new BadRequestError('Select a site belonging to this company');
        if (body.contactId && (!customer || !await tx.contact.findFirst({
          where: { id: body.contactId, branchId, customerId: customer.id, isDeleted: false },
        }))) throw new BadRequestError('Select a contact belonging to this company');
        if (body.categoryId && !await tx.ticketCategory.findFirst({
          where: { id: body.categoryId, branchId, isDeleted: false, isActive: true },
        })) throw new BadRequestError('Select an active category');
        const assets = new Set([...body.assetIds, ...body.serviceTasks.flatMap(t => t.assetId ? [t.assetId] : [])]);
        if (assets.size && (!customer || await tx.asset.count({
          where: { branchId, customerId: customer.id, siteId: site?.id, id: { in: [...assets] }, isDeleted: false },
        }) !== assets.size)) throw new BadRequestError('Check the company and site for every selected asset');

        let coverageResult = { coverageType: 'Chargeable', amcContractId: null as bigint | null };
        if (body.mode === 'create' && customer && site && body.categoryId) {
          const cov = await evaluateTicketCoverage(tx as unknown as PrismaClient, {
            branchId,
            customerId: customer.id,
            siteId: site.id,
            categoryId: body.categoryId,
            assetIds: body.assetIds,
          });
          coverageResult = {
            coverageType: body.coverageOverride || cov.chargeType,
            amcContractId: cov.matchedContractId ? BigInt(cov.matchedContractId) : null,
          };
        } else if (body.coverageOverride) {
          coverageResult = { coverageType: body.coverageOverride, amcContractId: null };
        }

        const isChargeableCall = coverageResult.coverageType === 'Chargeable';
        if (body.mode === 'create' && (body.chargeType === 'Free (AMC)' || body.chargeType === 'Free (Warranty)')) {
          const expected = body.chargeType === 'Free (AMC)' ? 'AMC' : 'Warranty';
          if (coverageResult.coverageType.replace(/^Free /, '') !== expected)
            throw new BadRequestError('Free charge type requires matching coverage');
        }
        if (body.mode === 'create' && isChargeableCall) {
          const unresolvedIdx = linePricingMeta.findIndex(m => m.pricingStatus === 'missing');
          if (unresolvedIdx >= 0) {
            const unresolvedName = body.lineItems[unresolvedIdx]?.itemName ?? 'line item';
            throw new BadRequestError(
              `Cannot finalize chargeable call with unresolved pricing for "${unresolvedName}". Configure Rate Card pricing, authorize a price override with reason, or save as Draft.`,
            );
          }
        }

        let slaPreview: Awaited<ReturnType<typeof previewSlaDeadlines>> | null = null;
        if (body.mode === 'create') {
          try {
            slaPreview = await previewSlaDeadlines(tx as unknown as PrismaClient, {
              branchId,
              priority: mappedPriority,
            });
          } catch (err) {
            if (!(err instanceof NotFoundError)) throw err;
          }
        }

        if (body.draftLocalId) {
          await tx.$queryRaw`SELECT id FROM "Ticket" WHERE "branchId" = ${branchId} AND "localId" = ${body.draftLocalId} FOR UPDATE`;
        }
        const existingDraft = body.draftLocalId
          ? await tx.ticket.findFirst({ where: { branchId, ...ticketScope(req), localId: body.draftLocalId, isDeleted: false } })
          : null;

        if (body.draftLocalId && !existingDraft) throw new NotFoundError('Draft not found');
        if (existingDraft && existingDraft.localStatus !== 'Draft' && existingDraft.localStatus !== 'draft') {
          throw new ConflictError('This call has already been created and cannot be resubmitted');
        }

        // The form keeps one batch across retries. Serialize only submissions of that
        // batch and keep the existing draft ID when promoting a saved draft.
        let localId = existingDraft?.localId ?? generateLocalTicketId();
        if (!existingDraft && body.batchId) {
          const digest = createHash('sha256').update(`${branchId}:${actor.userId}:${body.batchId}`).digest('hex');
          localId = 'LOCAL-' + digest.slice(0, 32);
          await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${localId}, 0))`;
          if (await tx.ticket.findUnique({ where: { localId }, select: { id: true } })) {
            throw new ConflictError('This form has already been submitted. Check Tickets before creating another call.');
          }
        }
        let ticketNumber = existingDraft?.ticketNumber ?? null;
        if (body.mode === 'create' && !ticketNumber) {
          const now = new Date();
          const scopeKey = `TKT-${String(now.getUTCFullYear()).slice(-2)}${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
          const rows = await tx.$queryRaw<Array<{ last_value: bigint }>>`
            INSERT INTO "number_sequences" ("branch_id", "scope_key", "last_value", "updated_at")
            VALUES (${branchId}, ${scopeKey}, 1, NOW())
            ON CONFLICT ("branch_id", "scope_key")
            DO UPDATE SET "last_value" = "number_sequences"."last_value" + 1, "updated_at" = NOW()
            RETURNING "last_value"
          `;
          ticketNumber = `${scopeKey}-${String(Number(rows[0]!.last_value)).padStart(4, '0')}`;
        }

        const ticketData = {
          branchId,
          summary: body.summary || '(Draft Call)',
          subject: (body.summary || '(Draft Call)').slice(0, 120),
          localStatus: body.mode === 'draft' ? 'draft' : 'New',
          zohoStatus: body.mode === 'draft' ? 'draft' : 'synced',
          priority: mappedPriority,
          callType: body.callType,
          dueDate: body.dueDate ? new Date(`${body.dueDate}T00:00:00.000Z`) : null,
          source: body.source,
          customerId: customer?.id ?? null,
          legacyCompanyId: customer?.id.toString() ?? null,
          companyName: customer?.name ?? '',
          rawPayload: JSON.stringify({
            ticket_id: ticketNumber ?? localId,
            company: customer?.name ?? '',
            company_id: customer?.id.toString() ?? '',
            summary: body.summary || '(Draft Call)',
            description: body.description,
            priority: mappedPriority,
            service: financials.lines[0]?.itemName ?? '',
            phone: body.phone,
            email: body.email,
            agent: body.agentName,
            chargeType: body.chargeType, createServiceCall: body.createServiceCall,
            coverageOverride: body.coverageOverride, batchId: body.batchId,
          }),
          contactId: body.contactId ?? null,
          contactName: body.contactName,
          email: body.email,
          phone: body.phone,
          mobile: body.mobile,
          assignedAgentId: body.assignedAgentId ?? null,
          agent: body.agentName,
          serviceSiteId: site?.id ?? null,
          categoryId: body.categoryId ?? null,
          coverageType: coverageResult.coverageType,
          coverageOverrideReason: body.coverageOverrideReason ?? null,
          coverageOverriddenBy: body.coverageOverride ? actor.userId : null,
          contractId: coverageResult.amcContractId,
          territoryName: body.territoryName || site?.zone || '',
          addressText: body.serviceAddressText || site?.address || customer?.defaultAddressText || '',
          billingAddressText: body.billingAddressText || customer?.defaultAddressText || '',
          placeOfSupply: body.placeOfSupply,
          preferredDate1: body.preferredDate1 ? new Date(`${body.preferredDate1}T00:00:00.000Z`) : null,
          preferredDate2: body.preferredDate2 ? new Date(`${body.preferredDate2}T00:00:00.000Z`) : null,
          preferredTime: body.preferredTime,
          preferenceNote: body.preferenceNote,
          description: body.description,
          device: body.device,
          diagnostics: JSON.stringify(body.diagnostics),
          whatsappCustomer: body.whatsappCustomer,
          whatsappFeedback: body.whatsappFeedback,
          additionalNotes: body.additionalNotes,
          priceBookId: body.priceBookId ?? null,
          subtotalAmount: new Prisma.Decimal(financials.subtotalAmount.toFixed(2)),
          taxAmount: new Prisma.Decimal(financials.taxAmount.toFixed(2)),
          discountType: body.discountType,
          discountValue: new Prisma.Decimal(body.discountValue.toFixed(2)),
          discountAmount: new Prisma.Decimal(financials.discountAmount.toFixed(2)),
          adjustmentAmount: new Prisma.Decimal(financials.adjustmentAmount.toFixed(2)),
          grandTotal: new Prisma.Decimal(financials.grandTotal.toFixed(2)),
          quotedCharge: new Prisma.Decimal(financials.grandTotal.toFixed(2)),
          ticketNumber,
          ticketNo: ticketNumber,
          slaPolicyId: slaPreview?.policyId ? BigInt(slaPreview.policyId) : null,
          responseDueAt: slaPreview?.responseDueAt ?? null,
          resolutionDueAt: slaPreview?.resolutionDueAt ?? null,
          createdAtUtc: existingDraft?.createdAtUtc ?? new Date(),
          updatedBy: actor.userId,
          createdBy: existingDraft?.createdBy ?? actor.userId,
        };

        const ticket = existingDraft
          ? await tx.ticket.update({ where: { id: existingDraft.id }, data: ticketData })
          : await tx.ticket.create({ data: { localId, ...ticketData } });

        // Replace child lines/tasks/assets/diagnostics cleanly
        await tx.ticketLineItem.deleteMany({ where: { ticketId: ticket.id } });
        if (financials.lines.length > 0) {
          await tx.ticketLineItem.createMany({
            data: financials.lines.map(l => ({
              branchId,
              ticketId: ticket.id,
              lineKind: l.lineKind,
              itemCode: l.itemCode,
              itemName: l.itemName,
              description: l.description,
              unit: l.unit,
              qty: new Prisma.Decimal(l.qty.toFixed(2)),
              unitRate: new Prisma.Decimal(l.unitRate.toFixed(2)),
              taxRate: new Prisma.Decimal(l.taxRate.toFixed(2)),
              discountPct: new Prisma.Decimal(l.discountPct.toFixed(2)),
              lineSubtotal: new Prisma.Decimal(l.lineSubtotal.toFixed(2)),
              lineTax: new Prisma.Decimal(l.lineTax.toFixed(2)),
              lineTotal: new Prisma.Decimal(l.lineTotal.toFixed(2)),
              pricingStatus: linePricingMeta[l.sortOrder]?.pricingStatus ?? 'configured',
              overrideReason: linePricingMeta[l.sortOrder]?.overrideReason ?? '',
              sortOrder: l.sortOrder,
            })),
          });
        }
        if (linePricingMeta.some(m => m.pricingStatus === 'manual_override')) {
          await recordAuditEvent(tx as unknown as PrismaClient, {
            branchId,
            action: 'create_call.price_override',
            actorRef: actor.actorRef,
            subjectRef: ticketNumber ?? localId,
            outcome: 'succeeded',
          });
        }

        await tx.ticketServiceTask.deleteMany({ where: { ticketId: ticket.id } });
        if (body.serviceTasks.length > 0) {
          await tx.ticketServiceTask.createMany({
            data: body.serviceTasks.map((t, idx) => ({
              branchId,
              ticketId: ticket.id,
              title: t.title,
              instructions: t.instructions,
              assetId: t.assetId ?? null,
              serviceRef: t.serviceRef,
              sortOrder: idx,
            })),
          });
        }

        await tx.ticketAsset.deleteMany({ where: { ticketId: ticket.id } });
        if (body.assetIds.length > 0) {
          await tx.ticketAsset.createMany({
            data: [...new Set(body.assetIds.map(String))].map(aid => ({
              branchId,
              ticketId: ticket.id,
              assetId: BigInt(aid),
            })),
          });
        }

        await tx.diagnosticResponse.deleteMany({ where: { ticketId: ticket.id } });
        if (body.diagnostics.length > 0) {
          await tx.diagnosticResponse.createMany({
            data: body.diagnostics.map((d, idx) => ({
              branchId,
              ticketId: ticket.id,
              position: idx + 1,
              question: d.question,
              answer: d.answer,
            })),
          });
        }

        if (body.batchId) {
          await tx.attachment.updateMany({
            where: { branchId, batchId: body.batchId },
            data: { ticketId: ticket.id },
          });
        }

        await tx.ticketHistory.create({
          data: {
            branchId,
            ticketId: ticket.id,
            kind: body.mode === 'draft' ? 'draft_saved' : 'call_created',
            activityType: 'System',
            fromStatus: existingDraft?.localStatus ?? null,
            toStatus: ticket.localStatus,
            note: body.mode === 'draft' ? 'Saved Create Call draft' : `Created call ${ticketNumber}`,
            actorRef: actor.actorRef,
            userId: actor.userId,
            atUtc: new Date(),
          },
        });

        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: body.mode === 'draft' ? 'create_call.draft' : 'create_call.submit',
          actorRef: actor.actorRef,
          subjectRef: ticketNumber ?? ticket.localId,
          outcome: 'succeeded',
        });

        let serviceCall: Awaited<ReturnType<typeof createServiceCallInTransaction>> | null = null;
        if (body.mode === 'create' && body.createServiceCall && body.customerId && body.siteId && body.categoryId) {
          serviceCall = await createServiceCallInTransaction(tx, {
            branchId,
            callType: body.callType === 'AMC' ? 'AMC Visit' : body.callType === 'Installation' ? 'Installation' : 'Complaint',
            ticketId: ticket.id,
            customerId: body.customerId,
            siteId: body.siteId,
            contactId: body.contactId ?? null,
            categoryId: body.categoryId,
            subject: body.summary.slice(0, 120),
            description: body.description,
            priority: mappedPriority,
            ...visitTerms(ticket),
            amcId: ticket.contractId,
            actorId: actor.userId,
            actorRef: actor.actorRef,
          });

          if (body.assignedFieldEngineerId) {
            serviceCall = await scheduleInTransaction(tx, {
              branchId,
              callId: serviceCall.id,
              engineerIds: [body.assignedFieldEngineerId],
              scheduledDate: body.preferredDate1 ?? istDateString(),
              actorId: actor.userId,
              actorRef: actor.actorRef,
            });
          }
        }
        return { ticket, serviceCall };
      });

      res.status(body.mode === 'draft' ? 200 : 201).json(serializeJson({
        ticket: result.ticket,
        financials,
        serviceCall: result.serviceCall,
      }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
