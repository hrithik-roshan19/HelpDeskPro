-- AlterTable: User enterprise account lifecycle & session revocation fields
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "employee_code" VARCHAR(64),
  ADD COLUMN IF NOT EXISTS "erpnext_employee_id" VARCHAR(191),
  ADD COLUMN IF NOT EXISTS "designation" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "department" VARCHAR(128),
  ADD COLUMN IF NOT EXISTS "account_status" VARCHAR(32) NOT NULL DEFAULT 'Active',
  ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMPTZ(3),
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "session_version" INTEGER NOT NULL DEFAULT 1;

-- CreateTable: user_auth_tokens (hashed single-use invite & password reset tokens)
CREATE TABLE "user_auth_tokens" (
  "id" BIGSERIAL NOT NULL,
  "branch_id" BIGINT NOT NULL,
  "user_id" BIGINT NOT NULL,
  "kind" VARCHAR(32) NOT NULL,
  "token_hash" VARCHAR(64) NOT NULL,
  "expires_at" TIMESTAMPTZ(3) NOT NULL,
  "used_at" TIMESTAMPTZ(3),
  "revoked_at" TIMESTAMPTZ(3),
  "created_by" BIGINT,
  "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "user_auth_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "user_auth_tokens_token_hash_key" ON "user_auth_tokens"("token_hash");
CREATE INDEX "user_auth_tokens_user_id_kind_idx" ON "user_auth_tokens"("user_id", "kind");
CREATE INDEX "user_auth_tokens_branch_id_kind_idx" ON "user_auth_tokens"("branch_id", "kind");
