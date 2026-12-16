# Create Call Pricing Integration Report (`2026-12-16`)

## 1. Pricing Resolution & Enforcement ([createCallRoutes.ts](file:///C:/helpdesk-pro-pern/src/server/routes/createCallRoutes.ts), [NewCallView.tsx](file:///C:/helpdesk-pro-pern/src/client/views/NewCallView.tsx))
- **Configured Prices (`configured`)**: Selecting a Service or Part with an active `ChargeRate` (matched by `itemCode` or `name`) automatically populates its configured `rate`, `unit`, and `taxRate` (falling back to `default_tax_rate` when item `taxRate` is null).
- **Explicitly Authorized Zero-Price (`zero_authorized`)**: Items with `rate === 0` and `isZeroAuthorized === true` display `Zero Authorized` and are permitted on Chargeable calls.
- **Missing Prices (`missing`)**: Items without an active configured `ChargeRate` display `Price not configured` in the combobox and `Price Missing` on the line item, plus a `Pricing Attention Required` warning banner.
  - **Chargeable Calls**: Finalization (`mode: 'create'`) is rejected (`400`) if any line item has `pricingStatus === 'missing'` and no authorized override.
  - **Drafts (`mode: 'draft'`)**: Always permitted even when pricing is unresolved.
  - **AMC / Warranty Calls**: Permitted to finalize under existing AMC/Warranty coverage rules.
- **Authorized Price Overrides (`manual_override`)**:
  - Modifying a line item's rate away from its catalog rate (or entering a manual rate on an unpriced item) requires `masters:write` / `admin:write` / `*` (`403` for unauthorized users such as `support_agent`) and a non-empty `overrideReason` (`400` if omitted), and records an `AuditEvent` (`create_call.price_override`).

## 2. Exact Verification Results (`test:pricing`)
- Zero rate without `isZeroAuthorized`: `400` (rejected)
- Unauthorized `POST /api/rate-card` (`support_agent`): `403` (rejected)
- Cross-branch `GET /api/rate-card`: `403` (rejected)
- Duplicate `itemCode` on `POST /api/rate-card`: `409` (rejected)
- Draft with missing price: `200` (allowed)
- Chargeable `Create Call` with missing price: `400` (rejected)
- AMC-covered `Create Call` with missing price: `201` (allowed)
- Unauthorized price override (`support_agent`): `403` (rejected)
- Authorized price override without reason (`admin`): `400` (rejected)
- Authorized price override with reason (`admin`): `201` + `AuditEvent` (`create_call.price_override`)
- **Screenshots**: [02-create-call-pricing-warning.png](file:///C:/helpdesk-pro-pern/reports/ui-repair/screenshots/rate-card-pricing/02-create-call-pricing-warning.png), [03-create-call-pricing-mobile.png](file:///C:/helpdesk-pro-pern/reports/ui-repair/screenshots/rate-card-pricing/03-create-call-pricing-mobile.png).
