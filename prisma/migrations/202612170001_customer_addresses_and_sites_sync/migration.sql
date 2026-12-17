ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "erpnext_address_id" VARCHAR(255);
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "address_type" VARCHAR(40) NOT NULL DEFAULT '';
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "last_synced_at" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX IF NOT EXISTS "Site_branchId_customerId_erpnext_address_id_key" ON "Site" ("branchId", "customerId", "erpnext_address_id");

CREATE TABLE IF NOT EXISTS "CustomerAddress" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "customer_id" BIGINT NOT NULL,
  "erpnext_address_id" VARCHAR(255) NOT NULL,
  "address_title" VARCHAR(255) NOT NULL DEFAULT '',
  "address_type" VARCHAR(40) NOT NULL DEFAULT '',
  "address_line1" TEXT NOT NULL DEFAULT '',
  "address_line2" TEXT NOT NULL DEFAULT '',
  "city" VARCHAR(120) NOT NULL DEFAULT '',
  "state" VARCHAR(120) NOT NULL DEFAULT '',
  "pincode" VARCHAR(24) NOT NULL DEFAULT '',
  "country" VARCHAR(80) NOT NULL DEFAULT '',
  "formatted_address" TEXT NOT NULL DEFAULT '',
  "is_primary" BOOLEAN NOT NULL DEFAULT FALSE,
  "is_shipping" BOOLEAN NOT NULL DEFAULT FALSE,
  "disabled" BOOLEAN NOT NULL DEFAULT FALSE,
  "last_synced_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "CustomerAddress_branch_id_customer_id_fkey"
    FOREIGN KEY ("branch_id", "customer_id") REFERENCES "Customer" ("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS "CustomerAddress_branch_id_customer_id_erpnext_address_id_key"
  ON "CustomerAddress" ("branch_id", "customer_id", "erpnext_address_id");
CREATE INDEX IF NOT EXISTS "CustomerAddress_branch_id_customer_id_disabled_idx"
  ON "CustomerAddress" ("branch_id", "customer_id", "disabled");
