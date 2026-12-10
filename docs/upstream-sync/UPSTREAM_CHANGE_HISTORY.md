# HelpDesk Pro — Upstream Change History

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
