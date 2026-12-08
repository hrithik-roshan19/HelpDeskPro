# Phase checkpoint — 2026-12-08

Phase 1 checkpoint: 55a9546. Phase 2 in progress: verified Node 24.23.0; npm engine-strict installation, locked dependencies, TypeScript check and synthetic source preflight test passed. Prisma 7.10.1 validated 31 MySQL models and generated the baseline migration; its collation was set to utf8mb4_bin to avoid case/accent folding of external IDs. No target SQL executed. The ERD documents relationships, not verified access isolation. Composite ownership rules and the legacy-to-target field mapping still require review. No live sessions, secrets or role grants were created.

Phase 1: evidence collected. See the readiness report, route map, source schema and UI map. All six existing PHP fixture suites exited zero: master cache, pagination, sync diagnostics, planner rollover, sync snapshot state and Today snapshot cache. A code-only empty-data baseline loaded in both browsers. These are legacy tests, not SERN acceptance. Static inventory does not establish dynamic parity for all 38 paths.

Critical rules for differential tests:

- Draft: company and summary; final registration also requires contact, service and service address. AMC-labelled final service requires a contract. No engineer required at registration. Save locally before attempting a WO; finishing an existing draft must not duplicate the job.
- Planner add requires date, summary, at least one engineer and end after start when both times exist. Keep record ID through rollover. Skip missing linked tickets, completed visits, closed/terminal jobs and invalid dates. Reconcile linked appointment rescheduling before moving rows; a failed external step is not success.
- Non-completed visit requires a reason and at least five characters of trimmed notes; completed visits set completed and check feedback. Do not conflate completed with closed. Local status choices: open, in_progress, pending, completed, cancelled, closed.
- Feedback rejects unknown, expired and already-used tokens; overall rating 1–5, engineer rating optional. Preserve phone vs public vs external provenance.
- Sync status every 15 minutes, master cache hourly (historical scheduler snapshot), planner rollover at midnight Asia/Kolkata with catch-up. Legacy locking/state files are evidence of behavior, not shared worker storage for the new service. No tasks changed.
- Pagination tests cover boolean and string more_records, full/short pages without metadata, and inconsistent empty pages. Preserve the last valid snapshot. Historical populated-cache median 8.994 ms; unavailable-cache median 9.698 ms is a different population. Neither is a SERN result.

Open: identity/branch assignment source not established. No live import, OAuth mutation, production scheduler switch or cutover authorized. No parity claim for untested routes or external systems.
