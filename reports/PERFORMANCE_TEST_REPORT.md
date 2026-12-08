# Performance Verification Report (Phase 6)

## 1. Benchmark Methodology

Executed [tests/security.perf.test.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/tests/security.perf.test.ts) (`npm.cmd run test:secperf`) against local MySQL `8.0.46` (`helpdesk_pro_test`) seeded with:

- `250` synthetic `Ticket` rows and `20` open `Blocker` rows in Branch 1 (`1` additional isolated ticket in Branch 2).
- `250` cached Zoho FSM work orders published in MySQL (`CacheSnapshot` / `SyncState` stream `today_fsm`).
- Spy Zoho transport verifying **0 external Zoho API calls** during all dashboard reads.

## 2. Observed Results (`GET /today.json`, 20 sampled requests)

| Metric | Observed Value | Target |
| --- | --- | --- |
| Median latency (`p50`) | `21.61 ms` | `< 200 ms` |
| 95th percentile (`p95`) | `36.65 ms` | `< 200 ms` |
| Max latency | `36.65 ms` | — |
| External Zoho calls during read | `0` | `0` |
| Vite client production build | `237 ms` | — |

All performance targets on populated MySQL snapshots pass comfortably below the `200 ms` latency budget.
