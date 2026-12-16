# HelpDesk Pro — Known Issues, Gated Integrations & Approval Requirements

**Date**: 2026-12-16

1. **Formal Company Approval Pending (`Q1–Q14`)**: Prototype remains non-production (`prototype/independent-fsm-postgresql`); do not deploy to staging or production until formal approval is granted.
2. **Permanent Ticket Closure (`Q12`)**: Closed tickets remain permanently closed (`trg_prevent_closed_ticket_reopen`). Upstream 7-day ticket reopening remains blocked/unimplemented without explicit approval.
3. **External Integrations Gated (Disabled / Simulated)**:
   - `ZOHO_ENABLED`: Permanently removed; Zoho FSM is not present.
   - `LYSTLOC_MODE=simulated`: Live employee GPS tracking via external Lystloc remains disabled pending authorization.
   - `MAPS_ROUTING_ENABLED=false`: External OSRM road-routing remains disabled; distances use haversine/straight-line estimation and are explicitly labeled as estimates.
   - `DYNAMIC_ROLES_ENABLED=false`: Custom role runtime override remains disabled pending approval.
   - `EMAIL_MODE=simulated` / `WHATSAPP_MODE=simulated` / `MS365_ENABLED=false` / `TELEGRAM_MODE=simulated` / `SMS_MODE=simulated`: Outbound Email (SMTP / Microsoft Graph), WhatsApp, Telegram, and SMS deliveries are logged locally as simulated/opened without contacting external providers.
4. **ERPNext Read-Only Scope**: `ERPNEXT_MODE=live-readonly` (`ERPNEXT_LIVE_AUTHORIZED=true`) is strictly GET-only; live ERPNext employee visibility remains limited to records permitted by the configured ERPNext API token.
5. **Browser Zoom Matrix**: `100%`, `125%`, and `150%` browser zoom were verified on Chromium; Firefox and WebKit were verified at `100%` zoom across `390x844`, `960x980`, and `1440x900`.
