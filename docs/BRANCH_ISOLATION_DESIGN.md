# Tenant and Branch Isolation Design

## 1. Core Ownership Rules

- **Authoritative ownership only**: Every operational table is owned by a `Branch` (`branchId`), which belongs to a `Tenant` (`tenantId`).
- **No heuristic inference**: Branch ownership and role grants are **never** inferred from `companyName`, `agent`, `engineer`, `zohoRecordId`, or external record owners.
- **Quarantine of unmapped rows**: Records without an authoritative `(tenant, branch)` mapping in the migration ownership manifest cannot enter operational tables. When quarantine mode is enabled, they are recorded only in `ImportRecord` (`status = 'quarantined'`, `branchId = NULL`, `quarantineReason`) and remain inaccessible to operational APIs.

## 2. Database-Level Composite Foreign Key Matrix

All parent/child relationships enforce matching `branchId` at the MySQL InnoDB storage layer via composite unique keys `(branchId, id)` and composite foreign keys (`ON DELETE RESTRICT ON UPDATE RESTRICT`):

| Child Model | Composite FK(s) Enforced | Cross-Branch Risk Prevented |
|---|---|---|
| `Ticket` | `(branchId, customerId)` -> `Customer`, `(branchId, contactId)` -> `Contact`, `(branchId, serviceSiteId)` -> `Site`, `(branchId, billingSiteId)` -> `Site`, `(branchId, contractId)` -> `Contract` | Ticket cannot link to another branch's customer, contact, site, or AMC contract |
| `TicketHistory` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Added in Phase 2 audit (`0003`); prevents cross-branch audit/history attachment |
| `DiagnosticResponse` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Added in Phase 2 audit (`0003`); prevents cross-branch diagnostic disclosure |
| `CallPlan` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Planned calls cannot link to another branch's ticket |
| `PlanAssignment` | `(branchId, planId)` -> `CallPlan`, `(branchId, engineerId)` -> `Engineer` | Engineers from Branch A cannot be assigned to CallPlans in Branch B |
| `Visit` | `(branchId, ticketId)` -> `Ticket`, `(branchId, ticketId, blockerId)` -> `Blocker`, `(branchId, engineerId)` -> `Engineer` | Visit cannot belong to a different branch than its ticket, blocker, or engineer |
| `Blocker` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Blocker cannot attach to a ticket in another branch |
| `Attachment` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Pre-ticket batch uploads and ticket downloads are scoped by `(branchId, batchId)` and `(branchId, ticketId)` |
| `Feedback` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Feedback tokens and phone records are tied to same-branch tickets |
| `FsmFeedback` | `(branchId, ticketId)` -> `Ticket(branchId, id)`; `@@unique([branchId, reportId])` | External FSM feedback reports are branch-scoped and cannot collide or link across branches |
| `Contact`, `Site` | `(branchId, customerId)` -> `Customer(branchId, id)` + direct `branchId` FK | Contacts and sites cannot cross customer/branch boundaries |
| `Asset` | `(branchId, siteId)` -> `Site(branchId, id)`, `(branchId, contractId)` -> `Contract(branchId, id)` | Added in Phase 2 audit (`0003`); assets cannot span sites/contracts across branches |
| `Contract` | `(branchId, customerId)` -> `Customer(branchId, id)` | AMC contracts cannot bind to customers in another branch |
| `WorkOrder` | `(branchId, ticketId)` -> `Ticket(branchId, id)` | Work orders remain isolated to the ticket's branch |
| `ServiceAppointment` | `(branchId, workOrderId)` -> `WorkOrder(branchId, id)` | Appointments remain isolated to the work order's branch |
| `AppointmentTechnician` | `(branchId, appointmentId)` -> `ServiceAppointment`, `(branchId, engineerId)` -> `Engineer` | Prevents cross-branch technician scheduling |
| `ExternalMapping` | `(branchId, customerId / contactId / siteId / engineerId / ticketId / workOrderId / appointmentId)` | External Zoho IDs are uniquely keyed per `(branchId, provider, moduleName, externalId)` |
| `SyncState` | `(branchId, stream, publishedVersion)` -> `CacheSnapshot(branchId, stream, version)` | Branch A sync pointers can never point to Branch B cache snapshots |
| `BackgroundJob` | `@@unique([branchId, idempotencyKey])`, FK `branchId` -> `Branch(id)` | Background job leases, retries, and idempotency keys are strictly branch-scoped |

## 3. Server-Side Authorization Enforcement

Implemented in [src/server/auth.ts](file:///c:/Users/ritik/Downloads/New%20Compressed (zipped) Folder/ticketswebapp/helpdesk-pro-sern/src/server/auth.ts) and [src/server/authorize.ts](file:///c:/Users/ritik/Downloads/New%20Compressed (zipped) Folder/ticketswebapp/helpdesk-pro-sern/src/server/authorize.ts):

1. **Session Verification (`createAuthenticateMiddleware`)**:
   - Verifies HMAC-SHA256 bearer token signature and expiration.
   - Loads `User` from MySQL, rejecting `disabled = true` accounts and resolving explicit `BranchGrant -> Role -> RolePermission -> Permission`.
2. **Branch Access Guard (`requireBranchAccess(permission)`)**:
   - Extracts explicit `branchId` from `X-Branch-Id` header or route/query parameter (rejects missing or conflicting values with `400`).
   - Checks `req.auth.grants` for matching `branchId` and required `permission` (`403` otherwise).
   - Never grants access based on user login string, customer name, or engineer display name.
3. **Public Feedback Tokens**:
   - `/feedback`, `/feedback-data.json`, and `/feedback-submit` authenticate solely via SHA-256 `tokenHash` lookup for a single unanswered, unexpired `Feedback` row, returning only minimal ticket context (no internal notes, phone numbers, or tenant login).
4. **Method Guards**:
   - Legacy write endpoints (`POST /ticket-delete`, `POST /ticket-status`, `POST /sync-status.json`, etc.) do not accept `GET` requests, preventing unauthenticated or accidental GET mutations.
