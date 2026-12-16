# HelpDesk Pro — Known Issues, Gated Integrations & Approval Requirements

**Date**: 2026-12-16

1. **Formal Company Approval Pending (`Q1–Q14`)**: Prototype remains non-production (`prototype/independent-fsm-postgresql`); do not deploy to staging or production until formal approval is granted.
2. **Permanent Ticket Closure (`Q12`)**: Closed tickets remain permanently closed (`trg_prevent_closed_ticket_reopen`). Upstream 7-day ticket reopening remains blocked/unimplemented without explicit approval.
3. **External Integrations Gated (Disabled / Simulated)**:
   - `ZOHO_ENABLED`: Permanently removed; Zoho FSM is not present.
   - `LYSTLOC_MODE=live-readonly`: Live read-only `POST https://api.lystloc.com/v1.1/checkins/day` verified (`11` employees), while `3` local DB engineers remain unmapped (`lystlocId: null`) pending admin confirmation; automated tests force `LYSTLOC_MODE=simulated`.
   - `MAPS_ROUTING_ENABLED=false`: External OSRM road-routing remains disabled; distances use haversine/straight-line estimation and are explicitly labeled as estimates.
   - `DYNAMIC_ROLES_ENABLED=false`: Custom role runtime override remains disabled pending approval.
   - `EMAIL_MODE=simulated` / `WHATSAPP_MODE=simulated` / `MS365_ENABLED=false` / `TELEGRAM_MODE=simulated` / `SMS_MODE=simulated`: Outbound Email (SMTP / Microsoft Graph), WhatsApp, Telegram, and SMS deliveries are logged locally as simulated/opened without contacting external providers.
4. **ERPNext Read-Only Scope**: `ERPNEXT_MODE=live-readonly` (`ERPNEXT_LIVE_AUTHORIZED=true`) is strictly GET-only; live ERPNext employee visibility remains limited to records permitted by the configured ERPNext API token.
5. **Browser Zoom Matrix**: `100%`, `125%`, and `150%` browser zoom were verified on Chromium; Firefox and WebKit were verified at `100%` zoom across `390x844`, `960x980`, and `1440x900`.

## Current limitations | 16 December 2026 (Updated)

- **Lystloc Engineer Mapping & Live Provider Endpoints**: `v1.1/checkins/day` is verified (`HTTP 200`, `11` employees), while `v1.0/get/lt_record` (`Invalid Input` across all `a210c72` request shapes and all `11` `emp_id`s) and `v1.1/get/customer_details` (`Your API key do not match`) remain blocked by provider key/endpoint permissions. Local DB engineers (`Amit Rawat`, `Atul Kumar  Singh`, `Suresh Negi`) remain unmapped (`lystlocId: null`) pending explicit admin confirmation.
- **Local Pricing & Rate Card Data**: HelpDesk Pro manages pricing locally via `ChargeRate`, `PriceBook`, and `AppSetting` (`default_tax_rate = "18"`); ERPNext `Item Price` / `Price List` permissions are no longer required (`Local Pricing Enabled` shown in Integration Status). `helpdesk_pro_pern` has `0` active `ChargeRate` records pending business rate entry.
- **Tracking Governance Defaults**: Default GPS retention (`LYSTLOC_RETENTION_DAYS=90`) and working hours (`Mon–Sat 09:15–18:15 IST`, derived from Q2 `09:30–18:00` + 15m field buffer, `LYSTLOC_WORKING_HOURS_ONLY`) remain configurable and do not constitute formal company approval (`Q1–Q14` pending).
- **Remaining Disabled / Deferred Items**: Formal company approval (`Q1–Q14`), `Q12` permanent ticket closure (`trg_prevent_closed_ticket_reopen`), dynamic performance threshold settings (`PerformanceSettings`), historical inferred arrival backfill, `DYNAMIC_ROLES_ENABLED=false`, `MAPS_ROUTING_ENABLED=false`, and external Email/MS365/WhatsApp/SMS/Telegram sends remain disabled/simulated.
