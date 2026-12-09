# HelpDesk Pro — Stage E Security Audit Report

**Scope**: Local security verification against `helpdesk_pro_pern_test` using synthetic payloads (`ZOHO_ENABLED=false`).

## Verified Security Controls
1. **Authentication & Session Hygiene (`test:auth`, `test:secperf`)**:
   - Tampered JWTs, expired tokens, missing tokens, disabled accounts, and soft-deleted accounts all rejected (`401`).
   - Passwords hashed with secure per-user salt; `passwordHash`, session secrets, and DB URLs redacted from logs and API responses.
2. **Q12 Permanent Ticket Closure (`test:stageE`, `test:stageC`)**:
   - Transitioning `Closed` -> `In Progress` and editing charges on `Closed` tickets rejected across all 6 roles (`4xx`).
   - Direct SQL `UPDATE "Ticket" SET "localStatus" = 'In Progress'` blocked by PostgreSQL trigger `trg_prevent_closed_ticket_reopen`.
3. **Cross-Branch & RBAC Isolation (`test:stageE`, `test:secperf`, `test:pg`)**:
   - Missing `X-Branch-Id` (`400`), unauthorized branch (`403`), cross-branch ticket IDOR (`404`).
   - Last-Admin deactivation/demotion blocked (`409`); privilege escalation blocked (`403`).
4. **Attachment & Export Hygiene (`test:secperf`, `test:stageC`, `test:stageD`)**:
   - Spoofed `.pdf` containing `<script>alert(1)</script>` and `../../evil.pdf` traversal filename rejected (`4xx`); 25 MB limit enforced.
   - CSV export formula-injection payloads (`=CMD(...)`) neutralized with leading `'`.
5. **Known Limitation**: `npm audit --omit=dev` could not reach `registry.npmjs.org` (`ENOENT` offline environment).
