# SLA Engine Verification Report

- **Implementation**: [slaEngine.ts](file:///C:/helpdesk-pro-pern/src/server/services/slaEngine.ts) + [slaWorker.ts](file:///C:/helpdesk-pro-pern/src/server/workers/slaWorker.ts).
- **Verified Behaviors**:
  - `Asia/Kolkata` (`+05:30`) business-hours walking (`Mon–Sat 09:30–18:00 IST`), skipping Sundays and `erpnext_holidays`.
  - Verified Saturday `17:30 IST` + `2h` business SLA rolls cleanly over Sunday to Monday `11:00 IST` (`2026-12-14T05:30:00.000Z`).
  - Verified `On Hold: Customer` pauses SLA (`SlaHoldLog` created/closed atomically and extends deadlines on resume), while `On Hold: Material` continues SLA consumption.
  - Verified priority-change recalculation from original `createdAtUtc` preserving accrued `customerHoldMs`.
  - Verified concurrent worker idempotency (`Promise.all` of 2 workers using atomic `INSERT INTO "BackgroundJob" ... ON CONFLICT DO NOTHING RETURNING "id"`) delivers each `75%` / `100%` / `150%` simulated alert exactly once (`6` total alerts across `2` open tickets × `3` levels).
  - *Prototype Assumption*: `P1` defaults to `businessHoursOnly = false` (24×7) in seed data while remaining configurable per policy pending formal company sign-off.
