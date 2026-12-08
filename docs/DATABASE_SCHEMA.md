# SQLite Source Catalog and Audited MySQL Schema

Inspected `sqlite_schema` using Node's read-only SQLite handle (`mode=ro&immutable=1`) and audited against all PHP business modules (`db.php`, `submit_ticket.php`, `planner.php`, `visits.php`, `blockers.php`, `feedback.php`, `fsm_feedback.php`, `amc.php`, `assign.php`, `attachments.php`, `charges.php`, `delete.php`, `export.php`, `import_agents.php`, `import_fsm.php`, `status_sync.php`, `ticket_status.php`, `today.php`, `today_fsm_cache.php`, `fsm_client.php`, `fsm_sync_diagnostics.php`, `router.php`, and `index.html`). No live record payloads were extracted or seeded.

## Target MySQL Schema Summary (35 Models)

- **Engine & Charset**: InnoDB, `utf8mb4` character set, `utf8mb4_bin` collation across all 35 tables.
  - Note: Migration `202612080002_branch_import` originally generated `utf8mb4_unicode_ci` on `DeletedTicket`, `FsmFeedback`, `AppointmentTechnician`, and `CacheSnapshot`. That was corrected to `utf8mb4_bin` so `SyncState -> CacheSnapshot` composite string foreign keys (`branchId, stream, publishedVersion`) and case-sensitive external IDs (`Case-ID` vs `case-id`) operate consistently in MySQL 8.0.
- **Migration Chain**:
  1. `202612080001_foundation` — 31 initial tables
  2. `202612080002_branch_import` — branch-scoped FKs, raw source preservation columns, `DeletedTicket`, `FsmFeedback`, `AppointmentTechnician`, `CacheSnapshot`
  3. `202612080003_phase2_schema_audit` — Phase 2 schema audit & isolation hardening (`TicketHistory`, `DiagnosticResponse`, `Asset` branch composite FKs; `Engineer`, `WorkOrder`, `ServiceAppointment`, `BackgroundJob`, `SyncState`, `ImportRecord`, `Customer`, `Contact`, `Site`, `Contract` completeness; query indexes)

## Source-to-Target Domain Overview

| Source | MySQL Target Model(s) | Key Invariants & Audit Notes |
|---|---|---|
| `tickets` | `Ticket`, `DiagnosticResponse`, `TicketHistory`, `WorkOrder`, `ExternalMapping` | Retain numeric `id` and `localId` (`VarChar(191)`, binary unique). Preserve `rawPayload`, `chargeLines`, warranty, alternate contact, and `*Source` timestamps. `zohoRecordId`, `zohoStatus`, and `legacyCompanyId` indexed per `branchId`. |
| `deleted_tickets` | `DeletedTicket` | Historical deletion snapshot (`branchId`-scoped, no FK to `Ticket` so it survives active row removal). |
| `blockers` | `Blocker` | Composite FK `(branchId, ticketId)` -> `Ticket(branchId, id)`; unique `(branchId, ticketId, id)` for `Visit` blocker references. |
| `visits` | `Visit` | Composite FKs to `Ticket`, `(branchId, ticketId, blockerId)` -> `Blocker`, and optional `(branchId, engineerId)` -> `Engineer`. |
| `attachments` | `Attachment` | Branch-scoped `(branchId, batchId)` for pre-ticket uploads; nullable `(branchId, ticketId)` FK; optional `sha256` checksum. |
| `feedback` | `Feedback` | SHA-256 `tokenHash` (`BINARY(32)`, unique); preserves `source` (`link`/`phone`), `recordedBy`, `responderIp`, token expiry/submission lifecycle. |
| `fsm_feedback` | `FsmFeedback` | Separate door-signed service report channel; `@@unique([branchId, reportId])`; nullable `(branchId, ticketId)` FK. |
| `planner` | `CallPlan`, `PlanAssignment` | Preserves numeric `id` across rollover; `planDate` (`DATE` + raw `planDateSource`), `timeFrom`/`timeTo`, `legacyEngineers`, and ordered `PlanAssignment(position)`. |
| `amc` | `Contract`, `Asset` | `Contract` (`kind='AMC'`), optional `endDate` for open-ended contracts, `coveredProducts`; `Asset` scoped by `(branchId, siteId)` and optional `(branchId, contractId)`. |
| `agents.json` / `ignored-agents.json` | `Engineer` | Stores `legacyAgentId`, `fsmUserId`, `profileId`, `roleTitle`, `phone`, `email`, `status`, `notes`, `isIgnored`, `ignoredAtUtc`. |
| `fsm_cache.json` / `today_fsm_snapshot.json` / state files | `CacheSnapshot`, `SyncState` | Atomic pointer publishing via `SyncState.publishedVersion`; tracks `lastAttemptUtc`, `lastSuccessUtc`, `lastError`, `snapshotRefreshed`, `snapshotWarning`, `lastSuccessfulDate` (`DATE` for IST rollover). |
| Sync & rollover diagnostics | `BackgroundJob`, `IntegrationEvent`, `AuditEvent` | Lease-based job claims, `maxAttempts`, `lastFailureCode`, `lastErrorSummary`, `lastDiagnostic` JSON, and branch-scoped audit trail. |
| Import ledger | `ImportRecord` | Tracks `(source, tableName, sourceId)` with `recordHash`, `targetHash`, `status` (`imported`/`quarantined`), nullable `branchId` for unowned quarantined rows, and `quarantineReason`. |

## Actual Legacy SQLite DDL (9 Business Tables + `sqlite_sequence`)

See [tests/fixtures/legacy-schema.sql](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/tests/fixtures/legacy-schema.sql) and [prisma/schema.prisma](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/prisma/schema.prisma) for exact DDL and audited Prisma definitions.
