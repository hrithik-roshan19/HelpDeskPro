import type { Prisma } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import type { PrismaClient } from '../../generated/prisma/client.ts';

export type AuditActor = {
  userId: bigint | null;
  actorRef: string;
};

export function activeBranchFilter(branchId: bigint) {
  return { branchId, isDeleted: false } as const;
}

export function createAuditFields(actorId: bigint | null) {
  return {
    createdBy: actorId,
    updatedBy: actorId,
    isDeleted: false,
  };
}

export function updateAuditFields(actorId: bigint | null) {
  return {
    updatedBy: actorId,
  };
}

export async function softDeleteTicket(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    ticketId: bigint;
    actor: AuditActor;
    reason?: string;
  },
): Promise<{ deleted: boolean }> {
  return prisma.$transaction(async tx => {
    const existing = await tx.ticket.findFirst({
      where: { id: input.ticketId, branchId: input.branchId, isDeleted: false },
      select: { id: true, localId: true, ticketNumber: true },
    });
    if (!existing) {
      return { deleted: false };
    }
    await tx.ticket.update({
      where: { id: existing.id },
      data: {
        isDeleted: true,
        updatedBy: input.actor.userId,
      },
    });
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'ticket.soft_delete',
      actorRef: input.actor.actorRef,
      subjectRef: existing.ticketNumber ?? existing.localId,
      outcome: 'succeeded',
      metadata: {
        ticketId: existing.id.toString(),
        reason: input.reason ?? null,
      } as Prisma.InputJsonValue,
    });
    return { deleted: true };
  });
}
