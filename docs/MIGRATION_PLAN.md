# Migration and Reconciliation Plan

1. **Freeze Source Snapshot**: Obtain an approved, transactionally consistent offline SQLite snapshot (with empty/checkpointed `-wal` and `-journal` sidecars; enforced by `inspectSource()`). Inventory attachments, `agents.json`, `ignored-agents.json`, and authoritative `(tenant, branch)` ownership manifests separately; never copy OAuth token caches into fixtures or Git.
2. **Preflight Validation & Quarantine (`--mode dry-run`)**:
   - Verify exact 9-table schema parity (`openFixture()`), `utf8mb4` target lengths, UTC timestamp normalization (`+05:30`/offset -> UTC `DATETIME(3)`), `Asia/Kolkata` calendar dates (`DATE`), and SHA-256 feedback token hashing.
   - Detect duplicate `local_id`, `zoho_record_id`, and `fsm_feedback.report_id`.
   - Quarantine any row lacking authoritative `(tenant, branch)` ownership or containing unresolved/cross-branch references (`--quarantine-unowned` writes to `ImportRecord` with `status='quarantined'`, `branchId=NULL`, never to operational tables).
3. **Isolated Synthetic Verification (Phase 2 Gate)**:
   - Obtain explicit approval before creating `helpdesk_pro_test`, `helpdesk_pro_dev`, and `helpdesk_pro_shadow` with dedicated least-privilege credentials.
   - Apply Prisma migrations (`0001` -> `0002` -> `0003`) to `helpdesk_pro_test` and execute `tests/mysql.integration.test.ts` + CLI `apply` / rerun / `verify` against synthetic Unicode fixtures.
   - Confirm zero duplicates on rerun (`inserted = 0`, `verified = total`), cross-branch composite FK rejections, transaction rollbacks, and Express `/readyz` + RBAC checks.
4. **Reconciliation Gates**:
   - Verify exact row counts, PK sets, `ImportRecord` ledger hashes (`recordHash` and `targetHash`), status distributions, `utf8mb4_bin` case-sensitive IDs, attachment SHA-256 checksums, and `AUTO_INCREMENT` sequences reserved above imported IDs.
5. **Phase 3 Service Parity & Cutover Rehearsal**:
   - Implement remaining 37 legacy API routes and React UI views, test Zoho/scheduler failure and retry modes against synthetic fixtures, rehearse backup/restore and rollback into a separate database, and keep legacy PHP scheduled tasks isolated until explicit cutover approval.
