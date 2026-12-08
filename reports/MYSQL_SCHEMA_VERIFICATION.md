# MySQL Schema Verification Report

**Date**: 2026-12-08
**Target Engine**: MySQL Community Server `8.0.46` (`MySQL80` service running at `localhost:3306`)
**Verification Runtime**: Node.js `v24.23.0` + Prisma `7.10.1` + `@prisma/adapter-mariadb`

## 1. Environment & Connectivity Verification

| Check | Result | Details |
|---|---|---|
| `helpdesk_pro_dev` connectivity | **Passed** | `version: 8.0.46`, `charset: utf8mb4`, `collation: utf8mb4_bin` |
| `helpdesk_pro_test` connectivity | **Passed** | `version: 8.0.46`, `charset: utf8mb4`, `collation: utf8mb4_bin` |
| `helpdesk_pro_shadow` connectivity | **Passed** | `version: 8.0.46`, `charset: utf8mb4`, `collation: utf8mb4_bin` |
| `npx prisma validate` | **Passed** | Validated 35 models in `prisma/schema.prisma` |
| `npx prisma generate` | **Passed** | Generated Prisma Client `7.10.1` |
| `npx prisma migrate deploy` (`helpdesk_pro_dev`) | **Passed** | Applied `0001_foundation`, `0002_branch_import`, `0003_phase2_schema_audit`, `0004_ticket_diagnostics_and_index_cleanup` |
| `npx prisma migrate deploy` (`helpdesk_pro_test`) | **Passed** | Applied all 4 migrations; `prisma migrate status` reports up to date |
| `npx prisma migrate diff --exit-code` (`helpdesk_pro_test`) | **Passed** | Exit code `0` (`No difference detected`) |

## 2. Schema Defect Caught & Resolved During Live Verification

- Initial `test:mysql` run failed with MySQL `1054: Unknown column 'diagnostics' in 'field list'` because `Ticket.diagnostics` had been declared solely as a Prisma relation array while `legacyMap` mapped `tickets.diagnostics` to a raw text column.
- Resolved by renaming the relation to `Ticket.diagnosticResponses` and adding `Ticket.diagnostics String? @db.LongText` in migration `202612080004_ticket_diagnostics_and_index_cleanup`, while dropping 12 redundant single-column FK indexes left over from `0001_foundation`.

## 3. Live MySQL Verification Results (`tests/mysql.integration.test.ts`)

| Verification Item | Status | Observed Evidence |
|---|---|---|
| All 35 model tables created | **Passed** | `information_schema.TABLES` returned 35 domain tables (excluding `_prisma_migrations`) |
| `utf8mb4_bin` table collation | **Passed** | All 35 tables verified `TABLE_COLLATION = 'utf8mb4_bin'` |
| Foreign keys & composite FKs | **Passed** | `>= 50` FK constraints and `>= 24` multi-column composite `(branchId, ...)` FKs verified in `information_schema` |
| Case-sensitive external IDs | **Passed** | `Case-ID` and `case-id` coexist cleanly in `Ticket.localId`; `Ext-Wo-1` and `ext-wo-1` coexist in `ExternalMapping` |
| Unicode & Hindi preservation | **Passed** | `परीक्षण 🔧 1` stored and retrieved unchanged |
| Cross-branch composite FK restriction | **Passed** | Cross-branch inserts into `Visit`, `TicketHistory`, `DiagnosticResponse`, `Asset`, `PlanAssignment`, and `ExternalMapping` rejected by MySQL |
| Transaction rollback | **Passed** | Forced error inside `$transaction` rolled back `TicketHistory` insert (`count = 0`) |
| Date & UTC timestamp behavior | **Passed** | `+05:30` input stored as `2026-12-07T18:35:00.000Z`; `CallPlan.planDate` preserved as `2026-12-08` |
