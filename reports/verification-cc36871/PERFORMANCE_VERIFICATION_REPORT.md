# Observed timings

The assignment integration run used the isolated test database and synthetic data. Times below are individual Express logger durations in milliseconds. They are observations from one run, not capacity estimates.

| Request | Duration |
|---|---:|
| Customer search by site | 52 |
| Two concurrent create requests, success and conflict | 240, 338 |
| First and subsequent engineer suggestion reads | 211, 85 |
| Team assignment and reschedule | 149, 143 |
| Initial My Jobs reads, two users | 274, 324 |
| My Jobs after removal and unassignment | 28, 22 |
| Unassignment | 42 |
| FSR eligibility | 257 |
| FSR creation and repeated lookup | 108, 21 |
| One authorized ERPNext Employee GET | 397 |

The checkout's sequential benchmark reported populated Today p50 34.71 ms and p95 208.48 ms over 20 requests, and Stage B customers p50 24.44 ms and p95 38.86 ms over 25 requests. The target now defers catalog and master-list fetches until selection, and obtains assigned-team conflicts in a single query rather than a query per engineer. Writes still include per-engineer upserts and internal notifications. Cold/warm startup, PDF rendering, live incremental sync, planner, dashboard and client render profiles were not fully benchmarked.
