# HelpDesk Pro — Known Issues and Limitations

1. **Live ERPNext Read-Only Connection Pending Authorization**: `.env` has `ERPNEXT_URL`, `ERPNEXT_API_KEY`, and `ERPNEXT_API_SECRET` configured, while `ERPNEXT_MODE=simulated` remains active until explicit user authorization of DocTypes, org scope, and DB destination.
2. **Docker Desktop Stopped**: Live container execution remains blocked (`docker desktop status` = `stopped` after `wsl --update`), though `compose config` passes.
3. **Manual Dev DB Login Pending**: `admin@helpdesk.local` is active with a stored hash (`has_hash=true`) in `helpdesk_pro_pern`; interactive login awaits user running `.\scripts\set-dev-admin-password.ps1`.
4. **Formal Company Approval Pending**: `Q1–Q14` remain `User-Finalized — Prototype Only`.
