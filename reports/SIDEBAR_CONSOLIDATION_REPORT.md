# HelpDesk Pro — Sidebar Consolidation & RBAC Report

**Date**: 2026-12-18  
**Branch**: `prototype/independent-fsm-postgresql`

## 1. Consolidated Navigation Structure (5 Groups, 29 Entries)
- **Workspace (9)**: `Dashboard`, `Create Call`, `Tickets`, `Today`, `Call Planner`, `My Jobs`, `Service Reports`, `Blockers`, `Feedback`
- **Masters (5)**: `Customers`, `Contacts`, `Sites`, `Assets`, `AMC Contracts`
- **Workforce (4)**: `Engineers & Skills`, `Service Zones`, `Live Map`, `Field Attendance & Lystloc`
- **Configuration (5)**: `Ticket Categories`, `Diagnostic Questions`, `SLA & Business Hours`, `Rate Card & GST`, `Dropdown Options`
- **Management (6)**: `Travel Allowance`, `Reports & Analytics`, `Users & Roles`, `Audit History`, `Integration Status`, `Settings`

## 2. Consolidated Modules & Compatibility Routing
- `FSM Dashboard` -> `Dashboard` (`native-dashboard`)
- `Native Tickets` + `All Tickets` -> `Tickets` (`native-tickets` with `Tickets Workspace` and `All Tickets & Drafts` tabs)
- `New Native Ticket` -> `Create Call` (`new-call`)
- `Legacy AMC` -> `AMC Contracts` (`amc-contracts`)
- `Legacy Agents` -> `Engineers & Skills` (`engineers`)
- `Legacy CSV Reports` -> `Reports & Analytics` (`native-reports`, preserving `/api/reports/export.csv`)
- Removed duplicate `Management -> Service Reports` entry; retained one role-based `Service Reports` module (`service-reports`).
- Preserved `VIEW_COMPAT_REDIRECTS` in [App.tsx](file:///C:/helpdesk-pro-pern/src/client/App.tsx) so legacy internal references resolve cleanly.

## 3. Role-Based Sidebar & Backend Enforcement
- **Engineer**: Sees `My Jobs` and `Service Reports` only; backend `reportScope` restricts FSRs to assigned calls.
- **Director**: Read-only monitoring including `Reports & Analytics` (`native-reports`) and `Service Reports` (`GET` list/detail/evidence/PDF only; write/approve mutations remain blocked).
- **Coordinator / Manager / Admin**: Full authorized operational and review access per 6-role RBAC.
