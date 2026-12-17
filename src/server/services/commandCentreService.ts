import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { z } from 'zod';
import { BadRequestError } from '../errors.ts';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const filterSchema = z.object({
  from: z.string().regex(DAY_RE).optional(),
  to: z.string().regex(DAY_RE).optional(),
  customerId: z.coerce.number().int().positive().optional(),
  engineerId: z.coerce.number().int().positive().optional(),
  priority: z.enum(['P1', 'P2', 'P3', 'P4']).optional(),
  status: z.string().max(40).optional(),
  callType: z.string().max(40).optional(),
});

function todayIst(): string {
  return new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
}

export async function getCommandCentre(
  prisma: PrismaClient,
  branchId: bigint,
  rawQuery: Record<string, unknown>,
) {
  const clean = Object.fromEntries(
    Object.entries(rawQuery).filter(([, v]) => v !== '' && v !== undefined && v !== null),
  );
  const parsed = filterSchema.safeParse(clean);
  if (!parsed.success) {
    throw new BadRequestError('Invalid command centre filters');
  }
  const f = parsed.data;
  const today = todayIst();
  const from = f.from ?? `${today.slice(0, 7)}-01`;
  const to = f.to ?? today;
  if (from > to) {
    throw new BadRequestError('From date cannot be after To date');
  }

  const custId = f.customerId !== undefined ? BigInt(f.customerId) : null;
  const engId = f.engineerId !== undefined ? BigInt(f.engineerId) : null;

  const tFilter = Prisma.sql`
    t."branchId" = ${branchId}
    AND t.is_deleted = false
    ${custId !== null ? Prisma.sql`AND t."customerId" = ${custId}` : Prisma.empty}
    ${f.priority ? Prisma.sql`AND t.priority = ${f.priority}` : Prisma.empty}
    ${f.status ? Prisma.sql`AND t."localStatus" = ${f.status}` : Prisma.empty}
    ${engId !== null ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ServiceCall" c2
      JOIN "CallEngineer" ce2 ON ce2.call_id = c2.id
      WHERE c2.ticket_id = t.id AND c2.is_deleted = false AND ce2.engineer_id = ${engId}
    )` : Prisma.empty}
    ${f.callType ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM "ServiceCall" c3
      WHERE c3.ticket_id = t.id AND c3.is_deleted = false AND c3.call_type = ${f.callType}
    )` : Prisma.empty}
  `;

  const cFilter = Prisma.sql`
    c.branch_id = ${branchId}
    AND c.is_deleted = false
    ${custId !== null ? Prisma.sql`AND c.customer_id = ${custId}` : Prisma.empty}
    ${f.priority ? Prisma.sql`AND c.priority = ${f.priority}` : Prisma.empty}
    ${f.callType ? Prisma.sql`AND c.call_type = ${f.callType}` : Prisma.empty}
    ${engId !== null ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM "CallEngineer" ce1
      WHERE ce1.call_id = c.id AND ce1.engineer_id = ${engId}
    )` : Prisma.empty}
  `;

  const openTicket = Prisma.sql`COALESCE(t."localStatus", 'New') NOT IN ('Resolved', 'Closed', 'Cancelled')`;
  const openCall = Prisma.sql`c.status IN ('Pending Assignment', 'Scheduled', 'In Progress', 'Reschedule Required', 'Awaiting Material', 'Awaiting Approval')`;
  const callAmount = Prisma.sql`COALESCE(c.actual_charge, c.approved_amount, c.estimated_total, 0)`;

  const [cardsRow] = await prisma.$queryRaw<Array<{
    total: number;
    new: number;
    open: number;
    overdue: number;
    slaBreached: number;
    chargeable: number;
    scheduled: number;
    inProgress: number;
    completedToday: number;
    overdueVisits: number;
    pendingApproval: number;
    pendingCharges: number;
  }>>(Prisma.sql`
    SELECT
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND (t."createdAtUtc" AT TIME ZONE 'Asia/Kolkata')::date BETWEEN ${from}::date AND ${to}::date) AS total,
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND COALESCE(t."localStatus", 'New') = 'New') AS "new",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND ${openTicket}) AS open,
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND ${openTicket} AND t.resolution_due_at < NOW()) AS overdue,
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND ${openTicket} AND (t.resolution_due_at < NOW() OR t.sla_status = 'Breached')) AS "slaBreached",
      (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND ${openTicket} AND t.coverage_type = 'Chargeable') AS chargeable,
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND c.status = 'Scheduled' AND c.scheduled_date >= ${today}::date) AS scheduled,
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND c.status = 'In Progress') AS "inProgress",
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND c.status = 'Completed' AND (c.completed_at AT TIME ZONE 'Asia/Kolkata')::date = ${today}::date) AS "completedToday",
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND ${openCall} AND c.scheduled_date < ${today}::date) AS "overdueVisits",
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND c.approval_status = 'Pending' AND c.status <> 'Cancelled') AS "pendingApproval",
      (SELECT COUNT(*)::int FROM "ServiceCall" c WHERE ${cFilter} AND c.status = 'Completed' AND c.invoice_status = 'Not invoiced' AND ${callAmount} > 0) AS "pendingCharges"
  `);

  const fetchSeries = async (unit: 'day' | 'week' | 'month', count: number, fmt: string) => {
    const step = Prisma.raw(`interval '1 ${unit}'`);
    const span = Prisma.raw(`interval '${count - 1} ${unit}'`);
    return prisma.$queryRaw<Array<{ label: string; start: string; logged: number; resolved: number }>>(Prisma.sql`
      WITH b AS (
        SELECT d::date AS s, (d + ${step})::date AS e
        FROM generate_series(date_trunc(${unit}, ${to}::date) - ${span}, date_trunc(${unit}, ${to}::date), ${step}) d
      )
      SELECT
        to_char(b.s, ${fmt}) AS label,
        to_char(b.s, 'YYYY-MM-DD') AS start,
        (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND (t."createdAtUtc" AT TIME ZONE 'Asia/Kolkata')::date >= b.s AND (t."createdAtUtc" AT TIME ZONE 'Asia/Kolkata')::date < b.e) AS logged,
        (SELECT COUNT(*)::int FROM "Ticket" t WHERE ${tFilter} AND t.resolved_at IS NOT NULL AND (t.resolved_at AT TIME ZONE 'Asia/Kolkata')::date >= b.s AND (t.resolved_at AT TIME ZONE 'Asia/Kolkata')::date < b.e) AS resolved
      FROM b
      ORDER BY b.s
    `);
  };

  const [daily, weekly, monthly, byStatus, byPriority, [engRow]] = await Promise.all([
    fetchSeries('day', 14, 'DD Mon'),
    fetchSeries('week', 8, 'DD Mon'),
    fetchSeries('month', 6, 'Mon YY'),
    prisma.$queryRaw<Array<{ status: string; n: number }>>(Prisma.sql`
      SELECT COALESCE(t."localStatus", 'New') AS status, COUNT(*)::int AS n
      FROM "Ticket" t
      WHERE ${tFilter} AND ${openTicket}
      GROUP BY COALESCE(t."localStatus", 'New')
      ORDER BY n DESC
    `),
    prisma.$queryRaw<Array<{ priority: string; n: number }>>(Prisma.sql`
      SELECT COALESCE(t.priority, 'P3') AS priority, COUNT(*)::int AS n
      FROM "Ticket" t
      WHERE ${tFilter} AND ${openTicket}
      GROUP BY COALESCE(t.priority, 'P3')
      ORDER BY COALESCE(t.priority, 'P3')
    `),
    prisma.$queryRaw<Array<{
      available: number;
      onSite: number;
      travelling: number;
      onLeave: number;
      assignedToday: number;
      completedToday: number;
    }>>(Prisma.sql`
      WITH today_jobs AS (
        SELECT ce.engineer_id, COUNT(DISTINCT c.id)::int AS n
        FROM "CallEngineer" ce
        JOIN "ServiceCall" c ON c.id = ce.call_id
        WHERE c.branch_id = ${branchId}
          AND c.is_deleted = false
          AND c.scheduled_date = ${today}::date
          AND c.status <> 'Cancelled'
        GROUP BY ce.engineer_id
      )
      SELECT
        (SELECT COUNT(*)::int FROM "Engineer" e LEFT JOIN today_jobs j ON j.engineer_id = e.id WHERE e."branchId" = ${branchId} AND e."isIgnored" = false AND e.status = 'Active' AND COALESCE(j.n, 0) < 4) AS available,
        (SELECT COUNT(DISTINCT ce.engineer_id)::int FROM "CallEngineer" ce JOIN "ServiceCall" c ON c.id = ce.call_id WHERE c.branch_id = ${branchId} AND c.is_deleted = false AND c.status = 'In Progress' AND ce.reached_at IS NOT NULL) AS "onSite",
        (SELECT COUNT(DISTINCT ce.engineer_id)::int FROM "CallEngineer" ce JOIN "ServiceCall" c ON c.id = ce.call_id WHERE c.branch_id = ${branchId} AND c.is_deleted = false AND c.status IN ('Scheduled', 'In Progress') AND ce.on_the_way_at IS NOT NULL AND ce.reached_at IS NULL AND (ce.on_the_way_at AT TIME ZONE 'Asia/Kolkata')::date = ${today}::date) AS travelling,
        (SELECT COUNT(*)::int FROM "Engineer" e WHERE e."branchId" = ${branchId} AND e."isIgnored" = false AND e.status = 'On leave') AS "onLeave",
        (SELECT COALESCE(SUM(n), 0)::int FROM today_jobs) AS "assignedToday",
        (SELECT COUNT(DISTINCT ce.engineer_id)::int FROM "CallEngineer" ce JOIN "ServiceCall" c ON c.id = ce.call_id WHERE c.branch_id = ${branchId} AND c.is_deleted = false AND c.status = 'Completed' AND (c.completed_at AT TIME ZONE 'Asia/Kolkata')::date = ${today}::date) AS "completedToday"
    `),
  ]);

  return {
    range: { from, to, today },
    cards: cardsRow ?? {
      total: 0, new: 0, open: 0, overdue: 0, slaBreached: 0, chargeable: 0,
      scheduled: 0, inProgress: 0, completedToday: 0, overdueVisits: 0, pendingApproval: 0, pendingCharges: 0,
    },
    series: { daily, weekly, monthly },
    byStatus,
    byPriority,
    engineers: engRow ?? { available: 0, onSite: 0, travelling: 0, onLeave: 0, assignedToday: 0, completedToday: 0 },
  };
}
