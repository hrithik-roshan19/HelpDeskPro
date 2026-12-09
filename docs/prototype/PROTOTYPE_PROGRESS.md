# HelpDesk Pro — Isolated PERN Prototype Progress

- **Workspace**: `C:\helpdesk-pro-pern`
- **Branch**: `prototype/independent-fsm-postgresql` (branched from `migration-phase-1` @ `9994d18`, preserving `ac037ca` & `9994d18`)
- **Formal Company Approval (`Q1–Q14`)**: **Pending Formal Company Approval** (User-Finalized — Prototype Only; Q1 revised to PERN + PostgreSQL 18 + Docker; Q12 revised to No Ticket Reopening)
- **Live Integrations**: All disabled/simulated (`ZOHO_ENABLED=false`, `ERPNEXT_MODE=simulated`, `LYSTLOC_MODE=simulated`, `TELEGRAM_MODE=simulated`)

## Stage Checklist
- [x] **Isolated Repository & Secure Env**: `C:\helpdesk-pro-pern`, `.env` via `scripts/setup-pern-env.ps1`, PostgreSQL 18.6 (`helpdesk_pro_pern*`).
- [x] **PostgreSQL Baseline (`0001_postgresql_baseline`)**: Applied and verified (`01dee6a`).
- [x] **Phase 1 Stage A (`0002_phase1_company_spec_alignment`)**: 12 tables, audit/soft-delete, `sequences.ts`, Q12 guard (`2696983`).
- [x] **Phase 1 Stage B (`0003_stage_b_master_fields`)**: Simulated ERPNext sync, 11 master/config modules, 6-role RBAC, QR labels (`9cb004d`).
- [x] **Phase 1 Stage C (`0004_stage_c_native_ticket_engine`)**: Native 9-status ticket engine, Q12 permanent closure + DB trigger, Warranty-first coverage, `Asia/Kolkata` SLA engine + concurrent workers, DB diagnostics, timeline, `25 MB` polymorphic attachments, functional UI, **18/18** tests passing across 11 suites.
- [ ] **Stage D (Full FSM-Inspired Visual Polish, Global Search, Users/Roles Admin UI, Reports & Cross-Browser E2E)**: Pending.
