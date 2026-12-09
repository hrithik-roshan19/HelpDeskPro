# HelpDesk Pro — Known Issues and Limitations

1. **Docker Daemon Stopped (Mandatory Blocker)**: Docker Desktop Linux Engine (`npipe:////./pipe/dockerDesktopLinuxEngine`) was not running, blocking live container startup, migration, and healthcheck verification.
2. **Transitive `effect` Advisory (`GHSA-7589-6fvf-x4pw`)**: `npm audit --omit=dev` flagged 3 high-severity transitive advisories in `effect <=3.22.0` via `@prisma/config -> prisma`; not exploitable at runtime, pending upstream Prisma 7.x patch.
3. **Formal Company Approval Pending**: `Q1–Q14` (including Revised `Q12` and `P1 24x7` default assumption) remain `User-Finalized — Prototype Only`.
4. **Simulated External Integrations**: ERPNext, Lystloc, Telegram, WhatsApp, Email, and SMS run via simulated adapters (`ZOHO_ENABLED=false`).
5. **Development Admin Password Setup**: Local developer must run `.\scripts\set-dev-admin-password.ps1` for `admin@helpdesk.local`.
