# HelpDesk Pro — Isolated PERN Prototype Progress

- **Workspace**: `C:\helpdesk-pro-pern`
- **Branch**: `prototype/independent-fsm-postgresql` (branched from `migration-phase-1` @ `9994d18`, preserving `ac037ca` & `9994d18`)
- **Formal Company Approval (`Q1–Q14`)**: **Pending Formal Company Approval** (User-Finalized — Prototype Only; Q1 revised to PERN + PostgreSQL 18 + Docker; Q12 revised to No Ticket Reopening)
- **Live Integrations**: All disabled/simulated (`ZOHO_ENABLED=false`, `ERPNEXT_MODE=simulated`, `LYSTLOC_MODE=simulated`, `TELEGRAM_MODE=simulated`)

## Stage Checklist
- [x] **Isolated Repository & Secure Env**: `C:\helpdesk-pro-pern`, `.env` via `scripts/setup-pern-env.ps1`, PostgreSQL 18.6 (`helpdesk_pro_pern*`).
- [x] **PostgreSQL Baseline (`0001_postgresql_baseline`)**: Applied and verified (`01dee6a`).
- [x] **Phase 1 Stage A (`0002_phase1_company_spec_alignment`)**: 12 tables, audit/soft-delete, `sequences.ts`, Q12 guard (`2696983`).
- [x] **Phase 1 Stage B (`0003_stage_b_master_fields`)**: Simulated ERPNext sync, all 11 master/config APIs & React pages, 6-role RBAC, QR labels, Playwright desktop/mobile screenshots, **17/17** tests passing across 10 suites.
- [ ] **Stage C (Native Ticketing, Warranty-first Coverage, SLA Engine, Q12 Immutability, Activity Timeline, 25 MB Polymorphic Attachments)**: Pending next execution step.
- [ ] **Stage D (FSM-Inspired Ticket Workspace, SLA Dashboard & Full Viewport E2E)**: Pending.
