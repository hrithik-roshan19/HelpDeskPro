# Acceptance sequence

| Phase | Evidence required |
|---|---|
| 1 — Baseline | Environment checks; schema, routes, features, jobs and fixture regression evidence. |
| 2 — Foundation | Locked supported toolchain, isolated MySQL, reviewed Prisma schema/ERD, utf8mb4 transaction and FK checks. |
| 3 — Import | Dry-run, retry, conflict, rollback and full reconciliation on synthetic data before any approved import. |
| 4 — API | Contract and denial tests for each route; server-side scoping and idempotency. |
| 5 — UI | Desktop and mobile workflow parity against the same fixtures. |
| 6 — Integrations | Official Zoho contracts, isolated refresh/pagination/lease/catch-up tests and approved sandbox interoperability. |
| 7 — QA | End-to-end roles, tenants, uploads, recovery, concurrency, regression and measured performance. |
| 8 — Release | Verified report set, restore drill, owner signoff and separate deployment approval. |
