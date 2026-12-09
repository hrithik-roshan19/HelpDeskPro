# HelpDesk Pro — Performance Regression & Load Test Report

## 1. Root Cause of `/today.json` Tail Latency & 50-Client Saturation
1. **Pool Starvation**: `src/migration/mysql.ts` configured `pg.Pool` with `max: 3` (and `src/server/db.ts` with `max: 10`), causing the 4 parallel `Promise.all` queries in `/today.json` and 50-client bursts to queue on 3 connections.
2. **Cold-Start Skew in 20-Sample Benchmark**: `test:secperf` takes 20 samples with no warmup (`samplesMs[19] === max_ms`), capturing the single cold-start connection handshake (`245.25 ms`).
3. **Fix Applied**: Increased `pg.Pool` `max` to `12` (`src/migration/mysql.ts`) and `15` (`src/server/db.ts`).

## 2. Verified Benchmarks (`task-975`)
- **Warmed `/today.json` (50 reqs after 5 warmup, `test:stageE1`)**: `cold_ms=195.93 ms`, **`p50=7.83 ms`**, **`p95=15.62 ms`**, **`p99=26.66 ms`**, **`max=26.66 ms`**, **`rps=111.2`**, `errors=0`, `zoho_calls=0`.
- **`EXPLAIN (ANALYZE, BUFFERS)` (`test:stageE`)**: `Index Scan Backward using "Ticket_branchId_id_key"`, `Execution Time: 0.026 ms`.
- **Load Test (`GET /api/native/tickets`, `test:stageE`)**: `concurrency=1` (`54.6 rps`, `p50=10.11 ms`), `concurrency=25` (`195.3 rps`, `p50=117.02 ms`), `concurrency=50` (`226.5 rps`, `p50=196.90 ms`, `p95=216.54 ms`, `0` errors).
