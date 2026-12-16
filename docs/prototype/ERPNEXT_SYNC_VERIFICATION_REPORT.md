# HelpDesk Pro — ERPNext Sync Verification Report

**Date**: 2026-12-10  
**Host**: `dreamzcraft.m.frappe.cloud` (`ERPNEXT_MODE=live-readonly`, `ERPNEXT_LIVE_AUTHORIZED=true`)

## 1. Live Read-Only Verification Results (`helpdesk_pro_pern`)
| Stream | Run 1 Fetched / + / ~ / Skip / Fail | Run 2 (Idempotency) Created / Updated / Failed | Pages |
|---|---|---|---|
| `erpnext_customers` | `848 / 0 / 848 / 0 / 0` | `0 / 848 / 0` | `5` |
| `erpnext_contacts` | `769 / 705 / 8 / 56 / 0` | `0 / 713 / 0` | `4` |
| `erpnext_items` | `552 / 552 / 0 / 0 / 0` | `0 / 552 / 0` | `3` |
| `erpnext_employees` | `1 / 1 / 0 / 0 / 0` | `0 / 1 / 0` | `1` |
| `erpnext_holidays` | `194 / 194 / 0 / 0 / 0` | `0 / 194 / 0` | `1` |

- **PostgreSQL Totals (Preserving Prior Records)**: `851` customers, `708` ERPNext-synced contacts, `555` ERPNext items, `3` engineers, `198` holidays, `17+` `ErpnextSyncLog` runs.
- **Module APIs**: `/api/customers` (`200`), `/api/contacts` (`200`), `/api/erpnext-items` (`200`), `/api/engineers` (`200`), `/api/integrations/status` (`200`), `/api/integrations/erpnext/test` (`200`).
- **Live UI Screenshot**: [erpnext-live-sync-status.png](file:///C:/helpdesk-pro-pern/reports/upstream-sync/screenshots/erpnext-live-sync-status.png).

## 2. Live ERPNext Discrepancy Resolutions
1. **1 Employee Fetched**: Verified with zero filters (`filters: []`) against `dreamzcraft.m.frappe.cloud` that only `1` `Employee` (`Active`, mobile present) is visible to the API key.
2. **56 Skipped Contacts**: Verified sanitized breakdown across all `769` fetched contact rows: `noLink: 0`, `unknownCust: 0`, `badMobile: 56` (missing or non-10-digit Indian mobile).
3. **713 Processed vs 708 Stored Contacts**: `713` valid rows corresponded to `705` unique `Contact.name` IDs (8 contacts had multiple `Customer` Dynamic Link rows) + `3` prior synthetic/seed contacts = `708` stored contacts; added `seenContacts` deduplication in `erpnextSyncService.ts`.
4. **Standalone Address Sync**: Confirmed upstream `sync.ts` does not sync standalone `Address` DocType; `Customer.primary_address` is cleaned via `cleanErpNextAddress` into `Customer.defaultAddressText`.

## 3. Automated Regression Suites & 2026-12-16 Bounded Live Check
- **2026-12-16 Bounded Live Check**: `ERPNEXT_MODE=live-readonly`, `ERPNEXT_LIVE_AUTHORIZED=true` -> `testErpNextConnection` returned `{"ok":true,"mode":"live-readonly","sampleCount":1}` (GET-only). Dev DB counts intact: `851` customers, `709` contacts, `555` items, `3` engineers, `198` holidays.
- **Automated Suites**: `test:erpnextSync`, `test:stageB`, `test:refIntegration`, and full `25/25` regression passed using simulated transport.
- `test:erpnextSync`, `test:refIntegration`, `test:stageB`, `test:api`, `test:uiShell`, `test:e2e`, and `test:secperf` cover mocked HTTP `401`/`403`/`404`/`429`/`5xx`, pagination, failure alerts, `Retry Failed Sync`, and authorization gating (`isErpNextLiveAuthorized`).
