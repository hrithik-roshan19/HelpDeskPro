-- CreateTable
CREATE TABLE "ErpnextSyncLog" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "source" VARCHAR(32) NOT NULL DEFAULT 'erpnext',
    "entity" VARCHAR(48) NOT NULL,
    "direction" VARCHAR(8) NOT NULL DEFAULT 'in',
    "mode" VARCHAR(16) NOT NULL DEFAULT 'incremental',
    "status" VARCHAR(16) NOT NULL DEFAULT 'running',
    "trigger" VARCHAR(16) NOT NULL DEFAULT 'manual',
    "triggered_by" BIGINT,
    "retry_of_id" BIGINT,
    "records_fetched" INTEGER NOT NULL DEFAULT 0,
    "created_count" INTEGER NOT NULL DEFAULT 0,
    "updated_count" INTEGER NOT NULL DEFAULT 0,
    "skipped_count" INTEGER NOT NULL DEFAULT 0,
    "failed_count" INTEGER NOT NULL DEFAULT 0,
    "message" TEXT NOT NULL DEFAULT '',
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "ErpnextSyncLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SelectOption" (
    "id" BIGSERIAL NOT NULL,
    "list_key" VARCHAR(40) NOT NULL,
    "value" VARCHAR(80) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_hidden" BOOLEAN NOT NULL DEFAULT false,
    "is_locked" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SelectOption_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ErpnextSyncLog_branch_id_source_entity_started_at_idx" ON "ErpnextSyncLog"("branch_id", "source", "entity", "started_at");

-- CreateIndex
CREATE INDEX "ErpnextSyncLog_branch_id_status_started_at_idx" ON "ErpnextSyncLog"("branch_id", "status", "started_at");

-- CreateIndex
CREATE INDEX "ErpnextSyncLog_retry_of_id_idx" ON "ErpnextSyncLog"("retry_of_id");

-- CreateIndex
CREATE UNIQUE INDEX "SelectOption_list_key_value_key" ON "SelectOption"("list_key", "value");

-- CreateIndex
CREATE INDEX "SelectOption_list_key_sort_order_id_idx" ON "SelectOption"("list_key", "sort_order", "id");
