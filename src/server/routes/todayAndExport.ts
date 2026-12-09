import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthorizedBranch, requireBranchAccess } from '../authorize.ts';
import { readTodaySnapshotState } from '../services/syncService.ts';
import { istDateString, istDayBoundsUtc, parseCalendarDate, slaDueAt } from '../utils/calendar.ts';
import { validateQuery } from '../validate.ts';

const todayQuerySchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const exportQuerySchema = z.object({
  type: z.enum(['tickets', 'blockers', 'visits']).default('tickets'),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

function escapeCsvCell(val: unknown): string {
  let s = val === null || val === undefined ? '' : String(val);
  if (s !== '' && '=+-@'.includes(s[0])) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function createTodayAndExportRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = options;

  router.get(
    '/today.json',
    authenticate,
    requireBranchAccess('tickets:read'),
    validateQuery(todayQuerySchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const q = (req as unknown as { validatedQuery: z.infer<typeof todayQuerySchema> }).validatedQuery;

      const realToday = istDateString();
      const todayStr = q.date ?? realToday;
      parseCalendarDate(todayStr);
      const isToday = todayStr === realToday;
      const { endUtc } = istDayBoundsUtc(todayStr);
      const markMs = isToday ? Date.now() : endUtc.getTime();
      const endOfDayMs = endUtc.getTime();

      const [rows, allVisits, openBlockers, snapState] = await Promise.all([
        prisma.ticket.findMany({
          where: { branchId },
          select: {
            localId: true,
            ticketNo: true,
            companyName: true,
            contactName: true,
            phone: true,
            summary: true,
            priority: true,
            sla: true,
            agent: true,
            createdAtUtc: true,
            zohoStatus: true,
            zohoRecordId: true,
            isClosed: true,
            fsmStatus: true,
          },
          orderBy: { id: 'desc' },
          take: 2000,
        }),
        prisma.visit.findMany({
          where: { branchId },
          select: {
            ticketId: true,
            outcome: true,
            nextVisitOn: true,
            ticket: {
              select: {
                localId: true,
                isClosed: true,
                ticketNo: true,
                companyName: true,
                summary: true,
                agent: true,
                phone: true,
              },
            },
          },
          orderBy: [{ ticketId: 'asc' }, { number: 'asc' }],
        }),
        prisma.blocker.findMany({
          where: { branchId, status: 'open' },
          select: {
            id: true,
            localId: true,
            reason: true,
            reasonLabel: true,
            responsible: true,
            severity: true,
            details: true,
            reportedAtUtc: true,
            expectedClearOn: true,
            revisitOn: true,
            status: true,
            ticket: {
              select: {
                ticketNo: true,
                companyName: true,
                phone: true,
              },
            },
          },
          orderBy: { expectedClearOn: 'asc' },
          take: 60,
        }),
        readTodaySnapshotState(prisma, branchId),
      ]);

      const breaching: Array<Record<string, unknown>> = [];
      const dueToday: Array<Record<string, unknown>> = [];
      const newToday: Array<Record<string, unknown>> = [];
      const syncFailed: Array<Record<string, unknown>> = [];
      const knownWorkOrders = new Set<string>();

      for (const r of rows) {
        if (r.zohoRecordId?.trim()) knownWorkOrders.add(r.zohoRecordId.trim());
        const createdIst = r.createdAtUtc ? istDateString(r.createdAtUtc) : '';
        const imported = r.zohoStatus === 'imported';
        const inFsm = Boolean(r.zohoRecordId?.trim());
        const isClosed = r.isClosed === 1n;

        const base = {
          local_id: r.localId,
          ticket_no: r.ticketNo,
          company_name: r.companyName,
          contact_name: r.contactName,
          phone: r.phone,
          summary: r.summary,
          priority: r.priority,
          sla: r.sla,
          agent: r.agent,
          created_at: r.createdAtUtc?.toISOString() ?? null,
          zoho_status: r.zohoStatus,
          zoho_record_id: r.zohoRecordId,
          closed_flag: isClosed ? 1 : 0,
          fsm_status: r.fsmStatus ?? '',
        };

        if (createdIst === todayStr) newToday.push(base);
        if (!inFsm && !imported) syncFailed.push(base);

        const due = slaDueAt(r.createdAtUtc, r.sla);
        if (isClosed || !due || imported || createdIst > todayStr) continue;

        const dueMs = due.getTime();
        if (dueMs < markMs) {
          breaching.push({
            ...base,
            due_at: due.toISOString(),
            hours_late: Math.round(((markMs - dueMs) / 3600_000) * 10) / 10,
          });
        } else if (dueMs <= endOfDayMs) {
          dueToday.push({
            ...base,
            due_at: due.toISOString(),
            hours_left: Math.round(((dueMs - markMs) / 3600_000) * 10) / 10,
          });
        }
      }

      breaching.sort((a, b) => Number(b.hours_late) - Number(a.hours_late));

      const byTicket = new Map<bigint, typeof allVisits>();
      for (const v of allVisits) {
        const list = byTicket.get(v.ticketId) ?? [];
        list.push(v);
        byTicket.set(v.ticketId, list);
      }

      const revisits: Array<Record<string, unknown>> = [];
      for (const list of byTicket.values()) {
        if (list.some(v => v.outcome === 'completed')) continue;
        const ticket = list[0].ticket;
        if (ticket.isClosed === 1n) continue;
        let maxNext = '';
        for (const v of list) {
          if (v.nextVisitOn && v.nextVisitOn > maxNext) maxNext = v.nextVisitOn;
        }
        if (maxNext && maxNext <= todayStr) {
          revisits.push({
            local_id: ticket.localId,
            next_visit: maxNext,
            visits: list.length,
            ticket_no: ticket.ticketNo,
            company_name: ticket.companyName,
            summary: ticket.summary,
            agent: ticket.agent,
            phone: ticket.phone,
            overdue: maxNext < todayStr,
          });
        }
      }
      revisits.sort((a, b) => String(a.next_visit).localeCompare(String(b.next_visit)));

      const blockers: Array<Record<string, unknown>> = [];
      for (const b of openBlockers) {
        const exp = (b.expectedClearOn ?? '').trim();
        const overdue = exp !== '' && exp < todayStr;
        if (overdue || exp === todayStr || exp === '') {
          blockers.push({
            id: Number(b.id),
            local_id: b.localId,
            reason_code: b.reason,
            reason_label: b.reasonLabel,
            responsible: b.responsible,
            severity: b.severity,
            details: b.details,
            reported_at: b.reportedAtUtc.toISOString(),
            expected_clear_on: b.expectedClearOn,
            revisit_on: b.revisitOn,
            status: b.status,
            ticket_no: b.ticket.ticketNo,
            company_name: b.ticket.companyName,
            phone: b.ticket.phone,
            overdue,
          });
        }
      }

      // Read published Today FSM snapshot from PostgreSQL (never calls Zoho synchronously)
      const fsmJobs: Array<Record<string, unknown>> = [];
      if (snapState.available && snapState.snapshot) {
        const seen = new Set<string>();
        for (const wo of snapState.snapshot.work_orders) {
          if (!wo.record_id || seen.has(wo.record_id)) continue;
          const created = (wo.created || '').slice(0, 10);
          if (created !== todayStr) continue;
          seen.add(wo.record_id);
          fsmJobs.push({
            record_id: wo.record_id,
            name: wo.name,
            company: wo.company,
            summary: wo.summary,
            status: wo.status,
            priority: wo.priority,
            created: wo.created,
            technician: snapState.snapshot.technicians[wo.record_id] ?? '',
            local: knownWorkOrders.has(wo.record_id),
          });
        }
      }

      res.status(200).json({
        date: todayStr,
        is_today: isToday,
        fsm_jobs: fsmJobs,
        fsm_sync: {
          available: snapState.available,
          stale: snapState.stale,
          fetched_at: snapState.fetchedAt,
          last_attempt_at: snapState.lastAttemptAt,
          last_error: snapState.lastError,
          warning: snapState.warning,
        },
        breaching: breaching.slice(0, 30),
        due_today: dueToday,
        revisits: revisits.slice(0, 60),
        blockers,
        new_today: newToday.length,
        sync_failed: syncFailed.slice(0, 20),
        counts: {
          breaching: breaching.length,
          due_today: dueToday.length,
          revisits: revisits.length,
          blockers: blockers.length,
          sync_failed: syncFailed.length,
          fsm_jobs: fsmJobs.length,
        },
      });
    },
  );

  router.get(
    '/export.csv',
    authenticate,
    requireBranchAccess('reports:export'),
    validateQuery(exportQuerySchema),
    async (req, res) => {
      const branch = getAuthorizedBranch(req)!;
      const branchId = BigInt(branch.branchId);
      const q = (req as unknown as { validatedQuery: z.infer<typeof exportQuerySchema> }).validatedQuery;

      const fromUtc = q.from ? istDayBoundsUtc(q.from).startUtc : undefined;
      const toUtc = q.to ? istDayBoundsUtc(q.to).endUtc : undefined;

      let headers: string[] = [];
      let rows: unknown[][] = [];

      if (q.type === 'tickets') {
        const items = await prisma.ticket.findMany({
          where: {
            branchId,
            ...(fromUtc || toUtc
              ? { createdAtUtc: { ...(fromUtc ? { gte: fromUtc } : {}), ...(toUtc ? { lte: toUtc } : {}) } }
              : {}),
          },
          orderBy: { id: 'desc' },
        });
        headers = ['Id', 'Local Id', 'Ticket No', 'Created At', 'Company Name', 'Contact Name', 'Phone', 'Email', 'Service Name', 'Category', 'Summary', 'Priority', 'Agent', 'Local Status', 'Fsm Status', 'Zoho Record Id'];
        rows = items.map(r => [
          r.id.toString(),
          r.localId,
          r.ticketNo,
          r.createdAtUtc?.toISOString() ?? '',
          r.companyName,
          r.contactName,
          r.phone,
          r.email,
          r.serviceName,
          r.category,
          r.summary,
          r.priority,
          r.agent,
          r.localStatus ?? 'open',
          r.fsmStatus,
          r.zohoRecordId,
        ]);
      } else if (q.type === 'blockers') {
        const items = await prisma.blocker.findMany({
          where: {
            branchId,
            ...(fromUtc || toUtc
              ? { reportedAtUtc: { ...(fromUtc ? { gte: fromUtc } : {}), ...(toUtc ? { lte: toUtc } : {}) } }
              : {}),
          },
          include: { ticket: true },
          orderBy: { id: 'desc' },
        });
        headers = ['Id', 'Local Id', 'Ticket No', 'Company Name', 'Ticket Agent', 'Reason Code', 'Reason Label', 'Responsible', 'Severity', 'Details', 'Reported By', 'Reported At', 'Status', 'Resolved At', 'Resolution Note'];
        rows = items.map(b => [
          b.id.toString(),
          b.localId,
          b.ticket.ticketNo,
          b.ticket.companyName,
          b.ticket.agent,
          b.reason,
          b.reasonLabel,
          b.responsible,
          b.severity,
          b.details,
          b.reportedBy,
          b.reportedAtUtc.toISOString(),
          b.status,
          b.resolvedAtUtc?.toISOString() ?? '',
          b.resolutionNote,
        ]);
      } else {
        const fromDate = q.from ? parseCalendarDate(q.from) : undefined;
        const toDate = q.to ? parseCalendarDate(q.to) : undefined;
        const items = await prisma.visit.findMany({
          where: {
            branchId,
            ...(fromDate || toDate
              ? { date: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } }
              : {}),
          },
          include: { ticket: true },
          orderBy: { id: 'desc' },
        });
        headers = ['Id', 'Local Id', 'Ticket No', 'Company Name', 'Summary', 'Visit No', 'Visit Date', 'Engineer', 'Outcome', 'Notes', 'Next Visit On', 'Logged At'];
        rows = items.map(v => [
          v.id.toString(),
          v.localId,
          v.ticket.ticketNo,
          v.ticket.companyName,
          v.ticket.summary,
          v.number.toString(),
          v.date.toISOString().slice(0, 10),
          v.engineer,
          v.outcome,
          v.notes,
          v.nextVisitOn,
          v.loggedAtUtc.toISOString(),
        ]);
      }

      const filename = `dreamzcraft-${q.type}-${istDateString()}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=UTF-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');

      if (!rows.length) {
        res.status(200).send('\uFEFFNo records for this period\r\n');
        return;
      }

      const lines = [
        headers.map(escapeCsvCell).join(','),
        ...rows.map(line => line.map(escapeCsvCell).join(',')),
      ];
      res.status(200).send('\uFEFF' + lines.join('\r\n') + '\r\n');
    },
  );

  return router;
}
