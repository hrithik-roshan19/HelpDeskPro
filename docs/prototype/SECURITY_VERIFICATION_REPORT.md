

## 2026-12-17 | PERN prototype update

[Employee security review](../../reports/auth-ui/README.md): server-validated versioned bearer sessions, single-use invitation/reset links, mandatory password change, last-admin protection, branch checks and owner restrictions. The current system has no per-device session list. Both npm audits reported zero known vulnerabilities; this is not a penetration test.

## Earlier verification
## Integration and isolation review | 16 December 2026

- `.env` credentials (`ERPNEXT_*`, `LYSTLOC_API_KEY`), cookies, session tokens, and customer/employee PII are never logged, exposed in UI responses, or written to documentation. `GET /api/integrations/lystloc/employees` requires `masters:write` and strips PII (`empId` and `name` only).
- `GET /api/my-jobs/performance` requires `tickets:read` and filters strictly by the authenticated user's own `Engineer.userId`.
- Automated test suites force `ERPNEXT_MODE=simulated`, `LYSTLOC_MODE=simulated`, `ERPNEXT_LIVE_AUTHORIZED=false`, and `LYSTLOC_LIVE_AUTHORIZED=false` against `helpdesk_pro_pern_test` only (`0` external requests and `0` mutations against `helpdesk_pro_pern`).
- Branch-specific webhook keys replace any shared fallback outside tests; engineer mappings use branch locks, explicit employee IDs, previous-value checks, and audit logs.
- Both `npm audit --omit=dev` and `npm audit` reported **0 vulnerabilities** against the final codebase.
- Q1–Q14 formal approval, `Q12` permanent ticket closure (`trg_prevent_closed_ticket_reopen`), `ZOHO` removal, `DYNAMIC_ROLES_ENABLED=false`, `MAPS_ROUTING_ENABLED=false`, and simulated Email/WhatsApp/SMS/Telegram modes remain intact.
