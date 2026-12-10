# HelpDesk Pro — ERPNext Integration Report

- **Mode & Safety Gate**: `ERPNEXT_MODE=simulated` remains enforced by default; no live ERPNext write requests (`POST`/`PUT`/`PATCH`/`DELETE`) exist anywhere in `ErpNextClient`.
- **Enhancements Implemented (`erpnextClient.ts`, `erpnextSyncService.ts`)**:
  - `ErpNextHttpError` distinguishing retryable (`429`, `5xx`) vs non-retryable (`401`, `403`, `404`) responses.
  - Exponential backoff in `fetchPageWithRetry` + `verifyConnection()`.
  - `cleanErpNextAddress` stripping HTML `<br>` and entities.
  - `computeOverlapModifiedSince` (5-minute default overlap window) + `acquireErpNextSyncLock` preventing concurrent overlapping syncs.
