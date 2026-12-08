# MySQL Schema Verification Report

**Date**: 2026-12-08
**Target Engine**: MySQL Server `8.0.46` (`mysql.exe` verified at `C:\Program Files\MySQL\MySQL Server 8.0\bin\mysql.exe`; Docker daemon unavailable at `npipe:////./pipe/docker_engine`).
**Execution Status**: **Static & SQL audit complete; live MySQL execution BLOCKED awaiting explicit database/user provisioning approval.**

## 1. Environment Check Results (Read-Only)

| Check | Result | Notes |
|---|---|---|
| Node.js 24 LTS | Passed (`v24.23.0`) | Locked dependencies (`npm run typecheck` clean) |
| `mysql.exe` CLI | Present (`8.0.46`) | Installed locally |
| Port `127.0.0.1:3306` in sandbox | Unreachable (`False`) | Sandbox blocks network/socket and SCM queries; live MySQL80 check requires approved host command |
| Docker Engine | Unavailable | `failed to connect to the docker API at npipe:////./pipe/docker_engine` |
| `npx prisma validate` | Passed | Validated all 35 models in `prisma/schema.prisma` |
| `npx prisma generate` | Passed | Generated Prisma Client `7.10.1` to `src/generated/prisma` |

## 2. Migration SQL Review Findings

1. **`202612080001_foundation/migration.sql`**: Creates 31 baseline tables with `DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_bin`.
2. **`202612080002_branch_import/migration.sql`**:
   - **Defect caught & fixed**: `DeletedTicket`, `FsmFeedback`, `AppointmentTechnician`, and `CacheSnapshot` had been generated with `COLLATE utf8mb4_unicode_ci`, which conflicted with `utf8mb4_bin` in `SyncState -> CacheSnapshot` (`stream`, `publishedVersion`) foreign keys and risked case-folding `FsmFeedback.reportId`. Updated all 4 table definitions to `COLLATE utf8mb4_bin`.
3. **`202612080003_phase2_schema_audit/migration.sql`**:
   - Hardens cross-branch composite FKs on `TicketHistory`, `DiagnosticResponse`, `Asset`, and `Ticket` (`contactId`, `serviceSiteId`, `billingSiteId`).
   - Adds missing fields for `Engineer` (`agents.json` + `ignored-agents.json`), `DiagnosticResponse` (`index.html`), `WorkOrder`, `ServiceAppointment`, `AppointmentTechnician`, `BackgroundJob`, `SyncState`, `CacheSnapshot`, `AuditEvent`, `IntegrationEvent`, `ImportRecord` quarantine status, and branch-scoped indexes.

## 3. Live MySQL Verification Matrix

| Verification Item | Status | Notes |
|---|---|---|
| Authenticated connectivity & MySQL 8.0 check | **Blocked** | Requires explicit approval for `helpdesk_pro_test` DB & dedicated least-privilege user |
| Apply migrations (`0001` -> `0002` -> `0003`) | **Blocked** | Pending isolated `helpdesk_pro_test` approval |
| Table creation & `utf8mb4_bin` collation check | **Blocked** | Covered in `tests/mysql.integration.test.ts` (skipped) |
| Case-sensitive external ID (`Case-ID` vs `case-id`) | **Blocked** | Covered in `tests/mysql.integration.test.ts` (skipped) |
| Cross-branch composite FK rejection | **Blocked** | Covered in `tests/mysql.integration.test.ts` (skipped) |
| Transaction rollback & duplicate prevention | **Blocked** | Covered in `tests/mysql.integration.test.ts` (skipped) |
