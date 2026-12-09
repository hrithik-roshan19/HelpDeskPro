# HelpDesk Pro — Known Issues and Limitations

1. **Docker Desktop Unable to Start After `wsl --update` (Mandatory Blocker)**: `docker desktop status` is `stopped` and `docker info` fails with `Docker Desktop is unable to start`, blocking live container startup and healthcheck verification.
2. **Manual Dev DB Login Pending User Password Setup**: `admin@helpdesk.local` is active with a stored hash (`has_hash=true`) in `helpdesk_pro_pern`; interactive login verification awaits user running `.\scripts\set-dev-admin-password.ps1`.
3. **Formal Company Approval Pending**: `Q1–Q14` (including Revised `Q12` and `P1 24x7` default assumption) remain `User-Finalized — Prototype Only`.
4. **Simulated External Integrations**: ERPNext, Lystloc, Telegram, WhatsApp, Email, and SMS run via simulated adapters (`ZOHO_ENABLED=false`).
5. **Host CPU Contention Variance**: Local concurrency load tests vary significantly depending on background host load (`10.5`–`226.5` rps at 50 clients).
