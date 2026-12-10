-- AlterTable
ALTER TABLE "Site" ADD COLUMN IF NOT EXISTS "location_source" VARCHAR(30) NOT NULL DEFAULT 'Entered',
ADD COLUMN IF NOT EXISTS "location_set_at" TIMESTAMPTZ(3),
ADD COLUMN IF NOT EXISTS "location_accuracy_m" INTEGER;

-- AlterTable
ALTER TABLE "Engineer" ADD COLUMN IF NOT EXISTS "base_label" VARCHAR(140) NOT NULL DEFAULT '',
ADD COLUMN IF NOT EXISTS "base_latitude" DECIMAL(9,6),
ADD COLUMN IF NOT EXISTS "base_longitude" DECIMAL(9,6),
ADD COLUMN IF NOT EXISTS "last_latitude" DECIMAL(9,6),
ADD COLUMN IF NOT EXISTS "last_longitude" DECIMAL(9,6),
ADD COLUMN IF NOT EXISTS "last_accuracy_m" INTEGER,
ADD COLUMN IF NOT EXISTS "last_speed_kmh" DECIMAL(6,1),
ADD COLUMN IF NOT EXISTS "last_seen_at" TIMESTAMPTZ(3),
ADD COLUMN IF NOT EXISTS "last_source" VARCHAR(10);

-- AlterTable
ALTER TABLE "service_zones" ADD COLUMN IF NOT EXISTS "state" VARCHAR(80),
ADD COLUMN IF NOT EXISTS "cities" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "ServiceCall" ADD COLUMN IF NOT EXISTS "track_token" VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceCall_track_token_key" ON "ServiceCall"("track_token");

-- AlterTable
ALTER TABLE "CallEngineer" ADD COLUMN IF NOT EXISTS "on_the_way_at" TIMESTAMPTZ(3),
ADD COLUMN IF NOT EXISTS "reached_at" TIMESTAMPTZ(3),
ADD COLUMN IF NOT EXISTS "reached_distance_m" INTEGER;

-- CreateTable
CREATE TABLE IF NOT EXISTS "EngineerLocation" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "engineer_id" BIGINT NOT NULL,
    "latitude" DECIMAL(9,6) NOT NULL,
    "longitude" DECIMAL(9,6) NOT NULL,
    "accuracy_m" INTEGER,
    "speed_kmh" DECIMAL(6,1),
    "heading" INTEGER,
    "recorded_at" TIMESTAMPTZ(3) NOT NULL,
    "received_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "source" VARCHAR(10) NOT NULL,
    "call_id" BIGINT,
    CONSTRAINT "EngineerLocation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "LocationRequest" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "token" VARCHAR(64) NOT NULL,
    "site_id" BIGINT NOT NULL,
    "created_by" BIGINT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "latitude" DECIMAL(9,6),
    "longitude" DECIMAL(9,6),
    "accuracy_m" INTEGER,
    "method" VARCHAR(20),
    CONSTRAINT "LocationRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "RouteCache" (
    "id" BIGSERIAL NOT NULL,
    "from_lat" DECIMAL(9,5) NOT NULL,
    "from_lng" DECIMAL(9,5) NOT NULL,
    "to_lat" DECIMAL(9,5) NOT NULL,
    "to_lng" DECIMAL(9,5) NOT NULL,
    "distance_km" DECIMAL(8,2) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "fetched_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RouteCache_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "TravelClaim" (
    "id" BIGSERIAL NOT NULL,
    "branch_id" BIGINT NOT NULL,
    "call_id" BIGINT NOT NULL,
    "engineer_id" BIGINT NOT NULL,
    "site_id" BIGINT NOT NULL,
    "visit_date" DATE NOT NULL,
    "from_label" VARCHAR(140) NOT NULL DEFAULT '',
    "one_way_km" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "round_trip_km" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "method" VARCHAR(10) NOT NULL,
    "rate_per_km" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "reached_at" TIMESTAMPTZ(3),
    "reached_distance_m" INTEGER,
    "status" VARCHAR(10) NOT NULL DEFAULT 'Pending',
    "adjust_reason" TEXT NOT NULL DEFAULT '',
    "decided_by" BIGINT,
    "decided_at" TIMESTAMPTZ(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TravelClaim_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "EngineerLocation_branch_id_engineer_id_recorded_at_idx" ON "EngineerLocation"("branch_id", "engineer_id", "recorded_at");
CREATE INDEX IF NOT EXISTS "EngineerLocation_branch_id_recorded_at_idx" ON "EngineerLocation"("branch_id", "recorded_at");
CREATE UNIQUE INDEX IF NOT EXISTS "LocationRequest_token_key" ON "LocationRequest"("token");
CREATE INDEX IF NOT EXISTS "LocationRequest_branch_id_site_id_idx" ON "LocationRequest"("branch_id", "site_id");
CREATE UNIQUE INDEX IF NOT EXISTS "RouteCache_from_lat_from_lng_to_lat_to_lng_key" ON "RouteCache"("from_lat", "from_lng", "to_lat", "to_lng");
CREATE UNIQUE INDEX IF NOT EXISTS "TravelClaim_call_engineer_unique" ON "TravelClaim"("call_id", "engineer_id");
CREATE INDEX IF NOT EXISTS "TravelClaim_branch_id_engineer_id_visit_date_idx" ON "TravelClaim"("branch_id", "engineer_id", "visit_date");
CREATE INDEX IF NOT EXISTS "TravelClaim_branch_id_visit_date_idx" ON "TravelClaim"("branch_id", "visit_date");
