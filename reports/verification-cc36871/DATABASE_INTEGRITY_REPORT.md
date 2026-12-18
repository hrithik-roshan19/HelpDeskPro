# PostgreSQL checks

A read-only transaction against helpdesk_pro_pern found 90 public tables, 20 completed migration entries excluding rolled-back entries, zero unfinished entries on that basis, and 123 foreign keys with zero unvalidated constraints. No schema change was applied.

| Aggregate anomaly | Rows |
|---|---:|
| Missing or cross-branch engineer/call links | 0 |
| Existing teams with lead count other than one | 0 |
| Non-null service call ticket IDs missing the same-branch ticket | 0 |
| FSR rows missing the same-branch service call | 0 |

These counts only cover the predicates shown. For example, the lead query groups existing CallEngineer rows and excludes calls without teams. Regression fixtures used helpdesk_pro_pern_test, confirmed by current_database() before execution. No development reset or migration rollback was attempted.
