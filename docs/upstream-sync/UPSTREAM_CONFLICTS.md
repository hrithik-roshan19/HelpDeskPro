# HelpDesk Pro — Upstream Architecture & Policy Conflicts

| Conflict Area | Upstream Behavior | Target / Company Rule | Resolution |
|---|---|---|---|
| **ORM** | Drizzle ORM (`drizzle-orm`) | Prisma ORM (`prisma@7.10.1`) | Translate business logic only; never introduce Drizzle |
| **Ticket Reopening** | `Closed -> In Progress` within 7 days (`e825dd7`) | Revised Q12: Closed tickets permanently immutable (`trg_prevent_closed_ticket_reopen`) | **REJECT** reopening |
| **Business Hours Default** | Mon–Fri default | Finalized Q2: Mon–Sat 09:30–18:00 IST | **KEEP** Mon–Sat IST |
| **Custom Roles / Role Manager** | Arbitrary custom roles & Role Permission Manager (`4feae4e`) | Fixed 6-role Phase 1 spec (`Admin`, `Service Coordinator`, `Support Agent`, `Engineer`, `Manager`, `Director` read-only) | **REJECT / DEFER** |
| **UI & Auth** | Upstream Tailwind CSS + `X-Requested-With` session | Target `#0f6e56` design system + Bearer JWT + 6-role RBAC + branch isolation | **KEEP** target UI & security |
| Provider defaults and historical retention | Enabled check-ins, automatic arrival recovery and 400-day retention | Customer and engineer location privacy, no unverified provider contract or inferred clock events | Keep real polling and retention deletion off. Use synthetic review only. |
| Performance permissions | Upstream access levels and editable settings | Fixed six roles and explicit branch grants | Use reports:read, integrations:sync and masters:write for their respective operations. No new role or grant. |
| GPS and allowance | Site check-ins used as verification evidence | Site visits do not establish latest position, attendance or distance travelled | Separate receipt time, GPS capture, visit review and claim methods. Keep approval workflow. |
| **Tickets / Create Call Naming** | Rename Tickets -> Work Orders (`e1b0a79`, `0032_work_order_wording.sql`) | Approved prototype keeps `Create Call` and `Tickets` naming | **REJECT** rename; preserve `Create Call` & `Tickets` |

## 18 December · cc36871

Upstream can keep a pending visit after a schedule failure. The explicit atomicity requirement takes precedence and the new visit rolls back. Upstream suggests reopening closed work orders. Q12 takes precedence and forbids reopening. Existing RBAC, branch scope, IST SLA and custom FSR approval rules remain authoritative. The only live exception was one explicitly approved Employee count GET. GPS and external writes remain unauthorized. No change to the approval status of Q1–Q14.
