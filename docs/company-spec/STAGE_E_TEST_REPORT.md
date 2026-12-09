# HelpDesk Pro — Phase 1 Stage E Test Report

**Database**: `helpdesk_pro_pern_test` (synthetic fixtures only) | **External Integrations**: Disabled/Simulated (`external_calls=0`, `zoho_calls=0`)

## Full 14-Suite Regression Results (**20 Passed, 0 Failed, 0 Skipped**)

- `npm.cmd run typecheck`: **Pass**
- `npx.cmd prisma validate`: **Pass**
- `npm.cmd run build`: **Pass** (`84` modules, `423 ms`)

| Suite | Result | Duration / Key Metrics |
|---|---:|---|
| `test:audit` | 1/1 Pass | `221.78 ms` |
| `test:migration` | 4/4 Pass | `1.66 s` |
| `test:server` | 4/4 Pass | `1.07 s` |
| `test:diagnostics` | 2/2 Pass | `171.61 ms` |
| `test:auth` | 1/1 Pass | `19.16 s` (`admin@helpdesk.local` dev auth + Vite proxy) |
| `test:stageA` | 1/1 Pass | `14.23 s` |
| `test:stageB` | 1/1 Pass | `21.74 s` (`p50=11.44 ms`, `p95=24.12 ms`, `max=26.98 ms`, `external_calls=0`) |
| `test:stageC` | 1/1 Pass | `19.37 s` (`p50=13.52 ms`, `p95=25.32 ms`, `max=27.69 ms`, `external_calls=0`) |
| `test:stageD` | 1/1 Pass | `19.67 s` (`SEARCH` `p50=9.87 ms`; `REPORTS` `p50=10.54 ms`; `ADMIN_USERS` `p50=10.49 ms`; `external_calls=0`) |
| `test:stageE` | 1/1 Pass | `17.61 s` (`EXPLAIN` `0.150 ms`; load `1..50` concurrency `0` errors; 8 Chromium viewports) |
| `test:pg` | 1/1 Pass | `50.67 s` |
| `test:api` | 1/1 Pass | `15.84 s` |
| `test:e2e` | 1/1 Pass | `18.63 s` |
| `test:secperf` | 1/1 Pass | `13.57 s` (`p50=16.21 ms`, `p95=238.98 ms`, `zoho_calls=0`) |
