# Database migration — not executed

Offline foundation: Prisma validated the initial 31-model MySQL schema. SQL generated, not applied. The read-only metadata preflight passed a synthetic test covering preserved file bytes, WAL detection and table drift. No data migration, hash reconciliation or SQL-engine test passed.

Nine business tables and the SQLite sequence table were discovered using read-only schema metadata. [Actual DDL and mapping](../docs/DATABASE_SCHEMA.md). No customer rows were extracted, imported or compared. No row-count, FK, status-distribution or hash parity claim. See [reconciliation gates](../docs/MIGRATION_PLAN.md).
