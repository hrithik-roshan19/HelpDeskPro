# Working on HelpDesk Pro (Isolated PERN Prototype)

Work only in `C:\helpdesk-pro-pern`. Treat `C:\helpdesk-pro-sern`, the enclosing PHP app (`ticketswebapp`), its tasks, live SQLite data, and existing MySQL databases as strictly read-only/untouched.

- Target: React 19 / Vite 8 + Express 5 / TypeScript + Prisma 7 / PostgreSQL 18 (`helpdesk_pro_pern`, `helpdesk_pro_pern_test`, `helpdesk_pro_pern_shadow`).
- Prototype-only status: Formal company approval for Q1–Q14 remains pending. Never deploy to staging or production.
- Revised Q12: Closed tickets remain permanently closed (no reopen API, button, `reopen_count`, or 7-day logic).
- External integrations (Zoho FSM, ERPNext, Lystloc, Telegram, WhatsApp, Email, SMS) must remain disabled/simulated (`ZOHO_ENABLED=false`).
- Keep `.env`, credentials, customer data, and generated dependencies out of Git.
