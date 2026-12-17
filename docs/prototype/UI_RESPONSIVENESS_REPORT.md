# HelpDesk Pro — UI & Responsive Verification Report

## 2026-12-17 | PERN prototype update

See the [employee access screenshots](../../reports/auth-ui/README.md) and [FSR list and modal](../../reports/fsr/README.md) for the new screens.

## Earlier verification

**Date**: 2026-12-16  
**Suites**: `test:uiLayout`, `test:uiShell`, `test:stageD`, `test:stageE`, `test:stageE1`, `test:maps`, `test:finalQa`

## 1. Layout Fixes Verified
- **Sidebar**: Expanded (`260px`) with `lucide-react` icons, bold collapsible section headers, fixed user initials profile footer (`fullName` + formatted role), and collapsed desktop icon-only mode (`68px`, centered `HP`/avatar, zero truncated `FS`/`Na` text, zero logo/title overlap, persisted `hd_sidebar_collapsed`).
- **Mobile Drawer**: Independent off-canvas drawer with hamburger trigger, Escape/backdrop dismissal, body scroll lock, and `@layer components` `.hd-btn` scoping so desktop `Collapse` button never leaks onto mobile.
- **Top Header**: Non-blank Active Branch selector (`branchName` / `branchCode`), global search (`Ctrl+K`), notification bell, and responsive title truncation.
- **OpenStreetMap Sizing**: `ResizeObserver`, `IntersectionObserver`, and delayed `invalidateSize()` keep `.leaflet-container` properly sized during sidebar collapse/expand, modal open, and viewport changes.

## 2. Viewport & Cross-Browser Matrix

| Viewport | Browser(s) | Tested Scope | Overflow | Status |
|---|---|---|---|---|
| `320 × 568` | Chromium | Dashboard, mobile header, Active Branch, KPI stack (`test:finalQa`) | None | **PASS** |
| `360 × 800` | Chromium | Dashboard, mobile drawer, header (`test:uiLayout`) | None | **PASS** |
| `390 × 844` | Chromium, Firefox, WebKit | Dashboard, mobile drawer open/close, escape dismissal (`test:uiLayout`) | None | **PASS** |
| `430 × 932` | Chromium | Dashboard, public `/t/:token` mobile tracking map (`test:uiLayout`, `test:maps`) | None | **PASS** |
| `768 × 1024` | Chromium | Tablet dashboard & Live Map (`OsmMapView`) (`test:uiLayout`, `test:finalQa`) | None | **PASS** |
| `960 × 980` | Chromium, Firefox, WebKit | 2-column KPI & 9-status grid (`test:uiLayout`) | None | **PASS** |
| `1024 × 768` | Chromium | Desktop shell & expanded sidebar (`test:uiLayout`) | None | **PASS** |
| `1280 × 720` | Chromium | Desktop shell & dashboard (`test:uiLayout`) | None | **PASS** |
| `1366 × 768` | Chromium | Desktop shell & dashboard (`test:uiLayout`) | None | **PASS** |
| `1440 × 900` | Chromium, Firefox, WebKit | All 32 modules crawl, expanded/collapsed sidebar, reload persistence, zoom `100%`/`125%`/`150%` (`test:uiLayout`, `test:finalQa`) | None | **PASS** |
| `1920 × 1080` | Chromium | Full desktop dashboard (`test:uiLayout`) | None | **PASS** |

*Note*: Browser zoom (`100%`, `125%`, `150%`) was tested on Chromium (`test:uiLayout`); Firefox and WebKit were tested at `100%` zoom across `390x844`, `960x980`, and `1440x900`.

## 3. Screenshot Evidence
- `reports/ui-repair/screenshots/before/` (pre-repair baseline)
- `reports/ui-repair/screenshots/after/` (`dashboard-expanded.png`, `dashboard-collapsed.png`, `dashboard-960x980.png`, `dashboard-tablet.png`, `dashboard-mobile.png`, `mobile-drawer.png`, `dashboard-operations.png`, `customer-comms-sidebar.png`, `customers.png`, `assets-quicksite.png`, `zone-master.png`, `live-map.png`, `sites-osm.png`, `erpnext-status.png`)
- `reports/ui-repair/screenshots/qa-final/` (`desktop-1440-dashboard.png`, `mobile-320-dashboard.png`, `tablet-768-livemap.png`)

## Current viewport verification | 16 December 2026

| Width | Height | Signed-in Chrome page overflow | Create Call action inside viewport |
|---:|---:|---|---|
|360|800|None|Yes|
|390|844|None|Yes|
|768|1024|None|Yes|
|960|980|None|Yes|
|1024|768|None|Yes|
|1280|720|None|Yes|
|1440|900|None|Yes|
|1920|1080|None|Yes|

The checks used Chrome DevTools viewport emulation. Synthetic Playwright coverage uses installed Chrome, Firefox and WebKit. A screenshot contact sheet exposed transient notifications covering the sticky action bar. Notifications now sit above the form with pointer events disabled. The form retains bottom padding. A sidebar transition could still be 72.296875 pixels wide after a fixed 220 ms wait. The test now waits for the original 72 pixel limit and still asserts layout, icons and persistence. Visual review covered representative captures, not every control at every zoom.
