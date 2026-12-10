-- Additive Reference Integration Enhancements (AMC lifecycle + single primary contact constraint)
ALTER TABLE "Contract"
  ADD COLUMN IF NOT EXISTS "is_draft" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "renewed_from_id" BIGINT,
  ADD COLUMN IF NOT EXISTS "renewed_by_id" BIGINT;

CREATE INDEX IF NOT EXISTS "Contract_branch_renewed_from_idx"
  ON "Contract" ("branchId", "renewed_from_id");

CREATE UNIQUE INDEX IF NOT EXISTS "Contact_branch_customer_single_primary_idx"
  ON "Contact" ("branchId", "customerId")
  WHERE "is_primary" = true AND "is_deleted" = false AND "customerId" IS NOT NULL;
