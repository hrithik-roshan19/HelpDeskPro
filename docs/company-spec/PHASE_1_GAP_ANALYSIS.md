# Phase 1 Business Requirements Gap Analysis

**Target Codebase Audited**: `helpdesk-pro-sern` (checkpoint `ac037ca` + Phase 7.1 working-tree changes preserved).  
**Primary Specification**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt).

## Classification Legend
- **Implemented & Verified**: Matches spec behavior and covered by passing automated tests in `helpdesk-pro-sern`.
- **Implemented, Unverified**: Present in code, not tested against the new spec rule.
- **Partially Implemented**: Core entity/flow exists, missing spec-required fields, rules, or validations.
- **Missing**: Not yet implemented in SERN codebase.
- **Conflicting**: Current behavior directly contradicts the company spec and requires reconciliation/approval.
- **Awaiting Business Approval**: Dependent on unanswered Q1–Q14 decisions.

---

## 1. Module-by-Module Classification (All 13 Groups)

| Module | Classification | Existing Reusable Assets | Key Gaps & Conflicts |
| --- | --- | --- | --- |
| **1.1 Customer (`customers`)** | **Partially Implemented** / **Conflicting** | `Customer` model, `ExternalMapping`, `SyncState`, `CacheSnapshot`, `NewCallView` selector | Missing `erpnext_id`, `customer_group`, `gstin`, `status` (`Active`/`Blocked`), `last_synced_at`, audit/soft-delete columns. **Conflict**: currently synced from Zoho FSM `Companies` instead of ERPNext; spec requires ERPNext read-only master + Blocked banner. |
| **1.2 Contact (`contacts`)** | **Partially Implemented** | `Contact` model (`firstName`, `lastName`, `phone`, `email`) | Missing `site_id`, `designation`, `mobile` (10-digit validation), `whatsapp`, `is_primary`, `erpnext_id`, audit/soft-delete. **Awaiting Q7**: confirm ERPNext sync vs local edits. |
| **1.3 Site (`sites`)** | **Missing** (Schema stub exists) | `Site` model (`address`, `street1`, `city`, `state`, `zipCode`, `territoryName`) | Missing `site_code` (`SITE-####`), `site_name`, 6-digit `pincode` check, `zone` (Q5), `latitude`/`longitude`, `geofence_m` (default 200), `contact_id`, `access_notes`, `status`. No Sites CRUD UI or routes exist. |
| **1.4 Asset (`assets`)** | **Missing** (Schema stub exists) | `Asset` model (`siteId`, `contractId`, `label`, `serialNumber`, `warranty*`) | Missing `asset_code` (`AST-#####`), `customer_id`, `category` (Q6), `erpnext_item_code`, `brand`, `model_no`, `location_detail`, `parent_asset_id`, `ip_address`, `installed_on`, `erpnext_so`, `warranty_end`, auto `warranty_status`, `status`, unique `(brand, serial_no)`. No Assets CRUD/QR UI. |
| **1.5 AMC Contract (`amc_contracts`)** | **Partially Implemented** / **Conflicting** | `Contract` model, `amc.json` routes, `AmcView.tsx` | Missing `contract_no` (`AMC-YYYY-###`), multi-site link (`amc_contract_sites`), `contract_type`, `categories` multi-select, `pm_visits_per_year`, `parts_covered`, `sla_policy_id`, `erpnext_so`, `renewal_alert_days`, `contract_file`. `AmcView` uses legacy `covered_products`/`visits_included`. |
| **1.6 Engineer & Skill (`engineers`, `skills`)** | **Partially Implemented** | `Engineer` model, `agents.json`, `AgentsView.tsx` | Missing `skills` catalog & `engineer_skills` child table (Level 1–3), `erpnext_employee_id`, `lystloc_id`, `base_zone`, `can_lead`, `max_jobs_per_day`, `user_id`, `status` (`Active`/`On leave`/`Left`). Currently populated from Zoho `Users`. |
| **1.7 Ticket Category (`ticket_categories`)** | **Missing** | Free-text `Ticket.category` / `Ticket.subcategory` columns | No hierarchical `ticket_categories` table (`parent_id`), `default_priority`, `skill_id`, `est_hours`, or category-linked `question_set`. |
| **1.8 SLA Policy & Business Hours** | **Missing** / **Conflicting** | `src/server/utils/calendar.ts` (`istDateString`, flat `slaHours()`) | **Conflict**: current `slaHours()` uses fixed `8h`/numeric parse ignoring P1–P4 policies, Mon–Sat working hours (Q2), ERPNext Holiday List, 24x7 P1 option, Customer Hold pause, Material Hold continuation, and 75%/100%/150% escalations. |
| **1.9 Ticket (`tickets`)** | **Partially Implemented** / **Conflicting** | `Ticket` model, `tickets.ts`, `NewCallView.tsx`, `TicketsTableView.tsx`, `TicketDetailModal.tsx` | **Conflicts**: (1) Legacy numbering `LOCAL-YYYYMMDD-...` vs `TKT-YYMM-####`; (2) Legacy statuses (`open`, `in_progress`, `pending`, `completed`, `cancelled`, `closed`) vs spec's 9 statuses; (3) AMC-first vs Warranty-first coverage; (4) Missing `source`, `assets` multi-link, `category_id`/`subcategory_id`, `subject` (120 chars), `coverage`, `charge_type`, `service_charge`, `visit_needed`, `resolution_type`/`notes`, `reopen_count`, `parent_ticket_id`, SLA timestamps, soft-delete. Feedback-before-close is **Implemented & Verified**. |
| **1.10 Diagnostic Questions (`diagnostic_questions`, `ticket_diagnostics`)** | **Partially Implemented** / **Conflicting** | `DiagnosticResponse` model, `src/client/lib/diagnostics.ts` (EN/HI/Hinglish) | Current app uses hardcoded client-side templates (`12` equipment types) and JSON string on `Ticket.diagnostics`. Spec requires DB-driven `diagnostic_questions` (`Yes-No / Text / Select`, `is_mandatory`, `category_id`, `sort_order`) enforced before save while remaining local-only. |
| **1.11 Ticket Activity (`ticket_activities`)** | **Partially Implemented** | `TicketHistory` & `AuditEvent` models | Missing `activity_type` (`Note`/`Call`/`WhatsApp`/`Email`/`Status change`/`Assignment`/`System`), `is_public` customer portal flag, timeline composer UI in `TicketDetailModal`. |
| **1.12 Attachment (`attachments`)** | **Partially Implemented** | `Attachment` model, `/upload`, `/attachment`, `/attachment-delete` (magic-byte + `nosniff`) | Currently ticket-only (`ticketId`, `batchId`), 10 MB limit vs spec polymorphic (`ref_module`: `Ticket`/`Asset`/`AMC`/`Site`, `ref_id`), `25 MB` max, auto `file_type` (`Photo`/`Video`/`Document`). |
| **1.13 User & Role (`users`, `roles`)** | **Partially Implemented** / **Conflicting** | `User`, `Role`, `Permission`, `RolePermission`, `BranchGrant`, scrypt + HMAC auth | Missing `full_name`, `mobile`, `telegram_chat_id`, `engineer_id`, `is_active` (inverted `disabled`). **Conflict**: Spec defines 6 roles (`Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director`) vs current test seed (`administrator`, `agent`, `manager`). Phase 7.1 single-org mode (`authorize.ts`) aligns with single company but drops multi-branch switching if ever needed. |

---

## 2. Reusable Assets vs. Irreconcilable Legacy Rules

- **Preserve & Reuse**:
  - `src/server/auth.ts` (scrypt + HMAC-SHA256 tokens), `src/server/logger.ts` (secret redaction), `src/server/validate.ts`, `src/server/errors.ts`, `src/server/db.ts`.
  - `src/server/workers/jobRunner.ts` (MySQL `BackgroundJob` leasing, idempotency keys, exponential backoff, dead-letter ceiling).
  - `src/server/services/syncService.ts` (`CacheSnapshot` + `SyncState` atomic snapshot publishing that preserves last valid state on sync errors).
  - `src/client/lib/diagnostics.ts` (preserve Hindi/Hinglish keyword assistant to pre-select categories or suggest answers alongside DB `diagnostic_questions`).
  - `attachments` magic-byte verification & `X-Content-Type-Options: nosniff` + formula-safe CSV export.
  - All Phase 7.1 working-tree UX polish and single-org routing updates.
- **Must Not Be Silently Reused**:
  - `slaHours()` flat 8h logic, legacy 6-status enum (`open`/`pending`/`completed`), AMC-first billing check (`service_name.includes('amc')`), hard `DELETE` in `/ticket-delete`, and Zoho-as-master `Customer` ownership.
