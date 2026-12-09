# SLA Engine Architecture Design

**Source**: [HelpDesk_Pro_Phase_Wise_Build_Spec.txt](file:///c:/Users/ritik/Downloads/New%20Compressed%20(zipped)%20Folder/ticketswebapp/helpdesk-pro-sern/docs/company-spec/HelpDesk_Pro_Phase_Wise_Build_Spec.txt) (Section 1.8 & SLA calculation L887–893).

> [!IMPORTANT]
> Proposed SLA hours (`P1 1h/8h`, `P2 2h/24h`, `P3 4h/48h`, `P4 8h/72h`), working schedule (`Mon–Sat 09:30–18:00 IST`), and escalation recipients (`Service Manager`, `Nitin`) are **pending approval** under Q2, Q3, Q4, and Q11. Engine parameters must be database-driven via `sla_policies` and `business_hours`, never hardcoded.

---

## 1. Business Calendar & Deadline Calculation

1. **Inputs**:
   - `createdAtUtc` (ticket creation timestamp)
   - `slaPolicy` (`response_hrs`, `resolution_hrs`, `business_hours_only`)
   - `businessHours` (7 rows for Sun–Sat in `Asia/Kolkata`: e.g. Mon–Sat `09:30`–`18:00`)
   - `erpnextHolidays` (dates synced from ERPNext Holiday List)
   - `holdIntervals` (accumulated paused milliseconds spent in `On Hold: Customer`)
2. **24x7 P1 Option**: When `slaPolicy.business_hours_only === false` (e.g., P1 Critical), `dueAt = createdAt + targetMs + totalCustomerHoldMs` regardless of weekends/holidays.
3. **Business-Hours Walking Algorithm (`addBusinessMilliseconds`)**:
   - Convert `startUtc` to IST local calendar (`Asia/Kolkata`).
   - Advance minute/interval by interval across working windows defined in `business_hours`, skipping any date present in `erpnext_holidays` or marked `working = false`.
   - Store resulting `response_due_at` and `resolution_due_at` in UTC (`DateTime(3)`).

---

## 2. Pause / Resume & Priority Recalculation

1. **Customer Hold (`On Hold: Customer`)**:
   - Entering `On Hold: Customer` sets `hold_started_at = now` and writes a `ticket_activities` entry.
   - Leaving `On Hold: Customer` computes `pausedDelta = now - hold_started_at`, adds it to `customer_hold_ms` (plus `sla_hold_log` record), and extends `resolution_due_at` (and `response_due_at` if still in `New`) by `pausedDelta` business milliseconds.
2. **Material Hold (`On Hold: Material`)**:
   - Clock **continues running**; no extension is granted.
3. **Resolved / Closed / Cancelled**:
   - Stops both clocks and evaluates final `sla_status`: `'Met'` if `resolved_at <= resolution_due_at`, else `'Breached'`.
4. **Priority Change Recalculation**:
   - When `priority` changes, fetch matching `SlaPolicy` row, recalculate `response_due_at` and `resolution_due_at` **from original `ticket.created_at`** (preserving accrued `customer_hold_ms`), update `sla_status`, and append a `System` audit entry to `ticket_activities`.

---

## 3. Thresholds, Escalations & Telegram Alerts (Background Worker)

Reuse `BackgroundJob` (`src/server/workers/jobRunner.ts`) with a scheduled `sla_check` sweep every **1–5 minutes** across open tickets (`status NOT IN ('Resolved','Closed','Cancelled','On Hold: Customer')`):

| Threshold | Condition | `sla_status` Update | Alert Action |
| --- | --- | --- | --- |
| **75% Elapsed** | Elapsed active business time `>= 0.75 * resolution_hrs` | `At risk` | Enqueue Telegram alert to `assigned_agent` + `Service Coordinator` |
| **100% Breached** | `now > resolution_due_at` | `Breached` | Enqueue Telegram alert to `slaPolicy.escalate_l1_user` |
| **150% L2 Escalation** | Elapsed active business time `>= 1.50 * resolution_hrs` | `Breached` | Enqueue Telegram alert to `slaPolicy.escalate_l2_user` |

- **Idempotency**: Track fired alert milestones per ticket (`sla_alert_75_sent_at`, `sla_alert_100_sent_at`, `sla_alert_150_sent_at`, reset only if priority escalation extends deadline past that threshold) + `BackgroundJob.idempotencyKey = "sla_alert:<ticketId>:<level>:<deadlineIso>"` so worker restarts never spam duplicate Telegram alerts.
- **Timeline Audit**: Every `At risk`, `Breached`, and L2 escalation writes a `System` entry to `ticket_activities`.
- **Live Operations Restriction**: No live Telegram Bot API calls are enabled until credentials, chat IDs, and explicit staging approval are provided.
