# HelpDesk Pro — Backend & Database Verification Report

## 2026-12-17 | PERN prototype update

[Authentication API and migration notes](../../reports/auth-ui/README.md) and [field service lifecycle](../../reports/fsr/README.md) supersede the earlier schema counts. The isolated PostgreSQL test checks 89 application tables. No production database or live integration was used.

## Earlier verification

**Date**: 2026-12-10  
**PostgreSQL**: `18.6` (`UTF8` server & client encoding) | **Prisma**: `7.10.1` (`8` applied migrations, `62` PostgreSQL tables)

## 1. Backend & Contract Fixes Applied
- **`src/server/app.ts`**: Forwarded optional `erpnextClient` into `createMastersRouter` so injected/configured ERPNext transports are consistently used across routes and tests.
- **`src/server/env.ts`**: Extended `ERPNEXT_MODE` enum to `simulated | live-readonly | disabled` (defaulting to `simulated`).
- **`src/server/services/erpnextSyncService.ts`**: Applied `cleanErpNextAddress` normalization, disabled-customer `Blocked` mapping, per-contact skip resilience, `createdCount`/`updatedCount`/`skippedCount`/`failedCount` accounting, and `ErpnextSyncLog` persistence.
- **`src/server/services/selectOptionsService.ts` & `src/server/routes/configMasters.ts`**: Added PostgreSQL-backed `SelectOption` CRUD, rename propagation across `Ticket`, `ServiceCall`, `ServiceChargeLine`, `ChargeRate`, `Asset`, `skills`, `Contract.kind`, `Engineer`, and `Site.state`, reorder, delete-unused, and `admin:write` RBAC enforcement.

- **`src/server/auth.ts` & `src/server/routes/authRoutes.ts`**: Populated `branchCode` and `branchName` (`formatBranchName`) on `BranchGrantContext`, `/api/auth/login`, and `/api/auth/me` so the top-header Active Branch selector always renders an authorized branch label.

## 2. Verification Evidence
- **TypeScript**: `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.client.json --noEmit`) — **PASS**.
- **Prisma**: `npx prisma validate` & `npx prisma migrate deploy` on `helpdesk_pro_pern` and `helpdesk_pro_pern_test` — **PASS**.
- **Production Build**: `npm run build` (`vite build`) — **PASS**.
- **Security Audit**: `npm audit --omit=dev` — **0 vulnerabilities**.
- **Automated Regression**: **25/25 test suites passed** (`test:uiLayout`, `test:uiShell`, `test:audit`, `test:migration`, `test:server`, `test:diagnostics`, `test:pg`, `test:stageA`–`test:stageE1`, `test:refIntegration`, `test:customRoles`, `test:phase2`, `test:phase2:browser`, `test:auth`, `test:api`, `test:e2e`, `test:secperf`, `test:erpnextSync`, `test:maps`, `test:upstreamLatest`, `test:finalQa`).
- **Final QA Fixes (`2026-12-16`)**: Dropped legacy `TravelClaim_call_engineer_unique` index via `202612160002_fix_travel_claim_per_day_index`, added branch-scoped parent existence check in `resolveRecordId` (`src/server/routes/upstreamParityRoutes.ts`), and added `/favicon.ico` `204` handler (`src/server/app.ts`).

## 3. Create Call Redesign Backend & Migration Verification (`2026-12-16`)
- **Empty Service Dropdown Root Cause**: `refreshMasterDataForBranch` in `src/server/services/syncService.ts` previously populated `services` exclusively from `prisma.chargeRate` (0 active rows in `helpdesk_pro_pern`), ignoring `ErpnextItem` records synced with `itemGroup = 'SERVICE'`. Updated `syncService.ts` and `src/server/routes/createCallRoutes.ts` (`GET /api/create-call/catalog`) to combine active `ChargeRate` services and `ErpnextItem` (`itemGroup = 'SERVICE'`) while separating spare parts (`itemGroup != 'SERVICE'`).
- **Additive Schema & Migration**: `202612160003_create_call_redesign` deployed to `helpdesk_pro_pern` and `helpdesk_pro_pern_test` (`77` tables, `12` migrations), adding `PriceBook`, `TicketLineItem`, `TicketServiceTask`, and Create Call fields on `Ticket`.
- **Financial & Transaction Safety**: `POST /api/create-call/preview-totals` and `POST /api/create-call` perform integer-paise recalculation on the server, reject negative quantities/rates (`400`), enforce `409` duplicate submission protection on finalized drafts, handle branches without active SLA policies gracefully (`NotFoundError` catch on `previewSlaDeadlines`), and create `Ticket`, `TicketLineItem`, `TicketServiceTask`, `TicketAsset`, `DiagnosticResponse`, and optional `ServiceCall` atomically.

## Runtime, Lystloc Live Read-Only & Analytics Checks | 16 December 2026

- Live development services were restarted cleanly on `127.0.0.1:3002` (`dev:server`), background worker (`dev:worker`, `pollIntervalMs: 30000`), and `http://localhost:5173` (`dev:client`, Vite `v8.4.1`). Warm 5-run proxied API medians ranged from `8.2ms` (`/tickets.json`) to `27.8ms` (`/api/create-call/catalog`).
- **Lystloc Live Read-Only Integration (`fa63038`)**:
  - `src/server/integrations/lystlocClient.ts`: implemented `isLystlocLiveAuthorized()`, `DEFAULT_LYSTLOC_CHECKINS_URL` (`https://api.lystloc.com/v1.1/checkins/day`), JSON `POST` transport in `LiveLystlocHttpTransport.dayRaw()`, bounded retries/backoff, and PII-stripped `parseSiteVisitsDetailed()`.
  - `src/server/services/mapsTrackingService.ts`: added `getLystlocRetentionDays()`, `isWithinIstWorkingHours()` (Mon–Sat `09:15–18:15` IST), `ingestLiveLystlocVisits()` (source `'Lystloc'`, mapped active engineers only, duplicate + monotonic `lastSeenAt`), and `purgeExpiredLocations()`.
  - `src/server/services/visitReview.ts`, `src/server/workers/jobRunner.ts`, `src/server/routes/masters.ts`: wired `lystloc_sync` scheduling when `isLystlocLiveAuthorized()`, `test`/`sync`/`retry`/`purge` actions, live vs simulated visit review separation, and `GET /api/integrations/lystloc/employees` (`masters:write`, `{ empId, name }` only).
- **Engineer Self-Performance & Live Map Filtering (`c9c3316`, `6f72aae`)**:
  - Added `GET /api/my-jobs/performance` in `src/server/routes/stageDAdminAndReports.ts` (`tickets:read`, strictly scoped to authenticated `Engineer.userId`).
  - **28 / 28** automated suites (**41 / 41** tests), `typecheck`, `npx prisma validate`, `npx prisma generate` (`14` migrations), `npm run build`, and `npm audit` (`0` vulnerabilities) passed.
