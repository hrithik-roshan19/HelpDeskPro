# HelpDesk Pro — Upstream Feature Tracker

| Upstream Commit | Module / Feature | Classification | Target Status & Commit | Notes |
|---|---|---|---|---|
| `..2b0eb5a` | Modules 1.1–1.7 (Customers, Contacts, Sites, Zones, Assets, AMC, Engineers, Skills, Categories) | **ADOPTED** | **Complete** (`1636d98`, `fc77498`) | Translated Drizzle logic into Prisma; migration `202612100001` |
| `1d8013e` | Module 1.8 SLA Policy, business hours, holidays & SLA clock | **ALREADY ALIGNED** | **Complete** (`0b420d6`, `fc77498`) | `slaEngine.ts`, Mon–Sat 09:30–18:00 IST (`Q2`), `POST /api/native/sla-preview` |
| `e825dd7` | Module 1.9 Ticket + 1.11 Timeline (excluding Reopen) | **ALREADY ALIGNED** | **Complete** (`0b420d6`) | 9-status engine, coverage, 48h dup check, timeline; 7-day reopening **APPROVAL REQUIRED (Q12 conflict)** |
| `e3a6420` | Module 1.12 Attachments (Ticket/Asset/AMC/Site) | **ADOPTED** | **Complete** (`c5b4652`) | Magic-byte checks, `Closed`/`Cancelled` upload block, `100` files/record cap |
| `bae0cc6` | Module 1.13 Users & 6 Roles | **ALREADY ALIGNED** | **Complete** (`6f1fc74`) | 6-role RBAC, Users admin UI, last-Admin protection, privilege escalation guard |
| `4feae4e` | Custom Roles, Role Profiles & Role Permission Manager | **ADOPTED (Flag-Gated)** | **Complete** (Stage G Sync) | Prisma schema (`202612100002`), API, `#0f6e56` UI, `test:customRoles`; gated behind `DYNAMIC_ROLES_ENABLED=false` |
| `a5079c7` | Phase 2 Call Planner, Dispatch Board, Rate Card, Billing | **ADOPTED** | **Complete** (`8e3ad3f`) | Native PostgreSQL Service Calls, Dispatch, Calendar, Kanban, Rate Card, Billing (`test:phase2`, `test:phase2:browser`) |
| `1605bdc` | Engineer Notifications & Web Push | **ADOPTED** | **Complete** (`8e3ad3f` + sync alerts) | `AppNotification`, `PushSubscription`, `My Jobs`, and sync failure/recovery watcher alerts |
| `521badc` | ERPNext Sync Log, Alerts & Retry | **ADOPTED** | **Complete** (`202612100004`) | `ErpnextSyncLog`, `LiveErpNextHttpTransport`, `Test Connection`, `Retry Failed Sync`, 30m stale cleanup |
| `1af53a5` | Dropdown Options & Setup | **ADOPTED** | **Complete** (`164b040`) | `SelectOption` CRUD + rename propagation + reorder + lock guards + `#0f6e56` UI (`test:erpnextSync`) |
| `8979d67` | Maps & Tracking (Live Map, Site Links, Trips, Travel Allowance) | **ADOPTED** | **Complete** (`202612100005`) | `EngineerLocation`, `LocationRequest`, `RouteCache`, `TravelClaim`, `LiveMapView`, `TravelAllowanceView`, `test:maps` |
| `ed5162f` | Zone Master (`state`, `cities`, auto-zone on Sites, Setup UI) | **ADOPTED** | **Complete** | `configMasters.ts` (`PUT /api/service-zones/:id`, city clash check, rename propagation), `ServiceZonesView`, `SitesView` auto-zone (`test:maps`) |
| `3214c08` | Quick Site inside Asset Form | **ADOPTED** | **Complete** | Inline Quick Site in `AssetsView` auto-opens for 0-site customers, auto-picks zone, and selects newly created site (`test:maps`) |
