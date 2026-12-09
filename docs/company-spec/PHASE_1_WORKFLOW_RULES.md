# Phase 1 Workflow, Coverage & Validation Rules

**Source**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) (Lines 831–915).

---

## 1. Ticket Status Lifecycle (9 Required Statuses)

| Status | Meaning | Authorized Roles | SLA Clock Effect |
| --- | --- | --- | --- |
| `New` | Logged, nobody has responded | Anyone creating a ticket | Response clock running |
| `Acknowledged` | Customer contacted, issue understood | Support Agent, Service Coordinator | Sets `first_response_at`; Resolution clock running |
| `In Progress` | Being fixed remotely | Support Agent (plus Coordinator/Manager/Admin) | Running |
| `Visit Required` | Needs an engineer on site (feeds Phase 2 Call Planner) | Support Agent, Service Coordinator | Running |
| `On Hold: Customer` | Waiting for customer reply or site access | Support Agent | **PAUSED** |
| `On Hold: Material` | Waiting for a part | Service Coordinator | **RUNNING** (counts against Dreamzcraft) |
| `Resolved` | Fixed, waiting for customer confirmation | Support Agent, Engineer | **STOPPED** (requires `resolution_type` + `resolution_notes`) |
| `Closed` | Confirmed and feedback taken | Service Coordinator, Manager (pending Q10) | **STOPPED** (requires recorded feedback) |
| `Cancelled` | Duplicate or withdrawn | Service Coordinator, Manager only | **STOPPED** (requires reason in timeline) |

### Allowed Transitions & Guards
1. `New` → `Acknowledged`, `In Progress`, `Visit Required`, or `Cancelled`. Leaving `New` automatically sets `first_response_at` if null.
2. `Acknowledged` / `In Progress` ↔ `Visit Required` ↔ `On Hold: Customer` / `On Hold: Material`.
3. Any open status → `Resolved` **blocked** unless `resolution_type` and `resolution_notes` are populated. Sets `resolved_at`.
4. `Resolved` → `Closed` **blocked** unless a submitted `Feedback` record exists for the ticket (preserves existing feedback-before-close gate). Sets `closed_at` and locks `service_charge`.
5. `Resolved` → `In Progress` allowed when customer reports issue not fixed (`reopen_count += 1`).
6. `Closed` → `In Progress` allowed only within **7 days** of `closed_at` (pending Q12 approval); `reopen_count += 1`.
7. After **7 days** post-closure, a repeat complaint **must** create a new ticket with `parent_ticket_id` pointing to the closed ticket.
8. `Cancelled` allowed **only** for `Service Coordinator` or `Manager` (plus `Admin`), with mandatory cancellation reason written to `ticket_activities`.

### Legacy Status Mapping (Existing Code → Phase 1 Spec)
| Legacy `localStatus` | Target Phase 1 `status` |
| --- | --- |
| `open` | `New` (if `first_response_at` null) or `Acknowledged` |
| `in_progress` | `In Progress` |
| `pending` | `On Hold: Customer` or `On Hold: Material` (review per blocker reason) |
| `completed` | `Resolved` |
| `closed` | `Closed` |
| `cancelled` | `Cancelled` |

---

## 2. Warranty-First Coverage & Service Charge Rules (Spec L882–886)

> [!CAUTION]
> **Conflict with Existing Code:** `src/server/routes/tickets.ts` currently checks `service_name.toLowerCase().includes('amc')` first (`AMC-first`) and does not inspect asset warranty dates. This must be replaced once Phase 1 is locked.

1. **Rule 1 (Warranty First)**: If **any** linked `Asset` on the ticket has `warranty_status = 'In warranty'` (`warranty_end >= today IST`) → `coverage = 'Warranty'`, `charge_type = 'Free (Warranty)'`.
2. **Rule 2 (Active AMC Second)**: Else if the ticket's `Site` has an `Active` AMC contract (`start_date <= today <= end_date` and `status IN ('Active','Expiring')`) covering the ticket's `category` → `coverage = 'AMC'`, `charge_type = 'Free (AMC)'`, auto-link `amc_id`.
3. **Rule 3 (Chargeable Fallback)**: Else → `coverage = 'Chargeable'`, `charge_type` must be `'Visit charge'` or `'Quoted'`, and `service_charge` must be provided.
4. **Rule 4 (Audited Override)**: Agent/Coordinator may manually override `coverage`, **requiring** a non-empty `override_reason` that is automatically logged to `ticket_activities`.
5. **Service Charge**: Editable on ticket until `status = 'Closed'` (pending Q9).

---

## 3. Mandatory Ticket Data Checks (Spec L894–899)

1. `site_id`, `contact_id`, and all `assets[]` must belong to `customer_id` (and `assets[]` must belong to `site_id`).
2. `subcategory_id` must be a direct child of `category_id`.
3. Every `diagnostic_questions` row with `is_mandatory = true` (global or matching `category_id`) must have a non-empty answer in `ticket_diagnostics` before saving.
4. **48-Hour Duplicate Warning**: If an open ticket (`status NOT IN ('Closed','Cancelled')`) exists for the same `(site_id, category_id)` created within the last `48 hours`, return a warning payload listing matching tickets and require explicit user confirmation before creating a duplicate.
5. **Blocked Customer Warning**: If `Customer.status === 'Blocked'`, display a prominent warning banner on the form while still permitting ticket creation.
