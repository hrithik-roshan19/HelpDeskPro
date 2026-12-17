-- AlterTable: CallEngineer job lifecycle timestamps & manual arrival reason
ALTER TABLE "CallEngineer"
  ADD COLUMN IF NOT EXISTS "accepted_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "work_started_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "left_site_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "manual_arrival_reason" TEXT NOT NULL DEFAULT '';

-- CreateTable: service_reports
CREATE TABLE "service_reports" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_no" VARCHAR(32) NOT NULL,
  "ticket_id" BIGINT,
  "call_id" BIGINT NOT NULL,
  "visit_day_id" BIGINT,
  "visit_date" DATE NOT NULL,
  "is_consolidated" BOOLEAN NOT NULL DEFAULT false,
  "customer_id" BIGINT NOT NULL,
  "site_id" BIGINT NOT NULL,
  "primary_engineer_id" BIGINT,
  "completed_by_id" BIGINT,
  "status" VARCHAR(32) NOT NULL DEFAULT 'Draft',
  "resolution_status" VARCHAR(40) NOT NULL DEFAULT 'Resolved',
  "current_revision" INTEGER NOT NULL DEFAULT 1,
  "accepted_at" TIMESTAMPTZ(3),
  "travel_started_at" TIMESTAMPTZ(3),
  "arrived_at" TIMESTAMPTZ(3),
  "work_started_at" TIMESTAMPTZ(3),
  "work_completed_at" TIMESTAMPTZ(3),
  "departed_at" TIMESTAMPTZ(3),
  "submitted_at" TIMESTAMPTZ(3),
  "reviewed_at" TIMESTAMPTZ(3),
  "approved_at" TIMESTAMPTZ(3),
  "travel_duration_min" INTEGER,
  "service_duration_min" INTEGER,
  "customer_snapshot" JSONB,
  "site_snapshot" JSONB,
  "asset_snapshots" JSONB,
  "reported_problem" TEXT NOT NULL DEFAULT '',
  "actual_issue" TEXT NOT NULL DEFAULT '',
  "inspection_findings" TEXT NOT NULL DEFAULT '',
  "root_cause" TEXT NOT NULL DEFAULT '',
  "diagnostic_observations" TEXT NOT NULL DEFAULT '',
  "condition_before" TEXT NOT NULL DEFAULT '',
  "technical_readings" TEXT NOT NULL DEFAULT '',
  "work_performed" TEXT NOT NULL DEFAULT '',
  "repair_details" TEXT NOT NULL DEFAULT '',
  "maintenance_activities" TEXT NOT NULL DEFAULT '',
  "configuration_changes" TEXT NOT NULL DEFAULT '',
  "replaced_components" TEXT NOT NULL DEFAULT '',
  "testing_performed" TEXT NOT NULL DEFAULT '',
  "condition_after" TEXT NOT NULL DEFAULT '',
  "final_resolution_notes" TEXT NOT NULL DEFAULT '',
  "recommendations" TEXT NOT NULL DEFAULT '',
  "engineer_ack_at" TIMESTAMPTZ(3),
  "engineer_ack_by_id" BIGINT,
  "engineer_ack_name" VARCHAR(160) NOT NULL DEFAULT '',
  "engineer_sig_data" TEXT,
  "reviewed_by_id" BIGINT,
  "review_notes" TEXT NOT NULL DEFAULT '',
  "correction_reason" TEXT NOT NULL DEFAULT '',
  "approved_by_id" BIGINT,
  "pdf_stored_name" TEXT,
  "pdf_generated_at" TIMESTAMPTZ(3),
  "pdf_revision" INTEGER,
  "created_by" BIGINT,
  "updated_by" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "is_deleted" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "service_reports_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "service_reports_branch_id_report_no_key" ON "service_reports"("branch_id", "report_no");
CREATE INDEX "service_reports_branch_id_call_id_visit_date_idx" ON "service_reports"("branch_id", "call_id", "visit_date");
CREATE INDEX "service_reports_branch_id_customer_id_visit_date_idx" ON "service_reports"("branch_id", "customer_id", "visit_date");
CREATE INDEX "service_reports_branch_id_status_visit_date_idx" ON "service_reports"("branch_id", "status", "visit_date");
CREATE INDEX "service_reports_branch_id_ticket_id_idx" ON "service_reports"("branch_id", "ticket_id");

-- CreateTable: service_report_revisions
CREATE TABLE "service_report_revisions" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_id" BIGINT NOT NULL,
  "revision_no" INTEGER NOT NULL,
  "status" VARCHAR(32) NOT NULL,
  "snapshot_json" JSONB NOT NULL,
  "change_summary" TEXT NOT NULL DEFAULT '',
  "changed_by" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_report_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_report_revisions_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "service_reports"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "service_report_revisions_report_id_revision_no_key" ON "service_report_revisions"("report_id", "revision_no");
CREATE INDEX "service_report_revisions_branch_id_report_id_idx" ON "service_report_revisions"("branch_id", "report_id");

-- CreateTable: service_report_tasks
CREATE TABLE "service_report_tasks" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_id" BIGINT NOT NULL,
  "ticket_task_id" BIGINT,
  "title" VARCHAR(200) NOT NULL,
  "instructions" TEXT NOT NULL DEFAULT '',
  "asset_id" BIGINT,
  "status" VARCHAR(24) NOT NULL DEFAULT 'Pending',
  "remarks" TEXT NOT NULL DEFAULT '',
  "completed_by_id" BIGINT,
  "completed_by_name" VARCHAR(160) NOT NULL DEFAULT '',
  "completed_at" TIMESTAMPTZ(3),
  "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "service_report_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_report_tasks_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "service_reports"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX "service_report_tasks_branch_id_report_id_idx" ON "service_report_tasks"("branch_id", "report_id");

-- CreateTable: service_report_parts
CREATE TABLE "service_report_parts" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_id" BIGINT NOT NULL,
  "item_id" BIGINT,
  "item_code" VARCHAR(120) NOT NULL DEFAULT '',
  "item_name" VARCHAR(200) NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "qty" DECIMAL(10, 2) NOT NULL DEFAULT 1,
  "unit" VARCHAR(32) NOT NULL DEFAULT 'Nos',
  "serial_number" VARCHAR(120) NOT NULL DEFAULT '',
  "old_component_details" TEXT NOT NULL DEFAULT '',
  "replacement_details" TEXT NOT NULL DEFAULT '',
  "coverage_type" VARCHAR(24) NOT NULL DEFAULT 'Chargeable',
  "is_estimated" BOOLEAN NOT NULL DEFAULT false,
  "unit_rate" DECIMAL(12, 2),
  "remarks" TEXT NOT NULL DEFAULT '',
  "recorded_by_id" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "service_report_parts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_report_parts_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "service_reports"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX "service_report_parts_branch_id_report_id_idx" ON "service_report_parts"("branch_id", "report_id");

-- CreateTable: service_report_evidences
CREATE TABLE "service_report_evidences" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_id" BIGINT NOT NULL,
  "attachment_id" BIGINT,
  "stored_name" TEXT NOT NULL,
  "original_name" TEXT NOT NULL,
  "mime_type" VARCHAR(120) NOT NULL,
  "size_bytes" BIGINT NOT NULL,
  "sha256" BYTEA,
  "category" VARCHAR(24) NOT NULL DEFAULT 'before',
  "caption" VARCHAR(250) NOT NULL DEFAULT '',
  "visit_date" DATE NOT NULL,
  "uploaded_by_id" BIGINT,
  "uploaded_by_name" VARCHAR(160) NOT NULL DEFAULT '',
  "uploaded_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "is_deleted" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "service_report_evidences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_report_evidences_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "service_reports"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX "service_report_evidences_branch_id_report_id_category_idx" ON "service_report_evidences"("branch_id", "report_id", "category");

-- CreateTable: service_report_acknowledgements
CREATE TABLE "service_report_acknowledgements" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "report_id" BIGINT NOT NULL,
  "revision_no" INTEGER NOT NULL,
  "outcome" VARCHAR(32) NOT NULL,
  "rep_name" VARCHAR(160) NOT NULL DEFAULT '',
  "rep_designation" VARCHAR(120) NOT NULL DEFAULT '',
  "customer_remarks" TEXT NOT NULL DEFAULT '',
  "acknowledgement_text" TEXT NOT NULL DEFAULT '',
  "acknowledged_checkbox" BOOLEAN NOT NULL DEFAULT false,
  "signature_data_url" TEXT,
  "signature_sha256" VARCHAR(64),
  "exception_reason" TEXT NOT NULL DEFAULT '',
  "captured_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "captured_by_id" BIGINT,
  "is_invalidated" BOOLEAN NOT NULL DEFAULT false,
  "invalidated_at" TIMESTAMPTZ(3),
  "invalidation_reason" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "service_report_acknowledgements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "service_report_acknowledgements_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "service_reports"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE INDEX "service_report_acknowledgements_branch_id_report_id_revision_no_idx" ON "service_report_acknowledgements"("branch_id", "report_id", "revision_no");
