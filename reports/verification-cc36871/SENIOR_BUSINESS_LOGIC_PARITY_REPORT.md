# Business rules reviewed

TicketForm.tsx opens assignment after creating the work order for a dispatcher. assign.service.ts chooses the latest open visit and calls scheduleCall. calls.service.ts supplies skill, zone and workload scores. The target implements these paths with the existing Prisma models. A second type of assignment on tickets designates the support agent. It must not be used as the field engineer identity.

In addition to Q12, branch authorization, IST working days and the custom FSR approval guard remain in place. The application still has target-specific duplicate detection behavior. A repeated form batch or promoted draft is blocked. Upstream's broad same-site and category warning is not fully replicated in Create Call. Catalog pricing, SLA exceptions, contact validation and serial-based warranty verification need additional equivalence work. No production or dynamic policy decision is inferred from previous reports.
