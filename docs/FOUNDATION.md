# Running the verified foundation

Use Node 24.23.0 (see .node-version) and npm. From this repository, run `npm ci`, `npm run typecheck` and `npm run test:audit`. On Windows use npm.cmd when the PowerShell shim is blocked. The lockfile pins the dependency tree. No global installation is required.

The read-only preflight accepts an existing, offline SQLite snapshot: `npm run audit:source -- <snapshot>`. It checks nine known tables/identity column names and returns schema counts only. It refuses nonempty WAL/journal sidecars, is not a backup tool and must not be used to infer row parity. The fixture test covers unchanged bytes, WAL rejection and missing-table rejection.

Prisma: `npx prisma validate` checks the schema offline. The checked-in baseline SQL was generated from empty, not applied. Review the ERD, identity collation and branch ownership before applying it. In a separately approved isolated environment set DATABASE_URL from a secret store and run `npx prisma migrate deploy` **only against that empty synthetic database**. Reference seed: prisma/seed-development.sql; no test user or administrative grant is created. Do not point at the existing MySQL80 service by default.

The Compose file defines just the private development DB for this phase. Supply HELPDESK_DEV_MYSQL_ROOT_PASSWORD and HELPDESK_DEV_MYSQL_PASSWORD through the local secret environment, then run `docker compose up -d db` when Docker is available. No published port; run migration tools in the same private network. The production API, worker, React workflows and deployment commands are not available at this checkpoint.

Acceptance still needs application of migrations and a restore rehearsal, transaction/foreign-key tests, Unicode/ID collision checks, branch-scoped authorization tests and end-to-end workflow tests. The draft schema is not yet a lossless destination for all legacy columns. Do not run a live-data importer against it.
