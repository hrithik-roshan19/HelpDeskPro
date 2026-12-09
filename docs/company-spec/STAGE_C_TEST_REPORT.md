# Phase 1 Stage C Test Report

**Execution Date**: 2026-12-09  
**Environment**: `C:\helpdesk-pro-pern` | PostgreSQL `18.6` (`helpdesk_pro_pern_test`) | Node.js `v26.1.0` | Prisma `7.10.1`

---

## 1. Automated Test Results (11 Suites — 18/18 Passed, 0 Failed, 0 Skipped)

| Check / Suite | Scope | Passed | Failed | Skipped | Notes |
| --- | --- | --- | --- | --- | --- |
| `npm.cmd run typecheck` | Server + Client TypeScript | Pass | 0 | 0 | Zero errors |
| `npm.cmd run build` | Vite 8 Production Bundle | Pass | 0 | 0 | `80` modules, `321 ms` |
| `npx.cmd prisma validate` | PostgreSQL Schema (`49` models) | Pass | 0 | 0 | Valid |
| `npm.cmd run test:audit` | Source Preflight Audit | 1 | 0 | 0 | `80 ms` |
| `npm.cmd run test:migration` | SQLite Projection & Dry-Run | 4 | 0 | 0 | `1.51 s` |
| `npm.cmd run test:server` | Env, Logger, Auth, RBAC | 4 | 0 | 0 | `925 ms` |
| `npm.cmd run test:diagnostics` | EN/HI/Hinglish Diagnostics | 2 | 0 | 0 | `166 ms` |
| `npm.cmd run test:stageA` | Stage A Schema, Sequences, FKs, Soft-Delete, Q12 | 1 | 0 | 0 | `2.01 s` |
| `npm.cmd run test:stageB` | ERPNext Sync, Masters, RBAC, QR, Perf, Screenshots | 1 | 0 | 0 | `8.92 s` (`p50=7.99 ms`) |
| `npm.cmd run test:stageC` | Native Tickets, Q12, Coverage, SLA, 25MB Attachments, Perf, Playwright | 1 | 0 | 0 | `7.08 s` (`p50=9.09 ms`) |
| `npm.cmd run test:pg` | PostgreSQL 18 Integration (`49` tables, FKs, Unicode, CLI) | 1 | 0 | 0 | `36.11 s` |
| `npm.cmd run test:api` | 38 Legacy/Core Express Routes + Workers | 1 | 0 | 0 | `1.65 s` |
| `npm.cmd run test:e2e` | Playwright Chromium Core E2E | 1 | 0 | 0 | `5.98 s` |
| `npm.cmd run test:secperf` | RBAC, Isolation, Upload, `/today.json` Latency | 1 | 0 | 0 | `1.75 s` (`p50=21.96 ms`) |
| **Total** | **11 Test Suites** | **18** | **0** | **0** | **100% Pass** |

---

## 2. Performance & Browser QA
- **Native `GET /api/native/tickets`** (`25` reqs, `0` external calls): `p50 = 9.09 ms`, `p95 = 20.05 ms`, `max = 23.78 ms`, `error_rate = 0%`.
- **Chromium Playwright QA**: Executed desktop (`1440×900`) and mobile (`390×844`) with zero horizontal overflow; screenshots saved under `reports/stage-c/screenshots/`. Firefox & WebKit binaries unavailable (untested).
