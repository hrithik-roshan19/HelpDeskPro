# HelpDesk Pro — Upstream Complete Parity Report

**Date**: 2026-12-18  
**Target Repository**: `C:\helpdesk-pro-pern` (`prototype/independent-fsm-postgresql`)  
**Upstream Reference**: `C:\helpdesk-reference-upstream` (`origin/main` @ `76c29dc`)

## 1. Summary of Reconciled Scope
- **UI & Design Tokens**: Aligned [theme.css](file:///C:/helpdesk-pro-pern/src/client/styles/theme.css) typography (`14.5px`, `line-height: 1.45`), light canvas (`#f5f7fa`), border (`#d9e2ec`), card radius (`10px`), control radius (`6px`), table headers (`11.5px` uppercase `#f8fafc`), and subtle elevation with upstream `web/src/styles.css` while preserving `#0f6e56` green branding.
- **Upstream Feature Parity (`653b0a2`, `6dbb463`, `192ef72`, `76c29dc`)**:
  - `653b0a2`: `GET /api/calls/reschedules`, `status=all` on calls & tickets, `customer`/`site` GPS enrichment on `/api/calls`, and Call Planner `Day Timeline`, `Map View`, and `Reschedule History` tabs.
  - `6dbb463` & `192ef72`: `checkTicketCloseReports` close guard on ticket closure + `exceptionNote` (`>= 10` chars) + `serviceCalls` FSR chips on Ticket Detail, preserving our custom Digital Field Service Report (`FieldServiceReport*` + portable `NotoSans` PDF).
  - `76c29dc`: Role Permissions Manager Stage 1 reviewed and tracked as **DEFERRED / FLAG-GATED** behind `DYNAMIC_ROLES_ENABLED=false` per `UPSTREAM_CONFLICTS.md`.
- **Employee & Engineer Assignment**: Verified `createCallRoutes.ts` (`supportAgents` includes `Admin`, `administrator`, `Service Coordinator`, `Support Agent`, `Manager`; `fieldEngineers` includes all active branch `Engineer` records). Live ERPNext `Employee` API currently exposes 1 employee record (`Atul Kumar Singh`); no dummy employees are fabricated.
- **No-Dummy-Data & Integration Safety**: `ERPNEXT_MODE=live-readonly` (GET-only), `LYSTLOC_LIVE_GPS_ENABLED=false`, `includeDemoData: false` in `devSeed.ts`, Q12 permanent closure preserved.
