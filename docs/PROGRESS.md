# Phase checkpoint — 2026-12-08

Phase 1 checkpoint: `55a9546`. Baseline Phase 2 checkpoint: `8511a4b`.

## Completed in Phase 2 (offline & non-destructive)

- **Prisma schema audit & collation fix**: Audited all 35 MySQL models against all 9 SQLite business tables, PHP modules, `index.html` (`collectDiagnostics()`), and runtime JSON/state files. Fixed `202612080002_branch_import` collation mismatch (`utf8mb4_unicode_ci` -> `utf8mb4_bin` on `DeletedTicket`, `FsmFeedback`, `AppointmentTechnician`, `CacheSnapshot`) and added `202612080003_phase2_schema_audit`. Regenerated Prisma Client `7.10.1`.
- **Tenant & branch isolation**: Added composite `(branchId, ...)` foreign keys on `TicketHistory`, `DiagnosticResponse`, and `Asset` (plus `Ticket` normalized `contactId`, `serviceSiteId`, `billingSiteId` composite FKs); scoped `FsmFeedback` uniqueness to `(branchId, reportId)`; added quarantine ledger fields on `ImportRecord`.
- **SQLite-to-MySQL migration utility**: Added `analyzeSource()` dry-run analysis (row counts, status distributions, per-table deterministic hashes, duplicate detection, and cascading quarantine of unowned/cross-branch rows) alongside batched transactional `reconcile()`, Unicode preservation, UTC normalization, SHA-256 feedback token hashing, and idempotent rerun ledger checks.
- **Express 5 backend foundation**: Implemented `src/server/*` (Zod env validation, structured secret-redacting logger, Prisma MariaDB lifecycle, `/healthz` and `/readyz`, centralized error handling, scrypt + HMAC-SHA256 auth, branch RBAC authorization middleware, 38-route compatibility inventory with method guards, and graceful shutdown).
- **Documentation & verification**: Updated `DATABASE_SCHEMA.md`, `LEGACY_FIELD_MAPPING.md`, `BRANCH_ISOLATION_DESIGN.md`, `MIGRATION_PLAN.md`, `PROGRESS.md`, `MYSQL_SCHEMA_VERIFICATION.md`, `DATABASE_MIGRATION_REPORT.md`, and `PHASE_2_ACCEPTANCE_REPORT.md`.

## Verified Execution Summary (Node v24.23.0)

- **Passed (9/9 offline & HTTP tests)**:
  - `npx prisma validate` (35 models) — passed
  - `npm.cmd run typecheck` (`tsc --noEmit`) — passed
  - `npm.cmd run test:audit` — 1 passed, 0 failed, 0 skipped
  - `npm.cmd run test:migration` — 4 passed, 0 failed, 0 skipped
  - `npm.cmd run test:server` — 4 passed, 0 failed, 0 skipped
- **Blocked / Skipped (1 test)**:
  - `npm.cmd run test:mysql` (`tests/mysql.integration.test.ts`) — 1 skipped: blocked awaiting explicit approval to provision isolated MySQL target (`helpdesk_pro_test`) and least-privilege credentials (and Docker daemon is currently unavailable in this environment).

## Open Gates Before Phase 2 Acceptance & Phase 3

1. Explicit approval to create isolated MySQL databases (`helpdesk_pro_dev`, `helpdesk_pro_test`, `helpdesk_pro_shadow`) and dedicated least-privilege users (or start Docker daemon for `compose.yaml`).
2. Execution of `prisma migrate deploy`, `tests/mysql.integration.test.ts`, and twice-run synthetic migration against `helpdesk_pro_test`.
3. Implementation of remaining 37 legacy endpoint handlers and React UI workflows (Phase 3). No production import, OAuth mutation, scheduler change, or cutover is authorized.
