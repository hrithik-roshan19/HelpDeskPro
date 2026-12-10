# HelpDesk Pro — Upstream Change History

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
