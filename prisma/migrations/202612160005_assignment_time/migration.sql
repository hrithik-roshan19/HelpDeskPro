-- Historical assignment times are unknown. Only new rows receive a timestamp.
ALTER TABLE "CallEngineer" ADD COLUMN "assigned_at" TIMESTAMPTZ(3);
ALTER TABLE "CallEngineer" ALTER COLUMN "assigned_at" SET DEFAULT CURRENT_TIMESTAMP;
