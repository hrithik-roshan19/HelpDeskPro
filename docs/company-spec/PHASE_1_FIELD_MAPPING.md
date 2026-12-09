# Phase 1 Field-by-Field Mapping

Maps every Phase 1 table and column in [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) against the current [prisma/schema.prisma](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/prisma/schema.prisma).

> [!NOTE]
> **Universal Audit & Soft-Delete Rule (Spec L11):** Every target table adds `id`, `created_by`, `created_at`, `updated_by`, `updated_at`, `is_deleted` (`BOOLEAN DEFAULT false`). Existing `branchId` scoping is preserved on every business table for composite foreign-key isolation.

---

## 1. Master Data Tables

### 1.1 `customers` (Current Prisma: `Customer`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `customer_name` | Text | Yes | `name` (`LongText`) | Map/normalize to `VarChar(255)` |
| `erpnext_id` | Text | Yes | *(missing; in `ExternalMapping`)* | Add unique `erpnextId` (`@map("erpnext_id")`) |
| `customer_group` | Text | No | *(missing)* | Add `customerGroup` (`VarChar(128)`) |
| `gstin` | Text | No | *(missing)* | Add `gstin` (`VarChar(32)`) |
| `billing_address` | Long Text | No | `defaultAddressText` | Add/alias `billingAddress` (`LongText`) |
| `status` | Select (`Active`/`Blocked`) | Yes | *(missing)* | Add `status` (`VarChar(32)`) |
| `last_synced_at` | Date-Time | Auto | *(missing)* | Add `lastSyncedAt` (`DateTime(3)`) |

### 1.2 `contacts` (Current Prisma: `Contact`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `contact_name` | Text | Yes | `name` | Map to `contact_name` (`VarChar(191)`) |
| `customer_id` | Link: Customer | Yes | `customerId` | Keep composite FK `[branchId, customerId]` |
| `site_id` | Link: Site | No | *(missing)* | Add nullable `siteId` with composite FK to `Site` |
| `designation` | Text | No | *(missing)* | Add `designation` (`VarChar(128)`) |
| `mobile` | Phone (10d) | Yes | `phone` | Map/validate 10-digit `mobile` |
| `whatsapp` | Phone | No | *(missing)* | Add `whatsapp` (`VarChar(32)`, defaults to `mobile`) |
| `email` | Email | No | `email` | Keep |
| `is_primary` | Check | No | *(missing)* | Add `isPrimary` (`Boolean @default(false)`) |
| `erpnext_id` | Text | No | *(missing)* | Add `erpnextId` (`VarChar(191)`) |

### 1.3 `sites` (Current Prisma: `Site`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `site_code` | Text (Auto `SITE-####`) | Auto | *(missing)* | Add unique `siteCode` |
| `site_name` | Text | Yes | *(missing)* | Add `siteName` (`VarChar(191)`) |
| `customer_id` | Link: Customer | Yes | `customerId` | Keep composite FK |
| `address` | Long Text | Yes | `address` | Keep |
| `city` | Text | Yes | `city` | Keep |
| `state` | Select | Yes | `state` | Keep (`Indian states list`) |
| `pincode` | Text (6d) | Yes | `zipCode` | Map/validate 6-digit `pincode` |
| `zone` | Select | Yes | `territoryName` (legacy) | Add `zone` (`VarChar(64)`) |
| `latitude`, `longitude` | GPS | Yes | *(missing)* | Add `Decimal(10,7)` `latitude`, `longitude` |
| `geofence_m` | Number | Yes | *(missing)* | Add `geofenceM` (`Int @default(200)`) |
| `contact_id` | Link: Contact | No | *(missing)* | Add nullable `contactId` -> `Contact` |
| `access_notes` | Long Text | No | *(missing)* | Add `accessNotes` |
| `status` | Select (`Active`/`Inactive`) | Yes | *(missing)* | Add `status` (`VarChar(32)`) |

### 1.4 `assets` (Current Prisma: `Asset`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `asset_code` | Text (`AST-#####`) | Auto | *(missing)* | Add unique `assetCode` |
| `customer_id` | Link: Customer | Yes | *(missing; via Site only)* | Add `customerId` + composite FK to `Customer` |
| `site_id` | Link: Site | Yes | `siteId` | Keep (must belong to `customerId`) |
| `category` | Select (8 categories) | Yes | *(missing)* | Add `category` (`VarChar(64)`) |
| `erpnext_item_code` | Link: ERPNext Item | No | *(missing)* | Add `erpnextItemCode` (`VarChar(191)`) |
| `brand` | Text | Yes | *(missing)* | Add `brand` (`VarChar(128)`) |
| `model_no` | Text | Yes | *(missing)* | Add `modelNo` (`VarChar(128)`) |
| `serial_no` | Text | No | `serialNumber` | Unique per `(branchId, brand, serialNo)` |
| `location_detail` | Text | No | `label` (partial) | Add `locationDetail` |
| `parent_asset_id` | Link: Asset | No | *(missing)* | Add self-referencing `parentAssetId` |
| `ip_address` | Text | No | *(missing)* | Add `ipAddress` (`VarChar(64)`) |
| `installed_on` | Date | No | *(missing)* | Add `installedOn` (`Date`) |
| `erpnext_so` | Text | No | *(missing)* | Add `erpnextSo` (`VarChar(191)`) |
| `warranty_end` | Date | No | `warrantyExpiry` (String) | Add `warrantyEnd` (`Date`) |
| `warranty_status` | Select (Auto) | Auto | *(missing)* | Computed/stored (`In warranty`/`Expired`) |
| `amc_id` | Link: AMC | No | `contractId` | Keep |
| `status` | Select | Yes | *(missing)* | Add `status` (`Active`/`Under repair`/`Replaced`/`Scrapped`) |

### 1.5 `amc_contracts` (Current Prisma: `Contract`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `contract_no` | Text (`AMC-YYYY-###`) | Auto | `title` (legacy ref) | Add unique `contractNo` |
| `customer_id` | Link: Customer | Yes | `customerId` | Make required on new contracts |
| `sites` | Multi-link: Site | Yes | *(missing)* | Add join table `amc_contract_sites` (`AmcContractSite`) |
| `contract_type` | Select | Yes | `kind` | Normalize (`Comprehensive`/`Non-comprehensive`/`Labour only`) |
| `start_date`, `end_date` | Date | Yes | `startDate`, `endDate` | Enforce `endDate > startDate` |
| `days_left` | Number | Auto | *(computed)* | Compute from `endDate` (`Asia/Kolkata`) |
| `contract_value` | Currency (INR) | Yes | `value` (String) | Add `contractValue` (`Decimal(14,2)`) |
| `categories` | Multi-select | Yes | `coveredProducts` (String) | Add child table `amc_contract_categories` |
| `pm_visits_per_year` | Number | Yes | *(missing)* | Add `pmVisitsPerYear` (`Int`) |
| `parts_covered` | Check | Yes | *(missing)* | Add `partsCovered` (`Boolean`) |
| `sla_policy_id` | Link: SLA Policy | Yes | *(missing)* | Add `slaPolicyId` FK -> `SlaPolicy` |
| `erpnext_so` | Text | No | *(missing)* | Add `erpnextSo` |
| `renewal_alert_days` | Number | Yes | *(missing)* | Add `renewalAlertDays` (`Int @default(30)`) |
| `contract_file` | Attachment | No | *(missing)* | Link via `Attachment` (`ref_module = 'AMC'`) or FK |
| `status` | Select (Auto) | Auto | `status` | Align (`Draft`/`Active`/`Expiring`/`Expired`/`Renewed`) |

### 1.6 `engineers` & `skills` (Current Prisma: `Engineer`)
| Spec Column | Spec Type | Req | Current Prisma Field | Action Required |
| --- | --- | --- | --- | --- |
| `engineer_name` | Text | Yes | `displayName` | Map to `engineer_name` |
| `erpnext_employee_id` | Text (Unique) | Yes | *(missing)* | Add unique `erpnextEmployeeId` |
| `lystloc_id` | Text | No | *(missing)* | Add `lystlocId` |
| `mobile`, `whatsapp` | Phone | Yes / No | `phone` | Add `whatsapp` |
| `designation`, `base_zone` | Text / Select | Yes | `roleTitle` | Add `baseZone` |
| `skills` | Child table | Yes | *(missing)* | Add `skills` (`Skill`) + `engineer_skills` (`EngineerSkill`: `skillId`, `level` 1–3) |
| `can_lead`, `max_jobs_per_day` | Check / Number | No / Yes | *(missing)* | Add `canLead` (`Boolean`), `maxJobsPerDay` (`Int @default(4)`) |
| `user_id` | Link: User | No | *(missing)* | Add nullable `userId` -> `User` |
| `status` | Select | Yes | `status` | Align (`Active`/`On leave`/`Left`) |

---

## 2. Ticket, SLA, Diagnostics & Security Tables

### 1.7 `ticket_categories`, 1.8 `sla_policies` & `business_hours`
- **All new Prisma models** (`TicketCategory`, `SlaPolicy`, `BusinessHour`, `ErpnextHoliday`) — no existing tables in `schema.prisma`.

### 1.9 `tickets` (Current Prisma: `Ticket`)
| Spec Column | Current Prisma Field | Action Required |
| --- | --- | --- |
| `ticket_no` (`TKT-YYMM-####`) | `ticketNo` | Enforce `TKT-YYMM-####` sequence on new tickets; preserve `localId` for legacy |
| `source` | *(missing)* | Add `source` (`Phone`/`WhatsApp`/`Email`/`Walk-in`/`Portal`/`Internal`) |
| `customer_id`, `site_id`, `contact_id` | `customerId`, `serviceSiteId`, `contactId` | Enforce same-customer validation |
| `caller_name`, `caller_mobile` | `altContactName`, `altContactPhone` | Map/align |
| `assets` (Multi-link) | `device` (legacy text) | Add `ticket_assets` (`TicketAsset`) join table |
| `affected_count` | `affected` (String) | Add `affectedCount` (`Int`) |
| `category_id`, `subcategory_id` | `category`, `subcategory` (String) | Add FK links -> `TicketCategory` |
| `subject` (Max 120), `description` | `summary`, `description` | Enforce `max 120` on `subject` |
| `amc_id`, `coverage` | `contractId` (`legacyAmcId`), `warranty` | Add `coverage` (`Warranty`/`AMC`/`Chargeable`) + override reason |
| `priority` (`P1`–`P4`), `sla_policy_id` | `priority`, `sla` | Add `slaPolicyId` FK + `responseDueAt`, `resolutionDueAt`, `firstResponseAt`, `slaStatus` |
| `status` (9 statuses), `agent_id` | `localStatus`, `agent` (String) | Align 9 statuses; add `agentId` -> `User` |
| `charge_type`, `service_charge` | `chargeLines` | Add `chargeType` + `serviceCharge` (`Decimal(12,2)`) |
| `visit_needed` | *(missing)* | Add `visitNeeded` (`Boolean`) |
| `resolution_type`, `resolution_notes`, `resolved_at`, `closed_at` | `statusNote`, `closedAtUtc` | Add `resolutionType`, `resolutionNotes`, `resolvedAt` |
| `reopen_count`, `parent_ticket_id`, `fsm_wo_id` | `zohoRecordId` | Add `reopenCount`, self-link `parentTicketId`; keep `zohoRecordId` as `fsm_wo_id` |

### 1.10 `diagnostic_questions` & `ticket_diagnostics` (Current: `DiagnosticResponse`)
- `DiagnosticQuestion` is a **new** model (`question_text`, `category_id`, `answer_type`, `options`, `is_mandatory`, `sort_order`).
- `DiagnosticResponse` expands with nullable `questionId` FK -> `DiagnosticQuestion` while preserving `question`/`answer` snapshot text for historical immutability.

### 1.11 `ticket_activities` (Current: `TicketHistory`)
- Add `activityType` (`Note`/`Call`/`WhatsApp`/`Email`/`Status change`/`Assignment`/`System`), `isPublic` (`Boolean`), `userId` (`BigInt?` -> `User`).

### 1.12 `attachments` (Current: `Attachment`)
- Generalize beyond `ticketId` with `refModule` (`Ticket`/`Asset`/`AMC`/`Site`), `refId` (`BigInt`), `fileType` (`Photo`/`Video`/`Document`), and raise max upload size from `10 MB` to `25 MB`.

### 1.13 `users` & `roles` (Current: `User`, `Role`, `Permission`, `RolePermission`, `BranchGrant`)
- `User`: add `fullName`, `mobile`, `telegramChatId`, `engineerId` (unique nullable -> `Engineer`), `isActive` (syncing with `disabled`).
- `Role`: seed/align exact 6 roles (`Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director`) with explicit `RolePermission` grants.
