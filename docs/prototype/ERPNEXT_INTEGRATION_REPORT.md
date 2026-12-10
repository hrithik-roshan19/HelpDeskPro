# HelpDesk Pro — ERPNext Integration Report

**Date**: 2026-12-10  
**Branch**: `prototype/independent-fsm-postgresql`  
**ERPNext Host (Configured, Redacted)**: `dreamzcraft.m.frappe.cloud`  
**Active Mode**: `ERPNEXT_MODE=simulated` (live read-only mode `live-readonly` implemented & unit-tested, gated pending explicit company authorization)

## 1. Root Cause Analysis
1. **Missing Live HTTP Transport**: `src/server/integrations/erpnextClient.ts` previously contained only `SimulatedErpNextTransport`. There was no HTTP client implementation for `/api/resource/{DocType}`.
2. **Environment Schema Restriction**: `src/server/env.ts` restricted `ERPNEXT_MODE` to `z.enum(['simulated', 'disabled'])`, blocking `live-readonly` configuration even when `ERPNEXT_URL`, `ERPNEXT_API_KEY`, and `ERPNEXT_API_SECRET` were present in `.env`.
3. **Sync Service Gaps**: `erpnextSyncService.ts` did not invoke `cleanErpNextAddress` on `Customer.primary_address`, skipped disabled customers instead of marking existing local records `Blocked`, aborted entire contact batches on a single unlinked/invalid contact, and lacked persistent run-level `ErpnextSyncLog` tracking (`created`, `updated`, `skipped`, `failed`).

## 2. Implemented Architecture
- **`LiveErpNextHttpTransport`** (`src/server/integrations/erpnextClient.ts`):
  - Uses `Authorization: token <key>:<secret>` (never logged or exposed), `Accept: application/json`, and `AbortSignal.timeout(ERPNEXT_TIMEOUT_MS)`.
  - Supports `Customer`, `Contact` (with `` `tabDynamic Link`.link_name ``), `Item`, `Employee`, and `Holiday List` (with `Holiday List/{name}` child `holidays` expansion and `hasMore` pagination).
  - Diagnoses HTTP `401` (`auth`), `403` (`permission`), `404` (`not_found`), `429` (`rate_limit`, retryable), `5xx` (`server`, retryable), network/TLS errors (`network`, retryable), and invalid JSON (`parse`) separately.
- **`ErpnextSyncLog` & Alerts** (`src/server/services/erpnextSyncLogService.ts`):
  - Tracks every sync run (`manual`, `schedule`, `retry`), actor, `retryOfId`, `recordsFetched`, `createdCount`, `updatedCount`, `skippedCount`, `failedCount`, and sanitized error messages.
  - Enforces single-run-per-entity concurrency, closes stale `running` runs after 30 minutes, and sends `AppNotification` alerts on first failure and recovery.
- **UI & API** (`src/server/routes/masters.ts`, `src/client/views/ConfigAndWorkforceViews.tsx`):
  - `POST /api/integrations/erpnext/test`, `POST /api/integrations/erpnext/sync`, `GET /api/integrations/erpnext/sync-logs`, and `POST /api/integrations/erpnext/sync-logs/:id/retry`.

## 3. Live Synchronization Safety & Authorization Blocker
- Per `AGENTS.md` and company policy (`Q1–Q14` pending), `ERPNEXT_MODE` remains `simulated` in `.env` so no unauthorized live ERPNext requests or live customer data imports are performed.
- Enabling live read-only sync requires explicit company sign-off to set `ERPNEXT_MODE=live-readonly`.
