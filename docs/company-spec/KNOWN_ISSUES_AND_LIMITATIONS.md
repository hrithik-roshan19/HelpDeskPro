# HelpDesk Pro — Known Issues and Limitations

1. **Docker Daemon Stopped**: Live container build, `migrate`, `api`, and `worker` startup in `compose.yaml` could not be executed because Docker Desktop was not running.
2. **Firefox & WebKit Untested**: Playwright Firefox and WebKit binaries are not installed in `%LOCALAPPDATA%\ms-playwright` (offline environment).
3. **`npm audit` Offline**: `npm audit --omit=dev` failed to resolve `registry.npmjs.org` (`ENOENT` offline environment).
4. **Formal Company Approval Pending**: All 14 business decisions (`Q1–Q14`, including Revised `Q12` and `P1 24x7` default assumption) remain `User-Finalized — Prototype Only` pending formal company sign-off.
5. **Simulated External Integrations**: ERPNext, Lystloc, Telegram, WhatsApp, Email, and SMS run via deterministic simulated adapters only (`ZOHO_ENABLED=false`).
6. **Development Admin Password Setup**: Requires running `.\scripts\set-dev-admin-password.ps1` locally to provision the user's chosen password for `admin@helpdesk.local` in `helpdesk_pro_pern`.
