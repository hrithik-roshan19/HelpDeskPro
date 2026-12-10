# HelpDesk Pro — Reference Integration Implementation Report

**Target Workspace**: `C:\helpdesk-pro-pern` (`prototype/independent-fsm-postgresql`)  
**Reference Source (Read-Only)**: `C:\Users\ritik\Downloads\Zoho-Desk-and-FSM-architecture-main`

## Implemented Integrations & Enhancements
1. **Phone & Geo Validation (`src/server/utils/phone.ts`)**: `normalizePhone`, `isValidMobile`, `isValidIndianPin` (`^[1-9]\d{5}$`), `isValidIndiaCoordinates` (`6..38`, `68..98`), `parseGpsCoordinates` (`"lat, lng"` paste), `GEOFENCE_RANGE` (`50..2000m`).
2. **Customers & Contacts (`src/server/routes/masters.ts`)**: Customer search across contact mobile; duplicate mobile per customer prevention (`409`); primary contact removal guard (`409`); DB-level single active primary contact partial unique index; same-customer Active site check.
3. **Sites, Zones & Assets (`src/server/routes/masters.ts`, `src/server/routes/configMasters.ts`)**: Site GPS paste, PIN & India coordinate bounds, case-insensitive site name uniqueness, dependent contact/asset delete block; case-insensitive Service Zone uniqueness; Asset IPv4/IPv6 (`node:net` `isIP`), case-insensitive `(brand, serialNumber)` uniqueness, installation/warranty date bounds, child-asset delete block.
4. **Advanced AMC Lifecycle (`src/server/services/amcLifecycleService.ts`, `src/server/routes/masters.ts`)**: Derived 6-state status (`Draft`, `Upcoming`, `Active`, `Expiring`, `Expired`, `Renewed`), overlap detection across `site + category + dateRange`, `Labour Only` parts guard, `PUT/DELETE /api/amc-contracts/:id`, transactional `POST /api/amc-contracts/:id/renew`, `POST /api/amc-contracts/:id/activate` (auto-transfers assets), and `POST /api/amc-contracts/:id/link-matching-assets`.
5. **Ticket Categories (`src/server/routes/configMasters.ts`)**: 2-level hierarchy guard, quarter-hour `estHours` (`0.25–200`), parent priority/skill/estHours inheritance, cascade deactivation to subcategories.
6. **ERPNext & Reliability (`src/server/integrations/erpnextClient.ts`, `src/server/services/erpnextSyncService.ts`, `src/server/db.ts`, `src/migration/mysql.ts`, `src/client/lib/api.ts`)**: Exponential backoff (`429`/`5xx`, immediate fail on `401`/`403`), `cleanErpNextAddress`, `computeOverlapModifiedSince`, `acquireErpNextSyncLock`, PG pool timeouts/error handlers, and frontend `AbortController` `15s` timeout.
