# HelpDesk Pro — Upstream Feature Tracker

| Upstream Commit | Module / Feature | Classification | Target Status & Commit | Notes |
|---|---|---|---|---|
| `..2b0eb5a` | Modules 1.1–1.7 (Customers, Contacts, Sites, Zones, Assets, AMC, Engineers, Skills, Categories) | **MERGED / INTEGRATED** | **Complete** (`1636d98`, `fc77498`) | Translated Drizzle logic into Prisma, added migration `202612100001` |
| `1d8013e` | Module 1.8 SLA Policy, business hours, holidays & SLA clock | **KEEP** | **Already Complete** (`0b420d6`, `fc77498`) | Target already has `slaEngine.ts`, Mon–Sat 09:30–18:00 IST, holidays, and `POST /api/native/sla-preview` |
| `e825dd7` | Module 1.9 Ticket + 1.11 Timeline | **KEEP / REJECT (Reopen)** | **Complete** (`0b420d6`) | Target already has 9-status engine, coverage, 48h dup check, timeline; 7-day reopening **REJECTED (Q12)** |
| `e3a6420` | Module 1.12 Attachments (Ticket/Asset/AMC/Site) | **IMPROVE** | **Integrated** (Stage F Sync) | Added `Closed`/`Cancelled` ticket upload block & 100-attachment per-record limit |
| `bae0cc6` | Module 1.13 Users & 6 Roles | **KEEP** | **Already Complete** (`6f1fc74`) | Target already has 6-role RBAC, Users admin UI, last-Admin protection, privilege escalation guard |
| `4feae4e` | ERPNext-style Custom Roles, Role Profiles & Role Permission Manager | **REJECT / DEFER** | **Rejected for Phase 1** | Conflicts with fixed 6-role company spec (`Director` read-only, `Engineer` scoped) |
