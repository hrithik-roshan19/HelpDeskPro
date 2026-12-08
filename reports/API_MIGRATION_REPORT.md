# API & Integration Migration Report (Phases 3 & 5)

## 1. Summary

All 38 legacy PHP routes (including `/`, `/index.php`, `/feedback`, and 35 operational JSON/mutation/export routes) plus `/api/auth/login`, `/api/auth/me`, `/api/settings`, `/healthz`, `/readyz`, and `/api/migration/routes` are implemented in Express 5 + TypeScript + Prisma ORM + MySQL 8.0.46, alongside the Zoho FSM integration client and MySQL-backed background job worker.

## 2. Implemented Backend Modules

- **Auth, RBAC, and Branch Isolation**:
  - [src/server/auth.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/auth.ts) — scrypt password verification, HMAC-SHA256 bearer session tokens, branch access guards (`X-Branch-Id` + explicit `RoleGrant` permission matrix; no name-based inference).
  - [src/server/routes/authRoutes.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/authRoutes.ts) — `/api/auth/login`, `/api/auth/me`, `/api/settings` (safe non-secret flags only).
- **Operational API Routers (38 Legacy Compatible Paths)**:
  - [src/server/routes/tickets.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/tickets.ts) — `/submit_ticket.php`, `/tickets.json`, `/ticket-detail.json`, `/ticket-status`, `/ticket-delete`, `/duplicate-check.json`, `/create-in-fsm`.
  - [src/server/routes/plannerAndAgents.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/plannerAndAgents.ts) — `/planner.json`, `/plan-to-call`, `/pending-calls.json`, `/assign-engineer`, `/engineer-schedule.json`, `/agents.json`, `/agent-ignore`, `/import-agents.json`, `/import-fsm.json`.
  - [src/server/routes/visitsAndBlockers.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/visitsAndBlockers.ts) — `/visits.json`, `/visit-outcome`, `/blockers.json`, `/blocker-resolve`.
  - [src/server/routes/feedback.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/feedback.ts) — `/feedback` (SPA shell), `/feedback.json`, `/feedback-data.json`, `/feedback-submit`, `/feedback-record`, `/fsm-feedback.json`.
  - [src/server/routes/amcChargesAttachments.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/amcChargesAttachments.ts) — `/amc.json`, `/charges.json`, `/upload`, `/attachment`, `/attachment-delete`.
  - [src/server/routes/todayAndExport.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/todayAndExport.ts) — `/today.json`, `/fsm-data.json`, `/sync-status.json`, `/sync-status-state.json`, `/export.csv`.
  - [src/server/routes/legacyInventory.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/legacyInventory.ts) — `/`, `/index.php`, `/api/migration/routes` (38 routes marked `implemented`).
- **Zoho FSM Client & Background Worker (Phase 5)**:
  - [src/server/integrations/zohoClient.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/integrations/zohoClient.ts) — OAuth refresh + single 401 retry, paginated `fetchAllPages` with empty-page & `more_records` loop guard, `createWorkOrder`, `updateWorkOrderStatus`.
  - [src/server/services/syncService.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/services/syncService.ts) — master cache refresh (`CacheSnapshot`), Today snapshot persistence that preserves last valid state on sync failure, status sync, IST midnight planner rollover preserving `CallPlan.id`.
  - [src/server/workers/jobRunner.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/workers/jobRunner.ts) & [src/server/worker.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/worker.ts) — MySQL `BackgroundJob` queue claiming, exponential backoff retry (`retry_wait`), `dead_letter` ceiling, and standalone worker CLI (`dev:worker` / `--once`).

## 3. Verified Commands & Parity Results

Executed against Node.js `v24.23.0` and isolated local MySQL `8.0.46` (`helpdesk_pro_test` via `HELPDESK_APPROVED_TEST_DB=helpdesk_pro_test`):

- `npm.cmd run typecheck`: exit 0 (`tsc --noEmit`).
- `npm.cmd run test:audit`: 1/1 passing.
- `npm.cmd run test:migration`: 4/4 passing.
- `npm.cmd run test:server`: 4/4 passing.
- `npm.cmd run test:mysql`: 1/1 passing.
- `npm.cmd run test:api`: 1/1 passing ([tests/api.mysql.test.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/tests/api.mysql.test.ts) with synthetic Zoho transport covering all 38 legacy routes, branch isolation 403 rejection, magic-byte file upload/download + linked delete block, draft-to-final deduplication, AMC & address guards, charges, planner + IST rollover preserving `CallPlan.id`, visits/blockers + close gate, single-use & expired feedback tokens + FSM comparison mismatch, UTF-8 BOM + formula-safe CSV export, pagination-failure snapshot preservation, `BackgroundJob` `retry_wait`, and `runWorkerTick`).
