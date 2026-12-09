# Phase 1 FSM-Inspired UI Design (React + Vite + Tailwind)

**Design Principle**: Original HelpDesk Pro visual identity (preserving `#0f6e56` / `#e1f5ee` teal-green theme in [src/client/styles/theme.css](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/client/styles/theme.css)) structured around clean FSM-inspired master/detail workflows. Zero proprietary Zoho code or assets are copied.

---

## 1. Phase 1 Navigation Architecture (`AppShell.tsx`)

- **Operations**:
  1. `SLA Dashboard` (replaces/enhances Today view with P1–P4 `On track` / `At risk` / `Breached` / `Met` cards + response/resolution countdowns)
  2. `Tickets` (filterable by `Status`, `Priority P1–P4`, `SLA Status`, `Coverage`, `Category`, `Zone`, `Visit Needed`)
  3. `New Ticket` (clean split-pane form + right context summary)
- **Masters**:
  4. `Customers & Sites` (read-only ERPNext Customers with `Active`/`Blocked` badge + Site CRUD with map GPS pin & geofence radius)
  5. `Assets` (QR-codeable `AST-#####` directory, parent/child NVR→camera tree, live warranty status badge)
  6. `AMC Contracts` (`AMC-YYYY-###`, multi-site + multi-category pills, renewal countdown)
  7. `Engineers & Skills` (`ERPNext Employee ID`, `Base Zone`, `Skill Level 1–3` badges, `Max Jobs/Day`)
- **Administration** (Admin / Manager):
  8. `Categories & Diagnostics` (`TicketCategory` 2-level tree + `DiagnosticQuestion` builder)
  9. `SLA Policies & Business Hours` (`P1–P4` targets, working days, synced ERPNext Holidays)
  10. `Users & Roles` (`Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director`, Telegram Chat ID)

---

## 2. Key Screen Designs

1. **Ticket Creation Form**:
   - **Customer Banner**: Searchable Customer dropdown (by name, mobile, or site); displays red warning banner when `Customer.status === 'Blocked'` while keeping submit enabled.
   - **Cascading Selectors**: `Site` filtered to Customer; `Contact` filtered to Customer (with Caller Name/Mobile override); `Assets Affected` multi-select filtered to Site; `Sub-category` filtered to Category.
   - **48-Hour Duplicate Alert**: Automatic inline alert when an open ticket exists for the same `(site_id, category_id)` within `48h`.
   - **Coverage & Charges Card**: Auto-computes `Warranty` → `Active AMC` → `Chargeable` badge; provides audited `Override Coverage` modal requiring `override_reason`; displays editable `Service Charge (INR)` until `Closed`.
   - **Diagnostics Section**: Renders admin-configured `diagnostic_questions` (`Yes-No` / `Text` / `Select`) with mandatory indicators, plus preserves the local Hindi/Hinglish/English helper in [src/client/lib/diagnostics.ts](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/src/client/lib/diagnostics.ts) to auto-suggest Category/answers.
2. **Ticket Detail & Activity Timeline**:
   - Left/main pane: Status transition bar enforcing allowed moves (`New` → `Acknowledged` → ... → `Resolved` → `Closed`), Resolution modal (`resolution_type` + `resolution_notes`), Reopen banner (within 7 days of closure) or `+ Create Related Repeat Ticket` (>7 days).
   - Right/timeline pane: Chronological `ticket_activities` feed (`Note`, `Call`, `WhatsApp`, `Email`, `Status change`, `Assignment`, `System`), `is_public` toggle, SLA countdown badges, and `25 MB` polymorphic attachments.
3. **Scope Boundary**: Phase 2–6 screens (Dispatch Board, Engineer Mobile App, Lystloc GPS Verification, Inventory/POs, PM Calendar, Customer Portal) are intentionally deferred until Phase 1 is locked and signed off.
