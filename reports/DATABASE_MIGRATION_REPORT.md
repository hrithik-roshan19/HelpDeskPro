# Database Migration Report

**Date**: 2026-12-08
**Scope**: Synthetic SQLite-to-MySQL migration utility verification (`src/audit-source.ts`, `src/legacy-map.ts`, `src/migration/*`).
**Live Company Data**: **Not touched.** All legacy PHP files and SQLite databases remain read-only.

## 1. Executed Tests (Passed)

| Suite / Check | Result | Details |
|---|---|---|
| `npm.cmd run test:audit` | **Passed (1/1)** | Read-only SQLite preflight preserves source bytes, rejects `-wal` sidecars, and rejects missing tables. |
| `npm.cmd run test:migration` — two-branch projection | **Passed (1/1)** | All 9 tables (18 synthetic rows across 2 tenants/branches) project deterministically; UTC normalization (`2026-12-08T00:05:00+05:30` -> `2026-12-07 18:35:00.000`), Unicode (`परीक्षण 🔧 1`), SHA-256 feedback token digests, open-ended `amc.end_date=''` -> `null`, `null` vs `''` hash distinction, cross-branch rejection, and unmapped ownership rejection all verified. Source file bytes unchanged. |
| `npm.cmd run test:migration` — drift & unmarked data | **Passed (1/1)** | Rejects schema drift (`ALTER TABLE`) and non-synthetic SQLite files without `application_id = 0x48445354`. |
| `npm.cmd run test:migration` — dry-run & quarantine | **Passed (1/1)** | CLI `--mode dry-run` returns row counts, status distributions (`ticketsLocalStatus`, `ticketsZohoStatus`, `visitsOutcome`, `blockersStatus`, `amcStatus`), duplicate scan, and table hashes. `analyzeSource(..., { allowQuarantine: true })` cleanly quarantines unowned (`blockers:2`), cross-branch (`visits:1`), and dependent (`visits:2`) rows without admitting them to `projected` (15 admitted, 3 quarantined). |
| `npm.cmd run test:migration` — 9-table column parity | **Passed (1/1)** | Verified `legacyMap` covers 100% of columns across all 9 tables in `tests/fixtures/legacy-schema.sql`. |

## 2. Blocked / Skipped Tests (Pending Isolated MySQL Approval)

| Suite / Check | Result | Reason |
|---|---|---|
| `npm.cmd run test:mysql` (`tests/mysql.integration.test.ts`) | **Skipped / Blocked (0/1 run)** | Requires explicitly approved isolated database `helpdesk_pro_test` and `HELPDESK_TEST_DATABASE_URL` with least-privilege non-root credentials. |
| Twice-run MySQL `reconcile()` idempotency (`inserted = 0` on rerun) | **Blocked** | Implemented in `tests/mysql.integration.test.ts` and `src/migration/mysql.ts`; awaiting `helpdesk_pro_test` provisioning. |
| MySQL `ImportRecord` quarantine persistence (`recordQuarantined`) | **Blocked** | Implemented in `src/migration/mysql.ts`; awaiting `helpdesk_pro_test` provisioning. |

## 3. Summary Counts

- **Passed**: 5 tests (`test:audit` 1 + `test:migration` 4)
- **Failed**: 0 tests
- **Skipped / Blocked**: 1 integration test suite (`test:mysql`)
