# ERPNext Simulated Integration Report

**Mode**: `ERPNEXT_MODE=simulated` (`SimulatedErpNextTransport` in [erpnextClient.ts](file:///C:/helpdesk-pro-pern/src/server/integrations/erpnextClient.ts))  
**Live External API Calls**: `0` (all live ERPNext, Zoho FSM, Lystloc, Telegram, WhatsApp, Email, and SMS endpoints remain disabled).

---

## 1. Implemented Sync Streams (`erpnextSyncService.ts`)
1. `erpnext_customers` → `Customer` (`Active` / `Blocked` from `is_frozen`, `disabled=0` filter, read-only locally)
2. `erpnext_contacts` → `Contact` (Indian 10-digit mobile normalization, WhatsApp default, single `isPrimary` per customer)
3. `erpnext_items` → `ErpnextItem` (`itemCode`, `itemName`, `itemGroup`, `brand`)
4. `erpnext_employees` → `Engineer` (`erpnextEmployeeId`, phone, designation, `Active`/`Inactive`)
5. `erpnext_holidays` → `ErpnextHoliday` (`holidayList`, `holidayDate`, `description`)

## 2. Verified Resilience Controls
- **Pagination**: Tested with `pageSize = 2` across multi-page `Customer` datasets (`pagesFetched = 2`).
- **Idempotency & External Mapping**: Upserts by `(branchId, erpnextId)` / `(branchId, itemCode)` / `(branchId, erpnextEmployeeId)` + `ExternalMapping`.
- **Failure Recovery & Snapshot Preservation**: Simulated mid-stream pagination failure (`failOnOffset: 2`) aborted cleanly, recorded `SyncState.lastError` and `snapshotRefreshed = false`, and preserved the previous `publishedVersion` and `lastSuccessUtc`.
- **Disclaimer**: Results reflect deterministic simulated transport behavior; live ERPNext sandbox verification requires explicit company authorization and credentials.
