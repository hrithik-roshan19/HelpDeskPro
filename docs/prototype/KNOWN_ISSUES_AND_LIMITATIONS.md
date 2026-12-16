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

- **Lystloc Engineer Mapping & Webhook Secret**: Live read-only `POST https://api.lystloc.com/v1.1/checkins/day` is verified (`HTTP 200`, `11` employees), but the `3` local DB engineers (`lystlocId: null`) remain unmapped because none match the 11 Lystloc names and auto-matching by name is prohibited. Inbound Lystloc webhook push remains gated behind per-branch webhook keys if enabled later.
- **ERPNext Rate Card / Pricing Data**: ERPNext `Item Price` returns `HTTP 403 PermissionError` for the configured token and `Item.standard_rate` was `0` in sampled items; the development database (`helpdesk_pro_pern`) has `0` active `ChargeRate` records pending business pricing input.
- **Create Call Legacy Note**: The development API runs on `127.0.0.1:3002` via `.env.development.local` (`HELPDESK_DEV_API_PORT=3002`) proxied cleanly by Vite on `http://localhost:5173`; all 28 suites use `helpdesk_pro_pern_test` and simulated modes (`ERPNEXT_MODE=simulated`, `LYSTLOC_MODE=simulated`).
- **Remaining Disabled / Deferred Items**: Formal company approval (`Q1–Q14`), `Q12` permanent ticket closure (`trg_prevent_closed_ticket_reopen`), dynamic performance threshold settings (`PerformanceSettings`), historical inferred arrival backfill, `DYNAMIC_ROLES_ENABLED=false`, `MAPS_ROUTING_ENABLED=false`, and external Email/MS365/WhatsApp/SMS/Telegram sends remain disabled/simulated.
