-- Additive migration for upstream commits 6cf3b35..0e39591
ALTER TABLE "Feedback" ADD COLUMN IF NOT EXISTS "experience" INTEGER;
ALTER TABLE "Feedback" ADD COLUMN IF NOT EXISTS "feedback_by" VARCHAR(140);

ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "email_signature" TEXT NOT NULL DEFAULT '';

ALTER TABLE "ServiceCall" ALTER COLUMN "charge_type" TYPE VARCHAR(40);
ALTER TABLE "ServiceCall" ADD COLUMN IF NOT EXISTS "completed_by_id" BIGINT;

DROP INDEX IF EXISTS "TravelClaim_call_id_engineer_id_key";
CREATE UNIQUE INDEX IF NOT EXISTS "TravelClaim_call_id_engineer_id_visit_date_key"
  ON "TravelClaim"("call_id", "engineer_id", "visit_date");

CREATE TABLE IF NOT EXISTS "CallReschedule" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "call_id" BIGINT NOT NULL,
  "from_date" DATE,
  "from_slot" VARCHAR(20) NOT NULL DEFAULT '',
  "to_date" DATE NOT NULL,
  "to_slot" VARCHAR(20) NOT NULL DEFAULT '',
  "requested_by" VARCHAR(16) NOT NULL,
  "reason" TEXT NOT NULL,
  "user_id" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CallReschedule_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ServiceCall"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX IF NOT EXISTS "CallReschedule_branch_id_call_id_idx" ON "CallReschedule"("branch_id", "call_id");

CREATE TABLE IF NOT EXISTS "CallVisitDay" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "call_id" BIGINT NOT NULL,
  "visit_date" DATE NOT NULL,
  "engineer_names" TEXT NOT NULL DEFAULT '',
  "reached_at" TIMESTAMPTZ(3),
  "left_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "work_done" TEXT NOT NULL DEFAULT '',
  "pending_work" TEXT NOT NULL DEFAULT '',
  "reason" VARCHAR(40) NOT NULL DEFAULT '',
  "note" TEXT NOT NULL DEFAULT '',
  "user_id" BIGINT,
  CONSTRAINT "CallVisitDay_call_id_fkey" FOREIGN KEY ("call_id") REFERENCES "ServiceCall"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX IF NOT EXISTS "CallVisitDay_branch_id_call_id_idx" ON "CallVisitDay"("branch_id", "call_id");

CREATE TABLE IF NOT EXISTS "RecordAssignment" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "record_key" VARCHAR(24) NOT NULL,
  "record_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "note" VARCHAR(300) NOT NULL DEFAULT '',
  "assigned_by" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "RecordAssignment_branch_id_record_key_record_id_user_id_key"
  ON "RecordAssignment"("branch_id", "record_key", "record_id", "user_id");
CREATE INDEX IF NOT EXISTS "RecordAssignment_branch_id_user_id_idx"
  ON "RecordAssignment"("branch_id", "user_id");

CREATE TABLE IF NOT EXISTS "RecordComment" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "record_key" VARCHAR(24) NOT NULL,
  "record_id" BIGINT NOT NULL,
  "user_id" BIGINT,
  "body" TEXT NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "edited_at" TIMESTAMPTZ(3),
  "deleted_at" TIMESTAMPTZ(3)
);
CREATE INDEX IF NOT EXISTS "RecordComment_branch_id_record_key_record_id_idx"
  ON "RecordComment"("branch_id", "record_key", "record_id");

CREATE TABLE IF NOT EXISTS "RecordActivity" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "record_key" VARCHAR(24) NOT NULL,
  "record_id" BIGINT NOT NULL,
  "user_id" BIGINT,
  "action" VARCHAR(24) NOT NULL,
  "changes" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "message" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "RecordActivity_branch_id_record_key_record_id_created_at_idx"
  ON "RecordActivity"("branch_id", "record_key", "record_id", "created_at");

CREATE TABLE IF NOT EXISTS "TicketEngineerRating" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "ticket_id" BIGINT NOT NULL,
  "engineer_id" BIGINT NOT NULL,
  "rating" INTEGER NOT NULL,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "TicketEngineerRating_ticket_id_engineer_id_key"
  ON "TicketEngineerRating"("ticket_id", "engineer_id");
CREATE INDEX IF NOT EXISTS "TicketEngineerRating_branch_id_engineer_id_idx"
  ON "TicketEngineerRating"("branch_id", "engineer_id");

CREATE TABLE IF NOT EXISTS "Communication" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "channel" VARCHAR(20) NOT NULL,
  "customer_id" BIGINT NOT NULL,
  "contact_id" BIGINT,
  "ticket_id" BIGINT,
  "from_address" VARCHAR(200) NOT NULL DEFAULT '',
  "to_address" TEXT NOT NULL,
  "cc" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "bcc" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "subject" VARCHAR(300) NOT NULL DEFAULT '',
  "body" TEXT NOT NULL DEFAULT '',
  "files" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "status" VARCHAR(24) NOT NULL DEFAULT 'Simulated',
  "error" TEXT NOT NULL DEFAULT '',
  "message_id" VARCHAR(300) NOT NULL DEFAULT '',
  "user_id" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "Communication_branch_id_customer_id_created_at_idx"
  ON "Communication"("branch_id", "customer_id", "created_at");
CREATE INDEX IF NOT EXISTS "Communication_branch_id_ticket_id_idx"
  ON "Communication"("branch_id", "ticket_id");

CREATE TABLE IF NOT EXISTS "EmailTemplate" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "name" VARCHAR(100) NOT NULL,
  "subject" VARCHAR(300) NOT NULL DEFAULT '',
  "body" TEXT NOT NULL DEFAULT '',
  "is_shared" BOOLEAN NOT NULL DEFAULT true,
  "created_by" BIGINT,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "EmailTemplate_branch_id_created_by_idx"
  ON "EmailTemplate"("branch_id", "created_by");
