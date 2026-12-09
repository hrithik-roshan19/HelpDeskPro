-- AlterTable
ALTER TABLE "DiagnosticResponse" ADD COLUMN     "is_mandatory" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "question_id" BIGINT;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "assigned_agent_id" BIGINT,
ADD COLUMN     "cancellation_reason" TEXT,
ADD COLUMN     "closed_by" BIGINT,
ADD COLUMN     "coverage_snapshot" JSONB,
ADD COLUMN     "quoted_charge" DECIMAL(12,2),
ADD COLUMN     "sla_snapshot" JSONB,
ADD COLUMN     "source" VARCHAR(32),
ADD COLUMN     "subject" VARCHAR(120),
ADD COLUMN     "visit_needed" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "visiting_charge" DECIMAL(12,2);

-- AlterTable
ALTER TABLE "TicketHistory" ADD COLUMN     "activity_type" VARCHAR(32) NOT NULL DEFAULT 'System',
ADD COLUMN     "is_public" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "user_id" BIGINT;


-- Revised Q12 DB-level guard: Closed tickets must remain permanently Closed
CREATE OR REPLACE FUNCTION prevent_closed_ticket_reopen() RETURNS trigger AS $$
BEGIN
  IF OLD."localStatus" = 'Closed' AND NEW."localStatus" IS DISTINCT FROM 'Closed' THEN
    RAISE EXCEPTION 'Revised Q12: Closed tickets are permanently immutable and cannot be reopened';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_closed_ticket_reopen ON "Ticket";
CREATE TRIGGER trg_prevent_closed_ticket_reopen
  BEFORE UPDATE ON "Ticket"
  FOR EACH ROW
  EXECUTE FUNCTION prevent_closed_ticket_reopen();