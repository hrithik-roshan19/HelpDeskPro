# Source inventory and parity matrix

[inventory.csv](inventory.csv) lists 271 reference paths at cc36871 under web, server and drizzle. It is a structural scan. [routes.csv](routes.csv) separately indexes HTTP declarations. This review did not independently exercise every file, table or route.

| Capability | Reference | Target under src | Difference and verification |
|---|---|---|---|
| Customer identification | web/src/pages/tickets/TicketForm.tsx, server/src/tickets/tickets.service.ts | client/views/NewCallView.tsx, server/routes/createCallRoutes.ts | Customer-first search, capped at 15 and branch-scoped. Name, site and phone covered. Uses local Contact.phone and whatsapp. |
| Work order | TicketForm.tsx, tickets.service.ts | NewCallView.tsx, createCallRoutes.ts | Partial. Target still supports drafts, detailed pricing and diagnostics. Different validation and layout after selection. Replay guard uses form batch. |
| Assignment | web/src/pages/tickets/AssignEngineer.tsx, server/src/calls/assign.service.ts, calls.service.ts | client/components/AssignEngineerView.tsx, server/services/ticketAssignService.ts, serviceCallService.ts | Team, lead, date, slot, skill ranking, notes, reschedule history and principal error paths covered. Uses local zone text. No GPS collection. |
| Tickets | TicketList.tsx, TicketDetail.tsx | client/views/NativeTicketsViews.tsx, server/routes/nativeTickets.ts | Workspace entry to assignment covered. Table, export, filter and drawer equivalence incomplete. Permanent closure preserved. |
| Planner | web/src/pages/calls/CallPlanner.tsx, PlannerViews.tsx | client/views/Phase2CallsViews.tsx and PlannerView.tsx, server/routes/phase2Calls.ts | Shared scheduler, unassignment, calendar, day, Kanban and dispatch tests. Legacy plan functionality still rendered. Exact views and multi-day behavior require comparison. |
| Engineer identity | server/src/engineers, server/src/erpnext | server/services/erpnextSyncService.ts, server/routes/masters.ts | Employee refresh requires existing branch mapping. No ID inference from names. One authorized live GET. |
| My Jobs and reporting | web/src/pages/MyJobs.tsx, server/src/service-reports | Phase2CallsViews.tsx, FieldServiceReportViews.tsx, fieldServiceReportService.ts | Linked lead/helper access and revoked access checked. Custom FSR model, revisions and PDFs retained by design. |
| Shell and dashboards | web/src/App.tsx, pages/home | client/components/AppShell.tsx, client/views/NativeTicketsViews.tsx | 29-item target navigation and branding preserved. Home layout, labels and search still differ. |
| Masters and contracts | server/src/customers, assets, sites, amc | client/views/MastersViews.tsx, server/routes/masters.ts | Stage B and reference integration regression coverage. Field-by-field equivalence unresolved. |
| Serial number checks | server/src/serials, web/src/pages/serials | coverageService.ts, existing asset records | No complete equivalent verified. ERPNext serial verification and associated permissions outstanding. |
| Administration | server/src/auth, settings, users, sla | server/authorize.ts, routes/authRoutes.ts, configMasters.ts, stageDAdminAndReports.ts | Local permission and SLA rules preserved. Dynamic roles and settings equivalence incomplete. |
| Communications, location, performance | server/src/communications, maps, lystloc, performance | server/routes/mapsTracking.ts, upstreamParityRoutes.ts, services/engineerPerformance.ts | Synthetic transport and browser coverage only. Provider permissions, live attendance, notifications and complete analytical equivalence outstanding. |

The target data model uses Ticket, ServiceCall, CallEngineer and Engineer, with user linkage for job visibility. No Drizzle schema or SQL was applied to the target. Additional database changes for unresolved modules have not been established.
