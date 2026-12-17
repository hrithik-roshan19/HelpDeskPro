# HelpDesk Pro · employee access | 17 December 2026

Local PERN prototype only. No production authorization, outbound email, Zoho FSM, or live write integration. PostgreSQL authentication remains authoritative; there is no role selector or public signup.

## Login review

[Before](before.png) · [Desktop](1440.png) · [Dark](dark.png) · [Tablet](768.png) · [Phone](390.png) · [User management](screenshots/03-users-management-desktop.png)

The local [field-service photograph](../../public/images/login-background.jpg) is rendered with object-fit: cover, not stretched or flattened into the interface. A 57:43 desktop split, edge gradients, three compact indicators and a 410px form replace the solid wash and feature panels. The mobile layout uses a compact header. The public branding response supplies the company, app, email, validated accent and light/dark logo URLs. A headset mark is the fallback for absent, broken or placeholder-size artwork. No replacement corporate logo was invented.

Chrome on the Vite development URL (localhost:5173, API proxy 3002): 360×800, 390×844, 768×1024, 1024×768, 1280×720, 1440×900 and 1920×1080. Fresh profiles at 100%, 125% and 150% reported devicePixelRatio 1, 1.25 and 1.5 respectively; at 1440px, layout widths were 1440, 1152 and 960. Checked horizontal overflow and keyboard traversal from login to password at all 21 combinations. Narrow or zoomed screens may scroll vertically. The automated test additionally checks equivalent CSS widths. Built Express pages were exercised separately using a synthetic database and isolated ports.

## API and workflow

| Method | Path | Purpose |
|---|---|---|
| GET | /api/public/branding, /api/public/branding/logo/:kind | Public identity, not administrative settings |
| POST | /api/auth/login | Login or email, password and optional rememberMe. Current branch grants come from PostgreSQL. |
| GET | /api/auth/me | Current profile, forced-change state, roles and grants |
| POST | /api/auth/change-password | Verify current password and confirmation, rotate version and return replacement token |
| POST | /api/auth/logout, /api/auth/revoke-my-sessions | Revoke all sessions by version; sign out locally |
| POST | /api/auth/forgot-password | Generic response; audit a matching request. No email is sent. |
| GET | /api/auth/token-info | Validate token and purpose before showing employee details |
| POST | /api/auth/activate, /api/auth/reset-password | Claim live single-use token and update password in one transaction |
| GET, POST | /api/admin/users | Branch list and creation. Invitation by default; temporary password forces change. |
| PUT | /api/admin/users/:id | Update account state, links and branch role |
| POST | /api/admin/users/:id/{invite,revoke-invite,initiate-reset,revoke-sessions,reset-password} | Rotate or revoke links, issue manual recovery, terminate sessions or force a temporary password |

An administrator selects the active branch, role and any additional branches they administer in the same tenant. Optional native engineer and ERPNext employee identifiers must resolve to an available local engineer in the branch. No live lookup is made. Additional branches can be chosen at creation; the existing role editor applies to the selected branch. Global account actions require administrative access across the employee's grants. Last-login time appears in the user list; audit history records account events.

For manual delivery, verify the employee's identity, generate the invitation or reset link in Users & Roles, copy it privately and dismiss it. Never include the link in tickets, screenshots or logs. Only a SHA-256 hash of the 32-byte random token is stored. Resending supersedes the old link. INVITE_TTL_MINUTES and RESET_TTL_MINUTES default to 1440 and 60; valid overrides are 1–10080. Reset and activation revoke prior sessions. Passwords remain salted scrypt hashes.

## Access checks

| Role | Default view | Boundary |
|---|---|---|
| Admin | Today / Home Command Centre | Account administration; cannot change own role or remove last admin |
| Service Coordinator | Planner | Field review, not user administration |
| Support Agent | Native tickets | Native ticket scope by creator/assignee; no coordinator review |
| Engineer | My Jobs | Assigned field work and reports, own travel adjustments; no dispatch administration |
| Manager | Native dashboard | Existing approval permissions, no employee administration |
| Director | Reports | Read-only business access, no call creation |

The browser test checks non-admin landing navigation, absence of account administration and denial of the unregistered /admin/users path. The SPA uses view state, not independent URL routes for every module. API tests exercise authorization separately. This is not an exhaustive test of every record and endpoint combination.

## Database and limitations

Existing migrations 202612170002 and 202612170003 added FSR, account lifecycle and token storage. Migration [202612170004](../../prisma/migrations/202612170004_auth_integrity/migration.sql) adds case-insensitive login uniqueness and token foreign keys to User and Branch. Both local databases were prechecked for collisions and orphans. No development reset, password replacement or customer-data import was performed.

Sessions use explicit Authorization bearer headers, not ambient cookies. Browser-session storage is used by default (8 hours); Remember me uses local storage (7 days). An XSS compromise could read these tokens. Logout revokes all devices rather than just one; no device inventory exists. Rate limiting is in-process, not shared across replicas. Dynamic role enforcement remains disabled. The system is not approved for staging or production.

See [FSR evidence](../fsr/README.md) and [regression results](../../docs/prototype/REGRESSION_TEST_REPORT.md).
