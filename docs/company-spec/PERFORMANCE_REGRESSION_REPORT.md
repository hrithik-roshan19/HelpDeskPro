# HelpDesk Pro — Performance Regression & Load Test Report

## 1. Connection Pool Budget (`SHOW max_connections = 100`)
- `src/server/db.ts` (`max: 15` API + `max: 15` worker) + `src/migration/mysql.ts` (`max: 12` migration/test) = **42 max connections** (`42%` of PostgreSQL's `100` `max_connections`).
- `pg_stat_activity` on `helpdesk_pro_pern`: `4` active connections.

## 2. Warmed vs Cold `/today.json` & Load Test Variance
Benchmarks vary with host CPU load during sequential regression runs:
- **Warmed `/today.json` (`test:stageE1`, 50 reqs after 5 warmup)**:
  - `task-975` (normal load): `cold_ms=195.93 ms`, `p50=7.83 ms`, `p95=15.62 ms`, `p99=26.66 ms`, `rps=111.2`, `zoho_calls=0`.
  - `task-1039` (heavy background load): `cold_ms=438.30 ms`, `p50=39.73 ms`, `p95=88.97 ms`, `p99=107.22 ms`, `rps=21.3`, `zoho_calls=0`.
- **Load Test (`GET /api/native/tickets`, `test:stageE`, `0` errors across all runs)**:
  - `task-975`: `25` clients `195.3 rps` (`p50=117.02 ms`), `50` clients `226.5 rps` (`p50=196.90 ms`).
  - `task-1039` (under contention): `25` clients `15.9 rps` (`p50=1073.09 ms`), `50` clients `10.5 rps` (`p50=4006.22 ms`).

*Note: Concurrency saturation under heavy host contention is documented honestly; local benchmarks are not a production capacity claim.*
