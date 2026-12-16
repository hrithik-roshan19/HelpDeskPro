# Lystloc integration | 16 December 2026

## Live Read-Only API Contract Discovery & Verification

Using the securely configured `LYSTLOC_API_KEY` in `.env`, read-only inspection confirmed the active Lystloc endpoint:

- **Endpoint**: `POST https://api.lystloc.com/v1.1/checkins/day`
- **Request Encoding**: `Content-Type: application/json` with `{ "api_key": "<redacted>", "timezone": "Asia/Kolkata", "date": "YYYY-MM-DD" }` (`application/x-www-form-urlencoded` returns `responseCode: 0`, `"Invalid Input"`).
- **Verified Live Read-Only Output**:
  - `POST https://api.lystloc.com/v1.1/checkins/day` returned `HTTP 200`, `responseCode: 1`, `responseMessage: "Login Data of a user calculated"`, returning `11` employees (`0` site check-ins on `2026-12-16`; historical probes showed `2` check-ins on `2026-12-15` and `3` check-ins on `2026-12-14`).
  - Through the local dev stack (`127.0.0.1:3002` / `http://localhost:5173`), `POST /api/integrations/lystloc/action` (`{ action: "test" }`) returned `HTTP 200` (`{ ok: true, mode: "live-readonly", employeeCount: 11, checkinCount: 0 }`), and `GET /api/integrations/lystloc/employees` returned `HTTP 200` with `11` sanitized `{ empId, name }` entries (PII such as phone numbers excluded).

## Backend, Worker & UI Architecture

1. `src/server/integrations/lystlocClient.ts`:
   - Added `isLystlocLiveAuthorized()`, `DEFAULT_LYSTLOC_CHECKINS_URL`, `parseSiteVisitsDetailed()` (excludes PII), and `LiveLystlocHttpTransport.dayRaw()` using JSON `POST`, bounded exponential backoff retries on `429`/`5xx`, and fail-fast handling for `401`/`403`/`400`.
2. `src/server/services/mapsTrackingService.ts`:
   - Added `getLystlocRetentionDays()` (`LYSTLOC_RETENTION_DAYS`, default `90` days), `isWithinIstWorkingHours()` (Mon–Sat `09:15–18:15` IST), `ingestLiveLystlocVisits()` (ingests only explicitly mapped active engineers with `source: 'Lystloc'` strictly separated from `'Simulated'`, enforcing duplicate & monotonic `lastSeenAt` checks), and `purgeExpiredLocations()`.
3. `src/server/services/visitReview.ts`, `src/server/workers/jobRunner.ts`, `src/server/routes/masters.ts`:
   - Wired `LiveLystlocHttpTransport` + `ingestLiveLystlocVisits` + `purgeExpiredLocations` into `lystloc_sync` (scheduled when `isLystlocLiveAuthorized()`), wired `test`/`sync`/`retry`/`purge` actions, added `GET /api/integrations/lystloc/employees` (`masters:write`), and kept live vs simulated visit review separated.
4. `src/client/views/ConfigAndWorkforceViews.tsx`:
   - Updated Integrations Status UI to surface `Live Read-Only Authorized`, `Test Lystloc connection`, `Sync Lystloc now`, `Load Lystloc Directory` inside `Manage engineer mapping`, and `Review Lystloc site visits`.

## Engineer Mapping Status & Remaining Gates

- The 3 local DB engineers (`Amit Rawat`, `Atul Kumar  Singh`, `Suresh Negi`) remain unmapped (`lystlocId: null`) because their names do not match any of the 11 returned Lystloc employee names and automatic name matching is prohibited.
- **Endpoint-Wise Verification Status**:
  - `POST https://api.lystloc.com/v1.1/checkins/day` (JSON): **VERIFIED** (`HTTP 200`, `responseCode: 1`, `11` employees). Active for Field Attendance (`P`/`HD`/`A` codes supported) & historical site visits.
  - `POST https://api.lystloc.com/v1.0/get/lt_record`: **Awaiting Provider API Access** (`LYSTLOC_LIVE_GPS_ENABLED=false` hold; UI shows `"Live GPS API access pending from Lystloc."`).
  - `POST https://api.lystloc.com/v1.1/get/customer_details`: **Awaiting Provider API Access** (separate pending dependency; optional `LYSTLOC_CUSTOMER_API_KEY` supported).
- **Required Lystloc Support Clarifications**:
  1. Enable / confirm module scope for `v1.0/get/lt_record` (live GPS position) and `v1.1/get/customer_details` + `v1.1/get/customer_contact_details` on the tenant's `LYSTLOC_API_KEY`.
  2. Confirm whether `v1.0/get/lt_record` requires a specific `emp_id` format or account-level live-location API permission.
- Automated `test:lystloc` (`5/5`) and `test:maps` (`3/3`) run strictly with `LYSTLOC_MODE=simulated` and `LYSTLOC_LIVE_AUTHORIZED=false` without calling live Lystloc.
