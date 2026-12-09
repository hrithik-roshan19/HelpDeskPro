# HelpDesk Pro — PostgreSQL Backup and Restore Guide

## Verified Full-Stack Restore (`test:stageE1`)
Executed against `helpdesk_pro_pern_test` (never overwriting `helpdesk_pro_pern`):
1. Created synthetic ticket with `TicketHistory`, `AuditEvent`, and uploaded PNG attachment (`e1-evidence.png`).
2. Backed up database with `pg_dump --format=custom` and archived `attachmentsDir`.
3. Truncated tables (`TRUNCATE ... CASCADE`) and wiped `attachmentsDir`.
4. Restored via `pg_restore --clean --if-exists --no-owner --no-privileges` and restored `attachmentsDir`.
5. **Verified**: `_prisma_migrations` (`>=4`), `Admin` login (`200`), attachment download (`200` with byte-exact PNG match), `TicketHistory`, and `AuditEvent` all survived restore intact.
