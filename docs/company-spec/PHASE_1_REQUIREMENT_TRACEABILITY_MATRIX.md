# Phase 1 Requirement Traceability Matrix

**Workspace**: `C:\helpdesk-pro-pern` | **Branch**: `prototype/independent-fsm-postgresql`  
**Governance**: Experimental Prototype — Formal Company Approval (`Q1–Q14`) Pending

| Req ID | Area / Decision | Revised Prototype Decision | Key Model / Backend / Endpoint | Automated / Browser Evidence | Status |
|---|---|---|---|---|---|
| `P1-Q1` | Platform Stack | PERN + PostgreSQL 18.6 + Docker | `prisma/schema.prisma`, `Dockerfile`, `compose.yaml` | `test:pg`, `test:migration`, `prisma validate` (Docker daemon stopped) | **Verified** (Docker runtime blocked) |
| `P1-Q2` | Business Hours | Mon–Sat, 09:30–18:00 IST | `BusinessHour`, `ErpnextHoliday`, `slaEngine.ts` | `test:stageB`, `test:stageC` | **Verified** |
| `P1-Q3` | SLA Targets | P1 1h/8h, P2 2h/24h, P3 4h/48h, P4 8h/72h | `SlaPolicy`, `slaEngine.ts`, `/api/sla-policies` | `test:stageB`, `test:stageC` | **Verified** |
| `P1-Q4` | P1 Classification | System down / critical security or fire failure | `TicketCategory`, `Ticket` | `test:stageC` | **Verified** |
| `P1-Q5` | Service Zones | 7 finalized zones | `ServiceZone`, `/api/service-zones` | `test:stageB` | **Verified** |
| `P1-Q6` | Equipment Categories | 8 finalized categories | `TicketCategory`, `/api/ticket-categories` | `test:stageB` | **Verified** |
| `P1-Q7/Q8` | ERPNext Sync | Simulated ERPNext Customers & Contacts | `Customer`, `Contact`, `/api/integrations/erpnext/*` | `test:stageB` (`external_calls=0`) | **Verified** (Simulated) |
| `P1-Q9` | Charge Editability | Editable until `Closed` | `PUT /api/native/tickets/:id/charges` | `test:stageC`, `test:stageE` | **Verified** |
| `P1-Q10/Q11` | Workflow & Escalation | 6-role RBAC; L1 Manager / L2 Nitin | `slaWorker.ts`, `authorize.ts` | `test:stageC`, `test:stageE` | **Verified** (Simulated alerts) |
| `P1-Q12` | No Ticket Reopening | Closed permanently immutable; `parentTicketId` repeat | `trg_prevent_closed_ticket_reopen`, `nativeTickets.ts` | `test:stageC`, `test:stageE` (all 6 roles + DB trigger) | **Verified** |
| `P1-Q13/Q14` | Historical Import | Sites/Assets/AMC before Closed tickets | `src/migration/*`, synthetic fixtures | `test:migration`, `test:pg` | **Verified** (Synthetic) |
| `P1-MASTERS` | Sites, Assets, AMC, Engineers, Skills | Native numbering (`SITE-####`, `AST-#####`, `AMC-YYYY-###`) | `sequences.ts`, Stage B routes & `MastersViews` | `test:stageA`, `test:stageB`, `test:e2e` | **Verified** |
| `P1-TICKET` | 9-Status Lifecycle, Coverage, Diagnostics, Attachments | Warranty-first coverage, 25MB attachments | `coverageService.ts`, `nativeTickets.ts`, `NativeTicketsViews` | `test:stageC`, `test:stageE` | **Verified** |
| `P1-STAGE-D` | Global Search, 6-Role Admin, Reports, Audit | `Ctrl/Cmd+K`, CSV export, Notifications | `stageDAdminAndReports.ts`, `AppShell.tsx`, `AdminReportsAuditViews` | `test:stageD`, `test:stageE`, Chromium 8 viewports | **Verified** |
