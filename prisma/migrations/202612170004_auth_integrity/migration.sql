BEGIN;
CREATE UNIQUE INDEX "user_login_lower_key" ON "User" (lower("login"));
ALTER TABLE "user_auth_tokens"
  ADD CONSTRAINT "user_auth_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "user_auth_tokens_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "Branch" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
