# HelpDesk Pro — Performance Comparison Report

- **`/today.json` Warmed (`test:stageE1`, 50 reqs)**: `cold_ms=136.67 ms`, **`p50=5.26 ms`**, **`p95=11.94 ms`**, **`p99=27.52 ms`**, **`rps=161.2`**, `zoho_calls=0`.
- **Load Test (`GET /api/native/tickets`, `test:stageE`)**: `concurrency=1` (`138.7 rps`, `p50=5.65 ms`), `concurrency=25` (`308.2 rps`, `p50=74.13 ms`), `concurrency=50` (**`369.0 rps`**, `p50=120.88 ms`, `p95=131.81 ms`, `0` errors).
- **`EXPLAIN (ANALYZE, BUFFERS)`**: `Execution Time: 0.027 ms`.
