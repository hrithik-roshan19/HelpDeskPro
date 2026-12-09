# Native Ticket Engine Verification Report

- **Numbering**: Transaction-safe `TKT-YYMM-####` (`Asia/Kolkata`) via `nextSequenceCode`.
- **9 Statuses**: `New`, `Acknowledged`, `In Progress`, `Visit Required`, `On Hold: Customer`, `On Hold: Material`, `Resolved`, `Closed`, `Cancelled`.
- **Revised Q12 Permanent Closure**:
  - Verified `403 Forbidden` for `Admin`, `Service Coordinator`, `Support Agent`, and `Director` on `POST /api/native/tickets/:id/transition` from `Closed`.
  - Verified `403 Forbidden` on legacy `POST /ticket-status` when ticket is `Closed`.
  - Verified PostgreSQL trigger `trg_prevent_closed_ticket_reopen` rejects raw SQL `UPDATE "Ticket" SET "localStatus" = 'In Progress'` on `Closed` tickets.
  - Verified repeat-ticket creation with `parentTicketId` links cleanly while preserving the closed ticket's history, SLA, feedback, and attachments.
- **Coverage & Charges**: Verified `Free Warranty` > `Free AMC` > `Chargeable`, `403` for unauthorized overrides, `Decimal` precision (`1750.50`, `1400.00`), and `409 Conflict` when modifying charges after `Closed`.
