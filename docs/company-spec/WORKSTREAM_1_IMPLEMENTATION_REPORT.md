# Workstream 1 (Stage A) Implementation Report

**Migration**: `202612090002_phase1_company_spec_alignment` (`23,581` bytes)  
**Target Databases**: `helpdesk_pro_pern` and `helpdesk_pro_pern_test` (PostgreSQL `18.6`)  
**Authorization Status**: Experimental Prototype Only — Formal Company Approval (`Q1–Q14`) Remains Pending.

---

## 1. Schema & Models Implemented
- **Retained All 31 Baseline Models** with zero destructive drops and full backward compatibility.
- **Added 12 `snake_case` Stage A Tables (`@@map`)**:
  - `skills`, `engineer_skills`, `amc_contract_sites`, `amc_contract_categories`, `ticket_categories` (single canonical model, no duplicates), `sla_policies`, `business_hours`, `erpnext_holidays`, `diagnostic_questions`, `ticket_assets`, `sla_hold_logs`, `number_sequences`.
- **Audit & Soft-Delete Columns**: Added `created_by`, `created_at`, `updated_by`, `updated_at`, `is_deleted` (`DEFAULT false`) on `Customer`, `Contact`, `Site`, `Asset`, `Contract`, `Engineer`, `Ticket`, `Attachment`, `User`, and new Stage A tables.
- **Revised Q12 Compliance**: `Ticket` includes `parent_ticket_id` for repeat-issue traceability and **explicitly omits** `reopen_count` and any reopen workflow fields.
- **Composite Branch Isolation**: Every new table includes `branch_id` with composite `(branch_id, id)` unique keys and `ON DELETE RESTRICT / ON UPDATE RESTRICT` foreign keys.

---

## 2. Native Numbering & Soft-Delete Utilities
- **[sequences.ts](file:///C:/helpdesk-pro-pern/src/server/utils/sequences.ts)**:
  - Atomic `INSERT INTO "number_sequences" ... ON CONFLICT ("branch_id", "scope_key") DO UPDATE SET "last_value" = ... + 1 RETURNING "last_value"`.
  - Supports `TKT-YYMM-####`, `SITE-####`, `AST-#####`, `AMC-YYYY-###` using `Asia/Kolkata` calendar periods (`Intl.DateTimeFormat`).
  - Includes `syncSequenceFloor` for migrating existing identifier floors and `strictWidth` overflow guard.
  - *Prototype Assumption*: Default `strictWidth=false` zero-pads up to `width` and expands naturally beyond `9999`/`99999`/`999` rather than failing production ticket creation on high-volume months; callers can pass `strictWidth: true` where hard caps are desired.
- **[softDelete.ts](file:///C:/helpdesk-pro-pern/src/server/utils/softDelete.ts)**:
  - `activeBranchFilter(branchId)` (`{ branchId, isDeleted: false }`), `createAuditFields`, `updateAuditFields`, and `softDeleteTicket` (transactional `isDeleted = true` + `AuditEvent` attribution).
