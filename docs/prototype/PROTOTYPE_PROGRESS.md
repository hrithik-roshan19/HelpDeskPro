# HelpDesk Pro — Independent PERN Prototype Progress

**Workspace**: `C:\helpdesk-pro-pern` | **Branch**: `prototype/independent-fsm-postgresql`  
**PostgreSQL**: `18.6` | **Prisma**: `7.10.1` (`49` models / `5` applied migrations `0001`–`202612100001`) | **Node.js**: `26.1.0`

| Stage | Status | Summary |
|---|---|---|
| PostgreSQL Migration & Stages A–E.1 | **Complete** | `91a342f` through `e7675a2` |
| Reference Repo Integration | **Complete** | `1636d98` |
| **Final Feature Gaps & ERPNext Readiness** | **Complete (Live Sync Pending Auth)** | Customer 5-tab workspace, Engineer filters, SLA due-time preview (`POST /api/native/sla-preview`), Auth `503` recovery, ERPNext sync locks/overlap/history UI, **22/22 tests across 16 suites**, **24/24 cross-browser**, `0` npm audit vulns |

## Final Classifications
- **Prototype Technical Readiness**: **Verified**
- **Live ERPNext Integration**: **Verified (`ERPNEXT_MODE=live-readonly`, `ERPNEXT_LIVE_AUTHORIZED=true`, GET-Only)** — `848` Customers, `769` Contacts (`713` synced / `56` skipped), `552` Items, `1` Employee, `194` Holidays synced idempotently into PostgreSQL; `Q1–Q14` formal approval remains pending
- **Mandatory Acceptance Verification**: **Conditionally Verified — Docker Runtime, Live ERPNext Auth & Manual Dev Login Pending**
- **Formal Company Approval (`Q1–Q14`)**: **Pending**
- **Staging / Production Readiness**: **Not Ready**

## Zoho FSM Removal, UTF-8 Cleanup & Collapsible Sidebar (2026-12-10)
- **Zoho FSM Removal**: Deleted `src/server/integrations/zohoClient.ts`, removed `ZOHO_ENABLED` from `src/server/env.ts` and `.env.example`, migrated `syncService.ts`, `worker.ts`, `jobRunner.ts`, `ticketService.ts`, and backend/frontend routes to native PostgreSQL operations while preserving historical DB columns and `legacy-map.ts`.
- **UTF-8 / Mojibake Cleanup**: Eliminated double-encoded UTF-8 sequences (`â€¢`, `â€”`, `â€“`, `â€¦`) across `MastersViews.tsx`, `ConfigAndWorkforceViews.tsx`, and `masters.ts` (including `0 sites | 0 assets | 0 AMCs`).
- **Collapsible Sidebar**: Upgraded `AppShell.tsx` & `theme.css` with high-contrast section headings, right chevrons, `localStorage` persistence (`hd_nav_groups_open`), active-section auto-expansion, keyboard accessibility, role-based section hiding, and thin scrollbar styling.
- **Verification**: `typecheck`, `prisma validate`, `vite build`, `npm audit --omit=dev` (`0` vulnerabilities), and **20/20 automated test suites** (`test:uiShell` + all 19 existing suites) passed.

## UI Consistency Checkpoint (2026-12-10)
- Added shared `RequiredIndicator`, `Field`, and `FormLabel` required markers with red `#dc2626` asterisks and `required` / `aria-required` attributes across all forms (including conditional mandatory fields in `NewCallView`, `TicketDetailModal`, `Phase2CallsViews`, `AmcFeedbackViews`, `NativeTicketsViews`, `MastersViews`, `AdminReportsAuditViews`, `LoginView`, `PlannerView`, and `PublicFeedbackView`).
- Added centralized `formatInr` (`en-IN`, INR, two decimals) and applied it to AMC values, rate cards, reports, phase-2 totals/charges, and asset values; verified UTF-8 across HTML, Express headers, PostgreSQL (`server_encoding=UTF8`, `client_encoding=UTF8`), and CSV exports; eliminated mojibake (`0 sites | 0 assets | 0 AMCs`, `₹48,000.00`).
- Auth responses include the authenticated user's `fullName`; the fixed sidebar footer shows circular initials avatar, display name, formatted role label (e.g., `Administrator`), and an Account menu (`Account settings` + `Sign out`) with collapsed-sidebar support, while the compact branch selector sits in the top header.
- Regression evidence: TypeScript `typecheck`, `prisma validate`, `vite build`, `npm audit --omit=dev` (`0` vulnerabilities), and **20/20 automated test suites** (`test:audit`, `test:migration`, `test:server`, `test:diagnostics`, `test:pg`, `test:stageA`–`test:stageE1`, `test:refIntegration`, `test:customRoles`, `test:phase2`, `test:phase2:browser`, `test:uiShell`, `test:auth`, `test:api`, `test:e2e`, `test:secperf`) passed.

## Upstream Sync (`1605bdc`, `521badc`, `1af53a5`) & ERPNext Sync Fix (2026-12-10)
- **ERPNext Sync Diagnosis & Fix**: Implemented `LiveErpNextHttpTransport` (`token key:secret`, pagination, `Holiday List` expansion, 401/403/404/429/5xx diagnostics), `ERPNEXT_MODE` `live-readonly` support in `env.ts` (kept `simulated` in `.env` pending live authorization), `ErpnextSyncLog` (`202612100004_sync_log_and_dropdown_options`), 30-min stale-run cleanup, failure/recovery `AppNotification` alerts, `Test Connection`, `Retry Failed Sync`, and `IntegrationsStatusView` sync history UI.
- **Dropdown Options (`1af53a5`)**: Added `SelectOption` model, `selectOptionsService.ts` (add, rename with PostgreSQL record propagation, hide, reorder, delete-unused, lock guards), `/api/options` & `/api/admin/options*`, and `DropdownOptionsView`.
- **Verification**: `typecheck`, `prisma validate`, `vite build`, `npm audit --omit=dev` (`0` vulnerabilities), and **21/21 automated test suites** (including `test:erpnextSync`) passed.

## Maps & Tracking (`8979d67`) & ERPNext Discrepancy Resolution (2026-12-10)
- **Maps & Tracking (`8979d67`), Zone Master (`ed5162f`) & Quick Site (`3214c08`)**: Implemented `EngineerLocation`, `LocationRequest`, `RouteCache`, and `TravelClaim` (`202612100005_maps_tracking_and_zones`), `mapsGeoService.ts`, `mapsTrackingService.ts`, `mapsTracking.ts` routes, `LiveMapView`, `TravelAllowanceView`, full Zone Master CRUD + auto-zone on `SitesView`, and inline Quick Site in `AssetsView` (`test:maps`).
- **ERPNext Discrepancies Resolved**: Confirmed 1 Employee on live server, all 56 skipped Contacts due to `badMobile`, `713` fetched rows = `705` unique Contact IDs (+ 3 prior = `708`), added Contact deduplication in `erpnextSyncService.ts`.
- **Verification**: **22/22 automated test suites** passed (`0` npm audit vulnerabilities).

## UI Layout Repair & Responsive Verification (2026-12-10)
- **Sidebar & Responsive Shell (`AppShell.tsx`, `theme.css`)**: Added `lucide-react` icons for all 32 navigation items, `68px` icon-only collapsed desktop mode (`260px` expanded) with zero truncated labels or logo overlap, `@layer components` `.hd-*` rules so responsive Tailwind utilities (`hidden md:inline-flex`) take effect, independent mobile drawer state with body scroll lock + Escape/backdrop dismissal, and `@container` `<main>` (`min-w-0`).
- **Active Branch & Dashboard (`auth.ts`, `authRoutes.ts`, `NativeTicketsViews.tsx`)**: Added `branchName` to auth grants (`/api/auth/login`, `/api/auth/me`) and upgraded `NativeDashboardView` with `Skeleton`, `ErrorState`, responsive KPI grid (`sm:grid-cols-2 xl:grid-cols-4`), and 9-status indicators.
- **Verification**: `typecheck`, `prisma validate`, `vite build`, `npm audit --omit=dev` (`0` vulnerabilities), and **23/23 automated test suites** (including `test:uiLayout` across 10 viewports, Chromium/Firefox/WebKit, and 100%/125%/150% zoom) passed; before/after screenshots saved under `reports/ui-repair/screenshots/`.
- **OpenStreetMap + Leaflet Integration (`8979d67`)**: Installed `leaflet@^1.9.4` & `@types/leaflet@^1.9.23`, added `OsmMapView` / `OsmPinPicker` (`src/client/components/maps/OsmMap.tsx`) with OpenStreetMap attribution, geofence circles, GPS trail polylines, `ResizeObserver` `invalidateSize()`, and integrated maps into `LiveMapView`, `TravelAllowanceView`, `SitesView`, `AssetsView` Quick Site, `Phase2CallsViews` Service Call modal, and public `/l/:token` + `/t/:token` routes (`test:maps` & `23/23` suites pass).
- **Upstream Synchronization (`6cf3b35`..`0e39591`, 2026-12-16)**: Applied additive migrations `202612160001_upstream_parity_0e39591` & `202612160002_fix_travel_claim_per_day_index` (`74` PostgreSQL tables, `12` migrations) and implemented OpenStreetMap `Referrer-Policy` + `/api/public/map-config` (`0e39591`), Call Reschedule & Leave-for-Today (`6cf3b35`, `8aab9eb`), `RecordSidebar` (`9244c7a`, `f9a388c`), Operations Home Dashboard (`4807e63`), editable `chargeTypes` (`af88196`), Customer Communications, 5 standard `EmailTemplate`s, `emailSignature`, and `TicketEngineerRating` (`4a320ee`, `1a0a7e8`, `55de35f`, `e79558e`, external send gated as simulated/disabled).
- **Final Release QA (`2026-12-16`)**: Verified `32/32` navigation modules & `205` Express endpoints (`test:finalQa`), bounded live read-only ERPNext check (`ok: true`), `0` prod & full `npm audit` vulnerabilities, `typecheck`, `prisma validate`, `vite build`, and **25/25 automated test suites** (`0` failures, `0` skips).

## Create Call Redesign & Empty Service Dropdown Fix (2026-12-16)
- **Root Cause & Service Catalog Fix**: Fixed `refreshMasterDataForBranch` (`src/server/services/syncService.ts`) so `services` combines active `ChargeRate` records with `ErpnextItem` records where `itemGroup = 'SERVICE'` (`SVC-001`, `SVC-009`, `REP-001`, `SERVICE-CALL`, etc.), while keeping spare parts (`itemGroup != 'SERVICE'`) separated in `GET /api/create-call/catalog`.
- **Create Call Redesign (`NewCallView.tsx`, `createCallRoutes.ts`, `AppShell.tsx`)**: Renamed page, sidebar nav, header, and submit button to **Create Call** (removed `Create Ticket & Push to FSM`), added additive migration `202612160003_create_call_redesign` (`PriceBook`, `TicketLineItem`, `TicketServiceTask`, and 20 `Ticket` fields), implemented all 15 sections (Call Summary, Contact Details, Asset & Coverage, Address + Quick Site, Customer Preference, English/Hindi/Hinglish Diagnostics, simulated WhatsApp Notifications, Services & Parts line-item tables, server-recalculated INR Financial Summary, Service Tasks, Drag-and-Drop Notes & Attachments without internal batch IDs, and sticky `Clear Form` / `Save Draft` / `Create Call` bar).
- **Verification**: `npm run typecheck`, `npx prisma validate`, `npm run build`, `npm audit --omit=dev` (`0` vulnerabilities), `npm audit` (`0` vulnerabilities), and **26/26 automated test suites** (including `test:createCall` across Chromium/Firefox/WebKit and `360..1920px` widths + 9 screenshots under `reports/ui-repair/screenshots/create-call/`) passed.

## 16 December 2026 | Live GPS On Hold, Dynamic Performance Settings & Local Price Book CRUD (bbbb1d6)

- **Lystloc Live GPS Placed on Hold**: Gated `v1.0/get/lt_record` behind `LYSTLOC_LIVE_GPS_ENABLED=true` (default `false`); Live Map and Integration Status show `"Live GPS API access pending from Lystloc."` while `v1.1/checkins/day` Field Attendance (including `98f9eb2` `P`/`HD`/`A` codes) and site visits remain active. Added `bbbb1d6` optional `LYSTLOC_LIVE_API_KEY` / `LYSTLOC_CUSTOMER_API_KEY` resolution.
- **Dynamic Engineer Performance Settings**: Added `getPerformanceSettings()` / `updatePerformanceSettings()` (`BranchSetting` `performance_settings`), `GET/PUT /api/reports/performance/settings`, and Admin editor in `TodayDashboardView.tsx` (`minSample` 1–50, `defaultDays` 7/30/90/183).
- **Local Price Book Management**: Added `GET/POST/PUT /api/price-books` in `createCallRoutes.ts` and Local Price Books CRUD table in `Phase2CallsViews.tsx` (`Rate Card & GST`).
- **Final Verification**: `typecheck`, `prisma validate/generate` (`15` migrations, `81` tables), `vite build` (`2289` modules), `npm audit` / `npm audit --omit=dev` (`0` vulns), and **28 / 28 automated suites (`43 / 43` tests)** passed (`11m6s`).

## 16 December 2026 | Local Pricing & Lystloc Request Variant Sync (da19089)

- **Upstream `a210c72..da19089` Adopted**: `LiveLystlocHttpTransport.liveTracking()` tries supported `emp_id` / `noTimezone` request shapes cleanly, and `syncLystlocLiveTracking()` prioritizes real attendance/engineer Lystloc IDs while skipping `demo-*` IDs.
- **Empirical Lystloc `lt_record` Probe**: Tested all `v1.0/get/lt_record` shapes (`emp_id: ""` + `tz`, no `emp_id` + `tz`, `emp_id: ""` no `tz`, no `emp_id` no `tz`, and all `11` individual `emp_id`s from `v1.1/checkins/day`): all returned `HTTP 200`, `responseCode: 0`, `"Invalid Input"`, `0` coordinates. `v1.1/checkins/day` remains active and verified (`11` employees).
- **Local Pricing Enabled**: `/api/integrations/status` and `IntegrationsStatusView` display **Local Pricing Enabled** (`Rate Card & Price Book — ERPNext pricing sync off`), removing ERPNext `Item Price` / `Price List` from release blockers.
- **Final Verification**: `typecheck`, `prisma validate/generate` (`15` migrations, `81` tables), `vite build` (`2289` modules), `npm audit` / `npm audit --omit=dev` (`0` vulns), and **28 / 28 automated suites (`43 / 43` tests)** passed (`7m28s`).

## 16 December 2026 | Final Upstream Sync (50d67d0), Field Attendance & Staff Mapping

- **Upstream `4753d79..50d67d0` Adopted**: Added additive migration `202612160006_lystloc_live` (`15` migrations, `81` PostgreSQL tables: `LystlocAttendance`, `LystlocEmployee`, `LystlocCustomer`, `LystlocCustomerContact`, `Engineer.lastAddress`), `lystlocFieldService.ts`, `/api/lystloc/*` routes in `masters.ts`, `LystlocFieldView.tsx` (Attendance & Site Visits with admin PII-stripped `raw` toggle, Manual Staff Mapping with preview + duplicate `409` guard + audit history, Lystloc Customers & Site linking), and `LiveMapView` attendance dot + `Refresh from Lystloc` + unmapped empty state.
- **ERPNext & Governance Verification**: Verified `default_tax_rate = "18"` comes from `AppSetting` (no hardcoded fallback), `0` `ChargeRate` rows, `1` active `PriceBook`, `555` `ErpnextItem` rows, `3` unmapped engineers; GPS retention (`LYSTLOC_RETENTION_DAYS=90`) and IST working hours (`Mon–Sat 09:15–18:15`) remain configurable pending formal `Q1–Q14` approval.
- **Final Verification**:
  - `npm run typecheck`, `npx prisma validate`, `npx prisma generate`, `npm run build`, and `npm audit` / `npm audit --omit=dev` (`0` vulnerabilities) passed.
  - **28 / 28 automated suites (43 / 43 tests)** passed (`0` failed, `0` skipped; duration `7m42s`).
  - Live `dev:server` (`127.0.0.1:3002`), `dev:worker`, and `dev:client` (`http://localhost:5173`) restarted cleanly on the final build.
  - Formal `Q1–Q14` approval, `Q12` permanent ticket closure, and remote Git push remain withheld.

- **Clean Process & Runtime Restart**: Restarted local `dev:server` (`127.0.0.1:3002`), `dev:worker`, and `dev:client` (`http://localhost:5173`) on latest codebase (`0` stale listeners).
- **Lystloc Live Read-Only Verified (`fa63038`)**: Empirically verified `POST https://api.lystloc.com/v1.1/checkins/day` (JSON body) -> `HTTP 200`, `responseCode: 1`, `11` employees (`0` check-ins on `2026-12-16`); wired `LiveLystlocHttpTransport`, `ingestLiveLystlocVisits()` (`'Lystloc'` strict separation), Mon–Sat `09:15–18:15` IST working-hours guard, `purgeExpiredLocations()`, `jobRunner.ts` `lystloc_sync`, `GET /api/integrations/lystloc/employees`, and `ConfigAndWorkforceViews.tsx` UI. `3` local DB engineers remain unmapped pending explicit admin confirmation.
- **Live Map & My Performance (`c9c3316`, `6f72aae`)**: Added `GET /api/my-jobs/performance` + **My Performance** view inside `My Jobs` (`Phase2CallsViews.tsx`), and search/status filtering + selected engineer details + retry banner in `LiveMapView` (`MapsAndTravelViews.tsx`).
- **Final Verification**:
  - `npm run typecheck`, `npx prisma validate`, `npx prisma generate` (`14` migrations), `npm run build`, and `npm audit` / `npm audit --omit=dev` (`0` vulnerabilities) passed.
  - **28 / 28 automated suites (41 / 41 tests)** passed (`0` failed, `0` skipped).
  - Live dev verification (`http://localhost:5173`): 32-module Chromium crawl (`1440x900`) + 8 responsive widths (`360..1920`) passed (`0` console errors, `0` page errors, `0` unexpected `>=400` responses, `0` overflow; `8.2–27.8ms` warm API medians; screenshots saved under `reports/ui-repair/screenshots/final-audit/`).
  - ERPNext live pricing probe (`GET`-only): `Price List` `HTTP 200`, `Item Price` `HTTP 403 PermissionError`, `0` local `ChargeRate` records (no dummy prices invented).
  - Formal `Q1–Q14` approval, `Q12` permanent ticket closure, and remote Git push remain withheld.

## 18 December 2026 · 1fd754d

[Customer-first creation, assignment and FSR verification](../../reports/verification-cc36871/README.md). Final isolated run passed 52 of 52 tests. Remaining work includes broader UI, business logic and API parity. Six active prototype-domain accounts require review. No deployment or push.
