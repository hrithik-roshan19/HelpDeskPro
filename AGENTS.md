# Working on HelpDesk Pro (Isolated PERN Prototype)

Work only in `C:\helpdesk-pro-pern`. Treat `C:\helpdesk-pro-sern`, the enclosing PHP app (`ticketswebapp`), its tasks, live SQLite data, and existing MySQL databases as strictly read-only/untouched.

- Target: React 19 / Vite 8 + Express 5 / TypeScript + Prisma 7 / PostgreSQL 18 (`helpdesk_pro_pern`, `helpdesk_pro_pern_test`, `helpdesk_pro_pern_shadow`).
- Prototype-only status: Formal company approval for Q1–Q14 remains pending. Never deploy to staging or production.
- Revised Q12: Closed tickets remain permanently closed (no reopen API, button, `reopen_count`, or 7-day logic).
- External integrations (Zoho FSM, ERPNext, Lystloc, Telegram, WhatsApp, Email, SMS) must remain disabled/simulated (`ZOHO_ENABLED=false`).
- Keep `.env`, credentials, customer data, and generated dependencies out of Git.

## Incremental Upstream Feature Synchronization
- Reference upstream Git clone: `C:\helpdesk-reference-upstream` (`https://github.com/atulssng-07/Zoho-Desk-and-FSM-architecture.git`).
- Always run `.\scripts\check-upstream.ps1` first and inspect ONLY new commits since `lastReviewedCommit` in `docs/upstream-sync/UPSTREAM_SYNC_STATE.json`. Never repeat full-repository comparisons.
- Senior-developer repository functionality and business logic are the primary reference: align overlapping Phase 1 features, implement missing Phase 1 features, preserve target-only features, and translate Drizzle logic into Prisma + PostgreSQL + our `#0f6e56` UI.
- Never silently override security, 6-role RBAC, branch isolation, Mon–Sat IST SLA, or Q12 permanent ticket closure; gate unapproved dynamic/Phase-2 behavior behind disabled flags and track it in `docs/upstream-sync/UPSTREAM_FUNCTIONAL_PARITY_MATRIX.md`.
- Update `docs/upstream-sync/*` and advance `lastReviewedCommit` only after regression tests pass.
