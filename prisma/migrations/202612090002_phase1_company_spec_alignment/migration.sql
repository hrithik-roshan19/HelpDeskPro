-- DropIndex
DROP INDEX "Asset_branchId_siteId_idx";

-- DropIndex
DROP INDEX "Contact_branchId_customerId_idx";

-- DropIndex
DROP INDEX "Contract_branchId_status_endDate_idx";

-- DropIndex
DROP INDEX "Customer_branchId_idx";

-- DropIndex
DROP INDEX "Engineer_branchId_status_isIgnored_idx";

-- DropIndex
DROP INDEX "Site_branchId_customerId_idx";

-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "asset_code" VARCHAR(32),
ADD COLUMN     "brand" VARCHAR(128),
ADD COLUMN     "category" VARCHAR(64),
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "customer_id" BIGINT,
ADD COLUMN     "erpnext_item_code" VARCHAR(191),
ADD COLUMN     "installation_date" DATE,
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "model_name" VARCHAR(191),
ADD COLUMN     "parent_asset_id" BIGINT,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT,
ADD COLUMN     "warranty_end" DATE,
ADD COLUMN     "warranty_start" DATE,
ADD COLUMN     "warranty_status" VARCHAR(32);

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "entity_id" BIGINT,
ADD COLUMN     "entity_type" VARCHAR(32),
ADD COLUMN     "file_type" VARCHAR(32),
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT;

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "designation" VARCHAR(128),
ADD COLUMN     "erpnext_id" VARCHAR(191),
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "is_primary" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT,
ADD COLUMN     "whatsapp" VARCHAR(32);

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "billing_cycle" VARCHAR(32),
ADD COLUMN     "contract_code" VARCHAR(32),
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "document_path" TEXT,
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sla_policy_id" BIGINT,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT;

-- AlterTable
ALTER TABLE "Customer" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "customer_group" VARCHAR(191),
ADD COLUMN     "erpnext_id" VARCHAR(191),
ADD COLUMN     "gstin" VARCHAR(64),
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "last_synced_at" TIMESTAMPTZ(3),
ADD COLUMN     "status" VARCHAR(32) NOT NULL DEFAULT 'Active',
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT;

-- AlterTable
ALTER TABLE "Engineer" ADD COLUMN     "base_zone" VARCHAR(64),
ADD COLUMN     "can_lead" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "erpnext_employee_id" VARCHAR(191),
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "lystloc_id" VARCHAR(191),
ADD COLUMN     "max_jobs_per_day" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT,
ADD COLUMN     "user_id" BIGINT;

-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "geofence_m" INTEGER NOT NULL DEFAULT 200,
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "latitude" DECIMAL(10,7),
ADD COLUMN     "longitude" DECIMAL(10,7),
ADD COLUMN     "site_code" VARCHAR(32),
ADD COLUMN     "status" VARCHAR(32) NOT NULL DEFAULT 'Active',
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT,
ADD COLUMN     "zone" VARCHAR(64);

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "category_id" BIGINT,
ADD COLUMN     "coverage_overridden_by" BIGINT,
ADD COLUMN     "coverage_override_reason" TEXT,
ADD COLUMN     "coverage_type" VARCHAR(32),
ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "customer_hold_ms" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN     "first_responded_at" TIMESTAMPTZ(3),
ADD COLUMN     "fsm_wo_id" VARCHAR(191),
ADD COLUMN     "hold_started_at" TIMESTAMPTZ(3),
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "parent_ticket_id" BIGINT,
ADD COLUMN     "resolution_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "resolution_notes" TEXT,
ADD COLUMN     "resolution_type" VARCHAR(64),
ADD COLUMN     "resolved_at" TIMESTAMPTZ(3),
ADD COLUMN     "response_due_at" TIMESTAMPTZ(3),
ADD COLUMN     "service_charge" DECIMAL(12,2),
ADD COLUMN     "sla_alert_100_sent_at" TIMESTAMPTZ(3),
ADD COLUMN     "sla_alert_150_sent_at" TIMESTAMPTZ(3),
ADD COLUMN     "sla_alert_75_sent_at" TIMESTAMPTZ(3),
ADD COLUMN     "sla_policy_id" BIGINT,
ADD COLUMN     "sla_status" VARCHAR(32),
ADD COLUMN     "subcategory_id" BIGINT,
ADD COLUMN     "ticket_number" VARCHAR(32),
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "created_by" BIGINT,
ADD COLUMN     "engineer_id" BIGINT,
ADD COLUMN     "full_name" VARCHAR(191),
ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "is_deleted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "mobile" VARCHAR(32),
ADD COLUMN     "telegram_chat_id" VARCHAR(64),
ADD COLUMN     "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "updated_by" BIGINT;

-- CreateTable
CREATE TABLE "skills" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "skill_name" VARCHAR(128) NOT NULL,
    "category" VARCHAR(64),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "engineer_skills" (
    "branch_id" BIGINT NOT NULL,
    "engineer_id" BIGINT NOT NULL,
    "skill_id" BIGINT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "engineer_skills_pkey" PRIMARY KEY ("engineer_id","skill_id")
);

-- CreateTable
CREATE TABLE "amc_contract_sites" (
    "branch_id" BIGINT NOT NULL,
    "contract_id" BIGINT NOT NULL,
    "site_id" BIGINT NOT NULL,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amc_contract_sites_pkey" PRIMARY KEY ("contract_id","site_id")
);

-- CreateTable
CREATE TABLE "amc_contract_categories" (
    "branch_id" BIGINT NOT NULL,
    "contract_id" BIGINT NOT NULL,
    "category" VARCHAR(64) NOT NULL,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "amc_contract_categories_pkey" PRIMARY KEY ("contract_id","category")
);

-- CreateTable
CREATE TABLE "ticket_categories" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "name" VARCHAR(128) NOT NULL,
    "parent_id" BIGINT,
    "default_priority" VARCHAR(8) NOT NULL DEFAULT 'P3',
    "skill_id" BIGINT,
    "est_hours" DECIMAL(6,2),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ticket_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sla_policies" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "policy_name" VARCHAR(128) NOT NULL,
    "priority" VARCHAR(8) NOT NULL,
    "response_hrs" DECIMAL(6,2) NOT NULL,
    "resolution_hrs" DECIMAL(6,2) NOT NULL,
    "business_hours_only" BOOLEAN NOT NULL DEFAULT true,
    "escalate_l1_user_id" BIGINT,
    "escalate_l2_user_id" BIGINT,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "sla_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "business_hours" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "day_of_week" INTEGER NOT NULL,
    "start_time" VARCHAR(8) NOT NULL,
    "end_time" VARCHAR(8) NOT NULL,
    "is_working" BOOLEAN NOT NULL DEFAULT true,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "business_hours_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erpnext_holidays" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "holiday_list" VARCHAR(128) NOT NULL,
    "holiday_date" DATE NOT NULL,
    "description" VARCHAR(255),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "erpnext_holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "diagnostic_questions" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "category_id" BIGINT,
    "question_text" TEXT NOT NULL,
    "answer_type" VARCHAR(32) NOT NULL,
    "options" JSONB,
    "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "diagnostic_questions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ticket_assets" (
    "branch_id" BIGINT NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "asset_id" BIGINT NOT NULL,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ticket_assets_pkey" PRIMARY KEY ("ticket_id","asset_id")
);

-- CreateTable
CREATE TABLE "sla_hold_logs" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "ticket_id" BIGINT NOT NULL,
    "hold_reason" VARCHAR(64) NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL,
    "ended_at" TIMESTAMPTZ(3),
    "paused_ms" BIGINT NOT NULL DEFAULT 0,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sla_hold_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "number_sequences" (
    "branch_id" BIGINT NOT NULL,
    "scope_key" VARCHAR(32) NOT NULL,
    "last_value" BIGINT NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "number_sequences_pkey" PRIMARY KEY ("branch_id","scope_key")
);

-- CreateIndex
CREATE INDEX "skills_branch_id_is_deleted_idx" ON "skills"("branch_id", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "skills_branch_id_id_key" ON "skills"("branch_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "skills_branch_id_skill_name_key" ON "skills"("branch_id", "skill_name");

-- CreateIndex
CREATE INDEX "engineer_skills_branch_id_skill_id_idx" ON "engineer_skills"("branch_id", "skill_id");

-- CreateIndex
CREATE INDEX "amc_contract_sites_branch_id_site_id_idx" ON "amc_contract_sites"("branch_id", "site_id");

-- CreateIndex
CREATE INDEX "amc_contract_categories_branch_id_category_idx" ON "amc_contract_categories"("branch_id", "category");

-- CreateIndex
CREATE INDEX "ticket_categories_branch_id_is_deleted_idx" ON "ticket_categories"("branch_id", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_categories_branch_id_id_key" ON "ticket_categories"("branch_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ticket_categories_branch_id_parent_id_name_key" ON "ticket_categories"("branch_id", "parent_id", "name");

-- CreateIndex
CREATE INDEX "sla_policies_branch_id_priority_is_default_is_deleted_idx" ON "sla_policies"("branch_id", "priority", "is_default", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policies_branch_id_id_key" ON "sla_policies"("branch_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "sla_policies_branch_id_policy_name_priority_key" ON "sla_policies"("branch_id", "policy_name", "priority");

-- CreateIndex
CREATE UNIQUE INDEX "business_hours_branch_id_day_of_week_key" ON "business_hours"("branch_id", "day_of_week");

-- CreateIndex
CREATE INDEX "erpnext_holidays_branch_id_holiday_date_is_deleted_idx" ON "erpnext_holidays"("branch_id", "holiday_date", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "erpnext_holidays_branch_id_holiday_list_holiday_date_key" ON "erpnext_holidays"("branch_id", "holiday_list", "holiday_date");

-- CreateIndex
CREATE INDEX "diagnostic_questions_branch_id_category_id_is_deleted_sort__idx" ON "diagnostic_questions"("branch_id", "category_id", "is_deleted", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "diagnostic_questions_branch_id_id_key" ON "diagnostic_questions"("branch_id", "id");

-- CreateIndex
CREATE INDEX "ticket_assets_branch_id_asset_id_idx" ON "ticket_assets"("branch_id", "asset_id");

-- CreateIndex
CREATE INDEX "sla_hold_logs_branch_id_ticket_id_started_at_idx" ON "sla_hold_logs"("branch_id", "ticket_id", "started_at");

-- CreateIndex
CREATE INDEX "Asset_branchId_siteId_is_deleted_idx" ON "Asset"("branchId", "siteId", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_branchId_asset_code_key" ON "Asset"("branchId", "asset_code");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_branchId_brand_serialNumber_key" ON "Asset"("branchId", "brand", "serialNumber");

-- CreateIndex
CREATE INDEX "Attachment_branchId_entity_type_entity_id_is_deleted_idx" ON "Attachment"("branchId", "entity_type", "entity_id", "is_deleted");

-- CreateIndex
CREATE INDEX "Contact_branchId_customerId_is_deleted_idx" ON "Contact"("branchId", "customerId", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "Contact_branchId_erpnext_id_key" ON "Contact"("branchId", "erpnext_id");

-- CreateIndex
CREATE INDEX "Contract_branchId_status_endDate_is_deleted_idx" ON "Contract"("branchId", "status", "endDate", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "Contract_branchId_contract_code_key" ON "Contract"("branchId", "contract_code");

-- CreateIndex
CREATE INDEX "Customer_branchId_is_deleted_status_idx" ON "Customer"("branchId", "is_deleted", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_branchId_erpnext_id_key" ON "Customer"("branchId", "erpnext_id");

-- CreateIndex
CREATE INDEX "Engineer_branchId_status_isIgnored_is_deleted_idx" ON "Engineer"("branchId", "status", "isIgnored", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "Engineer_branchId_erpnext_employee_id_key" ON "Engineer"("branchId", "erpnext_employee_id");

-- CreateIndex
CREATE INDEX "Site_branchId_customerId_is_deleted_idx" ON "Site"("branchId", "customerId", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "Site_branchId_site_code_key" ON "Site"("branchId", "site_code");

-- CreateIndex
CREATE INDEX "Ticket_branchId_is_deleted_sla_status_resolution_due_at_idx" ON "Ticket"("branchId", "is_deleted", "sla_status", "resolution_due_at");

-- CreateIndex
CREATE UNIQUE INDEX "Ticket_branchId_ticket_number_key" ON "Ticket"("branchId", "ticket_number");

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_category_id_fkey" FOREIGN KEY ("branchId", "category_id") REFERENCES "ticket_categories"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_subcategory_id_fkey" FOREIGN KEY ("branchId", "subcategory_id") REFERENCES "ticket_categories"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_sla_policy_id_fkey" FOREIGN KEY ("branchId", "sla_policy_id") REFERENCES "sla_policies"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Ticket" ADD CONSTRAINT "Ticket_branchId_parent_ticket_id_fkey" FOREIGN KEY ("branchId", "parent_ticket_id") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_branchId_customer_id_fkey" FOREIGN KEY ("branchId", "customer_id") REFERENCES "Customer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Asset" ADD CONSTRAINT "Asset_branchId_parent_asset_id_fkey" FOREIGN KEY ("branchId", "parent_asset_id") REFERENCES "Asset"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "Contract" ADD CONSTRAINT "Contract_branchId_sla_policy_id_fkey" FOREIGN KEY ("branchId", "sla_policy_id") REFERENCES "sla_policies"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "skills" ADD CONSTRAINT "skills_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "engineer_skills" ADD CONSTRAINT "engineer_skills_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "engineer_skills" ADD CONSTRAINT "engineer_skills_branch_id_engineer_id_fkey" FOREIGN KEY ("branch_id", "engineer_id") REFERENCES "Engineer"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "engineer_skills" ADD CONSTRAINT "engineer_skills_branch_id_skill_id_fkey" FOREIGN KEY ("branch_id", "skill_id") REFERENCES "skills"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "amc_contract_sites" ADD CONSTRAINT "amc_contract_sites_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "amc_contract_sites" ADD CONSTRAINT "amc_contract_sites_branch_id_contract_id_fkey" FOREIGN KEY ("branch_id", "contract_id") REFERENCES "Contract"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "amc_contract_sites" ADD CONSTRAINT "amc_contract_sites_branch_id_site_id_fkey" FOREIGN KEY ("branch_id", "site_id") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "amc_contract_categories" ADD CONSTRAINT "amc_contract_categories_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "amc_contract_categories" ADD CONSTRAINT "amc_contract_categories_branch_id_contract_id_fkey" FOREIGN KEY ("branch_id", "contract_id") REFERENCES "Contract"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_categories" ADD CONSTRAINT "ticket_categories_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_categories" ADD CONSTRAINT "ticket_categories_branch_id_parent_id_fkey" FOREIGN KEY ("branch_id", "parent_id") REFERENCES "ticket_categories"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_categories" ADD CONSTRAINT "ticket_categories_branch_id_skill_id_fkey" FOREIGN KEY ("branch_id", "skill_id") REFERENCES "skills"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_escalate_l1_user_id_fkey" FOREIGN KEY ("escalate_l1_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sla_policies" ADD CONSTRAINT "sla_policies_escalate_l2_user_id_fkey" FOREIGN KEY ("escalate_l2_user_id") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "business_hours" ADD CONSTRAINT "business_hours_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "erpnext_holidays" ADD CONSTRAINT "erpnext_holidays_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "diagnostic_questions" ADD CONSTRAINT "diagnostic_questions_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "diagnostic_questions" ADD CONSTRAINT "diagnostic_questions_branch_id_category_id_fkey" FOREIGN KEY ("branch_id", "category_id") REFERENCES "ticket_categories"("branch_id", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_assets" ADD CONSTRAINT "ticket_assets_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_assets" ADD CONSTRAINT "ticket_assets_branch_id_ticket_id_fkey" FOREIGN KEY ("branch_id", "ticket_id") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "ticket_assets" ADD CONSTRAINT "ticket_assets_branch_id_asset_id_fkey" FOREIGN KEY ("branch_id", "asset_id") REFERENCES "Asset"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sla_hold_logs" ADD CONSTRAINT "sla_hold_logs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "sla_hold_logs" ADD CONSTRAINT "sla_hold_logs_branch_id_ticket_id_fkey" FOREIGN KEY ("branch_id", "ticket_id") REFERENCES "Ticket"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "number_sequences" ADD CONSTRAINT "number_sequences_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

