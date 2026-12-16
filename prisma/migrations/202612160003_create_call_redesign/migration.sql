-- Additive migration for Create Call redesign (Services, Parts, PriceBook, Tasks, Preferences, Financials)
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "call_type" VARCHAR(32);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "due_date" DATE;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "place_of_supply" VARCHAR(64);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "billing_address_text" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "mobile" VARCHAR(32);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "preferred_date_1" DATE;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "preferred_date_2" DATE;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "preferred_time" VARCHAR(32);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "preference_note" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "whatsapp_customer" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "whatsapp_feedback" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "additional_notes" TEXT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "price_book_id" BIGINT;
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "subtotal_amount" DECIMAL(12, 2);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(12, 2);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "discount_type" VARCHAR(16);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "discount_value" DECIMAL(12, 2);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(12, 2);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "adjustment_amount" DECIMAL(12, 2);
ALTER TABLE "Ticket" ADD COLUMN IF NOT EXISTS "grand_total" DECIMAL(12, 2);

CREATE TABLE IF NOT EXISTS "PriceBook" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "code" VARCHAR(40) NOT NULL,
  "name" VARCHAR(120) NOT NULL,
  "currency" VARCHAR(8) NOT NULL DEFAULT 'INR',
  "is_default" BOOLEAN NOT NULL DEFAULT false,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS "PriceBook_branch_id_code_key" ON "PriceBook"("branch_id", "code");
CREATE INDEX IF NOT EXISTS "PriceBook_branch_id_is_active_idx" ON "PriceBook"("branch_id", "is_active");

CREATE TABLE IF NOT EXISTS "TicketLineItem" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "ticket_id" BIGINT NOT NULL,
  "line_kind" VARCHAR(16) NOT NULL,
  "item_code" VARCHAR(80) NOT NULL DEFAULT '',
  "item_name" VARCHAR(200) NOT NULL,
  "description" TEXT NOT NULL DEFAULT '',
  "unit" VARCHAR(32) NOT NULL DEFAULT 'Nos',
  "qty" DECIMAL(10, 2) NOT NULL DEFAULT 1,
  "unit_rate" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "tax_rate" DECIMAL(5, 2) NOT NULL DEFAULT 18,
  "discount_pct" DECIMAL(5, 2) NOT NULL DEFAULT 0,
  "line_subtotal" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "line_tax" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "line_total" DECIMAL(12, 2) NOT NULL DEFAULT 0,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "TicketLineItem_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX IF NOT EXISTS "TicketLineItem_branch_id_ticket_id_idx" ON "TicketLineItem"("branch_id", "ticket_id");

CREATE TABLE IF NOT EXISTS "TicketServiceTask" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "ticket_id" BIGINT NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "instructions" TEXT NOT NULL DEFAULT '',
  "asset_id" BIGINT,
  "service_ref" VARCHAR(120) NOT NULL DEFAULT '',
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "status" VARCHAR(24) NOT NULL DEFAULT 'Pending',
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "TicketServiceTask_ticket_id_fkey" FOREIGN KEY ("ticket_id") REFERENCES "Ticket"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);
CREATE INDEX IF NOT EXISTS "TicketServiceTask_branch_id_ticket_id_idx" ON "TicketServiceTask"("branch_id", "ticket_id");
