# Database Migration Report

**Date**: 2026-12-08
**Target**: Isolated MySQL `8.0.46` (`helpdesk_pro_test`) via synthetic SQLite fixtures (`0x48445354`).
**Live Company Data**: **Untouched.** Original PHP app, SQLite DB, and practical DB were never accessed or modified.

## 1. Executed Test Suites (Post-Fix)

| Suite / Check | Passed | Failed | Skipped | Details |
|---|---:|---:|---:|---|
| `npm.cmd run test:audit` | 1 | 0 | 0 | Read-only SQLite preflight preserves source bytes, rejects `-wal` sidecars, and rejects missing tables. |
| `npm.cmd run test:migration` | 4 | 0 | 0 | Deterministic 9-table projection, Unicode/UTC/digest transforms, drift rejection, dry-run status distributions & table hashes, and quarantine logic. |
| `npm.cmd run test:mysql` | 1 | 0 | 0 | Executed CLI `dry-run`, `apply` run #1 (`inserted: 18, verified: 18`), `apply` run #2 (`inserted: 0, verified: 18`), `verify` (`inserted: 0, verified: 18`), interrupted-batch recovery (`4` committed -> `14` resumed), and `ImportRecord` quarantine ledger (`2` quarantined). |

## 2. Parity & Idempotency Evidence

- **Source protection**: Byte-for-byte `Buffer` comparison before and after CLI migration confirmed the synthetic SQLite file remained unmodified.
- **Idempotency**: Running `src/migration/cli.ts --mode apply` twice against `helpdesk_pro_test` produced `inserted: 18, verified: 18` on Run 1 and `inserted: 0, verified: 18` on Run 2, with `mode: verify` confirming `0` discrepancies.
- **Interrupted migration recovery**: Stopping after 2 committed batches (4 rows in `ImportRecord`) and re-running `reconcile()` cleanly verified the 4 committed rows and inserted the remaining 14 rows (`inserted: 14, verified: 18`).
- **Quarantine ledger**: Unmapped/cross-branch rows were excluded from operational tables and recorded in `ImportRecord` with `status = 'quarantined'` and `branchId = NULL`.

