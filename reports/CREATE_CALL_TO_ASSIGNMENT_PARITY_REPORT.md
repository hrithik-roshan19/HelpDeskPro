# HelpDesk Pro — Create Call to Engineer Assignment Parity Report

**Date**: 2026-12-18  
**Branch**: `prototype/independent-fsm-postgresql`  
**Upstream Reference**: `C:\helpdesk-reference-upstream` (`origin/main` @ `cc36871`)  
**Target Implementation**: `C:\helpdesk-pro-pern`

## 1. Authoritative Upstream Workflow Implemented
1. **Create Call (`NewCallView.tsx` + `POST /api/create-call`)**:
   - Customer search & context loading (`GET /api/create-call/customer-context/:customerId`) with structured ERPNext-synchronized addresses, contacts, sites, assets, AMC contracts, and service zone.
   - Coverage & pricing calculation (Warranty -> AMC -> Chargeable, Rate Card & GST, manual override reason guards).
   - Creates native `Ticket` + optional linked `ServiceCall` (`Pending Assignment`) and displays post-creation `+ Assign Engineer` action directly in `createdBanner`.
2. **Assign Engineer (`AssignEngineerModal.tsx` + `ticketAssignService.ts`)**:
   - `GET /api/native/tickets/:id/assign?date=YYYY-MM-DD`: Returns ticket & site GPS/geofence facts, active open visit (if any), and branch-isolated active `Engineer` suggestions ranked by zone match, daily job load (`jobs / maxJobsPerDay`), and lead eligibility (`canLead`).
   - `POST /api/native/tickets/:id/assign-engineer`: Transaction-safe creation of an open `ServiceCall` (if none exists) followed by `assignScheduleServiceCall` (multi-engineer Lead/Helper team in `CallEngineer`, daily load & slot-clash validation, `CallActivity`, and `AppNotification` delivery).
   - Wired directly into both `NewCallView.tsx` (post-create banner) and `NativeTicketsViews.tsx` (`+ Assign Engineer` button in `NativeTicketsWorkspaceView`).
3. **Call Planner Unassignment (`POST /api/calls/:id/unassign`)**:
   - Added `unassignServiceCall` in [ticketAssignService.ts](file:///C:/helpdesk-pro-pern/src/server/services/ticketAssignService.ts) and `Unassign All` button in [Phase2CallsViews.tsx](file:///C:/helpdesk-pro-pern/src/client/views/Phase2CallsViews.tsx) to clear `CallEngineer` rows and return the visit to `Pending Assignment` with `CallActivity` and `AuditEvent` logging.
4. **My Jobs & Custom Digital FSR Compatibility**:
   - Both Lead and Helper engineers immediately receive the job in `GET /api/my-jobs` and `GET /api/service-reports/eligible-calls`; reassignment removes access for unassigned engineers; unassignment removes the call from `My Jobs`.
   - Custom Digital Field Service Report (`FieldServiceReport*` + portable `NotoSans` PDF) remains intact and connected.

## 2. Engineer Master & ERPNext Employee Data Source
- **Assignment Data Source**: Native branch `Engineer` table (`isDeleted = false`, `status != 'Left'`, active for assignment), preserving manually created Engineer profiles and Lystloc mappings.
- **ERPNext Employee Limitation**: Authorized live ERPNext `Employee` API exposes 1 record (`Atul Kumar Singh`); no dummy employees are fabricated.

## 3. Upstream Commits Reviewed (`76c29dc` -> `cc36871`)
- `48cebca` (Record pages layout fix): Aligned with our `RecordSidebar` + `AssignEngineerModal`.
- `82271a9`, `0c2dc06`, `cc36871` (ERPNext Serial Number & Warranty Verification module): Reviewed and logged as **DEFERRED / NEW MODULE** in `UPSTREAM_FEATURE_TRACKER.md` (requires additive Prisma table for `serial_numbers` if approved).

## 4. Verification Evidence
- **Screenshot**: [assign-engineer-modal.png](file:///C:/helpdesk-pro-pern/reports/create-call-to-assignment/screenshots/assign-engineer-modal.png)
- **Focused Suite (`tests/createCallToAssignment.pg.test.ts`)**: **1/1 PASSED** (`19.1s`) covering Create Call -> Assign View -> Multi-Engineer Lead/Helper Assign -> My Jobs -> FSR Eligibility -> Reassign -> Unassign -> Browser Modal.
