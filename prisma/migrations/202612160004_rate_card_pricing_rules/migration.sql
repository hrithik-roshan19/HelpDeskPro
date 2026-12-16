-- Additive migration for Rate Card item mapping, authorized zero-price flag, and Create Call line pricing status
ALTER TABLE "ChargeRate" ADD COLUMN IF NOT EXISTS "item_code" VARCHAR(191);
ALTER TABLE "ChargeRate" ADD COLUMN IF NOT EXISTS "tax_rate" DECIMAL(5, 2);
ALTER TABLE "ChargeRate" ADD COLUMN IF NOT EXISTS "is_zero_authorized" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ChargeRate" ADD COLUMN IF NOT EXISTS "updated_by" BIGINT;
CREATE INDEX IF NOT EXISTS "ChargeRate_branch_id_item_code_idx" ON "ChargeRate"("branch_id", "item_code");

ALTER TABLE "TicketLineItem" ADD COLUMN IF NOT EXISTS "pricing_status" VARCHAR(24) NOT NULL DEFAULT 'configured';
ALTER TABLE "TicketLineItem" ADD COLUMN IF NOT EXISTS "override_reason" VARCHAR(500) NOT NULL DEFAULT '';
