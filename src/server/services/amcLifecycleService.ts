import type { PrismaClient } from '../../generated/prisma/client.ts';
import { BadRequestError, ConflictError, NotFoundError } from '../errors.ts';
import { istDateString } from '../utils/calendar.ts';
import { nextSequenceCode } from '../utils/sequences.ts';
import { recordAuditEvent } from '../authorize.ts';

export type DerivedAmcStatus = 'Draft' | 'Upcoming' | 'Active' | 'Expiring' | 'Expired' | 'Renewed';

const DAY_MS = 86_400_000;

function toIsoDate(d: Date | string | null | undefined): string {
  if (!d) return '';
  if (typeof d === 'string') return d.slice(0, 10);
  return d.toISOString().slice(0, 10);
}

function daysBetweenIso(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / DAY_MS);
}

function addDaysIso(iso: string, days: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function computeAmcStatus(
  c: {
    isDraft?: boolean | null;
    renewedById?: bigint | null;
    startDate?: Date | string | null;
    endDate?: Date | string | null;
    renewalAlertDays?: number | null;
  },
  todayIso = istDateString(),
): { status: DerivedAmcStatus; daysLeft: number } {
  if (c.isDraft) return { status: 'Draft', daysLeft: 0 };
  if (c.renewedById) return { status: 'Renewed', daysLeft: 0 };
  const start = toIsoDate(c.startDate);
  const end = toIsoDate(c.endDate);
  if (!start || !end) return { status: 'Draft', daysLeft: 0 };
  if (todayIso < start) return { status: 'Upcoming', daysLeft: Math.max(0, daysBetweenIso(todayIso, end)) };
  if (todayIso > end) return { status: 'Expired', daysLeft: 0 };
  const left = Math.max(0, daysBetweenIso(todayIso, end));
  const alertDays = c.renewalAlertDays ?? 30;
  return { status: left <= alertDays ? 'Expiring' : 'Active', daysLeft: left };
}

export async function assertNoOverlappingAmc(
  prisma: Pick<PrismaClient, 'contract'>,
  params: {
    branchId: bigint;
    customerId: bigint;
    excludeContractId?: bigint;
    startDate: Date;
    endDate: Date;
    siteIds: bigint[];
    categories: string[];
  },
): Promise<void> {
  if (params.siteIds.length === 0 || params.categories.length === 0) return;
  const overlapping = await prisma.contract.findFirst({
    where: {
      branchId: params.branchId,
      customerId: params.customerId,
      isDeleted: false,
      isDraft: false,
      renewedById: null,
      ...(params.excludeContractId ? { id: { not: params.excludeContractId } } : {}),
      startDate: { lte: params.endDate },
      endDate: { gte: params.startDate },
      amcContractSites: { some: { siteId: { in: params.siteIds } } },
      amcContractCategories: { some: { category: { in: params.categories } } },
    },
    select: { id: true, contractCode: true },
  });
  if (overlapping) {
    throw new ConflictError(
      `Contract dates overlap with ${overlapping.contractCode ?? `#${overlapping.id.toString()}`} covering the same site and category`,
    );
  }
}

export async function assertLinkedAssetsStayCovered(
  prisma: Pick<PrismaClient, 'asset'>,
  params: {
    branchId: bigint;
    contractId: bigint;
    siteIds: bigint[];
    categories: string[];
  },
): Promise<void> {
  const uncoveredCount = await prisma.asset.count({
    where: {
      branchId: params.branchId,
      contractId: params.contractId,
      isDeleted: false,
      OR: [
        { siteId: { notIn: params.siteIds.length ? params.siteIds : [-1n] } },
        { category: { notIn: params.categories.length ? params.categories : ['__NONE__'] } },
      ],
    },
  });
  if (uncoveredCount > 0) {
    throw new ConflictError(
      `${uncoveredCount} linked asset(s) are at a site or category being removed; unlink or reassign them first`,
    );
  }
}

export async function renewAmcContract(
  prisma: PrismaClient,
  params: {
    branchId: bigint;
    contractId: bigint;
    actorId: bigint | null;
    actorRef: string;
    todayIso?: string;
  },
) {
  const todayIso = params.todayIso ?? istDateString();
  return prisma.$transaction(async tx => {
    const existing = await tx.contract.findFirst({
      where: { id: params.contractId, branchId: params.branchId, isDeleted: false },
      include: { amcContractSites: true, amcContractCategories: true },
    });
    if (!existing) throw new NotFoundError('AMC contract not found');
    if (existing.isDraft) throw new ConflictError('A Draft contract cannot be renewed; activate it first');
    if (existing.renewedById) throw new ConflictError('This contract has already been renewed');

    const existingDraftRenewal = await tx.contract.findFirst({
      where: { branchId: params.branchId, renewedFromId: existing.id, isDeleted: false },
      select: { id: true, contractCode: true },
    });
    if (existingDraftRenewal) {
      throw new ConflictError(`A renewal draft already exists (${existingDraftRenewal.contractCode ?? existingDraftRenewal.id.toString()})`);
    }

    const startIso = toIsoDate(existing.startDate) || todayIso;
    const endIso = toIsoDate(existing.endDate) || todayIso;
    const durationDays = Math.max(0, daysBetweenIso(startIso, endIso));
    const nextStartIso = addDaysIso(endIso, 1);
    const nextEndIso = addDaysIso(nextStartIso, durationDays);

    const seq = await nextSequenceCode(tx, params.branchId, 'amc', { now: new Date() });
    const draft = await tx.contract.create({
      data: {
        branchId: params.branchId,
        customerId: existing.customerId,
        contractCode: seq.code,
        kind: existing.kind,
        startDate: new Date(`${nextStartIso}T00:00:00Z`),
        endDate: new Date(`${nextEndIso}T00:00:00Z`),
        status: 'Draft',
        isDraft: true,
        renewedFromId: existing.id,
        title: existing.title,
        companyName: existing.companyName,
        contactName: existing.contactName,
        phone: existing.phone,
        value: existing.value,
        notes: existing.notes,
        coveredProducts: existing.coveredProducts,
        slaPolicyId: existing.slaPolicyId,
        billingCycle: existing.billingCycle,
        pmVisitsPerYear: existing.pmVisitsPerYear,
        partsCovered: existing.partsCovered,
        renewalAlertDays: existing.renewalAlertDays,
        createdAtUtc: new Date(),
        createdBy: params.actorId,
        updatedBy: params.actorId,
      },
    });

    if (existing.amcContractSites.length > 0) {
      await tx.amcContractSite.createMany({
        data: existing.amcContractSites.map(s => ({ branchId: params.branchId, contractId: draft.id, siteId: s.siteId })),
      });
    }
    if (existing.amcContractCategories.length > 0) {
      await tx.amcContractCategory.createMany({
        data: existing.amcContractCategories.map(c => ({ branchId: params.branchId, contractId: draft.id, category: c.category })),
      });
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: params.branchId,
      action: 'amc.renew_draft',
      actorRef: params.actorRef,
      subjectRef: `${existing.contractCode ?? existing.id.toString()}->${draft.contractCode}`,
      outcome: 'succeeded',
    });

    return { draft, ...computeAmcStatus(draft, todayIso) };
  });
}

export async function activateAmcContract(
  prisma: PrismaClient,
  params: {
    branchId: bigint;
    contractId: bigint;
    actorId: bigint | null;
    actorRef: string;
    todayIso?: string;
  },
) {
  const todayIso = params.todayIso ?? istDateString();
  return prisma.$transaction(async tx => {
    const contract = await tx.contract.findFirst({
      where: { id: params.contractId, branchId: params.branchId, isDeleted: false },
      include: { amcContractSites: true, amcContractCategories: true },
    });
    if (!contract) throw new NotFoundError('AMC contract not found');
    if (!contract.isDraft) throw new ConflictError('Only Draft contracts can be activated');
    if (!contract.customerId || !contract.startDate || !contract.endDate) {
      throw new BadRequestError('Customer, start date, and end date are required to activate an AMC contract');
    }

    const siteIds = contract.amcContractSites.map(s => s.siteId);
    const categories = contract.amcContractCategories.map(c => c.category);
    if (siteIds.length === 0 || categories.length === 0) {
      throw new BadRequestError('At least one covered site and one covered category are required');
    }

    await assertNoOverlappingAmc(tx, {
      branchId: params.branchId,
      customerId: contract.customerId,
      excludeContractId: contract.id,
      startDate: contract.startDate,
      endDate: contract.endDate,
      siteIds,
      categories,
    });

    const derived = computeAmcStatus({ ...contract, isDraft: false }, todayIso);
    const updated = await tx.contract.update({
      where: { id: contract.id },
      data: {
        isDraft: false,
        status: derived.status,
        updatedBy: params.actorId,
      },
    });

    let transferredAssets = 0;
    if (contract.renewedFromId) {
      await tx.contract.updateMany({
        where: { id: contract.renewedFromId, branchId: params.branchId, isDeleted: false },
        data: { renewedById: contract.id, status: 'Renewed', updatedBy: params.actorId },
      });

      const moveRes = await tx.asset.updateMany({
        where: {
          branchId: params.branchId,
          contractId: contract.renewedFromId,
          siteId: { in: siteIds },
          category: { in: categories },
          isDeleted: false,
        },
        data: { contractId: contract.id, updatedBy: params.actorId },
      });
      transferredAssets = moveRes.count;
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: params.branchId,
      action: 'amc.activate',
      actorRef: params.actorRef,
      subjectRef: `${updated.contractCode ?? updated.id.toString()}:transferred=${transferredAssets}`,
      outcome: 'succeeded',
    });

    return { contract: updated, transferredAssets, ...derived };
  });
}

export async function linkMatchingAssetsToAmc(
  prisma: PrismaClient,
  params: {
    branchId: bigint;
    contractId: bigint;
    actorId: bigint | null;
    actorRef: string;
    todayIso?: string;
  },
) {
  const todayIso = params.todayIso ?? istDateString();
  return prisma.$transaction(async tx => {
    const contract = await tx.contract.findFirst({
      where: { id: params.contractId, branchId: params.branchId, isDeleted: false },
      include: { amcContractSites: true, amcContractCategories: true },
    });
    if (!contract) throw new NotFoundError('AMC contract not found');
    const { status } = computeAmcStatus(contract, todayIso);
    if (status === 'Draft' || status === 'Expired' || status === 'Renewed') {
      throw new ConflictError(`Assets can only be linked to an in-force contract (current status: ${status})`);
    }

    const siteIds = contract.amcContractSites.map(s => s.siteId);
    const categories = contract.amcContractCategories.map(c => c.category);
    if (!contract.customerId || siteIds.length === 0 || categories.length === 0) {
      return { linkedCount: 0 };
    }

    const res = await tx.asset.updateMany({
      where: {
        branchId: params.branchId,
        customerId: contract.customerId,
        siteId: { in: siteIds },
        category: { in: categories },
        contractId: null,
        isDeleted: false,
        status: { notIn: ['Scrapped', 'Replaced'] },
      },
      data: { contractId: contract.id, updatedBy: params.actorId },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: params.branchId,
      action: 'amc.link_assets',
      actorRef: params.actorRef,
      subjectRef: `${contract.contractCode ?? contract.id.toString()}:linked=${res.count}`,
      outcome: 'succeeded',
    });

    return { linkedCount: res.count };
  });
}
