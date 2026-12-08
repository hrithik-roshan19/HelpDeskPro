# Security Verification Report (Phase 6)

## 1. Summary

Target security controls for authentication, branch/tenant isolation, least-privilege RBAC, magic-byte file upload validation, CSV formula neutralization, secret redaction, and safe TLS/MySQL connectivity were implemented and verified against the running Express 5 application and MySQL 8.0.46 test database (`helpdesk_pro_test`).

## 2. Verified Controls

1. **Authentication & Session Token Lifecycle** ([src/server/auth.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/auth.ts), [tests/security.perf.test.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/tests/security.perf.test.ts)):
   - Scrypt password hashing verified deterministically.
   - Missing, tampered, and expired bearer tokens return HTTP `401`.
2. **Branch & Tenant Isolation + Least-Privilege RBAC** ([src/server/authorize.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/authorize.ts), [prisma/schema.prisma](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/prisma/schema.prisma)):
   - Missing `X-Branch-Id` returns HTTP `400`; unauthorized `X-Branch-Id` returns HTTP `403`.
   - Cross-branch reads (`LOCAL-B2-SECRET` accessed under `X-Branch-Id: 1`) return HTTP `404` and cross-branch attachments return HTTP `403`.
   - Composite branch foreign keys enforce isolation at MySQL level; no permissions are inferred from customer or engineer names.
   - Least-privilege `agent` role receives HTTP `403` on `/ticket-delete` and `/export.csv`.
3. **Upload & Output Hygiene** ([src/server/routes/amcChargesAttachments.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/amcChargesAttachments.ts), [src/server/routes/todayAndExport.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/routes/todayAndExport.ts)):
   - Spoofed `.pdf` uploads containing `<script>alert(1)</script>` and traversal paths (`../../evil.pdf`) are rejected (`4xx`).
   - Attachment downloads include `X-Content-Type-Options: nosniff`.
   - CSV export (`UTF-8` BOM) neutralizes formula injection prefixes (`=CMD|calc!A0` -> `'=CMD|calc!A0`).
4. **Secret Hygiene & Local MySQL Retrieval Restriction** ([src/server/logger.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/logger.ts), [src/migration/mysql.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/migration/mysql.ts)):
   - `.env` is excluded via `.gitignore` and never tracked.
   - `/api/settings` and structured JSON logs redact credentials, session secrets, refresh tokens, and database connection URLs.
   - `allowPublicKeyRetrieval` is restricted strictly to approved local non-production MySQL connections (`localhost` / `127.0.0.1` when `NODE_ENV !== 'production'`).

## 3. Executed Checks

- `npm.cmd run test:server`: 4/4 passing.
- `npm.cmd run test:mysql`: 1/1 passing.
- `npm.cmd run test:secperf`: 1/1 passing ([tests/security.perf.test.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/tests/security.perf.test.ts)).
