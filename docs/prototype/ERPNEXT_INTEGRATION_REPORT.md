# HelpDesk Pro — ERPNext Integration Report

**Date**: 2026-12-10  
**Branch**: `prototype/independent-fsm-postgresql`  
**ERPNext Host (Configured, Redacted)**: `dreamzcraft.m.frappe.cloud`  
**Active Mode**: `ERPNEXT_MODE=live-readonly`, `ERPNEXT_LIVE_AUTHORIZED=true` (GET-only, authorized for master data storage; Q1–Q14 formal approval remains pending)

## 1. Root Cause Analysis & Live Fixes
1. **Missing Live HTTP Transport**: `src/server/integrations/erpnextClient.ts` previously contained only `SimulatedErpNextTransport`; implemented `LiveErpNextHttpTransport` for `/api/resource/{DocType}`.
2. **Frappe Query Compatibility (`HTTP 417`)**:
   - `Contact`: Live ERPNext rejected `` `tabDynamic Link`.link_name `` and `whatsapp_no` with `HTTP 417 DataError`. Fixed by filtering `Contact` with `[['Dynamic Link', 'link_doctype', '=', 'Customer']]` and resolving `links` (`link_doctype === 'Customer'`) + `phone_nos` via `/api/resource/Contact/{name}` in bounded batches.
   - `Holiday List`: Live ERPNext rejected `['Holiday List', 'enabled', '=', 1]` with `HTTP 417`. Fixed by querying `['name', 'holiday_list_name', 'from_date', 'to_date']` without `enabled` and expanding child `holidays` via `/api/resource/Holiday List/{name}`.
3. **Transaction Timeout for Large Datasets**: Increased Prisma `$transaction` timeout to `120_000ms` in `erpnextSyncService.ts` so full syncs of 800+ records commit safely.
4. **Scheduled Worker Integration**: Wired `erpnext_sync` job into `src/server/workers/jobRunner.ts` (configurable via `ERPNEXT_SYNC_INTERVAL_MINUTES`, gated by `isErpNextLiveAuthorized()`) and `refreshMasterDataForBranch` in `src/server/services/syncService.ts`.

## 2. Live Read-Only Verification Summary
- **Connection & Auth (`POST /api/integrations/erpnext/test`)**: `HTTP 200`, `ok: true`, `mode: "live-readonly"`, `sampleCount: 1`.
- **Run 1 (Full Live Sync)**:
  - `erpnext_customers`: `848` fetched, `0` created, `848` updated, `0` skipped, `0` failed (`5` pages)
  - `erpnext_contacts`: `769` fetched, `705` created, `8` updated, `56` skipped, `0` failed (`4` pages)
  - `erpnext_items`: `552` fetched, `552` created, `0` updated, `0` skipped, `0` failed (`3` pages)
  - `erpnext_employees`: `1` fetched, `1` created, `0` updated, `0` skipped, `0` failed (`1` page)
  - `erpnext_holidays`: `194` fetched, `194` created, `0` updated, `0` skipped, `0` failed (`1` page)
- **Run 2 (Idempotency Check)**:
  - `createdCount: 0`, `failedCount: 0` across all 5 streams (`848` customers, `713` contacts, `552` items, `1` employee, `194` holidays updated cleanly; `56` invalid/unlinked contacts skipped).
- **Scheduled Worker (`runWorkerTick`)**: Executed `erpnext_sync` job (`status: "completed"`) and incremental sync.
