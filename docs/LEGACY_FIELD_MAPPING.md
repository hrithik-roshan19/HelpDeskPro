# Legacy Source-to-Target Field Mapping

Every mapping below is derived directly from the legacy SQLite DDL (`tests/fixtures/legacy-schema.sql`), PHP modules (`db.php`, `submit_ticket.php`, `planner.php`, `visits.php`, `blockers.php`, `feedback.php`, `fsm_feedback.php`, `amc.php`, `assign.php`, `attachments.php`, `charges.php`, `delete.php`, `import_agents.php`, `import_fsm.php`, `status_sync.php`, `ticket_status.php`, `today_fsm_cache.php`, `fsm_client.php`, `router.php`), and `index.html` (`collectDiagnostics()`). No unverified legacy fields were invented.

## 1. `tickets` -> `Ticket` (+ normalized links)

| Legacy Column | Type | Target Model & Field | Target Type | Transform / Notes |
|---|---|---|---|---|
| `id` | INTEGER PK | `Ticket.id` | `BigInt` | Stable numeric PK preserved |
| `local_id` | TEXT UNIQUE NOT NULL | `Ticket.localId` | `VarChar(191)` | Binary-collated unique; also `@@unique([branchId, localId])` |
| `ticket_no` | TEXT | `Ticket.ticketNo` | `LongText?` | Display ticket number (`ticket_id` in JSON views) |
| `created_at` | TEXT NOT NULL | `Ticket.createdAtUtc` + `createdAtUtcSource` | `DateTime(3)?` + `LongText?` | ISO-8601 offset -> UTC; raw string retained |
| `company_id` | TEXT | `Ticket.legacyCompanyId` (+ `customerId`) | `VarChar(191)?` (`BigInt?`) | Indexed `(branchId, legacyCompanyId)`; normalized `Customer` FK `(branchId, customerId)` |
| `company_name` | TEXT | `Ticket.companyName` | `LongText?` | Snapshot preserved independent of `Customer.name` |
| `contact_id` | TEXT | `Ticket.legacyContactId` (+ `contactId`) | `LongText?` (`BigInt?`) | Normalized `Contact` FK `(branchId, contactId)` |
| `contact_name` | TEXT | `Ticket.contactName` | `LongText?` | Snapshot preserved |
| `phone` | TEXT | `Ticket.phone` | `LongText?` | Primary caller phone |
| `email` | TEXT | `Ticket.email` | `LongText?` | Primary caller email |
| `service_id` | TEXT | `Ticket.serviceId` | `LongText?` | Zoho FSM service item ID |
| `service_name` | TEXT | `Ticket.serviceName` | `LongText?` | Service display name (`AMC` check uses substring) |
| `territory_id` | TEXT | `Ticket.territoryId` | `LongText?` | Zoho FSM territory ID |
| `territory_name` | TEXT | `Ticket.territoryName` | `LongText?` | Territory display name |
| `service_address_id` | TEXT | `Ticket.serviceAddressId` (+ `serviceSiteId`) | `LongText?` (`BigInt?`) | Required by `submit_ticket.php` when `!is_draft`; normalized `Site` FK |
| `billing_address_id` | TEXT | `Ticket.billingAddressId` (+ `billingSiteId`) | `LongText?` (`BigInt?`) | Defaults to `service_address_id` on submit; normalized `Site` FK |
| `address_text` | TEXT | `Ticket.addressText` | `LongText?` | Formatted service address snapshot |
| `category` | TEXT | `Ticket.category` | `LongText?` | Call category |
| `subcategory` | TEXT | `Ticket.subcategory` | `LongText?` | Call subcategory |
| `summary` | TEXT | `Ticket.summary` | `LongText?` | Required for both draft and final ticket registration |
| `description` | TEXT | `Ticket.description` | `LongText?` | Issue details |
| `priority` | TEXT | `Ticket.priority` | `LongText?` | `Low`, `Medium`, `High`, `Critical` |
| `sla` | TEXT | `Ticket.sla` | `LongText?` | Parsed by `slaHours()` (e.g. `Standard (8hr)`) |
| `agent` | TEXT | `Ticket.agent` | `LongText?` | Comma-separated assigned engineer display names |
| `device` | TEXT | `Ticket.device` | `LongText?` | Equipment/device text |
| `affected` | TEXT | `Ticket.affected` | `LongText?` | Users affected count/label |
| `warranty` | TEXT | `Ticket.warranty` | `LongText?` | `yes` / `no` / `unknown` |
| `warranty_provider` | TEXT | `Ticket.warrantyProvider` | `LongText?` | Provider name |
| `warranty_expiry` | TEXT | `Ticket.warrantyExpiry` | `LongText?` | Expiry text |
| `warranty_ref` | TEXT | `Ticket.warrantyRef` | `LongText?` | Warranty/AMC reference |
| `zoho_status` | TEXT | `Ticket.zohoStatus` | `VarChar(64)?` | `draft`, `pending`, `success`, `failed`, `skipped`, `imported`, `legacy` |
| `zoho_record_id` | TEXT | `Ticket.zohoRecordId` (+ `ExternalMapping`) | `VarChar(191)?` | Indexed `(branchId, zohoRecordId)` |
| `zoho_record_uid` | TEXT | `Ticket.zohoRecordUid` | `LongText?` | Zoho WO UID / display name |
| `zoho_http_code` | INTEGER | `Ticket.zohoHttpCode` | `BigInt?` | Last HTTP status from Zoho |
| `zoho_message` | TEXT | `Ticket.zohoMessage` | `LongText?` | Sync status message |
| `zoho_error` | TEXT | `Ticket.zohoError` | `LongText?` | Sync error detail |
| `zoho_synced_at` | TEXT | `Ticket.zohoSyncedAtUtc` + `zohoSyncedAtUtcSource` | `DateTime(3)?` + `LongText?` | UTC normalized |
| `zoho_attempts` | INTEGER | `Ticket.zohoAttempts` | `BigInt?` | Attempt count |
| `raw_payload` | TEXT | `Ticket.rawPayload` | `LongText?` | Original submission JSON |
| `diagnostics` | TEXT | `Ticket.diagnostics` (+ `DiagnosticResponse`) | `LongText?` | JSON array from `collectDiagnostics()` |
| `fsm_status` | TEXT | `Ticket.fsmStatus` | `VarChar(128)?` | Mirrored FSM Work Order status |
| `fsm_status_at` | TEXT | `Ticket.fsmStatusAtUtc` + `fsmStatusAtUtcSource` | `DateTime(3)?` + `LongText?` | UTC normalized |
| `is_closed` | INT | `Ticket.isClosed` | `BigInt?` | `0` or `1` |
| `local_status` | TEXT | `Ticket.localStatus` | `VarChar(128)?` | `open`, `in_progress`, `pending`, `completed`, `cancelled`, `closed` |
| `status_note` | TEXT | `Ticket.statusNote` (+ `TicketHistory`) | `LongText?` | Mandatory >=10 chars when closing without feedback |
| `status_by` | TEXT | `Ticket.statusBy` (+ `TicketHistory.actorRef`) | `LongText?` | Actor name/ref |
| `status_at` | TEXT | `Ticket.statusAtUtc` + `statusAtUtcSource` | `DateTime(3)?` + `LongText?` | UTC normalized |
| `closed_at` | TEXT | `Ticket.closedAtUtc` + `closedAtUtcSource` | `DateTime(3)?` + `LongText?` | UTC normalized |
| `closed_without_feedback` | INT | `Ticket.closedWithoutFeedback` | `BigInt?` | `0` or `1` |
| `charge_lines` | TEXT | `Ticket.chargeLines` | `LongText?` | JSON service line items |
| `fsm_technician` | TEXT | `Ticket.fsmTechnician` | `LongText?` | Mirrored FSM technician display list |
| `alt_contact_name` | TEXT | `Ticket.altContactName` | `LongText?` | Alternate site contact |
| `alt_contact_phone` | TEXT | `Ticket.altContactPhone` | `LongText?` | Alternate contact phone |
| `amc_id` | TEXT | `Ticket.legacyAmcId` + `contractId` | `LongText?` + `BigInt?` | Validated same-branch `Contract(branchId, id)` FK |

## 2. `amc` -> `Contract`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `Contract.id` | Stable numeric PK; `Contract.kind = 'AMC'` |
| `title` | `Contract.title` | Optional title |
| `company_id` | `Contract.legacyCompanyId` (+ `customerId`) | Text ID preserved; optional `Customer` FK |
| `company_name` | `Contract.companyName` | Required |
| `contact_name` | `Contract.contactName` | Optional |
| `phone` | `Contract.phone` | Optional |
| `start_date` | `Contract.startDate` + `startDateSource` | `DATE` (`YYYY-MM-DD`) |
| `end_date` | `Contract.endDate` + `endDateSource` | Nullable `DATE`; empty string `''` in legacy maps to `null` + `endDateSource=''` |
| `value` | `Contract.value` | Text currency/value |
| `notes` | `Contract.notes` | Coverage & visit notes (also `coveredProducts` on normalized `Contract` + `Asset` links) |
| `status` | `Contract.status` | `active`, `expired`, `cancelled`, `ended` |
| `created_at` | `Contract.createdAtUtc` + `createdAtUtcSource` | UTC normalized |

## 3. `planner` -> `CallPlan` (+ `PlanAssignment`)

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `CallPlan.id` | Stable numeric PK preserved across rollover |
| `plan_date` | `CallPlan.planDate` + `planDateSource` | `DATE` (`Asia/Kolkata` calendar date) |
| `local_id` | `CallPlan.localId` + `ticketId` | Optional `(branchId, ticketId)` FK to `Ticket` |
| `summary` | `CallPlan.summary` | Required |
| `company` | `CallPlan.company` | Company snapshot |
| `contact` | `CallPlan.contact` | Contact snapshot |
| `phone` | `CallPlan.phone` | Phone snapshot |
| `address` | `CallPlan.address` | Address snapshot |
| `time_from` | `CallPlan.timeFrom` | `HH:MM` local time string |
| `time_to` | `CallPlan.timeTo` | `HH:MM` local time string (`> time_from` when both set) |
| `engineers` | `CallPlan.legacyEngineers` (+ `PlanAssignment`) | JSON array string; `PlanAssignment.position` preserves Lead order |
| `priority` | `CallPlan.priority` | Priority string |
| `notes` | `CallPlan.notes` | Planner notes |
| `sent_at` | `CallPlan.sentAtUtc` + `sentAtUtcSource` | UTC normalized |
| `created_at` | `CallPlan.createdAtUtc` + `createdAtUtcSource` | UTC normalized |
| `company_id` | `CallPlan.legacyCompanyId` | Text ID |
| `contact_id` | `CallPlan.legacyContactId` | Text ID |
| `address_id` | `CallPlan.addressId` | Service address ID |

## 4. `visits` -> `Visit`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `Visit.id` | Stable numeric PK |
| `local_id` | `Visit.localId` + `ticketId` | Required `(branchId, ticketId)` FK |
| `visit_no` | `Visit.number` | 1-based visit sequence per ticket |
| `visit_date` | `Visit.date` + `dateSource` | `DATE` |
| `engineer` | `Visit.engineer` (+ optional `engineerId`) | Engineer name + optional normalized `Engineer` FK |
| `outcome` | `Visit.outcome` | `completed`, `partial`, `not_started`, `cancelled` |
| `blocker_id` | `Visit.blockerId` | Optional composite FK `(branchId, ticketId, blockerId)` -> `Blocker` |
| `notes` | `Visit.notes` | Required >=5 trimmed chars for non-completed outcomes |
| `next_visit_on` | `Visit.nextVisitOn` | Optional revisit date string |
| `logged_at` | `Visit.loggedAtUtc` + `loggedAtUtcSource` | UTC normalized |

## 5. `blockers` -> `Blocker`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `Blocker.id` | Stable numeric PK |
| `local_id` | `Blocker.localId` + `ticketId` | Required `(branchId, ticketId)` FK |
| `reason_code` | `Blocker.reason` | `VarChar(128)` |
| `reason_label` | `Blocker.reasonLabel` | Display label |
| `responsible` | `Blocker.responsible` | `us`, `customer`, `vendor`, `consultant`, `external` |
| `severity` | `Blocker.severity` | Severity text |
| `details` | `Blocker.details` | Mandatory when `reason_code='other'` |
| `reported_by` | `Blocker.reportedBy` | Reporter name |
| `reported_at` | `Blocker.reportedAtUtc` + `reportedAtUtcSource` | UTC normalized |
| `expected_clear_on` | `Blocker.expectedClearOn` | Optional target date string |
| `revisit_on` | `Blocker.revisitOn` | Optional revisit date string |
| `billable` | `Blocker.billable` | `0` or `1` |
| `status` | `Blocker.status` | `open` or `cleared` |
| `resolved_at` | `Blocker.resolvedAtUtc` + `resolvedAtUtcSource` | UTC normalized |
| `resolution_note` | `Blocker.resolutionNote` | Resolution note |
| `batch_id` | `Blocker.batchId` | Attachment batch ID |

## 6. `attachments` -> `Attachment`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `Attachment.id` | Stable numeric PK |
| `batch_id` | `Attachment.batchId` | Required `VarChar(191)`, indexed `(branchId, batchId)` |
| `local_id` | `Attachment.localId` + `ticketId` | Nullable `(branchId, ticketId)` FK |
| `original_name` | `Attachment.originalName` | Sanitized original filename |
| `stored_name` | `Attachment.storedName` | Random hex filename (`sha256` added for byte reconciliation) |
| `mime_type` | `Attachment.mimeType` | Server-verified MIME (`ATTACH_ALLOWED`) |
| `kind` | `Attachment.kind` | `image`, `video`, `document` |
| `size_bytes` | `Attachment.sizeBytes` | Max 50 MiB (`52428800`) |
| `caption` | `Attachment.caption` | Optional caption |
| `uploaded_at` | `Attachment.uploadedAtUtc` + `uploadedAtUtcSource` | UTC normalized |
| `fsm_file_id` | `Attachment.fsmFileId` | Optional FSM file ID |
| `fsm_status` | `Attachment.fsmStatus` | e.g. `not_sent` |

## 7. `feedback` -> `Feedback`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `Feedback.id` | Stable numeric PK |
| `local_id` | `Feedback.localId` + `ticketId` | Required `(branchId, ticketId)` FK |
| `token` | `Feedback.tokenHash` | `SHA-256(token)` stored as `BINARY(32)` unique; plaintext never stored |
| `created_at` | `Feedback.createdAtUtc` + `createdAtUtcSource` | UTC normalized |
| `expires_at` | `Feedback.expiresAtUtc` + `expiresAtUtcSource` | UTC normalized (30 days link, 1 day phone) |
| `sent_at` | `Feedback.sentAtUtc` + `sentAtUtcSource` | UTC normalized |
| `submitted_at` | `Feedback.submittedAtUtc` + `submittedAtUtcSource` | UTC normalized; enforces single-use |
| `overall` | `Feedback.overall` | 1–5 integer rating |
| `engineer` | `Feedback.engineer` | Optional 1–5 rating |
| `resolved` | `Feedback.resolved` | `yes`, `partly`, `no`, `''` |
| `comments` | `Feedback.comments` | Up to 2000 chars |
| `engineer_name` | `Feedback.engineerName` | Engineer name |
| `responder_ip` | `Feedback.responderIp` | Client IP for public link submission |
| `source` | `Feedback.source` | `link` vs `phone` provenance |
| `recorded_by` | `Feedback.recordedBy` | Staff name when `source='phone'` |

## 8. `fsm_feedback` -> `FsmFeedback`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `FsmFeedback.id` | Stable numeric PK |
| `report_id` | `FsmFeedback.reportId` | `VarChar(191)` `@@unique([branchId, reportId])` |
| `local_id` | `FsmFeedback.localId` + `ticketId` | Nullable `(branchId, ticketId)` FK (unmatched external feedback allowed) |
| `work_order_id` | `FsmFeedback.externalWorkOrderId` | External WO ID |
| `appointment_id` | `FsmFeedback.externalAppointmentId` | External appointment ID |
| `appointment_name` | `FsmFeedback.appointmentName` | Appointment label |
| `rating` | `FsmFeedback.rating` | Door-signed rating |
| `comments` | `FsmFeedback.comments` | Door-signed comments |
| `signed_by` | `FsmFeedback.signedBy` | Signer name |
| `technician_notes` | `FsmFeedback.technicianNotes` | Technician statement + summary |
| `report_time` | `FsmFeedback.reportTimeUtc` + `reportTimeUtcSource` | UTC normalized |
| `fetched_at` | `FsmFeedback.fetchedAtUtc` + `fetchedAtUtcSource` | UTC normalized |

## 9. `deleted_tickets` -> `DeletedTicket`

| Legacy Column | Target Field | Notes |
|---|---|---|
| `id` | `DeletedTicket.id` | Stable numeric PK |
| `local_id` | `DeletedTicket.localId` | `LongText` |
| `ticket_no` | `DeletedTicket.ticketNo` | Snapshot ticket number |
| `company_name` | `DeletedTicket.companyName` | Snapshot company |
| `summary` | `DeletedTicket.summary` | Snapshot summary |
| `created_at` | `DeletedTicket.createdAtUtc` + `createdAtUtcSource` | UTC normalized |
| `zoho_record_id` | `DeletedTicket.zohoRecordId` | Snapshot WO ID |
| `fsm_deleted` | `DeletedTicket.fsmDeleted` | `0` or `1` |
| `deleted_at` | `DeletedTicket.deletedAtUtc` + `deletedAtUtcSource` | UTC normalized |
| `snapshot` | `DeletedTicket.snapshot` | Full JSON row snapshot |

## 10. Non-SQLite Operational & Cache Sources

| Legacy Source | Target Model(s) | Fields Mapped |
|---|---|---|
| `index.html` (`collectDiagnostics()`) | `DiagnosticResponse` | `branchId`, `ticketId`, `position` (`n`), `equipmentType` (`equipment_type`), `choice`, `kind`, `reportedProblem` (`reported_problem`), `question` (`q`), `answer` (`a`) |
| `agents.json` + `data/ignored-agents.json` | `Engineer` | `legacyAgentId` (`id`), `fsmUserId` (`fsm_user_id`), `profileId` (`profile_id`), `displayName` (`name`), `roleTitle` (`role`), `phone`, `email`, `status`, `notes`, `isIgnored`, `ignoredAtUtc` (`at`) |
| `data/fsm_cache.json` (`fsmBuildMasterData`) | `CacheSnapshot(stream='master_data')`, `Customer`, `Contact`, `Site` | `companies` (`id`, `name`, `service_address_id`, `billing_address_id`, `address_text`, `phone`, `email`), `contacts` (`id`, `name`, `first_name`, `last_name`, `company_id`, `phone`, `email`), `services`, `territories` |
| `data/today_fsm_snapshot.json` | `CacheSnapshot(stream='today_fsm')`, `SyncState` | `work_orders`, `technicians`, `fetched_at`, `last_attempt_at`, `last_error` |
| `data/fsm-status-sync-state.json` | `SyncState(stream='status_sync')` | `lastAttemptUtc`, `lastSuccessUtc`, `lastError`, `snapshotRefreshed`, `snapshotWarning` |
| `data/planner-rollover-state.json` | `SyncState(stream='planner_rollover')` | `lastSuccessfulDate` (`last_successful_date`), `lastAttemptUtc` (`last_attempt_at`) |
| `data/fsm-status-sync-diagnostics.jsonl` | `BackgroundJob` | `attempts`, `maxAttempts`, `lastFailureCode`, `lastErrorSummary`, `lastAttemptUtc`, `retryAfterUtc`, `lastDiagnostic` |
