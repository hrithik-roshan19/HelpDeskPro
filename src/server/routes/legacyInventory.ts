import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext } from '../auth.ts';
import { getAuthorizedBranch, requireBranchAccess } from '../authorize.ts';
import { NotImplementedParityError } from '../errors.ts';
import { validateBody, validateQuery } from '../validate.ts';

export const TICKET_STATUSES = {
  open: 'Open',
  in_progress: 'In progress',
  pending: 'Pending',
  completed: 'Completed',
  cancelled: 'Cancelled',
  closed: 'Closed',
} as const;

export type LegacyRouteEntry = {
  path: string;
  methods: ('GET' | 'POST')[];
  domain: string;
  auth: 'public_ui' | 'public_token' | 'branch_rbac';
  permission?: string;
  status: 'implemented' | 'pending_phase3';
};

export const LEGACY_ROUTE_INVENTORY: readonly LegacyRouteEntry[] = [
  { path: '/', methods: ['GET'], domain: 'ui', auth: 'public_ui', status: 'pending_phase3' },
  { path: '/index.php', methods: ['GET'], domain: 'ui', auth: 'public_ui', status: 'pending_phase3' },
  { path: '/submit_ticket.php', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:write', status: 'pending_phase3' },
  { path: '/tickets.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'pending_phase3' },
  { path: '/feedback', methods: ['GET'], domain: 'feedback', auth: 'public_token', status: 'pending_phase3' },
  { path: '/feedback-data.json', methods: ['GET'], domain: 'feedback', auth: 'public_token', status: 'pending_phase3' },
  { path: '/feedback-submit', methods: ['POST'], domain: 'feedback', auth: 'public_token', status: 'pending_phase3' },
  { path: '/feedback.json', methods: ['GET', 'POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:read', status: 'pending_phase3' },
  { path: '/fsm-feedback.json', methods: ['GET', 'POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:read', status: 'pending_phase3' },
  { path: '/feedback-record', methods: ['POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:write', status: 'pending_phase3' },
  { path: '/ticket-status', methods: ['GET', 'POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
  { path: '/ticket-delete', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:delete', status: 'pending_phase3' },
  { path: '/today.json', methods: ['GET'], domain: 'today', auth: 'branch_rbac', permission: 'tickets:read', status: 'pending_phase3' },
  { path: '/export.csv', methods: ['GET'], domain: 'reports', auth: 'branch_rbac', permission: 'reports:export', status: 'pending_phase3' },
  { path: '/sync-status.json', methods: ['POST'], domain: 'sync', auth: 'branch_rbac', permission: 'sync:trigger', status: 'pending_phase3' },
  { path: '/sync-status-state.json', methods: ['GET'], domain: 'sync', auth: 'branch_rbac', permission: 'sync:read', status: 'pending_phase3' },
  { path: '/duplicate-check.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'pending_phase3' },
  { path: '/charges.json', methods: ['GET', 'POST'], domain: 'charges', auth: 'branch_rbac', permission: 'charges:read', status: 'pending_phase3' },
  { path: '/amc.json', methods: ['GET', 'POST'], domain: 'amc', auth: 'branch_rbac', permission: 'amc:read', status: 'pending_phase3' },
  { path: '/engineer-schedule.json', methods: ['GET'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'pending_phase3' },
  { path: '/assign-engineer', methods: ['POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:write', status: 'pending_phase3' },
  { path: '/plan-to-call', methods: ['POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:write', status: 'pending_phase3' },
  { path: '/planner.json', methods: ['GET', 'POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'pending_phase3' },
  { path: '/agent-ignore', methods: ['GET', 'POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:read', status: 'pending_phase3' },
  { path: '/import-agents.json', methods: ['POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:sync', status: 'pending_phase3' },
  { path: '/import-fsm.json', methods: ['POST'], domain: 'sync', auth: 'branch_rbac', permission: 'tickets:import', status: 'pending_phase3' },
  { path: '/visit-outcome', methods: ['POST'], domain: 'visits', auth: 'branch_rbac', permission: 'visits:write', status: 'pending_phase3' },
  { path: '/pending-calls.json', methods: ['GET'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'pending_phase3' },
  { path: '/create-in-fsm', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:write', status: 'pending_phase3' },
  { path: '/visits.json', methods: ['GET', 'POST'], domain: 'visits', auth: 'branch_rbac', permission: 'visits:read', status: 'pending_phase3' },
  { path: '/blockers.json', methods: ['GET', 'POST'], domain: 'blockers', auth: 'branch_rbac', permission: 'blockers:read', status: 'pending_phase3' },
  { path: '/blocker-resolve', methods: ['POST'], domain: 'blockers', auth: 'branch_rbac', permission: 'blockers:write', status: 'pending_phase3' },
  { path: '/upload', methods: ['POST'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:write', status: 'pending_phase3' },
  { path: '/attachment', methods: ['GET'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:read', status: 'pending_phase3' },
  { path: '/attachment-delete', methods: ['POST'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:write', status: 'pending_phase3' },
  { path: '/fsm-data.json', methods: ['GET'], domain: 'master_data', auth: 'branch_rbac', permission: 'master:read', status: 'pending_phase3' },
  { path: '/agents.json', methods: ['GET', 'POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:read', status: 'pending_phase3' },
  { path: '/ticket-detail.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'pending_phase3' },
];

const feedbackTokenQuerySchema = z.object({
  t: z.string().min(1),
});

const ticketStatusBodySchema = z.object({
  local_id: z.string().min(1).max(191),
  status: z.enum(['open', 'in_progress', 'pending', 'completed', 'cancelled', 'closed']),
  note: z.string().max(4000).optional().default(''),
  by: z.string().max(191).optional().default(''),
});

export function createApiRouter(options: {
  prisma: PrismaClient | null;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = options;

  router.get('/api/migration/routes', (_req, res) => {
    res.status(200).json({
      success: true,
      totalRoutes: LEGACY_ROUTE_INVENTORY.length,
      implementedCount: LEGACY_ROUTE_INVENTORY.filter(r => r.status === 'implemented').length,
      routes: LEGACY_ROUTE_INVENTORY,
    });
  });

  router.get('/api/auth/me', authenticate, (req, res) => {
    const auth = getAuthContext(req)!;
    res.status(200).json({
      success: true,
      userId: auth.userId,
      login: auth.login,
      grants: auth.grants,
    });
  });

  // Branch-scoped ticket status counts (GET) — live Prisma/MySQL query when connected
  router.get(
    '/ticket-status',
    authenticate,
    requireBranchAccess('tickets:read'),
    async (req, res) => {
      if (!prisma) {
        throw new NotImplementedParityError('/ticket-status');
      }
      const branch = getAuthorizedBranch(req)!;
      const grouped = await prisma.ticket.groupBy({
        by: ['localStatus'],
        where: { branchId: BigInt(branch.branchId) },
        _count: { _all: true },
      });
      const counts: Record<string, number> = {
        open: 0,
        in_progress: 0,
        pending: 0,
        completed: 0,
        cancelled: 0,
        closed: 0,
      };
      for (const row of grouped) {
        const key = row.localStatus && row.localStatus in counts ? row.localStatus : 'open';
        counts[key] += row._count._all;
      }
      res.status(200).json({
        success: true,
        branchId: branch.branchId,
        statuses: TICKET_STATUSES,
        counts,
      });
    },
  );

  router.post(
    '/ticket-status',
    authenticate,
    requireBranchAccess('tickets:write'),
    validateBody(ticketStatusBodySchema),
    (_req, _res, next) => {
      next(new NotImplementedParityError('POST /ticket-status'));
    },
  );

  // Public token endpoints validate token presence before Phase 3 implementation
  router.get('/feedback-data.json', validateQuery(feedbackTokenQuerySchema), (_req, _res, next) => {
    next(new NotImplementedParityError('/feedback-data.json'));
  });

  // Register remaining 38 legacy paths cleanly with method and branch-RBAC guards
  for (const entry of LEGACY_ROUTE_INVENTORY) {
    if (entry.path === '/ticket-status' || entry.path === '/feedback-data.json') {
      continue;
    }

    for (const method of entry.methods) {
      const middlewares: RequestHandler[] = [];
      if (entry.auth === 'branch_rbac') {
        middlewares.push(authenticate);
        const perm = method === 'POST' && entry.permission?.endsWith(':read')
          ? entry.permission.replace(/:read$/, ':write')
          : entry.permission;
        middlewares.push(requireBranchAccess(perm));
      }
      middlewares.push((_req, _res, next) => {
        next(new NotImplementedParityError(`${method} ${entry.path}`));
      });

      if (method === 'GET') {
        router.get(entry.path, ...middlewares);
      } else {
        router.post(entry.path, ...middlewares);
      }
    }
  }

  return router;
}
