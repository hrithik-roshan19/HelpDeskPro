# HelpDesk Pro — Upstream Change History

## 2026-12-10 — Initial Baseline Reconciliation & Incremental Sync (`2b0eb5a` -> `4feae4e`)
- **ZIP Snapshot Reconciliation**: Mapped `C:\Users\ritik\Downloads\Zoho-Desk-and-FSM-architecture-main` to upstream commit `2b0eb5a` (`Module 1.7 Ticket Category`).
- **New Commits Reviewed (`5`)**: `1d8013e`, `e825dd7`, `e3a6420`, `bae0cc6`, `4feae4e`.
- **Integrated**: `Closed`/`Cancelled` ticket attachment upload guard and `100` attachments per-record cap from `e3a6420` in `src/server/routes/nativeTickets.ts`.
- **Rejected / Deferred**:
  - `e825dd7` 7-day ticket reopening (`Closed -> In Progress`): **Rejected** per Revised Q12.
  - `4feae4e` Custom Roles & Role Permission Manager: **Rejected/Deferred** for Phase 1 per fixed 6-role specification.
