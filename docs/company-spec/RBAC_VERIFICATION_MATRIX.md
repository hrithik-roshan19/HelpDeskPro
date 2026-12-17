# HelpDesk Pro — Six-Role RBAC Verification Matrix

## 2026-12-17 | PERN prototype update

[Current login and landing matrix](../../reports/auth-ui/README.md): only wildcard administrators can manage users. Engineer navigation is restricted to My Jobs and Service Reports. Native support tickets are filtered by creator or assignee. Forced password change is enforced server-side. The earlier table below is historical.

## Earlier verification

Verified via `test:stageE`, `test:stageD`, `test:stageC`, `test:stageB`, and `test:secperf` on `helpdesk_pro_pern_test`:

| Role | Native Tickets Read/Write | Ticket Closure / Reopen | Admin Users & Roles | Reports & CSV | Cross-Branch Access |
|---|---|---|---|---|---|
| **Admin** | Allowed (branch-scoped) | Close allowed; Reopen **Blocked (Q12)** | Full CRUD + Reset (Last-Admin `409`) | Allowed | Blocked (`403`) |
| **Service Coordinator** | Allowed (branch-scoped) | Close allowed per workflow; Reopen **Blocked (Q12)** | Denied (`403`) | Allowed | Blocked (`403`) |
| **Support Agent** | Allowed (branch-scoped) | Reopen **Blocked (Q12)** | Denied (`403`) | Scoped | Blocked (`403`) |
| **Engineer** | Scoped to permitted work | Reopen **Blocked (Q12)** | Denied (`403`) | Denied (`403`) | Blocked (`403`) |
| **Manager** | Allowed (branch-scoped) | Close allowed per workflow; Reopen **Blocked (Q12)** | Denied (`403`) | Allowed | Blocked (`403`) |
| **Director** | Read-only (`POST`/`PUT`/`DELETE` `403`) | Reopen **Blocked (Q12)** | Denied (`403`) | Read-only Allowed | Blocked (`403`) |
