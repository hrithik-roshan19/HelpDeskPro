# HelpDesk Pro — Phase 1 Stage D Test Report

**Workspace**: `C:\helpdesk-pro-pern`  
**Branch**: `prototype/independent-fsm-postgresql`  
**Test Database**: `helpdesk_pro_pern_test` (synthetic fixtures only; `helpdesk_pro_pern` never truncated/reset)  
**External Integrations**: All disabled/simulated (`external_calls=0`, `zoho_calls=0`)  

---

## 1. Full 13-Suite Regression Summary

**Result**: **19 Passed, 0 Failed, 0 Skipped** across all 13 test suites after the final code edit.

| Suite | Passed / Total | Duration | Key Notes / Metrics |
|---|---:|---:|---|
| `test:audit` | 1 / 1 | 36 ms | Audit attribution & immutability checks |
| `test:migration` | 4 / 4 | 811 ms | PostgreSQL migration `0001`–`0004` verification |
| `test:server` | 4 / 4 | 939 ms | Express core server & middleware checks |
| `test:diagnostics` | 2 / 2 | 113 ms | Diagnostic helper & question-set checks |
| `test:auth` | 1 / 1 | 6.55 s | Auth, session, invalid/disabled account rejection |
| `test:stageA` | 1 / 1 | 1.95 s | Numbering engine, soft-delete, branch isolation |
| `test:stageB` | 1 / 1 | 10.21 s | `p50=10.91 ms`, `p95=23.13 ms`, `max=24.86 ms`, `external_calls=0` |
| `test:stageC` | 1 / 1 | 7.77 s | `p50=10.90 ms`, `p95=17.09 ms`, `max=17.70 ms`, `external_calls=0` |
| `test:stageD` | 1 / 1 | 7.74 s | See Stage D metrics below; `external_calls=0` |
| `test:pg` | 1 / 1 | 37.06 s | Full PostgreSQL integration suite |
| `test:api` | 1 / 1 | 3.26 s | API contract & authorization regression |
| `test:e2e` | 1 / 1 | 7.50 s | Playwright Chromium E2E flow |
| `test:secperf` | 1 / 1 | 2.22 s | `p50=27.65 ms`, `p95=51.03 ms`, `max=51.03 ms`, `zoho_calls=0` |

---

## 2. Stage D API Performance Benchmarks (`test:stageD`)

| Endpoint Group | p50 | p95 | Max | External Calls |
|---|---:|---:|---:|---:|
| `SEARCH` (`GET /api/search`) | 11.19 ms | 14.15 ms | 15.40 ms | 0 |
| `REPORTS` (`GET /api/reports/summary`) | 10.68 ms | 12.86 ms | 15.40 ms | 0 |
| `ADMIN_USERS` (`GET /api/admin/users`) | 8.58 ms | 10.43 ms | 17.04 ms | 0 |

---

## 3. Build & Static Verification

- **Production Build (`npm.cmd run build`)**: Passed (`84` modules transformed in `256 ms` with `React.lazy` code-split chunks).
- **Stage D Test File**: `tests/stageD.pg.test.ts` (invoked via `npm.cmd run test:stageD`).
- **Known Limitations**:
  - Playwright Firefox and WebKit browser binaries are not installed in `%LOCALAPPDATA%\ms-playwright` and remain **untested**.
  - Development database (`helpdesk_pro_pern`) login for `admin@helpdesk.local` requires running `.\scripts\set-dev-admin-password.ps1` locally to set the user's chosen password.
