# HelpDesk Pro — Upstream Feature Tracker

| Upstream Commit | Module / Feature | Classification | Target Status & Commit | Notes |
|---|---|---|---|---|
| `..2b0eb5a` | Modules 1.1–1.7 (Customers, Contacts, Sites, Zones, Assets, AMC, Engineers, Skills, Categories) | **ADOPTED** | **Complete** (`1636d98`, `fc77498`) | Translated Drizzle logic into Prisma; migration `202612100001` |
| `1d8013e` | Module 1.8 SLA Policy, business hours, holidays & SLA clock | **ALREADY ALIGNED** | **Complete** (`0b420d6`, `fc77498`) | `slaEngine.ts`, Mon–Sat 09:30–18:00 IST (`Q2`), `POST /api/native/sla-preview` |
| `e825dd7` | Module 1.9 Ticket + 1.11 Timeline (excluding Reopen) | **ALREADY ALIGNED** | **Complete** (`0b420d6`) | 9-status engine, coverage, 48h dup check, timeline; 7-day reopening **APPROVAL REQUIRED (Q12 conflict)** |
| `e3a6420` | Module 1.12 Attachments (Ticket/Asset/AMC/Site) | **ADOPTED** | **Complete** (`c5b4652`) | Magic-byte checks, `Closed`/`Cancelled` upload block, `100` files/record cap |
| `bae0cc6` | Module 1.13 Users & 6 Roles | **ALREADY ALIGNED** | **Complete** (`6f1fc74`) | 6-role RBAC, Users admin UI, last-Admin protection, privilege escalation guard |
| `4feae4e` | Custom Roles, Role Profiles & Role Permission Manager | **ADOPTED (Flag-Gated)** | **Complete** (Stage G Sync) | Prisma schema (`202612100002`), API, `#0f6e56` UI, `test:customRoles`; gated behind `DYNAMIC_ROLES_ENABLED=false` |
| `a5079c7` | Phase 2 Call Planner, Dispatch Board, Rate Card, Billing | **APPROVAL REQUIRED** | **Deferred to Phase 2** | Future-phase scope; Phase 1 `PlannerView.tsx` preserved |
