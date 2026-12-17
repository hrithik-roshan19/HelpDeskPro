# HelpDesk Pro — Final Regression Test Report

## 2026-12-17 | Isolated PERN regression

Final sequential run: **49 passed, 0 failed, 0 skipped, 0 cancelled** in 562.51 seconds. Node 26.1.0, local PostgreSQL test database only for destructive fixtures. Run after building with HELPDESK_APPROVED_TEST_DB=helpdesk_pro_pern_test and node --test --test-concurrency=1 --test-timeout=180000 "tests/*.test.ts". Tests sharing this database must not run concurrently.

- [Employee authentication and login evidence](../../reports/auth-ui/README.md): six role landings; browser creation, activation, recovery, reset, logout and navigation; API authorization, expiry, invitation rotation, revocation and replay checks. After the suite, a screenshot-only wait was refined and this focused test passed again in 31.21 seconds. [Users screen](../../reports/auth-ui/screenshots/03-users-management-desktop.png).
- [Field reports](../../reports/fsr/README.md): lifecycle, signatures, evidence, submission, review, PDF, history and assignment isolation. The 34-module browser crawl also passed with no uncaught JS or server 5xx errors. Multi-day travel, Q12 closure and branch isolation passed.
- Chromium, Firefox and WebKit passed the 24-cell responsive matrix. The synthetic backup/restore test passed; the development administrator was checked read-only. No live external sync was used.
- npm run typecheck, npx prisma validate, npm run build, npm audit and npm audit --omit=dev passed. Both audits found zero known vulnerabilities. Vite warns about the main chunk above 500 kB. The FSR run emitted a node-postgres concurrent-query deprecation warning; revisit before pg 9.
- Initial suite: 43/49. Two legacy tests expected Create Call before navigation, one fixture exceeded a five-second transaction limit, one engineer claim route was over-restricted, one run encountered an incomplete ticket guard during editing, and a global referrer-policy change conflicted with maps. The rerun passed after explicit navigation, bounded fixture setup, owner checks, completed middleware and scoping no-referrer to recovery pages. No tests were skipped.

## Earlier verification

**Date**: 2026-12-16  
**Working Tree**: Final verified codebase (`fcb5649` + QA fixes `202612160002`, `resolveRecordId` branch check, `/favicon.ico` `204`, `stageE1` `ErpnextSyncLog` truncate)

## 1. Build, Schema & Security Audits
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.client.json --noEmit`): **PASS**
- `npx prisma validate` & `npx prisma generate`: **PASS** (`12` migrations, `74` tables)
- `npm run build` (`vite build`): **PASS** (`1.51s`, `2287` modules)
- `npm audit --omit=dev`: **0 vulnerabilities**
- `npm audit` (full dependencies): **0 vulnerabilities**

## 2. Automated Test Suites (**25 / 25 PASSED**, 0 failed, 0 skipped)
1. `test:uiLayout` — 10 viewports (`360..1920`), Chromium/Firefox/WebKit, zoom `100%/125%/150%` — **PASS**
2. `test:uiShell` — Zoho-free startup, UTF-8 encoding, sidebar persistence & RBAC — **PASS**
3. `test:audit` — Source preflight & WAL guard — **PASS**
4. `test:migration` — Deterministic 9-table projection & legacyMap — **PASS (4/4)**
5. `test:server` — Env validation, logger redaction, password/token, route inventory — **PASS (4/4)**
6. `test:diagnostics` — English, Hindi, Hinglish diagnostics — **PASS (2/2)**
7. `test:pg` — PostgreSQL 18 schema (`74` tables), FKs, Unicode, RBAC — **PASS**
8. `test:stageA` — Sequences, IST rollover, concurrency, Q12 schema guard — **PASS**
9. `test:stageB` — Simulated ERPNext sync, masters, UI (`p50=8.32ms`, `p95=11.53ms`) — **PASS**
10. `test:stageC` — Native ticket engine, Q12 closure, SLA (`p50=21.34ms`, `p95=35.21ms`) — **PASS**
11. `test:stageD` — Search (`p50=23.58ms`), Reports (`p50=18.11ms`), Admin Users (`p50=16.31ms`) — **PASS**
12. `test:stageE` — Security, EXPLAIN ANALYZE (`0.089ms`), load tests, 8-viewport QA — **PASS**
13. `test:stageE1` — 24-cell cross-browser matrix, `/today.json` (`p50=15.43ms`, `p95=25.42ms`), backup/restore — **PASS**
14. `test:refIntegration` — Contacts, Sites, Assets, AMC lifecycle, ERPNext backoff — **PASS**
15. `test:customRoles` — Custom Roles, Role Profiles, Permission Manager — **PASS**
16. `test:phase2` — Service Calls, Dispatch, Calendar, Kanban, Rate Card, Billing — **PASS**
17. `test:phase2:browser` — Phase 2 UI & screenshots — **PASS**
18. `test:auth` — Dev auth, session persistence, logout — **PASS**
19. `test:api` — Express routes + native FSM + background workers — **PASS**
20. `test:e2e` — Playwright full E2E user journey — **PASS**
21. `test:secperf` — RBAC, branch isolation, CSV hygiene, populated `/today.json` (`p50=26.60ms`) — **PASS**
22. `test:erpnextSync` — Live HTTP transport unit tests & Sync Log/Retry UI — **PASS (2/2)**
23. `test:maps` — Geo helpers, OpenStreetMap + Leaflet, tracking & travel claims — **PASS (2/2)**
24. `test:upstreamLatest` — Upstream `6cf3b35..0e39591` API & UI verification — **PASS**
25. `test:finalQa` — All 32 modules browser crawl (`0` console/5xx/overflow), multi-day `TravelClaim`, `RecordSidebar` isolation, `320x568`/`768x1024`/`1440x900` — **PASS**
26. `test:createCall` — Create Call redesign: service/part catalog separation, customer context, server-side financial recalculation, draft->create lifecycle, 409 duplicate guard, and Chromium/Firefox/WebKit responsive UI (`360..1920px`) + 9 screenshots — **PASS**

### Create Call Redesign Regression Update (`2026-12-16`)
- `npm run typecheck` (`tsc --noEmit && tsc -p tsconfig.client.json --noEmit`): **PASS**
- `npx prisma validate`: **PASS** (`12` migrations)
- `npm run build` (`vite build`): **PASS**
- `npm audit --omit=dev` & `npm audit`: **0 vulnerabilities**
- **26/26 automated test suites** verified.
27. `test:pricing` — Rate Card & Create Call pricing: configured, missing, zero-authorized, AMC/Warranty, authorized/unauthorized overrides, duplicate prevention, RBAC, branch isolation, audit logging & browser UI — **PASS**

### Rate Card & Pricing Regression Update (`2026-12-16`)
- `npm run typecheck`: **PASS**
- `npx prisma validate`: **PASS** (`13` migrations)
- `npm run build`: **PASS**
- `npm audit --omit=dev` & `npm audit`: **0 vulnerabilities**
- **27/27 automated test suites** verified.

## Final regression | 16 December 2026 (Updated through bbbb1d6)

Full final verification on branch `prototype/independent-fsm-postgresql`:

- **28 / 28 automated suites (`43 / 43` tests) passed** in sequential execution (`0` failed, `0` cancelled, `0` skipped, `0` todo; duration `11m6s`) using `helpdesk_pro_pern_test` with `ERPNEXT_MODE=simulated` and `LYSTLOC_MODE=simulated`:
  - `test:audit` (`1/1`), `test:migration` (`4/4`), `test:server` (`5/5`), `test:diagnostics` (`2/2`), `test:lystloc` (`5/5`, including `98f9eb2` `P`/`HD`/`A` codes, `isLystlocLiveGpsEnabled()` hold, `a210c72` variants, `4753d79..50d67d0`), `test:pg` (`1/1`, `81` PostgreSQL tables), `test:stageA` (`1/1`), `test:stageB` (`1/1`), `test:stageC` (`1/1`), `test:stageD` (`1/1`), `test:stageE` (`1/1`), `test:stageE1` (`1/1`, 24-cell cross-browser `8/8` Chromium/Firefox/WebKit), `test:refIntegration` (`1/1`), `test:customRoles` (`1/1`), `test:phase2` (`1/1`), `test:phase2:browser` (`1/1`), `test:uiShell` (`1/1`), `test:uiLayout` (`1/1`), `test:erpnextSync` (`2/2`), `test:maps` (`3/3`, including Lystloc attendance, `lt_record` fallback, manual staff mapping & customers), `test:upstreamLatest` (`1/1`), `test:finalQa` (`1/1`), `test:createCall` (`1/1`), `test:pricing` (`1/1`, including Price Book CRUD, Performance Settings & Integration Status `Local Pricing Enabled` + `Live GPS API access pending from Lystloc.`), `test:auth` (`1/1`), `test:api` (`1/1`), `test:e2e` (`1/1`), `test:secperf` (`1/1`, `/today.json p50=46.00ms`).
- **Build, Schema & Security Audits (Final Tree)**:
  - `npm run typecheck`: **PASS**
  - `npx prisma validate` & `npx prisma generate`: **PASS** (`15` migrations found, `81` PostgreSQL tables)
  - `npm run build` (`vite build`): **PASS** (`2289` modules)
  - `npm audit --omit=dev` & `npm audit`: **`0` vulnerabilities** each

## Final regression | 17 December 2026 (ERPNext Customer Address Sync & Create Call Auto-Population + `bd82e08`)

Full final verification on branch `prototype/independent-fsm-postgresql`:

- **28 / 28 automated suites (`46 / 46` tests) passed** in sequential execution (`0` failed, `0` cancelled, `0` skipped, `0` todo; duration `7m6s`) using `helpdesk_pro_pern_test` with `ERPNEXT_MODE=simulated` and `LYSTLOC_MODE=simulated`, including 3 new tests:
  - `LiveErpNextHttpTransport: Address Dynamic Link fetch & single-doc fallback`
  - `ERPNext Address sync: multi-address, billing/shipping/primary classification, disabled handling, Site creation, and idempotency`
  - `Create Call customer-context returns structured addresses, billing/service defaults, and zoneName fallback`
- **Build, Schema & Security Audits (Final Tree)**:
  - `npm run typecheck`: **PASS**
  - `npx prisma validate` & `npx prisma generate`: **PASS** (`16` migrations found, `82` PostgreSQL tables)
  - `npm run build` (`vite build`): **PASS** (`2289` modules)
  - `npm audit --omit=dev` & `npm audit`: **`0` vulnerabilities** each
- **Live Read-Only ERPNext Address Sync (`helpdesk_pro_pern`, `GET`-only)**:
  - `542` ERPNext `Address` records fetched and upserted idempotently across 3 pages (`0` failed, `0` skipped, `0` duplicates on re-sync), linking `514 / 851` customers (`542` `CustomerAddress` rows), `357` customers / `382` `Site` rows (with `latitude: null, longitude: null`), and resolving `"Graphic Era Hill University"` (`Dehradun`, `Uttarakhand`, `248002`, zone `Dehradun`).

## Final regression | 17 December 2026 (Upstream `e1b0a79..c944338` + Pending Browser Checks)

- **28 / 28 automated suites (`47 / 47` tests) passed** in sequential execution (`0` failed, `0` cancelled, `0` skipped, `0` todo; duration `7m49s`) using `helpdesk_pro_pern_test` with `ERPNEXT_MODE=simulated` and `LYSTLOC_MODE=simulated`:
  - Added `Upstream e1b0a79..c944338: Company Branding, Home Command Centre, Bulk Assign & CSV Export` (`test:upstreamLatest` `2/2`).
  - Added Chromium browser verification in `test:createCall` (`2/2`) confirming `Pending Selection`, Graphic Era auto-population, customer combobox switching clearing prior addresses, missing-address notice, `Sites` `Billing Address` + `Location not configured` badges, `Home Command Centre`, and `Company & Branding`.
- **Build, Schema & Security Audits (Final Tree)**:
  - `npm run typecheck`: **PASS**
  - `npx prisma validate`: **PASS** (`16` migrations found, `82` PostgreSQL tables)
  - `npm run build` (`vite build`): **PASS** (`2289` modules)
  - `npm audit --omit=dev` & `npm audit`: **`0` vulnerabilities** each
