# Phase 1 Target Database Design (SERN + Prisma + MySQL 8.0.46)

**Status**: Migration Proposal Only — **Do NOT modify or apply Prisma migrations until Phase 1 approval gate (Q1–Q14) is locked.**

---

## 1. Design Principles

1. **Preserve Existing Data & IDs**: Retain all 31 existing Prisma models, `branchId` composite foreign keys (`onDelete: Restrict`, `onUpdate: Restrict`), `utf8mb4` / `utf8mb4_bin` collation, and UTC `DateTime(3)` storage.
2. **Snake-Case SQL Naming (`@@map` / `@map`)**: Map new/aligned Phase 1 tables to the company spec's `snake_case` plural names (`customers`, `contacts`, `sites`, `assets`, `amc_contracts`, `engineers`, `skills`, `ticket_categories`, `sla_policies`, `business_hours`, `tickets`, `diagnostic_questions`, `ticket_diagnostics`, `ticket_activities`, `attachments`, `users`, `roles`).
3. **Standard Audit & Soft-Delete Columns**: Every business table includes:
   - `createdBy BigInt? @map("created_by")`
   - `createdAt DateTime @default(now()) @map("created_at") @db.DateTime(3)`
   - `updatedBy BigInt? @map("updated_by")`
   - `updatedAt DateTime @updatedAt @map("updated_at") @db.DateTime(3)`
   - `isDeleted Boolean @default(false) @map("is_deleted")`
   - Operational APIs and `ticket-delete` switch from hard SQL `DELETE` to setting `isDeleted = true` + `AuditEvent`, while keeping `DeletedTicket` only for legacy compatibility if needed.

---

## 2. New Tables & Join/Child Tables Required

| Table (`@@map`) | Purpose | Key Constraints & Relations |
| --- | --- | --- |
| `skills` | Skill catalog (1.6) | Unique `[branchId, skillName]`, `category` |
| `engineer_skills` | Engineer-to-Skill proficiency (1.6) | PK `[engineerId, skillId]`, `level` (`1` Basic, `2` Skilled, `3` Expert), composite branch FKs |
| `amc_contract_sites` | Multi-link `AMC Contract ↔ Site` (1.5) | PK `[contractId, siteId]`, composite FKs ensuring both belong to same `branchId` |
| `amc_contract_categories` | Multi-select covered categories (1.5) | PK `[contractId, category]`, composite FK to `Contract` |
| `ticket_categories` | 2-level Category & Sub-category hierarchy (1.7) | Self-link `parentId`, `defaultPriority` (`P1`–`P4`), `skillId`, `estHours` |
| `sla_policies` | P1–P4 SLA configuration (1.8) | `policyName`, `priority`, `responseHrs`, `resolutionHrs`, `businessHoursOnly`, `escalateL1UserId`, `escalateL2UserId`, `isDefault` |
| `business_hours` | Working week calendar (1.8) | `dayOfWeek` (0–6), `startTime`, `endTime`, `isWorking` |
| `erpnext_holidays` | Synced ERPNext Holiday List (1.8) | Unique `[branchId, holidayList, holidayDate]`, `description` |
| `diagnostic_questions` | Admin-configured prompts (1.10) | Optional `categoryId` (`null` = global), `answerType`, `options`, `isMandatory`, `sortOrder` |
| `ticket_assets` | Multi-link `Ticket ↔ Asset` (1.9) | PK `[ticketId, assetId]`, composite FKs |
| `number_sequences` | Concurrency-safe auto-numbering | PK `[branchId, scopeKey]`, atomic `UPDATE ... RETURNING / SELECT FOR UPDATE` for `TKT-YYMM-####`, `SITE-####`, `AST-#####`, `AMC-YYYY-###` |

---

## 3. Referential & Cross-Entity Integrity Guards

Because MySQL check constraints cannot query across tables, the Express service layer enforces inside transactions:
1. `Ticket.siteId` -> `Site.customerId === Ticket.customerId`.
2. `Ticket.contactId` -> `Contact.customerId === Ticket.customerId`.
3. `TicketAsset.assetId` -> `Asset.siteId === Ticket.siteId` and `Asset.customerId === Ticket.customerId`.
4. `Asset.siteId` -> `Site.customerId === Asset.customerId`.
5. `Ticket.subcategoryId` -> `TicketCategory.parentId === Ticket.categoryId`.
6. `Contact.isPrimary = true` -> transactional clear of other primary contacts for the same `customerId` (or unique partial constraint logic in service).
7. `Asset` unique serial per brand: `@@unique([branchId, brand, serialNo])` (ignoring `NULL` `serialNo`, native to MySQL).

---

## 4. Safe Migration Strategy (Post-Approval)

1. Generate additive Prisma migration (`0005_phase1_company_spec_alignment`) creating new tables and adding nullable columns to existing tables first.
2. Backfill existing legacy rows (`Customer`, `Contact`, `Site`, `Contract`, `Engineer`, `Ticket`, `User`, `Role`) and map legacy `ExternalMapping` Zoho IDs without overwriting `localId`.
3. Add composite FKs and non-null defaults after backfill verification against `helpdesk_pro_test`.
4. Never alter or drop historical `Ticket` / `ImportRecord` audit rows.
