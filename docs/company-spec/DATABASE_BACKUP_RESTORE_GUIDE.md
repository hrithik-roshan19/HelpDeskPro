# HelpDesk Pro — PostgreSQL Backup and Restore Guide

## Scripts
- `scripts/backup-prototype.ps1`: Runs `pg_dump --format=custom --no-owner --no-privileges` (stripping `?schema=...` for libpq compatibility) against `helpdesk_pro_pern` or `helpdesk_pro_pern_test`.
- `scripts/restore-test-prototype.ps1`: Runs `pg_restore --clean --if-exists --no-owner --no-privileges` **strictly against `helpdesk_pro_pern_test`** (never against `helpdesk_pro_pern`).

## Verified Test Run
- Executed `.\scripts\backup-prototype.ps1 -Database helpdesk_pro_pern_test` -> `218,133` bytes (`helpdesk_pro_pern_test-*.dump`).
- Executed `.\scripts\restore-test-prototype.ps1 -DumpFile ...` -> exited `0`, followed by full 14-suite regression (`20/20` passed).
- Include the `HELPDESK_ATTACHMENTS_DIR` directory alongside database dumps during backups.
