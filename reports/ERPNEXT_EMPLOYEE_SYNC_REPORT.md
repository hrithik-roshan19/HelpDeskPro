# HelpDesk Pro — ERPNext Employee Sync & Engineer Assignment Verification

## 1. ERPNext Employee Access (`ERPNEXT_MODE=live-readonly`, GET-only)
- **Live Query Result**: `1` Employee record returned across `1` page:
  - `name`: `Atul Kumar Singh`
  - `employee_name`: `Atul Kumar  Singh`
  - `designation`: `Analyst`
  - `status`: `Active`
  - `modified`: `2026-11-24 14:35:09.277807`
- **Limitation**: The authorized ERPNext API key only has visibility/permission for 1 `Employee` record (`Atul Kumar Singh`). Granting `Employee` DocType Read permission in ERPNext will allow additional employees to sync automatically without code changes.

## 2. Root Cause of Create Call Dropdown Showing Only 4 Names
- `NewCallView.tsx` previously queried `/agents.json` (legacy `Agent` table) and rendered a single ambiguous `Assign Agent / Engineer` `<select>`, completely ignoring native `Engineer` profiles (`Hrithik` `#13`, `#15`, `#16`, etc.), and `POST /api/create-call` did not assign a `Field Engineer` to `CallEngineer`.

## 3. Implemented Fix
- **`GET /api/create-call/catalog`** (`src/server/routes/createCallRoutes.ts`): Returns canonical `supportAgents` (active branch Users in `Admin`, `Service Coordinator`, `Support Agent`, `Manager` roles) and `fieldEngineers` (all `7` active branch `Engineer` profiles, regardless of ERPNext/Lystloc linking).
- **`POST /api/create-call`**: Accepts `assignedFieldEngineerId`, validates active branch `Engineer`, creates `CallEngineer (isLead: true)`, sets `ServiceCall.status = 'Scheduled'`, logs `CallActivity`, and creates an `AppNotification` for the assigned engineer.
- **`NewCallView.tsx`**: Replaced the legacy dropdown with two distinct `SearchableCombobox` selectors: **Assigned Support Agent** and **Assigned Field Engineer** (displaying `Name (#id)`, ERPNext ID, designation, branch, and status).
