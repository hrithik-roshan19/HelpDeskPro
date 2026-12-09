# Phase 1 Executive Approval Package

**Prepared For**: Nitin & Dreamzcraft Service Team  
**Primary Specification**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) ("8 Dec 2026")  
**Technical Direction**: Continue existing **SERN + MySQL 8.0.46 + Docker** stack (`helpdesk-pro-sern`), pending formal company sign-off on Question #1.

> [!IMPORTANT]
> **Phase 1 Lock Status: PENDING FORMAL APPROVAL.**  
> No proposed answer or architectural preference is treated as approved. Implementation of new Phase 1 features remains halted until all 14 decisions below are confirmed.

---

## 1. Highlighted Strategic & Architectural Decisions

1. **Technology Stack (`SERN + MySQL + Docker`)**: User-selected direction to retain the tested React 19 + TypeScript + Express 5 + Prisma 7 + MySQL `8.0.46` + Docker architecture instead of rebuilding in Laravel ([TECHNOLOGY_STACK_DECISION.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/TECHNOLOGY_STACK_DECISION.md)). Formal company approval pending (Q1).
2. **ERPNext Master Data Ownership**: ERPNext is the single source of truth for `Customer`, `Item`, and `Employee` (plus `Holiday List` and, pending Q7, `Contact`). HelpDesk Pro never independently creates ERPNext-owned customers ([ERPNEXT_INTEGRATION_DESIGN.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/ERPNEXT_INTEGRATION_DESIGN.md)).
3. **Warranty-First Coverage**: Replace legacy AMC-first check with strict `Warranty → Active AMC (Site + Category) → Chargeable` resolution, audited coverage overrides, and `service_charge` editable until `Closed` ([PHASE_1_WORKFLOW_RULES.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/PHASE_1_WORKFLOW_RULES.md)).
4. **Nine Ticket Statuses & Gates**: `New`, `Acknowledged`, `In Progress`, `Visit Required`, `On Hold: Customer`, `On Hold: Material`, `Resolved`, `Closed`, `Cancelled`, preserving feedback-before-close and 7-day reopen (`reopen_count`, `parent_ticket_id`).
5. **Configurable SLA Policies**: P1–P4 response & resolution deadlines using `Mon–Sat 09:30–18:00 IST`, ERPNext holidays, optional 24x7 P1, Customer Hold pause, Material Hold continuation, and 75%/100%/150% Telegram escalations ([SLA_ENGINE_DESIGN.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/SLA_ENGINE_DESIGN.md)).
6. **Soft Deletion & Audit Trail**: Every business table includes `created_by`, `created_at`, `updated_by`, `updated_at`, and `is_deleted` (`never hard delete`).
7. **Standardized Numbering**: `TKT-YYMM-####`, `SITE-####`, `AST-#####`, `AMC-YYYY-###`.
8. **Database-Driven Diagnostics**: Admin-configurable `diagnostic_questions` (`Yes-No / Text / Select`, `is_mandatory`) enforced before ticket save, assisted by the local English/Hindi/Hinglish helper.
9. **Historical Ticket Migration (Q13)**: Confirm whether all legacy tickets import as `Closed` or preserve active `Open` calls.
10. **Phased Zoho FSM Replacement**: Keep Zoho FSM isolated for Phase 1 field execution; replace live FSM → ERPNext sync with ERPNext Maintenance Visit sync + Lystloc GPS matching in Phase 3; switch off Zoho FSM at end of Phase 4 ([ZOHO_FSM_TRANSITION_PLAN.md](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/helpdesk-pro-sern/docs/company-spec/ZOHO_FSM_TRANSITION_PLAN.md)).

---

## 2. Consolidated 14-Question Sign-Off Matrix

| # | Question | Proposed Answer | Conflict Summary | Technical Recommendation | Approval Status |
| --- | --- | --- | --- | --- | --- |
| **1** | Fresh Laravel + MySQL (Docker) or extend plain PHP? | Fresh build, migrate data | Spec assumes Laravel; SERN stack already verified in repo | Continue **SERN + MySQL + Docker** | **Pending Company Approval** *(User direction: SERN)* |
| **2** | Working days & hours for SLA (Saturday working?) | Mon–Sat, 9:30am–6:00pm | Current SLA uses flat 24h elapsed UTC math | Approve `Mon–Sat 09:30–18:00 IST` minus ERPNext holidays | **Pending Company Approval** |
| **3** | SLA hours per priority (response / resolution) | P1 `1h/8h`, P2 `2h/24h`, P3 `4h/48h`, P4 `8h/72h` | Current `slaHours()` uses flat `8h` | Approve configurable P1–P4 rows in `sla_policies` | **Pending Company Approval** |
| **4** | What counts as P1 (Critical)? | Whole system down, or security/fire system down | No formal P1 criteria in current UI | Approve proposed criteria + UI guidance | **Pending Company Approval** |
| **5** | Zone list for sites and engineers | Dehradun, Rishikesh-Haridwar, Kumaon, Delhi NCR, Mumbai, Gujarat, Other | Legacy pulls Zoho `Territories` | Approve 7 zones + migration mapping | **Pending Company Approval** |
| **6** | Asset Category list | CCTV, Fire Alarm, Network, Access Control, PA, AV, Server/IT, Other | Legacy diagnostics use 12 office IT types (`Printer`, `Laptop`, etc.) | Approve 8 categories; map legacy under `Server/IT` / `Other` | **Pending Company Approval** |
| **7** | Contacts: ERPNext synced or HelpDesk-only? | ERPNext, synced | Current contacts come from Zoho or manual entry | Sync ERPNext Contacts (`erpnext_id`); confirm if local-only site contacts allowed | **Pending Company Approval** |
| **8** | Which ERPNext customers sync? | All Active customers | Currently syncs all Zoho Companies | Sync ERPNext `Active` customers; flag `Blocked` status | **Pending Company Approval** |
| **9** | Service Charge entered at ticket stage or Phase 2 WO? | Ticket stage, editable until Closed | Already supported on ticket; needs lock on `Closed` | Approve editable at ticket stage until `status = Closed` | **Pending Company Approval** |
| **10** | Who can close or cancel a ticket? | Coordinator and Manager | Currently any `tickets:write` user can set closed/cancelled | Restrict Close/Cancel to `Service Coordinator`, `Manager`, `Admin` | **Pending Company Approval** |
| **11** | Escalation L1 and L2 people | L1 Service Manager, L2 Nitin | No escalation users configured | Confirm exact `User` accounts & Telegram Chat IDs | **Pending Company Approval** |
| **12** | Reopen window after closing | 7 days | Reopen workflow not enforced | Approve 7-day window; >7 days creates `parent_ticket_id` link | **Pending Company Approval** |
| **13** | Import old tickets from current HelpDesk Pro? | Yes, as Closed, for history | Legacy importer preserves original `open`/`closed` statuses | Confirm whether all or only closed legacy tickets import as `Closed` | **Pending Company Approval** |
| **14** | Asset register onboarding order | AMC sites first, then as tickets come | No Asset CRUD UI exists yet | Approve AMC sites first + incremental ticket capture | **Pending Company Approval** |
