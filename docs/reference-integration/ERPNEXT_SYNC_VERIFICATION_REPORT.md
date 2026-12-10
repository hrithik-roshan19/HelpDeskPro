# HelpDesk Pro — ERPNext Sync Verification Report

Verified in `test:stageB` and `test:refIntegration` using simulated ERPNext providers (`external_calls=0`):
- `ErpNextClient.verifyConnection()` retried HTTP `503` 3 times with backoff and succeeded, while failing immediately (1 attempt) on HTTP `401`.
- `acquireErpNextSyncLock` rejected concurrent sync for the same `(branchId, stream)` with `ConflictError`.
- `cleanErpNextAddress` and `computeOverlapModifiedSince` passed deterministic unit assertions.
- Live ERPNext connection remains **disabled (`ERPNEXT_MODE=simulated`)** pending explicit read-only authorization.
