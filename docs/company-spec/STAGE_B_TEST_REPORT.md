# Phase 1 Stage B Test Report

**Execution Date**: 2026-12-09  
**Environment**: `C:\helpdesk-pro-pern` | PostgreSQL `18.6` (`helpdesk_pro_pern_test`) | Node.js `v26.1.0` | Prisma `7.10.1`

---

## 1. Automated Test Results (10 Suites — 17/17 Passed, 0 Failed, 0 Skipped)

| Suite | Scope | Passed | Failed | Skipped | Notes |
| --- | --- | --- | --- | --- | --- |
| `npm.cmd run typecheck` | Server + Client TypeScript | Pass | 0 | 0 | `tsc --noEmit` |
| `npm.cmd run build` | Vite 8 Production Bundle | Pass | 0 | 0 | `79` modules, `220 ms` |
| `npx.cmd prisma validate` | PostgreSQL Schema (`49` models) | Pass | 0 | 0 | Valid |
| `npm.cmd run test:audit` | Source Preflight Audit | 1 | 0 | 0 | `39 ms` |
| `npm.cmd run test:migration` | SQLite Projection & Dry-Run | 4 | 0 | 0 | `857 ms` |
| `npm.cmd run test:server` | Env, Logger, Auth, RBAC | 4 | 0 | 0 | `728 ms` |
| `npm.cmd run test:diagnostics` | EN/HI/Hinglish Diagnostics | 2 | 0 | 0 | `106 ms` |
| `npm.cmd run test:stageA` | Stage A Schema, Sequences, Rollback, FKs, Soft-Delete, Q12 | 1 | 0 | 0 | `2.06 s` |
| `npm.cmd run test:stageB` | ERPNext Sync, Master CRUD, RBAC, QR, Perf, Playwright Screenshots | 1 | 0 | 0 | `8.68 s` |
| `npm.cmd run test:pg` | PostgreSQL 18 Integration (`49` tables, FKs, Unicode, CLI) | 1 | 0 | 0 | `36.24 s` |
| `npm.cmd run test:api` | 38 Legacy/Core Express Routes + Workers | 1 | 0 | 0 | `1.81 s` |
| `npm.cmd run test:e2e` | Playwright Chromium Core E2E | 1 | 0 | 0 | `5.65 s` |
| `npm.cmd run test:secperf` | RBAC, Isolation, Upload, `/today.json` Latency | 1 | 0 | 0 | `1.76 s` |
| **Total** | **10 Test Suites** | **17** | **0** | **0** | **100% Pass** |

---

## 2. Performance Measurements (Synthetic Benchmark)
- **Stage B `GET /api/customers`** (`25` requests, `0` external calls): `p50 = 7.73 ms`, `p95 = 10.72 ms`, `max = 17.18 ms`, `error_rate = 0%`.
- **Legacy/Core `GET /today.json`** (`20` requests, `zoho_calls = 0`): `p50 = 21.72 ms`, `p95 = 35.11 ms`, `max = 35.11 ms`.

## 3. Browser QA & Screenshots
- **Executed Browser**: Chromium (`headless: true`, desktop `1440×900` + mobile `390×844`). Firefox & WebKit binaries not installed (skipped).
- **Zero horizontal overflow** verified across all 9 desktop Stage B screens + mobile `sites` screen.
- **Screenshots saved under `reports/stage-b/screenshots/`**: `01-customers.png` through `10-mobile-sites.png`.
