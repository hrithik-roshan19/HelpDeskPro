# HelpDesk Pro — Prototype & Production Readiness Report

**Date**: 2026-12-16  
**Branch**: `prototype/independent-fsm-postgresql` | **Last Reviewed Upstream**: `bbbb1d6` | **Last Fully Reconciled Upstream**: `0e39591`

## 1. Environment Verdicts
| Environment | Verdict | Rationale |
|---|---|---|
| **Development** | **Active & Verified** | `15` Prisma migrations (`81` tables) applied cleanly; `28/28` suites (`43/43` tests) passed; `typecheck`, `vite build`, and `npm audit` (`0` vulns) passed; `dev:server` (`127.0.0.1:3002`), `dev:worker`, and `dev:client` (`http://localhost:5173/`) running. |
| **Staging** | **Not Ready / Withheld** | Formal `Q1–Q14` approval pending; `0` active local `ChargeRate` rows entered; `3` local engineers unmapped to Lystloc; Lystloc Live GPS & Customer API **Awaiting Provider API Access**. |
| **Production** | **Not Ready / Prohibited** | Non-production prototype branch (`prototype/independent-fsm-postgresql`); external notification/routing channels remain simulated/disabled. |

## 2. Remaining Blockers
1. **Lystloc Live GPS & Customer API (`Awaiting Provider API Access`)**: Live GPS (`v1.0/get/lt_record`) is placed on hold (`LYSTLOC_LIVE_GPS_ENABLED=false`, UI shows `"Live GPS API access pending from Lystloc."`) and Customer API (`v1.1/get/customer_details`) remains a separate pending dependency while awaiting Lystloc support. `v1.1/checkins/day` Field Attendance & site visits remain active (`11` employees).
2. **Unmapped Local Engineers (`3`)**: `Amit Rawat`, `Atul Kumar  Singh`, and `Suresh Negi` await manual administrator mapping confirmation.
3. **Business Rate Card Data**: `helpdesk_pro_pern` contains `0` `ChargeRate` rows; business pricing must be entered via Rate Card UI before finalizing chargeable calls.
4. **Company Governance (`Q1–Q14`)**: `Q12` permanent closure, `90`-day GPS retention (`LYSTLOC_RETENTION_DAYS`), Mon–Sat `09:15–18:15` IST working-hours guard, `DYNAMIC_ROLES_ENABLED=false`, `MAPS_ROUTING_ENABLED=false`, and simulated Email/WhatsApp/SMS/Telegram remain gated.
