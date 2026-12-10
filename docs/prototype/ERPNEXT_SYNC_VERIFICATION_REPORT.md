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

## 2. Automated Regression Suites
- `test:erpnextSync`, `test:refIntegration`, `test:stageB`, `test:api`, `test:uiShell`, `test:e2e`, and `test:secperf` cover mocked HTTP `401`/`403`/`404`/`429`/`5xx`, pagination, failure alerts, `Retry Failed Sync`, and authorization gating (`isErpNextLiveAuthorized`).
