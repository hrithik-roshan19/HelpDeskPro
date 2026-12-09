# HelpDesk Pro — Isolated PERN Prototype Progress

- **Workspace**: `C:\helpdesk-pro-pern`
- **Branch**: `prototype/independent-fsm-postgresql` (branched from `migration-phase-1` @ `9994d18`, preserving `ac037ca` & `9994d18`)
- **Formal Company Approval (`Q1–Q14`)**: **Pending Formal Company Approval** (User-Finalized — Prototype Only; Q1 revised to PERN + PostgreSQL 18 + Docker; Q12 revised to No Ticket Reopening)
- **Live Integrations**: All disabled/simulated (`ZOHO_ENABLED=false`, `ERPNEXT_MODE=simulated`, `LYSTLOC_MODE=simulated`, `TELEGRAM_MODE=simulated`)

## Stage Checklist
- [x] **Isolated Repository**: Cloned `C:\helpdesk-pro-sern` (`migration-phase-1`) to `C:\helpdesk-pro-pern` on `prototype/independent-fsm-postgresql`.
- [x] **Secure Env Setup**: Executed `scripts/setup-pern-env.ps1` locally; verified `.env` is git-ignored and all 3 databases (`helpdesk_pro_pern`, `helpdesk_pro_pern_test`, `helpdesk_pro_pern_shadow`) use role `helpdesk_pern`.
- [x] **PostgreSQL Baseline (`0001_postgresql_baseline`)**: Applied to `helpdesk_pro_pern` and `helpdesk_pro_pern_test`; **15/15** baseline tests passed (checkpoint `01dee6a`).
- [x] **Phase 1 Stage A (`0002_phase1_company_spec_alignment`)**: Applied 12 new `snake_case` tables, audit/soft-delete columns, composite branch-scoped FKs, `src/server/utils/sequences.ts`, `src/server/utils/softDelete.ts`, and `tests/stageA.pg.test.ts` (**16/16** tests passed).
- [ ] **Stage B (Masters & Simulated ERPNext Sync)**: Pending next execution step.
- [ ] **Stage C (Native Ticketing, Warranty-first Coverage, SLA Engine, Q12 Immutability)**: Pending.
- [ ] **Stage D (FSM-Inspired React UI & Full Viewport E2E)**: Pending.
