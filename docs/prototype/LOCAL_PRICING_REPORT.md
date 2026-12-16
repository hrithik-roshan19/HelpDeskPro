# HelpDesk Pro — Local Pricing Verification Report

**Date**: 2026-12-16  
**Branch**: `prototype/independent-fsm-postgresql`

## 1. Architecture & Policy
- HelpDesk Pro manages service, visiting, and spare part pricing independently via local PostgreSQL models:
  - `ChargeRate` (`lineType`, `itemCode`, `name`, `unit`, `rate`, `taxRate`, `isZeroAuthorized`, `isActive`)
  - `PriceBook` (`name`, `isDefault`, `effectiveFrom`, `effectiveTo`, `isActive`)
  - `AppSetting` (`default_tax_rate = "18"` verified in `helpdesk_pro_pern`, with no hardcoded fallback in `createCallRoutes.ts`)
  - `ErpnextItem` (`555` synchronized items; ERPNext sync never overwrites local `ChargeRate` or `PriceBook` prices).
- ERPNext `Item Price` and Selling `Price List` APIs are **not queried** and are no longer required.
- `GET /api/integrations/status` and `IntegrationsStatusView` (`ConfigAndWorkforceViews.tsx`) display **Local Pricing Enabled** (`Rate Card & Price Book — ERPNext pricing sync off`).

## 2. Verified Behavior (`test:pricing` & `test:createCall`)
- **Coverage Precedence**: Valid Warranty -> Active AMC -> Chargeable Service (`ChargeRate` / `PriceBook`).
- **Missing Price Handling**: Unconfigured items show `Price not configured` (`pricingStatus: 'missing'`), allow saving drafts (`mode: 'draft'`), and block finalization of chargeable calls (`400 BadRequestError`) without silently substituting `₹0.00` unless `isZeroAuthorized = true`.
- **Overrides & Audit**: Manual price overrides require authorization + mandatory reason and write `create_call.price_override` to `AuditEvent`.
- **Server-Side Totals**: `POST /api/create-call/preview-totals` and `POST /api/create-call` recalculate integer paise totals server-side and persist historical `TicketLineItem` price snapshots.
- **Current Development Data**: `0` active `ChargeRate` records in `helpdesk_pro_pern` pending business rate entry; no dummy rates were inserted.
