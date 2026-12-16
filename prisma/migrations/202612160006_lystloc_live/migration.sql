ALTER TABLE "Engineer" ADD COLUMN IF NOT EXISTS "last_address" VARCHAR(300) NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS "LystlocAttendance" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "emp_id" VARCHAR(140) NOT NULL,
  "emp_name" VARCHAR(140) NOT NULL DEFAULT '',
  "engineer_id" BIGINT,
  "day" VARCHAR(10) NOT NULL,
  "status" VARCHAR(20) NOT NULL,
  "lystloc_status" VARCHAR(60) NOT NULL DEFAULT '',
  "first_in" TIMESTAMPTZ(3),
  "last_out" TIMESTAMPTZ(3),
  "worked_min" INTEGER NOT NULL DEFAULT 0,
  "visit_count" INTEGER NOT NULL DEFAULT 0,
  "visit_min" INTEGER NOT NULL DEFAULT 0,
  "sessions" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "visits" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "raw" JSONB,
  "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW(),
  CONSTRAINT "LystlocAttendance_status_check" CHECK ("status" IN ('Present', 'Checked out', 'Absent'))
);

CREATE UNIQUE INDEX IF NOT EXISTS "LystlocAttendance_branch_id_emp_id_day_key" ON "LystlocAttendance" ("branch_id", "emp_id", "day");
CREATE INDEX IF NOT EXISTS "LystlocAttendance_branch_id_day_idx" ON "LystlocAttendance" ("branch_id", "day");
CREATE INDEX IF NOT EXISTS "LystlocAttendance_branch_id_engineer_id_day_idx" ON "LystlocAttendance" ("branch_id", "engineer_id", "day");

CREATE TABLE IF NOT EXISTS "LystlocEmployee" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "emp_id" VARCHAR(140) NOT NULL,
  "name" VARCHAR(140) NOT NULL DEFAULT '',
  "latitude" DECIMAL(9, 6),
  "longitude" DECIMAL(9, 6),
  "last_seen_at" TIMESTAMPTZ(3),
  "short_address" VARCHAR(300) NOT NULL DEFAULT '',
  "long_address" TEXT NOT NULL DEFAULT '',
  "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "LystlocEmployee_branch_id_emp_id_key" ON "LystlocEmployee" ("branch_id", "emp_id");

CREATE TABLE IF NOT EXISTS "LystlocCustomer" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "customer_id" VARCHAR(60) NOT NULL,
  "customer_code" VARCHAR(60) NOT NULL DEFAULT '',
  "customer_name" VARCHAR(200) NOT NULL,
  "address" TEXT NOT NULL DEFAULT '',
  "latitude" DECIMAL(9, 6),
  "longitude" DECIMAL(9, 6),
  "added_on" VARCHAR(30) NOT NULL DEFAULT '',
  "contacts_count" INTEGER NOT NULL DEFAULT 0,
  "emp_id" VARCHAR(140) NOT NULL DEFAULT '',
  "emp_name" VARCHAR(140) NOT NULL DEFAULT '',
  "site_id" BIGINT,
  "contacts_synced_at" TIMESTAMPTZ(3),
  "synced_at" TIMESTAMPTZ(3) NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS "LystlocCustomer_branch_id_customer_id_key" ON "LystlocCustomer" ("branch_id", "customer_id");
CREATE INDEX IF NOT EXISTS "LystlocCustomer_branch_id_customer_name_idx" ON "LystlocCustomer" ("branch_id", "customer_name");
CREATE INDEX IF NOT EXISTS "LystlocCustomer_branch_id_site_id_idx" ON "LystlocCustomer" ("branch_id", "site_id");

CREATE TABLE IF NOT EXISTS "LystlocCustomerContact" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "lystloc_customer_id" BIGINT NOT NULL,
  "added_on" VARCHAR(30) NOT NULL DEFAULT '',
  "name" VARCHAR(200) NOT NULL DEFAULT '',
  "phone" VARCHAR(40) NOT NULL DEFAULT '',
  "email" VARCHAR(200) NOT NULL DEFAULT '',
  "address" TEXT NOT NULL DEFAULT '',
  "website" VARCHAR(300) NOT NULL DEFAULT '',
  "card_image" VARCHAR(500) NOT NULL DEFAULT '',
  CONSTRAINT "LystlocCustomerContact_lystloc_customer_id_fkey" FOREIGN KEY ("lystloc_customer_id") REFERENCES "LystlocCustomer" ("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "LystlocCustomerContact_branch_id_lystloc_customer_id_idx" ON "LystlocCustomerContact" ("branch_id", "lystloc_customer_id");
