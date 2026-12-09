import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { computeSlaMetrics, loadBranchSlaCalendar } from '../services/slaEngine.ts';

export type SimulatedNotificationPayload = {
  channel: 'telegram' | 'whatsapp' | 'email' | 'sms';
  recipient: string;
  ticketNumber: string;
  level: '75_at_risk' | '100_l1_breach' | '150_l2_escalation';
  message: string;
  sentAt: string;
};

export interface NotificationAdapter {
  readonly mode: 'simulated';
  send(payload: SimulatedNotificationPayload): Promise<void>;
}

export class SimulatedNotificationAdapter implements NotificationAdapter {
  readonly mode = 'simulated' as const;
  readonly sent: SimulatedNotificationPayload[] = [];

  async send(payload: SimulatedNotificationPayload): Promise<void> {
    this.sent.push(payload);
  }
}

export type SlaSweepResult = {
  evaluated: number;
  alertsEnqueued: number;
  notificationsDelivered: number;
};

export async function runSlaEscalationSweep(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    now?: Date;
    notifier?: NotificationAdapter;
    workerId?: string;
  },
): Promise<SlaSweepResult> {
  const now = input.now ?? new Date();
  const notifier = input.notifier ?? new SimulatedNotificationAdapter();
  const workerId = input.workerId ?? `sla-worker-${process.pid}`;

  const openTickets = await prisma.ticket.findMany({
    where: {
      branchId: input.branchId,
      isDeleted: false,
      localStatus: { notIn: ['Resolved', 'Closed', 'Cancelled', 'On Hold: Customer'] },
      resolutionDueAt: { not: null },
      slaPolicyId: { not: null },
    },
    include: { slaPolicy: true },
  });

  let alertsEnqueued = 0;
  let notificationsDelivered = 0;

  for (const ticket of openTickets) {
    if (!ticket.slaPolicy || !ticket.resolutionDueAt) continue;
    const calendar = await loadBranchSlaCalendar(prisma, input.branchId, ticket.slaPolicy.businessHoursOnly);
    const targetMs = Math.round(Number(ticket.slaPolicy.resolutionHrs) * 3600_000);
    const metrics = computeSlaMetrics({
      now,
      createdAt: ticket.createdAtUtc ?? ticket.createdAt,
      resolutionDueAt: ticket.resolutionDueAt,
      status: ticket.localStatus ?? 'New',
      holdStartedAt: ticket.holdStartedAt,
      customerHoldMs: ticket.customerHoldMs,
      resolutionTargetMs: targetMs,
      calendar,
    });

    if (ticket.slaStatus !== metrics.slaStatus) {
      await prisma.ticket.update({
        where: { id: ticket.id },
        data: { slaStatus: metrics.slaStatus },
      });
    }

    const deadlineIso = ticket.resolutionDueAt.toISOString();
    const thresholds: Array<{
      pct: number;
      level: SimulatedNotificationPayload['level'];
      alreadySent: Date | null;
      field: 'slaAlert75SentAt' | 'slaAlert100SentAt' | 'slaAlert150SentAt';
      recipient: string;
    }> = [
      {
        pct: 75,
        level: '75_at_risk',
        alreadySent: ticket.slaAlert75SentAt,
        field: 'slaAlert75SentAt',
        recipient: 'assigned-agent+service-coordinator',
      },
      {
        pct: ticket.slaPolicy.l1ThresholdPct,
        level: '100_l1_breach',
        alreadySent: ticket.slaAlert100SentAt,
        field: 'slaAlert100SentAt',
        recipient: 'service-manager-l1',
      },
      {
        pct: ticket.slaPolicy.l2ThresholdPct,
        level: '150_l2_escalation',
        alreadySent: ticket.slaAlert150SentAt,
        field: 'slaAlert150SentAt',
        recipient: 'director-nitin-l2',
      },
    ];

    for (const th of thresholds) {
      if (metrics.elapsedPct < th.pct || th.alreadySent) continue;

      const idempotencyKey = `sla_alert:${ticket.id.toString()}:${th.level}:${deadlineIso}`;
      const claimed = await prisma.$transaction(async tx => {
        const payloadJson = JSON.stringify({
          ticketId: ticket.id.toString(),
          ticketNumber: ticket.ticketNumber ?? ticket.localId,
          level: th.level,
          elapsedPct: Math.round(metrics.elapsedPct),
        });
        const leaseUntil = new Date(now.getTime() + 60_000);
        const inserted = await tx.$queryRaw<Array<{ id: bigint }>>(
          Prisma.sql`
            INSERT INTO "BackgroundJob" (
              "branchId", "idempotencyKey", "kind", "status", "scheduledAtUtc",
              "startedAtUtc", "leaseOwner", "leaseUntilUtc", "attempts", "payload"
            )
            VALUES (
              ${input.branchId}, ${idempotencyKey}, 'sla_escalation', 'running', ${now},
              ${now}, ${workerId}, ${leaseUntil}, 1, ${payloadJson}::jsonb
            )
            ON CONFLICT ("branchId", "idempotencyKey") DO NOTHING
            RETURNING "id"
          `,
        );
        const job = inserted[0];
        if (!job) return null;
        alertsEnqueued += 1;

        await tx.ticket.update({
          where: { id: ticket.id },
          data: { [th.field]: now },
        });

        await tx.ticketHistory.create({
          data: {
            branchId: input.branchId,
            ticketId: ticket.id,
            kind: 'sla_escalation',
            activityType: 'System',
            isPublic: false,
            actorRef: workerId,
            note: `Simulated SLA alert (${th.level}) dispatched to ${th.recipient} at ${Math.round(metrics.elapsedPct)}% elapsed`,
            metadata: { level: th.level, recipient: th.recipient, simulated: true },
            atUtc: now,
          },
        });
        return job;
      });

      if (claimed) {
        await notifier.send({
          channel: 'telegram',
          recipient: th.recipient,
          ticketNumber: ticket.ticketNumber ?? ticket.localId,
          level: th.level,
          message: `[SIMULATED] Ticket ${ticket.ticketNumber ?? ticket.localId} reached ${th.level}`,
          sentAt: now.toISOString(),
        });
        await prisma.backgroundJob.update({
          where: { id: claimed.id },
          data: { status: 'succeeded', finishedAtUtc: new Date() },
        });
        notificationsDelivered += 1;
      }
    }
  }

  return {
    evaluated: openTickets.length,
    alertsEnqueued,
    notificationsDelivered,
  };
}
