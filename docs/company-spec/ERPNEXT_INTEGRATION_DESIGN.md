# ERPNext Master Data & Calendar Integration Design

**Source**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) (Lines 12, 17–57, 104–108, 206–208, 368–371, 506, Q7–Q8).

> [!IMPORTANT]
> **Live Integration Restriction:** Do NOT connect to live ERPNext or create external records without explicit authorization and verified sandbox credentials. Initial development and tests must use a synthetic `ErpNextTransport` fixture mirroring `ZohoTransport` in [zohoClient.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/integrations/zohoClient.ts).

---

## 1. Master Ownership Boundaries

| Entity | Authoritative System | HelpDesk Pro Rule |
| --- | --- | --- |
| `Customer` (`customers`) | **ERPNext** | Read-only in HelpDesk Pro (`erpnext_id` unique); never created locally |
| `Item` (for `assets.erpnext_item_code`) | **ERPNext** | Cached Item catalog (`item_code`, `item_name`, `brand`) synced read-only |
| `Employee` (for `engineers.erpnext_employee_id`) | **ERPNext** | Synced to `engineers`; HelpDesk Pro enriches with `base_zone`, `skills`, `lystloc_id`, `max_jobs_per_day` |
| `Contact` (`contacts`) | **ERPNext** *(Pending Q7)* | Synced by `erpnext_id` when Q7 confirms; local site contacts flagged if allowed |
| `Holiday List` (`erpnext_holidays`) | **ERPNext** | Read-only sync into `erpnext_holidays` for SLA business-hours skipping |

---

## 2. Authentication & Paginated Client Architecture

1. **Client Module (`src/server/integrations/erpnextClient.ts`)**:
   - Transport interface (`ErpNextTransport`) injected for deterministic unit/integration tests without network calls.
   - Auth via `Authorization: token <ERPNEXT_API_KEY>:<ERPNEXT_API_SECRET>` from validated env variables (never logged or returned in `/api/settings`).
   - Configurable `timeoutMs` (default `15000 ms`) and TLS verification enabled in production.
2. **Pagination**:
   - Uses ERPNext Resource API (`GET /api/resource/<DocType>`) with `fields`, `filters`, `limit_start`, and `limit_page_length=200`, terminating cleanly when `data.length < limit_page_length` or empty-page guard triggers.

---

## 3. Sync Streams, Idempotency & Failure Preservation

All syncs run via `BackgroundJob` (`src/server/workers/jobRunner.ts`) — ordinary UI page loads **never** trigger synchronous ERPNext HTTP requests:

| Stream | DocType & Key Fields | Upsert Key | Sync Cadence |
| --- | --- | --- | --- |
| `erpnext_customers` | `Customer` (`name`, `customer_name`, `customer_group`, `tax_id`/`gstin`, `disabled`, primary address) | `(branchId, erpnextId)` | Every 30–60 min + manual admin trigger |
| `erpnext_contacts` | `Contact` (`name`, `full_name`, `mobile_no`, `email_id`, `designation`, dynamic `links` -> `Customer`) | `(branchId, erpnextId)` | Coupled with `erpnext_customers` |
| `erpnext_items` | `Item` (`item_code`, `item_name`, `item_group`, `brand`, `disabled`) | `(branchId, itemCode)` | Daily / on-demand |
| `erpnext_employees` | `Employee` (`name`, `employee_name`, `cell_number`, `company_email`, `designation`, `status`) | `(branchId, erpnextEmployeeId)` | Every 60 min |
| `erpnext_holidays` | `Holiday List` (`holiday_date`, `description`) | `(branchId, holidayList, holidayDate)` | Daily |

### Failure Preservation & Audit
1. Stage fetched records in memory / validate schema before touching active tables.
2. **Abort on pagination/network error**: Never mark missing records inactive or overwrite `last_synced_at` when a paginated fetch fails mid-stream (`recordSyncFailure()` in `SyncState` preserves the last valid dataset).
3. Update `last_synced_at` per upserted record, write `IntegrationEvent` + `AuditEvent` summaries, and let `BackgroundJob` retry with exponential backoff up to `maxAttempts`.
