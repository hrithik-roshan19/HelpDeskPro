-- Additive migration for ERPNext-style Custom Roles, Role Profiles, and Role Permission Manager (4feae4e)
ALTER TABLE "Role"
  ADD COLUMN IF NOT EXISTS "description" VARCHAR(300) NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "is_system" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "is_active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Role" SET "is_system" = true WHERE "code" IN ('Admin', 'administrator');

CREATE TABLE IF NOT EXISTS "RoleProfile" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "name" VARCHAR(64) NOT NULL,
  "description" VARCHAR(300) NOT NULL DEFAULT '',
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE UNIQUE INDEX IF NOT EXISTS "RoleProfile_branch_id_name_key" ON "RoleProfile"("branch_id", "name");

ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "role_profile_id" BIGINT;

ALTER TABLE "User"
  DROP CONSTRAINT IF EXISTS "User_role_profile_id_fkey";
ALTER TABLE "User"
  ADD CONSTRAINT "User_role_profile_id_fkey"
  FOREIGN KEY ("role_profile_id") REFERENCES "RoleProfile"("id") ON DELETE SET NULL ON UPDATE RESTRICT;

CREATE TABLE IF NOT EXISTS "RoleProfileRole" (
  "profile_id" BIGINT NOT NULL,
  "role_id" BIGINT NOT NULL,
  CONSTRAINT "RoleProfileRole_pkey" PRIMARY KEY ("profile_id", "role_id"),
  CONSTRAINT "RoleProfileRole_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "RoleProfile"("id") ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT "RoleProfileRole_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE TABLE IF NOT EXISTS "DocPermission" (
  "id" BIGSERIAL PRIMARY KEY,
  "branch_id" BIGINT NOT NULL,
  "role_id" BIGINT NOT NULL,
  "doctype" VARCHAR(64) NOT NULL,
  "actions" TEXT[] NOT NULL DEFAULT '{}'::TEXT[],
  "only_if_owner" BOOLEAN NOT NULL DEFAULT false,
  "updated_by" BIGINT,
  "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DocPermission_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX IF NOT EXISTS "DocPermission_branch_id_role_id_doctype_key" ON "DocPermission"("branch_id", "role_id", "doctype");
CREATE INDEX IF NOT EXISTS "DocPermission_branch_id_doctype_idx" ON "DocPermission"("branch_id", "doctype");
