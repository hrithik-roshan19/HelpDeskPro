# Lystloc synchronization verification | 16 December 2026

The development environment verified live read-only Lystloc connectivity (`LYSTLOC_MODE=live-readonly`, `LYSTLOC_LIVE_AUTHORIZED=true`):

- Live `POST https://api.lystloc.com/v1.1/checkins/day` (JSON body) returned `HTTP 200`, `responseCode: 1`, `responseMessage: "Login Data of a user calculated"`, listing `11` employees (`0` site check-ins on `2026-12-16`; `2` on `2026-12-15`, `3` on `2026-12-14`).
- `POST /api/integrations/lystloc/action` (`{ action: "test" }`) returned `HTTP 200` (`mode: "live-readonly"`, `employeeCount: 11`, `checkinCount: 0`).
- `GET /api/integrations/lystloc/employees` returned `HTTP 200` with `11` sanitized `{ empId, name }` entries and no PII fields (e.g., no `phone_number`).
- The signed-in development branch showed `0` mapped engineers and `3` unmapped engineers (`lystlocId: null`). Zero operational GPS rows were imported into `EngineerLocation` because the 3 local DB engineers are intentionally unmapped pending admin confirmation.

## Automated & Worker Verification (Simulated / Test DB Only)

- Automated suites run with `LYSTLOC_MODE=simulated` and `LYSTLOC_LIVE_AUTHORIZED=false` against `helpdesk_pro_pern_test` using injected transports (`0` live network requests during tests).
- Verified behaviors (`tests/lystloc.test.ts` 4/4 pass, `tests/mapsTracking.pg.test.ts` 2/2 pass):
  - Mon–Sat `09:15–18:15` IST working-hours gate (`isWithinIstWorkingHours`).
  - `parseSiteVisitsDetailed()` exclusion of PII (`phone_number` / raw payload stripping).
  - `isLystlocLiveAuthorized()` gating, `ingestLiveLystlocVisits()` strict `'Lystloc'` vs `'Simulated'` separation, duplicate/out-of-order `lastSeenAt` protection, and `purgeExpiredLocations()` configurable retention cleanup.
  - Background `jobRunner.ts` `lystloc_sync` deduplication (`BackgroundJob` leases), disabled-mode failure & recovery notifications, and branch-isolated visit review.
