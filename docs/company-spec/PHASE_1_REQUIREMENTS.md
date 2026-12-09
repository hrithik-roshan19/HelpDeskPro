# Phase 1 Requirements Baseline

**Primary Source**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) ("HelpDesk Pro: Phase-wise Build Spec — 8 Dec 2026").

> [!IMPORTANT]
> **Phase Lock Rule (Spec L4–5, L916–917):** Phase 1 is **NOT LOCKED**. Every question in Section `Questions to lock Phase 1` (Q1–Q14) must be answered/confirmed by authorized business stakeholders (Nitin and the service team) and the field list verified against actual service operations before new Phase 1 feature implementation begins.

---

## 1. Platform Objectives & Global Conventions (Spec L1–16)

1. **Goal**: Replace Zoho FSM with an independent HelpDesk Pro Field Service Management platform for Dreamzcraft Infomatics across 6 phases.
2. **Phase 1 Scope**: Foundation masters plus ticket logging with SLA. At the end of Phase 1, all service calls are logged in HelpDesk Pro instead of the legacy app, while field execution remains in Zoho FSM until Phase 3 (`ERPNext Maintenance Visit` sync replaces live FSM sync before Zoho FSM is switched off at the end of Phase 4).
3. **Standard Conventions**:
   - **Naming**: Module = one screen/list; Database table = `snake_case` plural; Field = user-facing label; Column = `snake_case`.
   - **Field Types**: `Text`, `Long Text`, `Number`, `Currency (INR)`, `Date`, `Date-Time`, `Select` (fixed list), `Link` (points to another module), `Check` (yes/no), `Attachment`, `Phone`, `Email`, `GPS`.
   - **Standard Audit & Soft-Delete Columns on Every Table**: `id`, `created_by`, `created_at`, `updated_by`, `updated_at`, `is_deleted` (soft delete only; never hard delete).
   - **ERPNext Master Ownership**: ERPNext is the master for `Customer`, `Item`, and `Employee` (retaining `erpnext_id`). HelpDesk Pro never independently creates a Customer.

---

## 2. Phase 1 Module Inventory (1.1 – 1.13)

| # | Module | Table Name | Key Rules & Ownership | Spec Ref |
| --- | --- | --- | --- | --- |
| 1.1 | Customer | `customers` | Synced from ERPNext (`erpnext_id` unique), read-only in HelpDesk Pro; Status `Active / Blocked` | L17–57 |
| 1.2 | Contact | `contacts` | Linked to `Customer` (req) and optional `Site`; 10-digit validated `mobile`, `whatsapp` defaults to `mobile`, `is_primary` (one per customer), `erpnext_id` | L58–108 |
| 1.3 | Site | `sites` | Auto `site_code` (`SITE-0001`), linked to `Customer`, Indian `state` list, 6-digit `pincode`, `zone` (for dispatch), `latitude`/`longitude` GPS, `geofence_m` (default `200`), `status` (`Active / Inactive`) | L109–179 |
| 1.4 | Asset | `assets` | Auto `asset_code` (`AST-00001`, QR label), Customer + Site (must belong to Customer), `category` (8 fixed options), `erpnext_item_code`, `brand`, `model_no`, `serial_no` (unique per brand), `parent_asset_id`, `ip_address`, `warranty_end`, auto `warranty_status` (`In warranty / Expired`), `amc_id`, `status` | L180–270 |
| 1.5 | AMC Contract | `amc_contracts` | Auto `contract_no` (`AMC-2026-001`), `Customer`, `sites` (Multi-link), `contract_type`, `end_date > start_date`, auto `days_left`, `contract_value` (INR excl. GST), `categories` (Multi-select), `pm_visits_per_year`, `parts_covered`, `sla_policy_id`, `renewal_alert_days` (default `30`), PDF `contract_file`, auto `status` | L271–356 |
| 1.6 | Engineer & Skill | `engineers`, `skills` | `erpnext_employee_id` (unique), `lystloc_id`, `mobile`, `base_zone`, `skills` child table (Level 1/2/3), `can_lead`, `max_jobs_per_day` (default `4`), `user_id`, `status` (`Active / On leave / Left`); `skills` (`skill_name`, `category`) | L357–423 |
| 1.7 | Ticket Category | `ticket_categories` | Self-referencing `parent_id` for sub-categories, `default_priority` (`P1–P4`), `skill_id`, `est_hours`, `question_set` child table | L424–459 |
| 1.8 | SLA Policy & Business Hours | `sla_policies`, `business_hours` | One row per priority `P1–P4` (`response_hrs`, `resolution_hrs`, `business_hours_only` off for P1 = 24x7, `escalate_l1_user`, `escalate_l2_user`, `is_default`); `business_hours` (`day`, `start_time`, `end_time`, `working`) + ERPNext Holiday List | L460–506 |
| 1.9 | Ticket | `tickets` | Auto `TKT-YYMM-####` (`TKT-2612-0001`), `source` (6 channels), Customer/Site/Contact, multi-link `assets`, Category/Sub-category, Subject (max 120), Description, local-only `diagnostics`, auto `amc_id`/`coverage`/`sla_policy_id`, SLA due timestamps & status, 9 workflow statuses, `charge_type`, editable `service_charge`, `visit_needed`, `resolution_type`/`resolution_notes`, `reopen_count`, `parent_ticket_id`, `fsm_wo_id` (parallel run only) | L507–682 |
| 1.10 | Diagnostic Questions & Answers | `diagnostic_questions`, `ticket_diagnostics` | Category-scoped or global (`category_id` blank) prompts (`Yes-No / Text / Select` + `options`, `is_mandatory`, `sort_order`), answers stored locally in `ticket_diagnostics` | L683–720 |
| 1.11 | Ticket Activity | `ticket_activities` | Timeline (`Note / Call / WhatsApp / Email / Status change / Assignment / System`), `is_public`, `user_id`, `created_at` | L721–757 |
| 1.12 | Attachment | `attachments` | Polymorphic (`ref_module`: `Ticket / Asset / AMC / Site`, `ref_id`), local storage max `25 MB`, auto `file_type` (`Photo / Video / Document`), `caption` | L758–788 |
| 1.13 | User & Role | `users`, `roles` | `full_name`, `email` (unique login), `mobile`, `telegram_chat_id`, `role`, `engineer_id`, `is_active`. Roles: `Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director` | L789–830 |

---

## 3. Confirmed vs. Pending Rules

- **Confirmed structural rules**: Soft delete + 6 audit columns on every table; ERPNext master ownership (`Customer`, `Item`, `Employee`); warranty-first coverage priority (`Warranty` → `Active AMC` → `Chargeable`); editable `service_charge`; feedback required before closing; 48-hour duplicate ticket check (same site + category); Blocked customer warning banner; mandatory diagnostic completion; local-only diagnostics; 6 roles (`Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director`); numbering formats (`TKT-YYMM-####`, `SITE-####`, `AST-#####`, `AMC-YYYY-###`).
- **Pending business confirmation (14 Questions, L916–976)**: Technology stack override (`SERN + Docker` vs spec `Laravel + MySQL`), working days/hours, P1–P4 SLA durations, P1 definition, zone list, asset categories, contact sync direction, active customer filter, charge editability window, close/cancel roles, L1/L2 escalation users, 7-day reopen window, historical ticket import as Closed, and asset onboarding rollout order. See [PHASE_1_APPROVAL_QUESTIONS.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/PHASE_1_APPROVAL_QUESTIONS.md).
