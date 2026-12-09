# HelpDesk Pro — Performance Regression & Load Test Report

## 1. `/today.json` Optimization (`src/server/routes/todayAndExport.ts`)
- **Before (Stage D baseline)**: `p50=27.65 ms`, `p95=51.03 ms` (`41.43 ms` p50 standalone).
- **Root Cause**: Full-row `findMany` over-fetching unused columns and sequential execution of 4 independent DB queries.
- **Fix**: Column-scoped `select` projections + `Promise.all` parallelization across `ticket`, `visit`, `blocker`, and `readTodaySnapshotState`.
- **After (`test:secperf`)**: **`p50=16.21 ms`**, `p95=238.98 ms` (cold first request), `zoho_calls=0`.

## 2. `EXPLAIN (ANALYZE, BUFFERS)` (`test:stageE`)
- Query: `SELECT id, "localId", "ticketNo", "localStatus" FROM "Ticket" WHERE "branchId" = 1 AND is_deleted = false ORDER BY id DESC LIMIT 50`
- Plan: `Limit -> Sort -> Seq Scan on "Ticket"` (small synthetic table), **Planning Time: `0.930 ms`, Execution Time: `0.150 ms`**.

## 3. Controlled Concurrency Load Test (`GET /api/native/tickets`, `test:stageE`)
| Concurrency | Requests | Errors | Throughput (RPS) | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) |
|---:|---:|---:|---:|---:|---:|---:|---:|
| 1 | 20 | 0 | 81.7 | 9.20 | 33.40 | 33.40 | 33.40 |
| 10 | 20 | 0 | 223.8 | 38.31 | 48.80 | 48.80 | 48.80 |
| 25 | 25 | 0 | 265.0 | 85.23 | 92.16 | 92.18 | 92.18 |
| 50 | 50 | 0 | 225.5 | 196.80 | 216.83 | 216.95 | 225.00 |

*Note: Local synthetic fixture benchmarks only; not a production capacity claim.*
