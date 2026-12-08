# Migration and reconciliation plan

1. Freeze a consistent source snapshot at an approved time; account for WAL and associated files. Read-only catalog inspection is not a backup. Inventory attachments, agent roster and identity mappings separately; never copy token caches into fixtures.
2. Validate tenant/branch ownership, ID uniqueness, orphaned links, status vocabulary, source timestamp formats, Unicode and target lengths. Preserve raw source forms and quarantine ambiguous rows. Never silently truncate or grant a role.
3. Write a synthetic Unicode fixture covering drafts, deleted tickets, unlinked feedback, multiple engineers, incomplete plans and missing parents. Stage by stable source identity. Batch in transactions with source hashes and a run ledger. On rerun accept identical rows, reject conflicting destination edits.
4. Compare row counts **and** exact PK sets, reference edges, null vs empty, status distributions and typed, ordered per-record hashes. Verify external IDs, attachment checksums, dates and representative workflows. Keep discrepancies local; log only counts and opaque run IDs.
5. Exercise failures/restarts, duplicate claims, partial pagination and OAuth retry with fixtures. Compare populated-cache medians under equal conditions. Retain PHP tasks and integrations until cutover is approved; never run competing production schedulers.
6. Before cutover rehearse backup restoration into a different database and rollback with writes reconciled. Production import, external writes and deployment are separate approvals.
