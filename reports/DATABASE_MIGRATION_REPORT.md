# Database migration — not executed

Nine business tables and the SQLite sequence table were discovered using read-only schema metadata. [Actual DDL and mapping](../docs/DATABASE_SCHEMA.md). No customer rows were extracted, imported or compared. No row-count, FK, status-distribution or hash parity claim. See [reconciliation gates](../docs/MIGRATION_PLAN.md).
