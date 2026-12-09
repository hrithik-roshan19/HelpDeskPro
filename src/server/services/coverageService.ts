import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';
import { istDateString } from '../utils/calendar.ts';

export type CoverageType = 'Free Warranty' | 'Free AMC' | 'Chargeable';

export type CoverageEvaluationResult = {
  chargeType: CoverageType;
  matchedAssetId: string | null;
  matchedAssetCode: string | null;
  matchedContractId: string | null;
  matchedContractCode: string | null;
  coverageReason: string;
  expiryDate: string | null;
  partsCovered: boolean;
  slaPolicyId: string | null;
  visitingCharge: string;
  quotedCharge: string;
  serviceCharge: string;
  evaluatedAt: string;
};

export function toDecimalString(val: string | number | Prisma.Decimal | null | undefined, fallback = '0.00'): string {
  if (val === null || val === undefined || val === '') return fallback;
  const dec = new Prisma.Decimal(val);
  if (dec.isNegative()) {
    throw new BadRequestError('Charge amounts cannot be negative');
  }
  return dec.toFixed(2);
}

export async function evaluateTicketCoverage(
  tx: PrismaClient | Prisma.TransactionClient,
  input: {
    branchId: bigint;
    customerId: bigint;
    siteId: bigint;
    categoryId: bigint;
    assetIds?: bigint[];
    visitingCharge?: string | number | null;
    quotedCharge?: string | number | null;
    serviceCharge?: string | number | null;
    now?: Date;
  },
): Promise<CoverageEvaluationResult> {
  const now = input.now ?? new Date();
  const todayIst = istDateString(now);
  const todayDate = new Date(`${todayIst}T00:00:00.000Z`);

  // 1. Applicable Asset Warranty (Priority 1)
  if (input.assetIds && input.assetIds.length > 0) {
    const assets = await tx.asset.findMany({
      where: {
        branchId: input.branchId,
        id: { in: input.assetIds },
        siteId: input.siteId,
        customerId: input.customerId,
        isDeleted: false,
      },
      orderBy: { id: 'asc' },
    });

    const warrantyAsset = assets.find(a => a.warrantyEnd && a.warrantyEnd >= todayDate);
    if (warrantyAsset) {
      return {
        chargeType: 'Free Warranty',
        matchedAssetId: warrantyAsset.id.toString(),
        matchedAssetCode: warrantyAsset.assetCode ?? `AST-${warrantyAsset.id.toString()}`,
        matchedContractId: null,
        matchedContractCode: null,
        coverageReason: `Asset ${warrantyAsset.assetCode ?? warrantyAsset.label} is under manufacturer/vendor warranty until ${warrantyAsset.warrantyEnd!.toISOString().slice(0, 10)}`,
        expiryDate: warrantyAsset.warrantyEnd!.toISOString().slice(0, 10),
        partsCovered: true,
        slaPolicyId: null,
        visitingCharge: '0.00',
        quotedCharge: '0.00',
        serviceCharge: '0.00',
        evaluatedAt: now.toISOString(),
      };
    }
  }

  // 2. Applicable Active AMC Contract (Priority 2: Customer + Site + Valid Dates + Covered Category)
  const category = await tx.ticketCategory.findFirst({
    where: { branchId: input.branchId, id: input.categoryId, isDeleted: false },
    include: { parent: { select: { name: true } } },
  });
  const categoryNames = new Set<string>();
  if (category?.name) categoryNames.add(category.name);
  if (category?.parent?.name) categoryNames.add(category.parent.name);

  if (categoryNames.size > 0) {
    const contracts = await tx.contract.findMany({
      where: {
        branchId: input.branchId,
        customerId: input.customerId,
        isDeleted: false,
        status: { in: ['Active', 'Expiring', 'active', 'expiring_soon'] },
        startDate: { lte: todayDate },
        endDate: { gte: todayDate },
        amcContractSites: { some: { branchId: input.branchId, siteId: input.siteId } },
        amcContractCategories: { some: { branchId: input.branchId, category: { in: [...categoryNames] } } },
      },
      orderBy: { endDate: 'desc' },
      take: 1,
    });

    const matchedAmc = contracts[0];
    if (matchedAmc) {
      return {
        chargeType: 'Free AMC',
        matchedAssetId: null,
        matchedAssetCode: null,
        matchedContractId: matchedAmc.id.toString(),
        matchedContractCode: matchedAmc.contractCode ?? `AMC-${matchedAmc.id.toString()}`,
        coverageReason: `Covered by active ${matchedAmc.kind} AMC ${matchedAmc.contractCode ?? matchedAmc.id.toString()} for site and category`,
        expiryDate: matchedAmc.endDate ? matchedAmc.endDate.toISOString().slice(0, 10) : null,
        partsCovered: matchedAmc.partsCovered,
        slaPolicyId: matchedAmc.slaPolicyId ? matchedAmc.slaPolicyId.toString() : null,
        visitingCharge: '0.00',
        quotedCharge: '0.00',
        serviceCharge: '0.00',
        evaluatedAt: now.toISOString(),
      };
    }
  }

  // 3. Chargeable Service (Priority 3)
  const visiting = toDecimalString(input.visitingCharge, '0.00');
  const quoted = toDecimalString(input.quotedCharge, '0.00');
  const service = toDecimalString(
    input.serviceCharge,
    new Prisma.Decimal(visiting).plus(new Prisma.Decimal(quoted)).toFixed(2),
  );

  return {
    chargeType: 'Chargeable',
    matchedAssetId: null,
    matchedAssetCode: null,
    matchedContractId: null,
    matchedContractCode: null,
    coverageReason: 'No active asset warranty or matching AMC contract for this site and category',
    expiryDate: null,
    partsCovered: false,
    slaPolicyId: null,
    visitingCharge: visiting,
    quotedCharge: quoted,
    serviceCharge: service,
    evaluatedAt: now.toISOString(),
  };
}

export async function overrideTicketCoverage(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    newCoverageType: CoverageType;
    overrideReason: string;
    visitingCharge?: string | number | null;
    quotedCharge?: string | number | null;
    serviceCharge?: string | number | null;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  if (!input.overrideReason.trim()) {
    throw new BadRequestError('Coverage override requires a mandatory reason');
  }

  return prisma.$transaction(async tx => {
    const ticket = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    if (ticket.localStatus === 'Closed') {
      throw new ConflictError('Closed tickets are immutable; coverage cannot be modified after closure');
    }

    const prevCoverage = ticket.coverageType ?? 'Chargeable';
    const isFree = input.newCoverageType !== 'Chargeable';
    const visiting = isFree ? '0.00' : toDecimalString(input.visitingCharge ?? ticket.visitingCharge, '0.00');
    const quoted = isFree ? '0.00' : toDecimalString(input.quotedCharge ?? ticket.quotedCharge, '0.00');
    const service = isFree
      ? '0.00'
      : toDecimalString(input.serviceCharge, new Prisma.Decimal(visiting).plus(quoted).toFixed(2));

    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        coverageType: input.newCoverageType,
        coverageOverrideReason: input.overrideReason.trim(),
        coverageOverriddenBy: input.actorId,
        visitingCharge: visiting,
        quotedCharge: quoted,
        serviceCharge: service,
        updatedBy: input.actorId,
      },
    });

    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'coverage_override',
        activityType: 'System',
        isPublic: false,
        userId: input.actorId,
        actorRef: input.actorRef,
        fromStatus: prevCoverage,
        toStatus: input.newCoverageType,
        note: `Coverage overridden from ${prevCoverage} to ${input.newCoverageType}: ${input.overrideReason.trim()}`,
        metadata: { prevCoverage, newCoverage: input.newCoverageType, reason: input.overrideReason.trim(), serviceCharge: service },
        atUtc: new Date(),
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'ticket.coverage_override',
      actorRef: input.actorRef,
      subjectRef: ticket.ticketNumber ?? ticket.localId,
      outcome: 'succeeded',
      metadata: { prevCoverage, newCoverage: input.newCoverageType, reason: input.overrideReason.trim() },
    });

    return updated;
  });
}

export async function updateTicketCharges(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    visitingCharge?: string | number | null;
    quotedCharge?: string | number | null;
    serviceCharge?: string | number | null;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  return prisma.$transaction(async tx => {
    const ticket = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
    });
    if (!ticket) throw new NotFoundError('Ticket not found');
    if (ticket.localStatus === 'Closed') {
      throw new ConflictError('Service charges are locked once a ticket is Closed');
    }

    const visiting = toDecimalString(input.visitingCharge ?? ticket.visitingCharge, '0.00');
    const quoted = toDecimalString(input.quotedCharge ?? ticket.quotedCharge, '0.00');
    const service = toDecimalString(
      input.serviceCharge,
      new Prisma.Decimal(visiting).plus(new Prisma.Decimal(quoted)).toFixed(2),
    );

    const updated = await tx.ticket.update({
      where: { id: ticket.id },
      data: {
        visitingCharge: visiting,
        quotedCharge: quoted,
        serviceCharge: service,
        updatedBy: input.actorId,
      },
    });

    await tx.ticketHistory.create({
      data: {
        branchId: input.branchId,
        ticketId: ticket.id,
        kind: 'charge_update',
        activityType: 'System',
        isPublic: false,
        userId: input.actorId,
        actorRef: input.actorRef,
        note: `Charges updated: visiting=${visiting}, quoted=${quoted}, service=${service}`,
        metadata: { visitingCharge: visiting, quotedCharge: quoted, serviceCharge: service },
        atUtc: new Date(),
      },
    });

    return updated;
  });
}
