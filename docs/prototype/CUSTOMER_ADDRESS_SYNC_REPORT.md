# ERPNext Customer Address Synchronization & Auto-Population Report

**Date**: 2026-12-17  
**Branch**: `prototype/independent-fsm-postgresql`  
**Database**: `helpdesk_pro_pern` (PostgreSQL 18, Prisma 7, 16 migrations, 82 tables)  
**ERPNext Mode**: `ERPNEXT_MODE=live-readonly` (`GET`-only, `ERPNEXT_LIVE_AUTHORIZED=true`)

---

## 1. Root Cause Identified (Empirically Proven)

1. **Missing ERPNext `Address` DocType Synchronization**:
   - Live ERPNext `Customer` records (including `"Graphic Era Hill University"`) have `primary_address: null` and `customer_primary_address: null`.
   - Their actual addresses live in ERPNext's `Address` DocType linked to `Customer` via the `Dynamic Link` child table (`link_doctype = 'Customer'`).
   - Previously, `erpnextSyncService.ts` only copied `Customer.primary_address` into `Customer.defaultAddressText` (`372/851` customers had text, `479/851` had `null`, and only `1` `Site` existed).
2. **Incomplete `customer-context` API**:
   - `GET /api/create-call/customer-context/:customerId` returned `contacts`, `sites`, `assets`, and `contracts` without structured `CustomerAddress` records, designated `billingAddress` / `serviceAddress`, `serviceAddressSource`, `recommendedZone`, or `recommendedPlaceOfSupply`.
3. **Zone Resolution Against Seeded `ServiceZone` Rows**:
   - Seeded `ServiceZone` rows in `helpdesk_pro_pern` (`Dehradun`, `Rishikesh-Haridwar`, `Kumaon`, `Delhi NCR`, `Mumbai`, `Gujarat`, `Other`) had `state: null` and `cities: []`, so `resolveZoneName(city, state)` returned `null` until `resolveServiceZoneName` in `src/server/services/zoneResolver.ts` added `zoneName` token fallback.
4. **Create Call Form Defaults & Auto-Population (`NewCallView.tsx`)**:
   - `placeOfSupply` was hardcoded to `useState('Uttarakhand')` instead of `''` (`-- Select Place of Supply --`).
   - `autoCoverage` defaulted to `'Chargeable'` before asset/site/category selection instead of `'Pending'` (`Pending Selection`).
   - Form state did not auto-populate Billing Address, Service Address, Territory/Service Zone, or Place of Supply from `customer-context`, nor guard against stale async responses or manual dirty overrides.

---

## 2. Implemented Changes

- **Schema & Migration (`202612170001_customer_addresses_and_sites_sync`)**:
  - Added `CustomerAddress` model (`@@unique([branchId, customerId, erpnextAddressId])`, `@@index([branchId, customerId, disabled])`) with `addressTitle`, `addressType`, `addressLine1`, `addressLine2`, `city`, `state`, `pincode`, `country`, `formattedAddress`, `isPrimary`, `isShipping`, `disabled`, `lastSyncedAt`.
  - Extended `Site` with `erpnextAddressId`, `addressType`, `lastSyncedAt`, and `@@unique([branchId, customerId, erpnextAddressId])`.
- **ERPNext Client (`src/server/integrations/erpnextClient.ts`)**:
  - Added `'Address'` to `ErpNextDocType`, `ErpNextAddressRecord`, `DOCTYPE_FIELDS.Address` (with `` `tabDynamic Link`.link_name `` and `/api/resource/Address/:name` fallback), `['Dynamic Link', 'link_doctype', '=', 'Customer']` filter, and simulated addresses.
- **Sync Service & Shared Zone Resolver (`src/server/services/erpnextSyncService.ts`, `src/server/services/zoneResolver.ts`)**:
  - Added `'erpnext_addresses'` stream to `syncErpNextStream` and `syncAllErpNextMasters` (run right after `erpnext_customers`).
  - Upserts `CustomerAddress`, backfills `Customer.defaultAddressText`, `defaultBillingAddressId`, and `defaultServiceAddressId` without overwriting existing non-empty values, and creates/links `Site` records for valid 6-digit Indian PIN + zoned addresses without fabricating GPS (`bd82e08`).
- **Create Call API & UI (`src/server/routes/createCallRoutes.ts`, `src/client/views/NewCallView.tsx`, `src/client/views/MastersViews.tsx`)**:
  - `GET /api/create-call/customer-context/:customerId` returns `addresses`, `serviceZones`, `primaryAddress`, `billingAddress`, `serviceAddress`, `serviceAddressSource`, `recommendedZone`, and `recommendedPlaceOfSupply`.
  - `NewCallView.tsx` clears incompatible fields on company switch, prevents stale overwrites, preserves manual edits, defaults `placeOfSupply` to `''`, shows `Pending Selection` until coverage inputs exist, and provides searchable Billing & Service Address comboboxes.
  - `CustomersView` (`MastersViews.tsx`) displays synced `ERPNext Addresses` in the customer detail panel.

---

## 3. Live Read-Only Verification Results (`helpdesk_pro_pern`)

- **Idempotent Sync Runs**:
  - Run 1 (`syncLogId: 184`): `recordsFetched: 542`, `createdCount: 542`, `updatedCount: 0`, `skippedCount: 0`, `failedCount: 0`, `pagesFetched: 3`.
  - Run 2 (`syncLogId: 185`): `recordsFetched: 542`, `createdCount: 0`, `updatedCount: 542`, `skippedCount: 0`, `failedCount: 0`, `pagesFetched: 3`.
  - Post-zone-resolver re-sync (`syncLogId: 196` & `197`): `recordsFetched: 542`, `updatedCount: 542`, `skippedCount: 0`, `failedCount: 0`.
- **851-Customer Audit**:
  - Total active customers: **851**
  - Customers with `CustomerAddress` rows: **514** (up from 0; **542** address rows, **0** disabled)
  - Customers with `defaultAddressText`: **517** (up from 372)
  - Customers with Billing / Primary / Shipping addresses: **513** billing, **98** primary, **91** shipping/service, **23** multi-address, **334** without any address in ERPNext
  - Customers with synced `Site`: **357** (**382** total `Site` rows, up from 1, all with `latitude: null, longitude: null`)
  - **Graphic Era Hill University** (`id: 833`): `defaultBillingAddressId: "Graphic Era Hill University-Billing"`, `hasDefaultText: true`, address `Dehradun, Uttarakhand 248002`, site `"Billing - Dehradun"` (`zone: "Dehradun"`, `state: "Uttarakhand"`).

---

## 4. Remaining 337 Customers & 382 Sites Completeness Audit (2026-12-17)

- **337 Customers Without `CustomerAddress` Rows** (out of `851` active local customers):
  - **334** ERPNext customers genuinely have **no** `Address` DocType record and **no** `primary_address` / `customer_primary_address` configured in ERPNext (`missingHasPrimaryRefInErp: 0`, `missingDisabledInErp: 0`).
  - **3** local customers do not exist in ERPNext (`missingNotInErp: 3`) and already retain local `defaultAddressText`.
  - Unfiltered ERPNext `Address` query returned `868` rows (`865` unique Address names): `542` linked to `Customer` (**100% synced** into `CustomerAddress`), `326` linked to `Supplier` (`292`), `Lead` (`12`), `Company` (`3`), `Prospect` (`1`), or unlinked (`18`). Zero pagination, filtering, or permission defects were found.
- **382 `Site` Records Audit**:
  - `1` native site with GPS + `381` ERPNext-synced sites (`378` `Billing`, `3` `Shipping`), all `381` with `latitude: null, longitude: null` (zero fabricated GPS).
  - Zone distribution: `Dehradun` (`284`), `Rishikesh-Haridwar` (`84`), `Delhi NCR` (`10`), `Mumbai` (`3`), `Gujarat` (`1`).
  - `SitesView` (`MastersViews.tsx`) updated to badge `Billing Address` vs `Shipping`/`Site` and display `Location not configured` when GPS is `null`; `NewCallView.tsx` displays a clear notice when a customer has no configured address/site, and `ConfigAndWorkforceViews.tsx` / `NewCallView.tsx` invalidate customer, site, and customer-context queries after sync/refresh.
- **Verification**: `npm run typecheck`, `npx prisma validate`, `npm run build` (`2289` modules), `npm audit --omit=dev` (`0` vulns), `npm audit` (`0` vulns), and **28/28 automated suites (`46/46` tests)** passed sequentially against `helpdesk_pro_pern_test` (`0` failed, `0` skipped, `4m23s`). Live browser screenshot `reports/ui-repair/screenshots/address-sync/01-initial-pending.png` confirmed `Pending Selection` coverage and `-- Select Place of Supply --` on `http://localhost:5173/`.
