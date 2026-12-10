# HelpDesk Pro — Known Issues and Limitations

1. **Docker Desktop Stopped**: Live container execution remains blocked (`docker desktop status` = `stopped` after `wsl --update`), though `compose config` passes.
2. **Manual Dev DB Login Pending**: `admin@helpdesk.local` is active with a stored hash (`has_hash=true`) in `helpdesk_pro_pern`; interactive login awaits user running `.\scripts\set-dev-admin-password.ps1`.
3. **Simulated ERPNext Only**: `ERPNEXT_MODE=simulated` remains active until explicit live read-only authorization is granted.
4. **Formal Company Approval Pending**: `Q1–Q14` remain `User-Finalized — Prototype Only`.
