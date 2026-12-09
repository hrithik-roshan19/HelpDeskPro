# Phased Zoho FSM Replacement & Transition Plan

**Source**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) (Lines 13–16, 678–682).

---

## 1. Transition Architecture Rules

1. **Preserve Existing Zoho Code for Parallel Run**: Keep [src/server/integrations/zohoClient.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/server/integrations/zohoClient.ts) and existing sync workers isolated behind explicit adapter boundaries (`ZohoFsmClient` + `fsm_wo_id`).
2. **No New Operational Dependencies on Zoho FSM**:
   - New Phase 1 masters (`Customer`, `Contact`, `Item`, `Employee`, `Holiday List`) source from **ERPNext**, not Zoho FSM.
   - New Phase 1 `Site`, `Asset`, `TicketCategory`, `SlaPolicy`, `DiagnosticQuestion` tables do **not** depend on Zoho record IDs.
   - `Ticket.fsm_wo_id` (`zohoRecordId`) is strictly an optional parallel-run bridge column.

---

## 2. Phase-by-Phase Deprecation Path

| Phase | Call Logging & Masters | Field Dispatch & Visits | ERPNext & Lystloc | Zoho FSM Status |
| --- | --- | --- | --- | --- |
| **Phase 1** | HelpDesk Pro owns all call logging, SLA, diagnostics, AMC, assets | Field work still runs in Zoho FSM (`fsm_wo_id` optional link) | ERPNext master sync (`Customer`, `Contact`, `Item`, `Employee`, `Holidays`) | **Active for field work only** (isolated bridge) |
| **Phase 2** | HelpDesk Pro | Internal HelpDesk Pro Call Planner & Dispatch replaces Zoho scheduling | ERPNext master sync | Legacy read-only / winding down |
| **Phase 3** | HelpDesk Pro | Job execution + **Lystloc** GPS check-in/out matching (`sites.latitude/longitude/geofence_m` + `engineers.lystloc_id`) | **ERPNext Maintenance Visit** sync replaces live FSM → ERPNext sync | **Replaced before Phase 4 end** |
| **Phase 4** | HelpDesk Pro | Engineer Mobile/PWA App | Full ERPNext job & stock/visit sync + Lystloc GPS | **Switched off at end of Phase 4** |

---

## 3. Zero-Zoho-Dependency Acceptance Criteria (End of Phase 4)

1. `Customer`, `Contact`, `Item`, `Employee`, `Site`, `Asset`, `Ticket`, `CallPlan`, `Visit`, and `Feedback` CRUD operates 100% on MySQL + ERPNext + Lystloc with `ZOHO_ENABLED=false`.
2. ERPNext Maintenance Visit sync & status updates pass end-to-end tests with Zoho transport disabled.
3. Historical `zohoRecordId` / `fsm_wo_id` / `FsmFeedback` audit records remain queryable read-only in MySQL without any live Zoho OAuth tokens configured.
4. `sync_status` and `refresh_master_data` Zoho background jobs are retired and replaced by ERPNext/Lystloc/SLA workers.
