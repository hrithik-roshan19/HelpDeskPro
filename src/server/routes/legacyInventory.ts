import express from 'express';

export type LegacyRouteEntry = {
  path: string;
  methods: ('GET' | 'POST')[];
  domain: string;
  auth: 'public_ui' | 'public_token' | 'branch_rbac';
  permission?: string;
  status: 'implemented' | 'pending_phase3';
};

export const LEGACY_ROUTE_INVENTORY: readonly LegacyRouteEntry[] = [
  { path: '/', methods: ['GET'], domain: 'ui', auth: 'public_ui', status: 'implemented' },
  { path: '/index.php', methods: ['GET'], domain: 'ui', auth: 'public_ui', status: 'implemented' },
  { path: '/submit_ticket.php', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:write', status: 'implemented' },
  { path: '/tickets.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
  { path: '/feedback', methods: ['GET'], domain: 'feedback', auth: 'public_token', status: 'implemented' },
  { path: '/feedback-data.json', methods: ['GET'], domain: 'feedback', auth: 'public_token', status: 'implemented' },
  { path: '/feedback-submit', methods: ['POST'], domain: 'feedback', auth: 'public_token', status: 'implemented' },
  { path: '/feedback.json', methods: ['GET', 'POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:read', status: 'implemented' },
  { path: '/fsm-feedback.json', methods: ['GET', 'POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:read', status: 'implemented' },
  { path: '/feedback-record', methods: ['POST'], domain: 'feedback', auth: 'branch_rbac', permission: 'feedback:write', status: 'implemented' },
  { path: '/ticket-status', methods: ['GET', 'POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
  { path: '/ticket-delete', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:delete', status: 'implemented' },
  { path: '/today.json', methods: ['GET'], domain: 'today', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
  { path: '/export.csv', methods: ['GET'], domain: 'reports', auth: 'branch_rbac', permission: 'reports:export', status: 'implemented' },
  { path: '/sync-status.json', methods: ['POST'], domain: 'sync', auth: 'branch_rbac', permission: 'sync:trigger', status: 'implemented' },
  { path: '/sync-status-state.json', methods: ['GET'], domain: 'sync', auth: 'branch_rbac', permission: 'sync:read', status: 'implemented' },
  { path: '/duplicate-check.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
  { path: '/charges.json', methods: ['GET', 'POST'], domain: 'charges', auth: 'branch_rbac', permission: 'charges:read', status: 'implemented' },
  { path: '/amc.json', methods: ['GET', 'POST'], domain: 'amc', auth: 'branch_rbac', permission: 'amc:read', status: 'implemented' },
  { path: '/engineer-schedule.json', methods: ['GET'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'implemented' },
  { path: '/assign-engineer', methods: ['POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:write', status: 'implemented' },
  { path: '/plan-to-call', methods: ['POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:write', status: 'implemented' },
  { path: '/planner.json', methods: ['GET', 'POST'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'implemented' },
  { path: '/agent-ignore', methods: ['GET', 'POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:read', status: 'implemented' },
  { path: '/import-agents.json', methods: ['POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:sync', status: 'implemented' },
  { path: '/import-fsm.json', methods: ['POST'], domain: 'sync', auth: 'branch_rbac', permission: 'tickets:import', status: 'implemented' },
  { path: '/visit-outcome', methods: ['POST'], domain: 'visits', auth: 'branch_rbac', permission: 'visits:write', status: 'implemented' },
  { path: '/pending-calls.json', methods: ['GET'], domain: 'planner', auth: 'branch_rbac', permission: 'planner:read', status: 'implemented' },
  { path: '/create-in-fsm', methods: ['POST'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:write', status: 'implemented' },
  { path: '/visits.json', methods: ['GET', 'POST'], domain: 'visits', auth: 'branch_rbac', permission: 'visits:read', status: 'implemented' },
  { path: '/blockers.json', methods: ['GET', 'POST'], domain: 'blockers', auth: 'branch_rbac', permission: 'blockers:read', status: 'implemented' },
  { path: '/blocker-resolve', methods: ['POST'], domain: 'blockers', auth: 'branch_rbac', permission: 'blockers:write', status: 'implemented' },
  { path: '/upload', methods: ['POST'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:write', status: 'implemented' },
  { path: '/attachment', methods: ['GET'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:read', status: 'implemented' },
  { path: '/attachment-delete', methods: ['POST'], domain: 'attachments', auth: 'branch_rbac', permission: 'attachments:write', status: 'implemented' },
  { path: '/fsm-data.json', methods: ['GET'], domain: 'master_data', auth: 'branch_rbac', permission: 'master:read', status: 'implemented' },
  { path: '/agents.json', methods: ['GET', 'POST'], domain: 'agents', auth: 'branch_rbac', permission: 'agents:read', status: 'implemented' },
  { path: '/ticket-detail.json', methods: ['GET'], domain: 'tickets', auth: 'branch_rbac', permission: 'tickets:read', status: 'implemented' },
];

export function createRouteInventoryRouter() {
  const router = express.Router();
  router.get('/api/migration/routes', (_req, res) => {
    res.status(200).json({
      success: true,
      totalRoutes: LEGACY_ROUTE_INVENTORY.length,
      implementedCount: LEGACY_ROUTE_INVENTORY.filter(r => r.status === 'implemented').length,
      routes: LEGACY_ROUTE_INVENTORY,
    });
  });
  return router;
}
