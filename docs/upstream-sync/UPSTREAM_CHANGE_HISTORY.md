# HelpDesk Pro — Upstream Change History

## 2026-12-18 — Upstream Sync (`653b0a2`, `6dbb463`, `192ef72`) & Business Logic Parity
- **Fetched Upstream**: `653b0a2` (Call Planner views), `6dbb463` (Service reports + ticket close guard), `192ef72` (PDF font fallback).
- **Adopted (`653b0a2`)**: Added `GET /api/calls/reschedules` (`{ items, total, page, pages, byWho }`) in `src/server/routes/phase2Calls.ts`, `status=all` support in `GET /api/calls` & `GET /api/native/tickets`, `customer`/`site` GPS enrichment in `GET /api/calls`, and `Day Timeline`, `Map View` (`OsmMapView`), and `Reschedule History` tabs in `src/client/views/Phase2CallsViews.tsx`.
- **Adopted (`6dbb463`, `192ef72`)**: Preserved custom Digital Field Service Report (`FieldServiceReport*` + bundled `NotoSans` PDF) and integrated `checkTicketCloseReports` close guard (blocking closure if a completed visit has an unapproved FSR, or requiring a >=10-char `exceptionNote` if a completed visit has no FSR) and `serviceCalls` FSR status chips into `nativeTicketService.ts`, `nativeTickets.ts`, and `NativeTicketsViews.tsx`.
- **Verified**: `tests/upstreamPhase4AndCloseGuard.pg.test.ts` (1/1), full sequential regression **32/32 suites (51/51 tests)** passed in 9m28s (`0` failed, `0` skipped), `typecheck`, `prisma validate`, `vite build` (`1.32s`), `npm audit` & `npm audit --omit=dev` (`0` vulnerabilities).

## 2026-12-10 — Complete Zone Master (`ed5162f`) & Quick Site in Asset Form (`3214c08`)
- **Adopted (`ed5162f`)**: Upgraded `GET/POST/PUT /api/service-zones` in `configMasters.ts` with `state`, `cities` normalization, city-in-state uniqueness guard, site/engineer counts, and rename propagation; upgraded `ServiceZonesView` CRUD and `SitesView` auto-zone + state-grouped dropdown.
- **Adopted (`3214c08`)**: Added inline Quick Site creation box inside `AssetsView` (`MastersViews.tsx`) that auto-opens for customers with 0 sites, auto-picks zone from city/state, creates the site via `POST /api/sites`, and auto-selects it.
- **Verified**: `test:maps` (`zone-master.png`, `quick-site-asset.png`, Maps privacy check) + all **22/22 automated test suites** passed (`0` npm audit vulns).

## 2026-12-10 — Maps & Tracking (`8979d67`) & ERPNext Discrepancy Resolution
- **Fetched Upstream**: `8979d67` (Maps & Tracking), `ed5162f` (Zone Master), `3214c08` (Quick Site in Asset Form).
- **Adopted (`8979d67`)**: Added `EngineerLocation`, `LocationRequest`, `RouteCache`, `TravelClaim` (`202612100005_maps_tracking_and_zones`), `mapsGeoService.ts`, `mapsTrackingService.ts`, `mapsTracking.ts` routes, `LiveMapView`, `TravelAllowanceView`, and `tests/mapsTracking.pg.test.ts` (`test:maps`).
- **Resolved ERPNext Discrepancies**: Verified 1 `Employee` on live ERPNext server with zero filters; all 56 skipped `Contact` rows were invalid/missing 10-digit Indian mobile (`badMobile: 56`, `noLink: 0`, `unknownCust: 0`); `713` fetched contact rows represented `705` unique `Contact.name` IDs across multi-customer Dynamic Link rows (+ 3 prior simulated contacts = `708`); added Contact deduplication in `erpnextSyncService.ts`.

## 2026-12-10 — Incremental Sync (`a5079c7` -> `1af53a5`) & ERPNext Sync Diagnosis
- **Fetched Upstream**: `1605bdc` (Engineer notifications & Web Push), `521badc` (ERPNext Sync Log, failure alerts, retry), `1af53a5` (Dropdown Options & Setup menu).
- **Adopted (`521badc`)**: Added `ErpnextSyncLog` (`202612100004_sync_log_and_dropdown_options`), `src/server/services/erpnextSyncLogService.ts`, `LiveErpNextHttpTransport` in `src/server/integrations/erpnextClient.ts`, `POST /api/integrations/erpnext/test`, `GET /api/integrations/erpnext/sync-logs`, `POST /api/integrations/erpnext/sync-logs/:id/retry`, and upgraded `IntegrationsStatusView` in `ConfigAndWorkforceViews.tsx`.
- **Adopted (`1af53a5`)**: Added `SelectOption` (`202612100004_sync_log_and_dropdown_options`), `src/server/services/selectOptionsService.ts`, `/api/options` & `/api/admin/options*` in `src/server/routes/configMasters.ts`, and `DropdownOptionsView` in `ConfigAndWorkforceViews.tsx`.
- **Reconciled (`1605bdc`, `a5079c7`)**: Verified existing `AppNotification`, `PushSubscription`, `My Jobs`, and Phase 2 Service Calls/Dispatch/Rate Card/Billing parity; wired sync failure/recovery watcher alerts.

## 2026-12-10 — Complete Senior-Dev Functional Alignment (`4feae4e` -> `a5079c7`)
- **Fetched Upstream**: `a5079c7` (`Phase 2 Call Planner: service calls, dispatch board, calendar, kanban, charges, approval, billing, rate card`).
- **Adopted (`4feae4e`)**: Implemented Custom Roles, Role Profiles, and Role Permission Manager in Prisma (`202612100002_custom_roles_profiles_permissions`), `src/server/services/rolePermissionService.ts`, `src/server/routes/stageDAdminAndReports.ts`, and `src/client/views/AdminReportsAuditViews.tsx` behind `DYNAMIC_ROLES_ENABLED=false` (with `Director` read-only and `Q12` `reopen` exclusion preserved).
- **Deferred (`a5079c7`)**: Phase 2 Call Planner, Dispatch Board, Rate Card, and Billing marked `APPROVAL REQUIRED` in `UPSTREAM_FUNCTIONAL_PARITY_MATRIX.md`.

## 2026-12-10 — Initial Baseline Reconciliation & Incremental Sync (`2b0eb5a` -> `4feae4e`)
- Mapped `C:\Users\ritik\Downloads\Zoho-Desk-and-FSM-architecture-main` to `2b0eb5a`; integrated `e3a6420` attachment guards (`c5b4652`).

## 2026-12-16 | da19089 through bbbb1d6 (Live GPS Hold, Dynamic Performance Settings & Local Price Book CRUD)

- Adopted `98f9eb2` & `bbbb1d6`: Lystloc attendance codes (`P`, `HD`, `A`) and optional `LYSTLOC_LIVE_API_KEY` / `LYSTLOC_CUSTOMER_API_KEY` fallback.
- Put live GPS (`v1.0/get/lt_record`) on hold (`isLystlocLiveGpsEnabled()` gated by `LYSTLOC_LIVE_GPS_ENABLED=true`, default `false`); Live Map and Integration Status display `"Live GPS API access pending from Lystloc."`, while `v1.1/checkins/day` Field Attendance and site visits continue operating.
- Implemented Dynamic Engineer Performance Settings (`GET/PUT /api/reports/performance/settings` + `TodayDashboardView` editor) and Local Price Book CRUD (`GET/POST/PUT /api/price-books` + `Rate Card & GST` UI).
- Passed **28/28** suites (**43/43** tests, `0` failed, `0` skipped, `11m6s`), `typecheck`, `prisma validate/generate`, `vite build`, and `npm audit` (`0` vulnerabilities).

## 2026-12-16 | 50d67d0 through da19089 (Lystloc Live Request Variants & Local Pricing Status)

- Adopted `a210c72` and `da19089`: `LiveLystlocHttpTransport.liveTracking()` cycles supported `emp_id` and `noTimezone` request shapes cleanly, and `syncLystlocLiveTracking()` prioritizes real attendance/engineer Lystloc IDs while skipping `demo-*` IDs.
- Empirically tested all `v1.0/get/lt_record` variants (`emp_id: ""` + `tz`, no `emp_id` + `tz`, `emp_id: ""` no `tz`, no `emp_id` no `tz`, plus all 11 individual `emp_id`s from `v1.1/checkins/day`): all returned `HTTP 200`, `responseCode: 0`, `"Invalid Input"`, `0` coordinates.
- Configured `localPricing` (`Local Pricing Enabled`) in `/api/integrations/status` and `IntegrationsStatusView` (`ConfigAndWorkforceViews.tsx`), removing ERPNext `Item Price` / `Price List` dependency from release blockers.
- Passed **28/28** suites (**43/43** tests, `0` failed, `0` skipped, `7m28s`), `typecheck`, `prisma validate/generate`, `vite build`, and `npm audit` (`0` vulnerabilities).

## 2026-12-16 | fa63038 through 50d67d0 (Field Attendance, Staff Mapping, Lystloc Customers & lt_record Fallback)

- Fetched and ported `4753d79`, `03e668e`, and `50d67d0` into Prisma/Express/React:
  - Additive migration `202612160006_lystloc_live` (`LystlocAttendance`, `LystlocEmployee`, `LystlocCustomer`, `LystlocCustomerContact`, `Engineer.lastAddress`; `15` migrations, `81` PostgreSQL tables).
  - `src/server/services/lystlocFieldService.ts` + `/api/lystloc/*` routes in `masters.ts`: Attendance board (`Present`/`Checked out`/`Absent`, multiple Lystloc time formats, top-level + nested `checkins[]`, PII-stripped admin `raw`), manual Staff Mapping with preview + branch lock + duplicate `409` check + `AuditEvent` history, Lystloc Customers & Contacts + Site linking, and `v1.0/get/lt_record` per-employee fallback on `Invalid Input`.
  - `src/client/views/LystlocFieldView.tsx` + `LiveMapView` (`MapsAndTravelViews.tsx`): 3-tab Field Attendance & Lystloc page, attendance status dots, `Refresh from Lystloc`, and unmapped engineer empty-state protection.
- Live Lystloc probes confirmed `v1.1/checkins/day` works (`HTTP 200`, `11` employees), while `v1.0/get/lt_record` (`Invalid Input`) and `v1.1/get/customer_details` (`Your API key do not match`) remain blocked by provider key/endpoint permissions.
- Passed **28/28** suites (**43/43** tests, `0` failed, `0` skipped), `typecheck`, `prisma validate/generate`, `vite build`, and `npm audit` (`0` vulnerabilities).

## 2026-12-16 | 0e39591 through fa63038 (Lystloc Live Read-Only + Engineer Performance & Live Map Completion)

- Reviewed `c9c3316`, `6f72aae`, and `fa63038`. Applied assignment tracking (`CallEngineer.assigned_at`, `202612160005`), `engineerPerformance.ts`, `TodayDashboardView.tsx` performance panel, and simulated visit review in `f595c60` / `760d2ee` (`809488d`).
- Empirically verified live read-only Lystloc endpoint `POST https://api.lystloc.com/v1.1/checkins/day` (`Content-Type: application/json`, `{ api_key, timezone: 'Asia/Kolkata', date }`) -> `HTTP 200`, `responseCode: 1`, `11` employees; completed `LiveLystlocHttpTransport`, `ingestLiveLystlocVisits`, `purgeExpiredLocations`, Mon–Sat `09:15–18:15` IST working-hours guard, `jobRunner.ts` `lystloc_sync`, `GET /api/integrations/lystloc/employees` (`masters:write`, `{ empId, name }` only), `GET /api/my-jobs/performance` + `My Performance` table (`Phase2CallsViews.tsx`), and `LiveMapView` search/filter/selected-engineer details (`MapsAndTravelViews.tsx`).
- Passed **28/28** suites (**41/41** tests, `0` failed, `0` skipped), 32-module + 8-width live Chromium audit (`8.2–27.8ms` warm API medians), `typecheck`, `prisma validate/generate`, `vite build`, and `npm audit` (`0` vulnerabilities).
- Remaining gates kept in place: 3 local DB engineers remain unmapped (`lystlocId: null`) pending admin confirmation; dynamic performance thresholds, automatic historical arrival backfill, and unauthorized inbound webhook push remain deferred/disabled.
