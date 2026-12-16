# HelpDesk Pro — UI Layout Repair & Responsive Verification Report

**Date**: 2026-12-10  
**Branch**: `prototype/independent-fsm-postgresql`  
**Upstream Status**: `UP_TO_DATE` at `3214c08` (`NEW_COMMITS=0`)

## 1. Root Causes of the Broken Layout
1. **Collapsed Sidebar Text & Truncated 2-Letter Labels (`src/client/components/AppShell.tsx`)**: Collapsed desktop mode rendered `HelpDesk Pro` without hiding the title text (causing it to overflow over `Independent FSM Dashboard`) and rendered two-letter text slices (`FS`, `Na`, `Ne`, etc.) instead of icons.
2. **Unlayered `.hd-btn` CSS Override (`src/client/styles/theme.css`)**: `.hd-btn { display: inline-flex; }` sat outside `@layer components`, overriding Tailwind v4 utility classes such as `hidden md:inline-flex` so the desktop `Collapse` button leaked into the mobile `390x844` header.
3. **Missing `branchName` on Auth Grants (`src/server/auth.ts`, `src/server/routes/authRoutes.ts`)**: `/api/auth/login` and `/api/auth/me` returned `branchId` and `branchCode` without `branchName`, leaving the Active Branch dropdown displaying fallback/blank labels.
4. **Viewport-Based Dashboard Grid (`src/client/views/NativeTicketsViews.tsx`)**: `NativeDashboardView` used `lg:grid-cols-4`, squeezing 4 KPI cards at `1024px` with an expanded sidebar, and lacked `Skeleton` loading and `ErrorState` handling.

## 2. Files Modified
- `package.json` & `package-lock.json`: Added `lucide-react` and `"test:uiLayout"`.
- `src/client/styles/theme.css`: Moved `.hd-card`, `.hd-input`, `.hd-select`, `.hd-textarea`, `.hd-btn`, `.hd-btn-primary`, and `.hd-btn-danger` into `@layer components`.
- `src/server/auth.ts` & `src/server/routes/authRoutes.ts`: Added `formatBranchName` and populated `branchCode` / `branchName` on `BranchGrantContext` and auth responses.
- `src/client/components/AppShell.tsx`: Replaced truncated text with `lucide-react` icons across all 32 navigation items, added `useIsDesktopMd()` + `68px` icon-only collapsed desktop mode (`260px` expanded), responsive mobile drawer with body scroll lock + Escape/backdrop dismissal, centered `HP`/avatar in collapsed mode, responsive header, and `@container` main layout (`min-w-0`).
- `src/client/views/NativeTicketsViews.tsx`: Added `Skeleton`, `ErrorState`, responsive KPI grid (`sm:grid-cols-2 xl:grid-cols-4`), `STATUS_DOT` indicators across all 9 statuses, and wrapping activity rows.
- `tests/uiLayoutRegression.pg.test.ts`: Added comprehensive Playwright multi-viewport, cross-browser, and zoom layout regression suite (`before` and `after` screenshot capture).

## 3. Verification Results
- **TypeScript**: `npm run typecheck` — **PASS**.
- **Prisma**: `npx prisma validate` — **PASS**.
- **Production Build**: `npm run build` (`vite build`) — **PASS**.
- **Security Audit**: `npm audit --omit=dev` — **0 vulnerabilities**.
- **Automated Regression**: **23/23 suites passed** (`test:uiLayout`, `test:uiShell`, `test:audit`, `test:migration`, `test:server`, `test:diagnostics`, `test:pg`, `test:stageA`–`test:stageE1`, `test:refIntegration`, `test:customRoles`, `test:phase2`, `test:phase2:browser`, `test:auth`, `test:api`, `test:e2e`, `test:secperf`, `test:erpnextSync`, `test:maps`).
- **Responsive & Cross-Browser Matrix (`tests/uiLayoutRegression.pg.test.ts`)**:
  - Tested all 10 viewports (`360x800`, `390x844`, `430x932`, `768x1024`, `960x980`, `1024x768`, `1280x720`, `1366x768`, `1440x900`, `1920x1080`) on Chromium, plus `390x844`, `960x980`, and `1440x900` on Firefox and WebKit, and `100%`, `125%`, `150%` zoom.
  - Verified zero horizontal overflow (`scrollWidth <= innerWidth`), zero sidebar/header/main bounding-box overlap, hidden labels in collapsed desktop mode, persisted collapse state across reload, mobile drawer open/close, and `HQ Dehradun` Active Branch display.

## 4. Before & After Screenshots
- **Before**: `reports/ui-repair/screenshots/before/` (`dashboard-expanded.png`, `dashboard-collapsed.png`, `dashboard-960x980.png`, `dashboard-tablet.png`, `dashboard-mobile.png`, `mobile-drawer.png`)
- **After**: `reports/ui-repair/screenshots/after/` (`dashboard-expanded.png`, `dashboard-collapsed.png`, `dashboard-960x980.png`, `dashboard-tablet.png`, `dashboard-mobile.png`, `mobile-drawer.png`, `customers.png`, `assets-quicksite.png`, `zone-master.png`, `live-map.png`, `sites-osm.png`, `erpnext-status.png`)

## 5. OpenStreetMap + Leaflet Integration (`8979d67` Parity)
- Installed `leaflet@^1.9.4` and `@types/leaflet@^1.9.23` (0 vulnerabilities, matching upstream `8979d67`).
- Built `OsmMapView` and `OsmPinPicker` in `src/client/components/maps/OsmMap.tsx` using OpenStreetMap tiles (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, `maxZoom: 19`), mandatory OpenStreetMap attribution, `#0f6e56` geofence circles, GPS trail polylines, click-to-select coordinates, and `ResizeObserver`/`IntersectionObserver` `invalidateSize()` handling across sidebar collapse/expand, tabs, and modals.
- Integrated interactive OpenStreetMap views into `LiveMapView`, `TravelAllowanceView` (office coordinate picker), `SitesView`, `AssetsView` Quick Site, `Phase2CallsViews` (Service Call detail modal with On the Way, Reached Site, Customer Track Link, and site geofence map), and public `/l/:token` + `/t/:token` routes (`PublicMapsViews.tsx` + SPA fallback in `src/server/app.ts`), clearly distinguishing estimated GPS/straight distances from external road routing (`MAPS_ROUTING_ENABLED=false`, `LYSTLOC_MODE=simulated`).
