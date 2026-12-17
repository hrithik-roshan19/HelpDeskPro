-- Additive migration for Unified Employee Mapping & FSR Historical Branding Snapshot
ALTER TABLE "LystlocEmployee"
  ADD COLUMN IF NOT EXISTS "classification" VARCHAR(32) NOT NULL DEFAULT 'unclassified',
  ADD COLUMN IF NOT EXISTS "email" VARCHAR(191) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(64) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "erpnext_employee_id" VARCHAR(191) NOT NULL DEFAULT '';

ALTER TABLE "service_reports"
  ADD COLUMN IF NOT EXISTS "branding_snapshot" JSONB;
