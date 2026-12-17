import type { Request, RequestHandler } from 'express';
import type { PrismaClient, Prisma } from '../generated/prisma/client.ts';
import { getAuthContext, type BranchGrantContext } from './auth.ts';
import { BadRequestError, ForbiddenError, UnauthorizedError } from './errors.ts';

const positiveBigIntId = /^[1-9]\d{0,18}$/;

export function resolveRequestedBranchId(req: Request): string {
  const fromHeader = req.get('x-branch-id')?.trim();
  const fromParam = typeof req.params.branchId === 'string' ? req.params.branchId.trim() : undefined;
  const fromQuery = typeof req.query.branchId === 'string' ? req.query.branchId.trim() : undefined;

  const candidates = [fromHeader, fromParam, fromQuery].filter((v): v is string => Boolean(v));
  if (!candidates.length) {
    throw new BadRequestError('Explicit branchId (X-Branch-Id header or branchId parameter) is required');
  }
  const unique = new Set(candidates);
  if (unique.size > 1) {
    throw new BadRequestError('Conflicting branchId values across request header/parameters');
  }
  const branchId = candidates[0];
  if (!positiveBigIntId.test(branchId)) {
    throw new BadRequestError('Invalid branchId format');
  }
  return branchId;
}

export function ticketScope(req: Request): Pick<Prisma.TicketWhereInput, 'AND'> {
  if (getAuthorizedBranch(req)?.roleCode !== 'Support Agent') return {};
  const userId = BigInt(getAuthContext(req)!.userId);
  return { AND: [{ OR: [{ createdBy: userId }, { assignedAgentId: userId }] }] };
}

export function getAuthorizedBranch(req: Request): BranchGrantContext | undefined {
  return (req as unknown as { authorizedBranch?: BranchGrantContext }).authorizedBranch;
}

/**
 * Enforces explicit branch-scoped RBAC.
 * Never infers branch ownership or role grants from customer names, engineer names, or external record owners.
 */
export function requireBranchAccess(requiredPermission?: string): RequestHandler {
  return (req, _res, next) => {
    const auth = getAuthContext(req);
    if (!auth) {
      next(new UnauthorizedError());
      return;
    }

    const branchId = resolveRequestedBranchId(req);
    const matchingGrants = auth.grants.filter(g => g.branchId === branchId);
    if (!matchingGrants.length) {
      next(new ForbiddenError('No active grant for the requested branch'));
      return;
    }

    const role = matchingGrants[0]!.roleCode.toLowerCase();
    const path = req.path.toLowerCase().replace(/\/$/, '');
    if (role === 'engineer' && !/^\/api\/(?:travel\/claims\/\d+\/adjust|my-jobs(?:\/performance)?|app-notifications(?:\/read)?|options|service-reports(?:\/.*)?|service-history\/.*|calls\/\d+(?:\/job-action)?|maps\/(?:my-locations|sites\/\d+\/device-location|calls\/\d+\/(?:on-the-way|reached)))$/.test(path)) {
      return next(new ForbiddenError('Assigned field work only.'));
    }
    if (role === 'director' && !['GET', 'HEAD'].includes(req.method) && !/^\/api\/(?:app-notifications|notifications\/\d+)\/read$/.test(path)) {
      return next(new ForbiddenError('Read-only access.'));
    }
    if (requiredPermission) {
      const permitted = matchingGrants.find(g =>
        g.permissions.includes(requiredPermission) || g.permissions.includes('*'),
      );
      if (!permitted) {
        next(new ForbiddenError(`Missing permission ${requiredPermission} for the requested branch`));
        return;
      }
      (req as unknown as { authorizedBranch: BranchGrantContext }).authorizedBranch = permitted;
    } else {
      (req as unknown as { authorizedBranch: BranchGrantContext }).authorizedBranch = matchingGrants[0];
    }

    next();
  };
}

export async function recordAuditEvent(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    action: string;
    actorRef: string | null;
    subjectRef: string;
    outcome: 'allowed' | 'denied' | 'succeeded' | 'failed';
    metadata?: Prisma.InputJsonValue;
  },
) {
  await prisma.auditEvent.create({
    data: {
      branchId: input.branchId,
      action: input.action,
      actorRef: input.actorRef,
      subjectRef: input.subjectRef,
      outcome: input.outcome,
      metadata: input.metadata,
      occurredAt: new Date(),
    },
  });
}
