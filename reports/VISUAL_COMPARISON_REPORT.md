# HelpDesk Pro — Side-by-Side Visual Comparison Report

**Date**: 2026-12-18  
**Upstream Reference**: `C:\helpdesk-reference-upstream` (`origin/main` @ `76c29dc`), executed in an isolated disposable copy on `http://127.0.0.1:3099/` against `helpdesk_pro_pern_shadow` (cleaned up after capture).  
**Target Application**: `C:\helpdesk-pro-pern` (`prototype/independent-fsm-postgresql`)

## 1. Side-by-Side Screenshot Evidence
- **Upstream Screenshots**: `reports/visual-comparison/upstream/` (`00-login.png` through `14-home-390.png`)
- **Target Screenshots**: `reports/visual-comparison/target/` (`01-home-1440.png`, `02-tickets-1440.png`, `03-planner-1440.png`, `04-customers-1440.png`, `13-home-768.png`, `14-home-390.png`)

## 2. Visual Parity & Intentional Differences
| Area | Upstream Reference | Target Implementation | Status |
|---|---|---|---|
| **Color Theme** | Blue (`#1d5fbf` accent, `#101a33` sidebar) | Emerald green (`#0f6e56` accent, `#0b241d` dark-emerald sidebar) | **Intentional Theme Difference** |
| **Sidebar Catalogue** | 16 items across 4 groups + Settings | 29 consolidated items across 5 groups (`Workspace` 9, `Masters` 5, `Workforce` 4, `Configuration` 5, `Management` 6) | **Intentional Approved Structure** |
| **Topbar & Header** | Breadcrumb, Search, `+ New`, Bell, Account | Breadcrumb (`Group / View`), Branch selector, `+ New` Quick Create, Search `Ctrl+K`, Alerts | **Aligned** |
| **Typography & Surfaces** | `14.5px`, `#f5f7fa` canvas, `10px` cards, `6px` inputs/buttons, `#f8fafc` table headers | Matching tokens in [theme.css](file:///C:/helpdesk-pro-pern/src/client/styles/theme.css) | **Aligned** |
| **Responsive Viewports** | `1440x900`, `768x1024`, `390x844` | Verified zero horizontal overflow and readable topbar (`min-w-[140px]`) at `1440x900`, `768x1024`, `390x844`, and `320x568` | **Verified** |
| **Digital FSR** | Upstream 7-step wizard | Target custom Digital Field Service Report (`FieldServiceReport*` + portable `NotoSans` PDF) | **Intentional Custom Exception** |
