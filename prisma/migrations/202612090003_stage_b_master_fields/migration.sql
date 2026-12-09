-- AlterTable
ALTER TABLE "Asset" ADD COLUMN     "erpnext_sales_order" VARCHAR(191),
ADD COLUMN     "install_location" VARCHAR(191),
ADD COLUMN     "ip_address" VARCHAR(64),
ADD COLUMN     "qr_code" VARCHAR(191),
ADD COLUMN     "status" VARCHAR(32) NOT NULL DEFAULT 'Active';

-- AlterTable
ALTER TABLE "Contact" ADD COLUMN     "is_erpnext_synced" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "site_id" BIGINT;

-- AlterTable
ALTER TABLE "Contract" ADD COLUMN     "erpnext_sales_order" VARCHAR(191),
ADD COLUMN     "parts_covered" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "pm_visits_per_year" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "renewal_alert_days" INTEGER NOT NULL DEFAULT 30;

-- AlterTable
ALTER TABLE "Engineer" ADD COLUMN     "designation" VARCHAR(128),
ADD COLUMN     "whatsapp" VARCHAR(32);

-- AlterTable
ALTER TABLE "Site" ADD COLUMN     "access_instructions" TEXT,
ADD COLUMN     "site_contact" VARCHAR(191),
ADD COLUMN     "site_name" VARCHAR(191);

-- AlterTable
ALTER TABLE "diagnostic_questions" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- AlterTable
ALTER TABLE "sla_policies" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "l1_threshold_pct" INTEGER NOT NULL DEFAULT 100,
ADD COLUMN     "l2_threshold_pct" INTEGER NOT NULL DEFAULT 150;

-- AlterTable
ALTER TABLE "ticket_categories" ADD COLUMN     "is_active" BOOLEAN NOT NULL DEFAULT true;

-- CreateTable
CREATE TABLE "service_zones" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "zone_name" VARCHAR(64) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "service_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "erpnext_items" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "item_code" VARCHAR(191) NOT NULL,
    "item_name" VARCHAR(255) NOT NULL,
    "item_group" VARCHAR(128),
    "brand" VARCHAR(128),
    "disabled" BOOLEAN NOT NULL DEFAULT false,
    "last_synced_at" TIMESTAMPTZ(3),
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_by" BIGINT,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "is_deleted" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "erpnext_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "service_zones_branch_id_is_deleted_sort_order_idx" ON "service_zones"("branch_id", "is_deleted", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "service_zones_branch_id_id_key" ON "service_zones"("branch_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "service_zones_branch_id_zone_name_key" ON "service_zones"("branch_id", "zone_name");

-- CreateIndex
CREATE INDEX "erpnext_items_branch_id_disabled_is_deleted_idx" ON "erpnext_items"("branch_id", "disabled", "is_deleted");

-- CreateIndex
CREATE UNIQUE INDEX "erpnext_items_branch_id_id_key" ON "erpnext_items"("branch_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "erpnext_items_branch_id_item_code_key" ON "erpnext_items"("branch_id", "item_code");

-- CreateIndex
CREATE UNIQUE INDEX "Asset_branchId_qr_code_key" ON "Asset"("branchId", "qr_code");

-- AddForeignKey
ALTER TABLE "Contact" ADD CONSTRAINT "Contact_branchId_site_id_fkey" FOREIGN KEY ("branchId", "site_id") REFERENCES "Site"("branchId", "id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "service_zones" ADD CONSTRAINT "service_zones_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "erpnext_items" ADD CONSTRAINT "erpnext_items_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;


-- Enforce single active primary contact per customer
CREATE UNIQUE INDEX IF NOT EXISTS "contacts_one_primary_per_customer_idx" ON "Contact" ("branchId", "customerId") WHERE "is_primary" = true AND "is_deleted" = false;
