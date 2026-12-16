# Rate Card Verification Report (`2026-12-16`)

## 1. Executive Summary
- **Status**: Verified (`test:pricing` + `27/27` automated suites + live dev verification pass).
- **Live ERPNext Pricing Probe (GET-only)**:
  - `GET /api/resource/Price List`: `HTTP 200` (`2` price lists found).
  - `GET /api/resource/Item Price`: **`HTTP 403 PermissionError`** — the authorized ERPNext API user does not have read permission on `Item Price`.
  - `GET /api/resource/Item` (`standard_rate`): `HTTP 200`, `0` non-zero `standard_rate` values in sampled records.
- **Policy Compliance**: No dummy prices were invented or inserted into `helpdesk_pro_pern`. All unpriced ERPNext `SERVICE` (`9`) and `Parts` (`521`) items remain explicitly marked `Price not configured` / `Price Missing` until configured by an authorized user in Rate Card Management.

## 2. Schema & Migration (`202612160004_rate_card_pricing_rules`)
Deployed additively to `helpdesk_pro_pern` and `helpdesk_pro_pern_test` (`13` migrations):
- `ChargeRate`: added `item_code` (`VARCHAR(191)`, indexed), `tax_rate` (`DECIMAL(5,2)`), `is_zero_authorized` (`BOOLEAN DEFAULT false`), and `updated_by` (`BIGINT`).
- `TicketLineItem`: added `pricing_status` (`VARCHAR(24) DEFAULT 'configured'`) and `override_reason` (`VARCHAR(500) DEFAULT ''`).

## 3. Rate Card Management Enhancements
- **Backend ([phase2Calls.ts](file:///C:/helpdesk-pro-pern/src/server/routes/phase2Calls.ts))**:
  - `GET /api/rate-card`: returns configured `ChargeRate` items, `defaultTaxRate`, and `catalogItems` (all active non-deleted `ErpnextItem` records with `hasConfiguredRate` indicator).
  - `POST /api/rate-card` & `PUT /api/rate-card/:id`: validates `rate === 0` requires `isZeroAuthorized === true` (`400`), prevents duplicate `name` or `itemCode` (`409`), enforces `masters:write` & branch isolation (`403`), and logs `AuditEvent` (`rate_card.create`, `rate_card.update`, `rate_card.tax_rate_update`).
- **Frontend ([Phase2CallsViews.tsx](file:///C:/helpdesk-pro-pern/src/client/views/Phase2CallsViews.tsx))**:
  - Added searchable `SearchableCombobox` (`#rc-catalog-item`) to link ERPNext Services or Spare Parts directly when creating/editing Rate Card entries.
  - Added `GST % (Optional)`, `Authorize ₹0.00 (Explicit Zero-Price Item)` checkbox, `Zero Authorized` badge, table filter, inline `Edit`, and `Activate`/`Deactivate` actions.
- **Screenshot**: [01-rate-card-desktop.png](file:///C:/helpdesk-pro-pern/reports/ui-repair/screenshots/rate-card-pricing/01-rate-card-desktop.png).
