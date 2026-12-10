# HelpDesk Pro — ERPNext Sync Verification Report

**Date**: 2026-12-10  
**Test Suite**: `npm run test:erpnextSync` (`tests/upstreamSyncAndErpNext.pg.test.ts`) + `npm run test:refIntegration`

## Verified Capabilities
| Capability | Verification Method | Result |
|---|---|---|
| `Authorization: token <key>:<secret>` header | Mocked `fetchFn` in `LiveErpNextHttpTransport` | **PASS** |
| Multi-page pagination (`limit_start`, `limit_page_length`, `hasMore`) | Mocked 2-page `Customer` + `Holiday List` expansion | **PASS** |
| HTTP 401 / 403 / 404 non-retryable diagnostics | `testErpNextConnection` against mocked status codes | **PASS** |
| HTTP 429 / 503 exponential backoff retry | Mocked transient 429 & 503 followed by 200 | **PASS** |
| Address HTML normalization (`<br>`, `&amp;`) | `erpnext_customers` sync into PostgreSQL | **PASS** |
| Disabled customer (`disabled: 1`) -> `Blocked` | Re-sync updates existing local `Customer.status` | **PASS** |
| Unlinked/invalid contact resilience | Increments `skippedCount` without aborting batch | **PASS** |
| Idempotent re-sync (no duplicates) | 1st run `createdCount=3`, 2nd run `updatedCount=3`, `createdCount=0` | **PASS** |
| Failure log, `AppNotification` alert & `Retry Failed Sync` | Failed `Item` sync -> watcher alert -> retry -> recovery alert -> duplicate retry `409` | **PASS** |
| Stale `running` run cleanup (> 30 min) | `closeStaleSyncRuns` marks stale run `failed` | **PASS** |
| UI Sync Log & Dropdown Options screenshots | Playwright headless Chromium (`erpnext-sync-log.png`, `dropdown-options.png`) | **PASS** |

## Live ERPNext Verification Status
- **Blocked by Policy**: `ERPNEXT_MODE=simulated` is intentionally preserved in `.env` pending explicit company authorization for live read-only ERPNext access.
