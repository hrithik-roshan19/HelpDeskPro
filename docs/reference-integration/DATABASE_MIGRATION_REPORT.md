# HelpDesk Pro — Database Migration Report

- **Migration Added**: `prisma/migrations/202612100001_reference_integration_enhancements/migration.sql`
- **Schema Changes (Additive Only)**:
  - `Contract`: added `is_draft` (`BOOLEAN NOT NULL DEFAULT false`), `renewed_from_id` (`BIGINT`), `renewed_by_id` (`BIGINT`), and index `Contract_branch_renewed_from_idx`.
  - `Contact`: added partial unique index `Contact_branch_customer_single_primary_idx` on `("branchId", "customerId") WHERE "is_primary" = true AND "is_deleted" = false AND "customerId" IS NOT NULL`.
- **Verification**: Applied cleanly via `npx prisma migrate deploy` on both `helpdesk_pro_pern_test` and `helpdesk_pro_pern` with zero data loss; `npx prisma validate` and `npx prisma generate` passed.
- **Rollback**: `DROP INDEX IF EXISTS "Contact_branch_customer_single_primary_idx"; DROP INDEX IF EXISTS "Contract_branch_renewed_from_idx"; ALTER TABLE "Contract" DROP COLUMN IF EXISTS "renewed_by_id", DROP COLUMN IF EXISTS "renewed_from_id", DROP COLUMN IF EXISTS "is_draft";`
