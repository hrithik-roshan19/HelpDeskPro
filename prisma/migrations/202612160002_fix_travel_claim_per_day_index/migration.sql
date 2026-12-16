-- Drop legacy 2-column unique index so multi-day rescheduled visits can record per-day TravelClaim rows
DROP INDEX IF EXISTS "TravelClaim_call_engineer_unique";
CREATE UNIQUE INDEX IF NOT EXISTS "TravelClaim_call_id_engineer_id_visit_date_key"
  ON "TravelClaim"("call_id", "engineer_id", "visit_date");
