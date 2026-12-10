-- Additive Phase 2 migration: Service Calls, Dispatch/Calendar/Kanban, Rate Card, Billing, and Notifications (a5079c7 + 1605bdc)
CREATE TABLE IF NOT EXISTS "AppSetting" (
  "key" VARCHAR(60) PRIMARY KEY NOT NULL,
  "value" TEXT NOT NULL,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

INSERT INTO "AppSetting" ("key", "value") VALUES ('default_tax_rate', '18') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS "ChargeRate" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "line_type" VARCHAR(32) NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "unit" VARCHAR(32) NOT NULL DEFAULT 'per visit',
  "rate" NUMERIC(12,2) NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "ChargeRate_branch_id_name_key" ON "ChargeRate"("branch_id", "name");

CREATE TABLE IF NOT EXISTS "ServiceCall" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "call_no" VARCHAR(24) NOT NULL,
  "ticket_id" BIGINT,
  "parent_call_id" BIGINT,
  "call_type" VARCHAR(32) NOT NULL,
  "customer_id" BIGINT NOT NULL,
  "site_id" BIGINT NOT NULL,
  "contact_id" BIGINT,
  "category_id" BIGINT NOT NULL,
  "subject" VARCHAR(120) NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "priority" VARCHAR(4) NOT NULL,
  "coverage" VARCHAR(24) NOT NULL,
  "amc_id" BIGINT,
  "status" VARCHAR(32) NOT NULL DEFAULT 'Pending Assignment',
  "scheduled_date" DATE,
  "slot_start" VARCHAR(5),
  "slot_end" VARCHAR(5),
  "est_hours" NUMERIC(5,2),
  "material_status" VARCHAR(24) NOT NULL DEFAULT 'Not required',
  "material_notes" TEXT NOT NULL DEFAULT '',
  "coordinator_id" BIGINT,
  "started_at" TIMESTAMPTZ(3),
  "completed_at" TIMESTAMPTZ(3),
  "work_done" TEXT NOT NULL DEFAULT '',
  "cancel_reason" TEXT NOT NULL DEFAULT '',
  "charge_type" VARCHAR(24) NOT NULL,
  "tax_rate" NUMERIC(5,2) NOT NULL DEFAULT 18,
  "estimated_total" NUMERIC(12,2) NOT NULL DEFAULT 0,
  "approval_status" VARCHAR(24) NOT NULL DEFAULT 'Not needed',
  "approved_amount" NUMERIC(12,2),
  "approved_by_name" VARCHAR(140) NOT NULL DEFAULT '',
  "approval_method" VARCHAR(24) NOT NULL DEFAULT '',
  "approved_at" TIMESTAMPTZ(3),
  "approval_note" TEXT NOT NULL DEFAULT '',
  "actual_charge" NUMERIC(12,2),
  "invoice_status" VARCHAR(24) NOT NULL DEFAULT 'Not invoiced',
  "invoice_ref" VARCHAR(140) NOT NULL DEFAULT '',
  "payment_status" VARCHAR(24) NOT NULL DEFAULT 'Unpaid',
  "erpnext_visit_ref" VARCHAR(140) NOT NULL DEFAULT '',
  "created_by" BIGINT,
  "updated_by" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "is_deleted" BOOLEAN NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX IF NOT EXISTS "ServiceCall_branch_id_call_no_key" ON "ServiceCall"("branch_id", "call_no");
CREATE INDEX IF NOT EXISTS "ServiceCall_branch_status_date_idx" ON "ServiceCall"("branch_id", "status", "scheduled_date", "is_deleted");
CREATE INDEX IF NOT EXISTS "ServiceCall_branch_ticket_idx" ON "ServiceCall"("branch_id", "ticket_id");

CREATE TABLE IF NOT EXISTS "CallEngineer" (
  "call_id" BIGINT NOT NULL,
  "engineer_id" BIGINT NOT NULL,
  "is_lead" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "CallEngineer_pkey" PRIMARY KEY ("call_id", "engineer_id"),
  CONSTRAINT "CallEngineer_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ServiceCall"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS "CallEngineer_one_lead_idx" ON "CallEngineer"("call_id") WHERE "is_lead" = true;

CREATE TABLE IF NOT EXISTS "ServiceChargeLine" (
  "id" BIGSERIAL PRIMARY KEY,
  "call_id" BIGINT NOT NULL,
  "line_type" VARCHAR(32) NOT NULL,
  "description" VARCHAR(200) NOT NULL DEFAULT '',
  "qty" NUMERIC(10,2) NOT NULL DEFAULT 1,
  "rate" NUMERIC(12,2) NOT NULL,
  "amount" NUMERIC(12,2) NOT NULL,
  "sort_order" INT NOT NULL DEFAULT 0,
  CONSTRAINT "ServiceChargeLine_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ServiceCall"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE TABLE IF NOT EXISTS "CallActivity" (
  "id" BIGSERIAL PRIMARY KEY,
  "call_id" BIGINT NOT NULL,
  "activity_type" VARCHAR(24) NOT NULL,
  "message" TEXT NOT NULL,
  "user_id" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallActivity_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ServiceCall"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX IF NOT EXISTS "CallActivity_call_created_idx" ON "CallActivity"("call_id", "created_at");

CREATE TABLE IF NOT EXISTS "AppNotification" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "kind" VARCHAR(40) NOT NULL,
  "title" VARCHAR(140) NOT NULL,
  "body" TEXT NOT NULL DEFAULT '',
  "link" VARCHAR(200) NOT NULL DEFAULT '',
  "ref_module" VARCHAR(24),
  "ref_id" BIGINT,
  "actor_id" BIGINT,
  "read_at" TIMESTAMPTZ(3),
  "push_status" VARCHAR(16) NOT NULL DEFAULT 'none',
  "push_error" VARCHAR(300) NOT NULL DEFAULT '',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS "AppNotification_branch_user_idx" ON "AppNotification"("branch_id", "user_id", "created_at");

CREATE TABLE IF NOT EXISTS "PushSubscription" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "endpoint" TEXT NOT NULL,
  "p256dh" VARCHAR(200) NOT NULL,
  "auth" VARCHAR(100) NOT NULL,
  "device_label" VARCHAR(200) NOT NULL DEFAULT '',
  "failed_count" INT NOT NULL DEFAULT 0,
  "last_sent_at" TIMESTAMPTZ(3),
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

INSERT INTO "Role" ("code", "description", "is_system", "is_active")
VALUES ('Accounts Team', 'Approved service charges, invoice and payment status', false, true)
ON CONFLICT ("code") DO NOTHING;
