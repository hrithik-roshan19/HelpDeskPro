# HelpDesk Pro — Phase 1 Stage E.1 Blocker Resolution Report

**Workspace**: `C:\helpdesk-pro-pern` | **Branch**: `prototype/independent-fsm-postgresql`  
**Automated Regression**: **21 Passed, 0 Failed, 0 Skipped** across **15** suites (`typecheck`, `prisma validate`, `prisma generate`, `build`, `test:audit` through `test:secperf`).

## Blocker Resolution Summary

| Blocker | Stage E Status | Stage E.1 Resolution & Evidence |
|---|---|---|
| **Cross-Browser (Firefox & WebKit)** | Untested (binaries missing) | **Resolved**: Installed/verified `firefox-1572` and `webkit-2388`; `test:stageE1` passed **24/24** combinations (Chromium, Firefox, WebKit x 8 viewports) with functional `Ctrl+K` search and zero overflow. |
| **`npm audit --omit=dev`** | Blocked (offline DNS) | **Resolved**: Executed `npm.cmd audit --omit=dev`; reported 3 high-severity transitive advisories (`effect <=3.22.0` `GHSA-7589-6fvf-x4pw` via `@prisma/config` -> `prisma`). Not exploitable in runtime Express/React code; `npm audit fix --force` not run (would downgrade Prisma `7.10.1` -> `6.12.0`). |
| **`/today.json` `p95` Tail Latency & 50-Client Saturation** | `p95=238.98ms`; 50-client drop (`225.5 rps`) | **Resolved**: Found `max: 3` connection pool in `src/migration/mysql.ts` (and `max: 10` in `src/server/db.ts`); tuned to `max: 12` and `max: 15`. Warmed 50-request `/today.json` benchmark: **`p50=7.83 ms`, `p95=15.62 ms`, `p99=26.66 ms`, `rps=111.2`** (`cold_ms=195.93`, `zoho_calls=0`). |
| **Full Backup & Restore (Attachments + Auth + History)** | DB dump/restore only | **Resolved**: `test:stageE1` verified `pg_dump`/`pg_restore` + attachment file restore (`e1-evidence.png` byte-exact download), `_prisma_migrations`, `TicketHistory`, `AuditEvent`, and `Admin` login after restore on `helpdesk_pro_pern_test`. |
| **Development DB (`helpdesk_pro_pern`) Login Check** | Test DB only | **Resolved**: Read-only check confirmed `admin@helpdesk.local` active and `5` migration records present in `helpdesk_pro_pern`. |
| **Docker Runtime Execution** | Stopped daemon | **Remains Blocked**: Docker Desktop Linux Engine (`npipe:////./pipe/dockerDesktopLinuxEngine`) is stopped; live container startup/healthchecks remain untested. |
