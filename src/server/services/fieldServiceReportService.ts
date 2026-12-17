import { PNG } from 'pngjs';
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { getCompanySettings } from './companyBrandingService.ts';
import { metresBetween } from './mapsGeoService.ts';

export const FSR_STATUSES = ['Draft', 'Submitted', 'Under Review', 'Correction Requested', 'Approved'] as const;
export const FSR_RESOLUTION_STATUSES = [
  'Resolved',
  'Partially Resolved',
  'Pending Spare Parts',
  'Pending Customer Approval',
  'Further Visit Required',
  'Unable to Resolve',
] as const;
export const EVIDENCE_CATEGORIES = ['before', 'during', 'after', 'faulty', 'replaced', 'document'] as const;

const ALLOWED_EVIDENCE_MIMES: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};
const MAX_EVIDENCE_BYTES = 10 * 1024 * 1024;

function todayIstDate(): Date {
  const ist = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  return new Date(`${ist}T00:00:00.000Z`);
}

function diffMinutes(start?: Date | null, end?: Date | null): number | null {
  if (!start || !end) return null;
  const ms = end.getTime() - start.getTime();
  return ms >= 0 ? Math.round(ms / 60_000) : null;
}

function verifyMagicBytes(buf: Buffer, mimeType: string): boolean {
  if (buf.length < 4) return false;
  if (mimeType === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/webp') {
    return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
  }
  if (mimeType === 'application/pdf') {
    return buf.subarray(0, 4).toString('ascii') === '%PDF';
  }
  return false;
}

export async function generateNextFsrNumber(
  tx: PrismaClient,
  branchId: bigint,
  now = new Date(),
): Promise<string> {
  const year = new Date(now.getTime() + 330 * 60_000).getUTCFullYear();
  const scopeKey = `fsr:${year}`;
  const rows = await tx.$queryRaw<Array<{ last_value: bigint }>>`
    INSERT INTO number_sequences (branch_id, scope_key, last_value, updated_at)
    VALUES (${branchId}, ${scopeKey}, 1, NOW())
    ON CONFLICT (branch_id, scope_key)
    DO UPDATE SET last_value = number_sequences.last_value + 1, updated_at = NOW()
    RETURNING last_value
  `;
  const seq = Number(rows[0]?.last_value ?? 1);
  return `FSR-${year}-${String(seq).padStart(5, '0')}`;
}

export async function assertEngineerOrCoordinatorAccess(
  prisma: PrismaClient,
  branchId: bigint,
  callId: bigint,
  actorUserId: bigint | null,
  permissions: string[],
  requireCoordinator = false,
): Promise<{ isCoordinator: boolean; engineerId: bigint | null; engineerName: string }> {
  const isCoordinator =
    permissions.includes('*')
    || permissions.includes('tickets:close')
    || permissions.includes('calls:approve')
    || permissions.includes('reports:approve');

  const eng = actorUserId
    ? await prisma.engineer.findFirst({
        where: { branchId, userId: actorUserId, isDeleted: false },
        select: { id: true, displayName: true },
      })
    : null;

  if (requireCoordinator) {
    if (!isCoordinator) {
      throw new ForbiddenError('Coordinator or manager authorization required.');
    }
    return { isCoordinator: true, engineerId: eng?.id ?? null, engineerName: eng?.displayName ?? 'Coordinator' };
  }

  if (isCoordinator) {
    return { isCoordinator: true, engineerId: eng?.id ?? null, engineerName: eng?.displayName ?? 'Coordinator' };
  }

  if (eng) {
    const assigned = await prisma.callEngineer.findUnique({
      where: { callId_engineerId: { callId, engineerId: eng.id } },
    });
    if (assigned) {
      return { isCoordinator: false, engineerId: eng.id, engineerName: eng.displayName };
    }
  }



  throw new ForbiddenError('Only assigned engineers or authorized coordinators may access this service call report.');
}

export async function performEngineerJobAction(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    action: 'accept' | 'on_the_way' | 'reached' | 'start_work' | 'depart';
    latitude?: number | null;
    longitude?: number | null;
    manualReason?: string | null;
  },
) {
  const { branchId, callId, actorUserId, actorRef, permissions, action } = input;
  const access = await assertEngineerOrCoordinatorAccess(prisma, branchId, callId, actorUserId, permissions, false);
  const call = await prisma.serviceCall.findFirst({
    where: { id: callId, branchId, isDeleted: false },
    include: { engineers: true },
  });
  if (!call) throw new NotFoundError('Service call not found');

  const targetEngineerId = access.engineerId ?? call.engineers.find(e => e.isLead)?.engineerId ?? call.engineers[0]?.engineerId ?? null;
  if (!targetEngineerId) throw new BadRequestError('No engineer assigned to this service call.');

  const now = new Date();
  let distanceM: number | null = null;

  if (action === 'reached') {
    const site = await prisma.site.findFirst({
      where: { id: call.siteId, branchId, isDeleted: false },
      select: { latitude: true, longitude: true, geofenceM: true },
    });
    const hasSiteGps = site?.latitude != null && site?.longitude != null;
    const hasUserGps = input.latitude != null && input.longitude != null;

    if (hasSiteGps && hasUserGps) {
      distanceM = Math.round(
        metresBetween(
          { lat: Number(site!.latitude), lng: Number(site!.longitude) },
          { lat: input.latitude!, lng: input.longitude! },
        ),
      );
      if (distanceM > (site!.geofenceM || 200) && !input.manualReason?.trim()) {
        throw new BadRequestError(
          `Current position is ${distanceM}m from site geofence (${site!.geofenceM}m). Provide a manual arrival reason to confirm.`,
        );
      }
    } else if (!input.manualReason?.trim()) {
      throw new BadRequestError(
        hasSiteGps
          ? 'GPS coordinates unavailable. Provide a manual arrival reason to confirm arrival.'
          : 'Site GPS location is not configured. Provide a manual arrival reason to confirm arrival.',
      );
    }
  }

  const updated = await prisma.$transaction(async tx => {
    const ceUpdate: Record<string, unknown> = {};
    const callUpdate: Record<string, unknown> = { updatedBy: actorUserId };
    let msg = '';

    if (action === 'accept') {
      ceUpdate.acceptedAt = now;
      msg = `Job accepted by ${access.engineerName}`;
    } else if (action === 'on_the_way') {
      ceUpdate.onTheWayAt = now;
      msg = `Engineer ${access.engineerName} is on the way`;
    } else if (action === 'reached') {
      ceUpdate.reachedAt = now;
      if (distanceM !== null) ceUpdate.reachedDistanceM = distanceM;
      if (input.manualReason?.trim()) ceUpdate.manualArrivalReason = input.manualReason.trim();
      msg = distanceM !== null
        ? `Arrived at site (${distanceM}m from site pin)`
        : `Manual arrival confirmed: ${input.manualReason?.trim()}`;
    } else if (action === 'start_work') {
      ceUpdate.workStartedAt = now;
      if (!call.startedAt) callUpdate.startedAt = now;
      if (call.status === 'Scheduled' || call.status === 'Pending Assignment') {
        callUpdate.status = 'In Progress';
      }
      msg = `Work started by ${access.engineerName}`;
    } else if (action === 'depart') {
      ceUpdate.leftSiteAt = now;
      msg = `Departed customer site (${access.engineerName})`;
    }

    await tx.callEngineer.update({
      where: { callId_engineerId: { callId, engineerId: targetEngineerId } },
      data: ceUpdate,
    });
    if (Object.keys(callUpdate).length > 1) {
      await tx.serviceCall.update({ where: { id: callId }, data: callUpdate });
    }
    await tx.callActivity.create({
      data: {
        callId,
        activityType: `job_${action}`,
        message: msg,
        userId: actorUserId,
      },
    });
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId,
      actorRef,
      action: `call.job_${action}`,
      subjectRef: `service_call:${callId}`,
      outcome: 'succeeded',
      metadata: { engineerId: targetEngineerId.toString(), distanceM },
    });

    return tx.serviceCall.findUniqueOrThrow({
      where: { id: callId },
      include: { engineers: true },
    });
  });

  return updated;
}

export async function createOrGetServiceReport(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    callId: bigint;
    visitDayId?: bigint | null;
    visitDate?: string | null;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
  },
) {
  const { branchId, callId, actorUserId, actorRef, permissions } = input;
  const access = await assertEngineerOrCoordinatorAccess(prisma, branchId, callId, actorUserId, permissions, false);

  const call = await prisma.serviceCall.findFirst({
    where: { id: callId, branchId, isDeleted: false },
    include: { engineers: true, chargeLines: { orderBy: { sortOrder: 'asc' } } },
  });
  if (!call) throw new NotFoundError('Service call not found');
  if (call.status === 'Cancelled') {
    throw new BadRequestError('Cannot create a service report for a cancelled service call.');
  }
  if (call.engineers.length === 0) {
    throw new BadRequestError('Assign an engineer to this service call before creating a service report.');
  }

  const visit = input.visitDayId == null ? null : await prisma.callVisitDay.findFirst({
    where: { branchId, callId, id: input.visitDayId },
  });
  if (input.visitDayId != null && !visit) throw new NotFoundError('Visit not found for this call.');
  const visitDate = visit ? visit.visitDate : input.visitDate
    ? new Date(`${input.visitDate}T00:00:00.000Z`)
    : call.scheduledDate ?? todayIstDate();

  const existing = await prisma.serviceReport.findFirst({
    where: {
      branchId,
      callId,
      isConsolidated: false,
      isDeleted: false,
      ...(input.visitDayId ? { visitDayId: input.visitDayId } : { visitDate }),
    },
    include: {
      tasks: { orderBy: { sortOrder: 'asc' } },
      parts: { orderBy: { id: 'asc' } },
      evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
      acknowledgements: { orderBy: { capturedAt: 'desc' } },
      revisions: { orderBy: { revisionNo: 'desc' } },
    },
  });
  if (existing) return existing;

  const [customer, site, contact, ticket, ticketTasks, ticketAssets, engineers] = await Promise.all([
    prisma.customer.findFirst({ where: { id: call.customerId, branchId }, select: { id: true, name: true, gstin: true, erpnextId: true, defaultAddressText: true } }),
    prisma.site.findFirst({ where: { id: call.siteId, branchId }, select: { id: true, siteCode: true, siteName: true, address: true, city: true, state: true, zipCode: true, zone: true, addressType: true } }),
    call.contactId ? prisma.contact.findFirst({ where: { id: call.contactId, branchId }, select: { name: true, phone: true, email: true, designation: true } }) : null,
    call.ticketId ? prisma.ticket.findFirst({ where: { id: call.ticketId, branchId }, select: { id: true, ticketNumber: true, localId: true, summary: true, description: true, coverageType: true } }) : null,
    call.ticketId ? prisma.ticketServiceTask.findMany({ where: { branchId, ticketId: call.ticketId }, orderBy: { sortOrder: 'asc' } }) : [],
    call.ticketId ? prisma.ticketAsset.findMany({ where: { branchId, ticketId: call.ticketId }, include: { asset: { select: { id: true, assetCode: true, label: true, category: true, serialNumber: true, warrantyStatus: true } } } }) : [],
    prisma.engineer.findMany({
      where: { branchId, id: { in: call.engineers.map(e => e.engineerId) } },
      select: { id: true, displayName: true, phone: true, erpnextEmployeeId: true },
    }),
  ]);

  const leadCe = call.engineers.find(e => e.engineerId === access.engineerId)
    ?? call.engineers.find(e => e.isLead)
    ?? call.engineers[0]
    ?? null;

  const created = await prisma.$transaction(async tx => {
    const reportNo = await generateNextFsrNumber(tx as unknown as PrismaClient, branchId);
    const report = await tx.serviceReport.create({
      data: {
        branchId,
        reportNo,
        ticketId: call.ticketId,
        callId: call.id,
        visitDayId: input.visitDayId ?? null,
        visitDate,
        isConsolidated: false,
        customerId: call.customerId,
        siteId: call.siteId,
        primaryEngineerId: leadCe?.engineerId ?? access.engineerId ?? null,
        status: 'Draft',
        resolutionStatus: 'Resolved',
        acceptedAt: leadCe?.acceptedAt ?? null,
        travelStartedAt: leadCe?.onTheWayAt ?? null,
        arrivedAt: leadCe?.reachedAt ?? null,
        workStartedAt: leadCe?.workStartedAt ?? call.startedAt ?? null,
        departedAt: leadCe?.leftSiteAt ?? null,
        travelDurationMin: diffMinutes(leadCe?.onTheWayAt, leadCe?.reachedAt),
        customerSnapshot: {
          name: customer?.name ?? '',
          gstin: customer?.gstin ?? null,
          erpnextId: customer?.erpnextId ?? null,
          contactName: contact?.name ?? '',
          contactPhone: contact?.phone ?? '',
          contactEmail: contact?.email ?? '',
          ticketNumber: ticket?.ticketNumber ?? ticket?.localId ?? null,
          callNo: call.callNo,
          coverage: call.coverage,
          engineers: engineers.map(e => ({ id: e.id.toString(), name: e.displayName, phone: e.phone })),
        },
        siteSnapshot: site
          ? {
              siteCode: site.siteCode,
              siteName: site.siteName,
              address: site.address,
              city: site.city,
              state: site.state,
              zipCode: site.zipCode,
              zone: site.zone,
              addressType: site.addressType,
            }
          : {},
        assetSnapshots: ticketAssets.map(ta => ({
          id: ta.asset.id.toString(),
          assetCode: ta.asset.assetCode,
          label: ta.asset.label,
          category: ta.asset.category,
          serialNumber: ta.asset.serialNumber,
          warrantyStatus: ta.asset.warrantyStatus,
        })),
        reportedProblem: ticket?.description || call.description || call.subject,
        createdBy: actorUserId,
        updatedBy: actorUserId,
      },
    });

    if (ticketTasks.length > 0) {
      await tx.serviceReportTask.createMany({
        data: ticketTasks.map((t, idx) => ({
          branchId,
          reportId: report.id,
          ticketTaskId: t.id,
          title: t.title,
          instructions: t.instructions,
          assetId: t.assetId,
          status: t.status || 'Pending',
          isMandatory: true,
          sortOrder: t.sortOrder ?? idx,
        })),
      });
    }

    const partLines = call.chargeLines.filter(l => l.lineType === 'Spare part' || l.lineType === 'Part');
    if (partLines.length > 0) {
      await tx.serviceReportPart.createMany({
        data: partLines.map(p => ({
          branchId,
          reportId: report.id,
          itemName: p.description || 'Estimated Part',
          description: p.description,
          qty: p.qty,
          unit: 'Nos',
          coverageType: call.coverage === 'AMC' || call.coverage === 'Warranty' ? call.coverage : 'Chargeable',
          isEstimated: true,
          unitRate: p.rate,
          recordedById: actorUserId,
        })),
      });
    }

    await tx.serviceReportRevision.create({
      data: {
        branchId,
        reportId: report.id,
        revisionNo: 1,
        status: 'Draft',
        changeSummary: 'Initial Field Service Report draft created',
        changedBy: actorUserId,
        snapshotJson: { reportNo, callNo: call.callNo, visitDate: visitDate.toISOString().slice(0, 10) },
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId,
      actorRef,
      action: 'fsr.created',
      subjectRef: `service_report:${report.id}`,
      outcome: 'succeeded',
      metadata: { reportNo, callId: call.id.toString() },
    });

    return tx.serviceReport.findUniqueOrThrow({
      where: { id: report.id },
      include: {
        tasks: { orderBy: { sortOrder: 'asc' } },
        parts: { orderBy: { id: 'asc' } },
        evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
        acknowledgements: { orderBy: { capturedAt: 'desc' } },
        revisions: { orderBy: { revisionNo: 'desc' } },
      },
    });
  });

  return created;
}

export async function updateServiceReportDraft(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    body: {
      resolutionStatus?: string;
      reportedProblem?: string;
      actualIssue?: string;
      inspectionFindings?: string;
      rootCause?: string;
      diagnosticObservations?: string;
      conditionBefore?: string;
      technicalReadings?: string;
      workPerformed?: string;
      repairDetails?: string;
      maintenanceActivities?: string;
      configurationChanges?: string;
      replacedComponents?: string;
      testingPerformed?: string;
      conditionAfter?: string;
      finalResolutionNotes?: string;
      recommendations?: string;
      tasks?: Array<{
        id?: string;
        title: string;
        instructions?: string;
        status: 'Pending' | 'Completed' | 'Not Applicable';
        remarks?: string;
        isMandatory?: boolean;
      }>;
      parts?: Array<{
        itemId?: string | null;
        itemCode?: string;
        itemName: string;
        description?: string;
        qty: number;
        unit?: string;
        serialNumber?: string;
        oldComponentDetails?: string;
        replacementDetails?: string;
        coverageType?: string;
        isEstimated?: boolean;
        unitRate?: number | null;
        remarks?: string;
      }>;
    };
  },
) {
  const { branchId, reportId, actorUserId, actorRef, permissions, body } = input;
  const report = await prisma.serviceReport.findFirst({
    where: { id: reportId, branchId, isDeleted: false },
    include: { tasks: true, acknowledgements: { where: { isInvalidated: false } } },
  });
  if (!report) throw new NotFoundError('Service report not found');

  const access = await assertEngineerOrCoordinatorAccess(prisma, branchId, report.callId, actorUserId, permissions, false);
  if (!['Draft', 'Correction Requested'].includes(report.status)) {
    throw new ConflictError('Request a correction before editing a submitted report.');
  }

  const now = new Date();
  const hasMaterialChange = Object.entries(body).some(([key, value]) =>
    value !== undefined && (key === 'tasks' || key === 'parts' || value !== report[key as keyof typeof report])
  );

  const activeAckForRev = report.acknowledgements.filter(a => a.revisionNo === report.currentRevision && !a.isInvalidated);
  const shouldInvalidateAck = hasMaterialChange && activeAckForRev.length > 0;
  const nextRevision = shouldInvalidateAck ? report.currentRevision + 1 : report.currentRevision;

  const updated = await prisma.$transaction(async tx => {
    if (shouldInvalidateAck) {
      await tx.serviceReportAcknowledgement.updateMany({
        where: { reportId, revisionNo: report.currentRevision, isInvalidated: false },
        data: {
          isInvalidated: true,
          invalidatedAt: now,
          invalidationReason: 'Report materially edited after customer acknowledgement; new signature required.',
        },
      });
    }

    if (body.tasks) {
      // Preserve mandatory tasks from silent deletion
      const mandatoryExisting = report.tasks.filter(t => t.isMandatory);
      const submittedIds = new Set(body.tasks.map(t => t.id).filter(Boolean));
      for (const mt of mandatoryExisting) {
        if (!submittedIds.has(mt.id.toString())) {
          throw new BadRequestError(`Mandatory task "${mt.title}" cannot be removed.`);
        }
      }
      await tx.serviceReportTask.deleteMany({ where: { branchId, reportId } });
      if (body.tasks.length > 0) {
        await tx.serviceReportTask.createMany({
          data: body.tasks.map((t, idx) => ({
            branchId,
            reportId,
            title: t.title.slice(0, 200),
            instructions: t.instructions ?? '',
            status: t.status,
            remarks: t.remarks ?? '',
            isMandatory: Boolean(t.isMandatory),
            completedById: t.status === 'Completed' ? actorUserId : null,
            completedByName: t.status === 'Completed' ? access.engineerName : '',
            completedAt: t.status === 'Completed' ? now : null,
            sortOrder: idx,
          })),
        });
      }
    }

    if (body.parts) {
      await tx.serviceReportPart.deleteMany({ where: { branchId, reportId } });
      if (body.parts.length > 0) {
        await tx.serviceReportPart.createMany({
          data: body.parts.map(p => ({
            branchId,
            reportId,
            itemId: p.itemId ? BigInt(p.itemId) : null,
            itemCode: p.itemCode ?? '',
            itemName: p.itemName.slice(0, 200),
            description: p.description ?? '',
            qty: p.qty,
            unit: p.unit ?? 'Nos',
            serialNumber: p.serialNumber ?? '',
            oldComponentDetails: p.oldComponentDetails ?? '',
            replacementDetails: p.replacementDetails ?? '',
            coverageType: p.coverageType ?? 'Chargeable',
            isEstimated: Boolean(p.isEstimated),
            unitRate: p.unitRate ?? null,
            remarks: p.remarks ?? '',
            recordedById: actorUserId,
          })),
        });
      }
    }

    const workEnd = report.workCompletedAt ?? (body.workPerformed ? now : null);
    const serviceDurationMin = diffMinutes(report.workStartedAt ?? report.arrivedAt, workEnd);

    const saved = await tx.serviceReport.update({
      where: { id: reportId, status: report.status, currentRevision: report.currentRevision },
      data: {
        currentRevision: nextRevision,
        resolutionStatus: body.resolutionStatus ?? report.resolutionStatus,
        reportedProblem: body.reportedProblem ?? report.reportedProblem,
        actualIssue: body.actualIssue ?? report.actualIssue,
        inspectionFindings: body.inspectionFindings ?? report.inspectionFindings,
        rootCause: body.rootCause ?? report.rootCause,
        diagnosticObservations: body.diagnosticObservations ?? report.diagnosticObservations,
        conditionBefore: body.conditionBefore ?? report.conditionBefore,
        technicalReadings: body.technicalReadings ?? report.technicalReadings,
        workPerformed: body.workPerformed ?? report.workPerformed,
        repairDetails: body.repairDetails ?? report.repairDetails,
        maintenanceActivities: body.maintenanceActivities ?? report.maintenanceActivities,
        configurationChanges: body.configurationChanges ?? report.configurationChanges,
        replacedComponents: body.replacedComponents ?? report.replacedComponents,
        testingPerformed: body.testingPerformed ?? report.testingPerformed,
        conditionAfter: body.conditionAfter ?? report.conditionAfter,
        finalResolutionNotes: body.finalResolutionNotes ?? report.finalResolutionNotes,
        recommendations: body.recommendations ?? report.recommendations,
        workCompletedAt: workEnd,
        serviceDurationMin,
        updatedBy: actorUserId,
      },
      include: {
        tasks: { orderBy: { sortOrder: 'asc' } },
        parts: { orderBy: { id: 'asc' } },
        evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
        acknowledgements: { orderBy: { capturedAt: 'desc' } },
        revisions: { orderBy: { revisionNo: 'desc' } },
      },
    });

    if (shouldInvalidateAck) {
      await tx.serviceReportRevision.create({
        data: {
          branchId,
          reportId,
          revisionNo: nextRevision,
          status: saved.status,
          changeSummary: 'Revised after customer acknowledgement; prior signature invalidated',
          changedBy: actorUserId,
          snapshotJson: { resolutionStatus: saved.resolutionStatus, workPerformed: saved.workPerformed },
        },
      });
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId,
      actorRef,
      action: shouldInvalidateAck ? 'fsr.revised_signature_invalidated' : 'fsr.draft_saved',
      subjectRef: `service_report:${reportId}`,
      outcome: 'succeeded',
      metadata: { revisionNo: nextRevision, invalidatedAck: shouldInvalidateAck },
    });

    return saved;
  });

  return { report: updated, signatureInvalidated: shouldInvalidateAck };
}

export async function addReportEvidence(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    attachmentsDir: string;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    originalName: string;
    mimeType: string;
    category: string;
    caption?: string;
    base64Data: string;
  },
) {
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
  });
  if (!report) throw new NotFoundError('Service report not found');
  const access = await assertEngineerOrCoordinatorAccess(prisma, input.branchId, report.callId, input.actorUserId, input.permissions, false);
  if (!['Draft', 'Correction Requested'].includes(report.status)) throw new ConflictError('Report is locked.');

  const ext = ALLOWED_EVIDENCE_MIMES[input.mimeType];
  if (!ext) throw new BadRequestError('Unsupported evidence file type. Allowed: PNG, JPEG, WebP, PDF.');
  if (!EVIDENCE_CATEGORIES.includes(input.category as (typeof EVIDENCE_CATEGORIES)[number])) {
    throw new BadRequestError('Invalid evidence category.');
  }

  const cleanB64 = input.base64Data.replace(/^data:[^;]+;base64,/, '');
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length === 0 || buf.length > MAX_EVIDENCE_BYTES) {
    throw new BadRequestError('Evidence file must be between 1 byte and 10 MB.');
  }
  if (!verifyMagicBytes(buf, input.mimeType)) {
    throw new BadRequestError('File signature does not match declared MIME type.');
  }

  const sha256 = createHash('sha256').update(buf).digest();
  const fsrDir = resolve(input.attachmentsDir, 'fsr');
  await mkdir(fsrDir, { recursive: true });
  const storedName = `${Date.now()}-${randomBytes(8).toString('hex')}.${ext}`;
  await writeFile(join(fsrDir, storedName), buf);

  try {
    const evidence = await prisma.$transaction(async tx => {
      const created = await tx.serviceReportEvidence.create({
        data: {
          branchId: input.branchId,
          reportId: report.id,
          storedName,
          originalName: input.originalName.slice(0, 200),
          mimeType: input.mimeType,
          sizeBytes: BigInt(buf.length),
          sha256,
          category: input.category,
          caption: (input.caption ?? '').slice(0, 250),
          visitDate: report.visitDate,
          uploadedById: input.actorUserId,
          uploadedByName: access.engineerName,
        },
      });
      await recordAuditEvent(tx as unknown as PrismaClient, {
        branchId: input.branchId,
        actorRef: input.actorRef,
        action: 'fsr.evidence_uploaded',
        subjectRef: `service_report:${report.id}`,
        outcome: 'succeeded',
        metadata: { category: input.category, sizeBytes: buf.length },
      });
      return created;
    });
    return evidence;
  } catch (err) {
    await unlink(join(fsrDir, storedName)).catch(() => {});
    throw err;
  }
}

export async function getReportEvidenceFile(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    evidenceId: bigint;
    attachmentsDir: string;
    actorUserId: bigint | null;
    permissions: string[];
  },
) {
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
  });
  if (!report) throw new NotFoundError('Service report not found');
  await assertEngineerOrCoordinatorAccess(prisma, input.branchId, report.callId, input.actorUserId, input.permissions, false);

  const ev = await prisma.serviceReportEvidence.findFirst({
    where: { id: input.evidenceId, reportId: report.id, branchId: input.branchId, isDeleted: false },
  });
  if (!ev) throw new NotFoundError('Evidence file not found');

  const bytes = await readFile(resolve(input.attachmentsDir, 'fsr', ev.storedName));
  return { evidence: ev, bytes };
}

export async function captureReportAcknowledgement(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    outcome: 'signed' | 'customer_unavailable' | 'signature_refused';
    repName?: string;
    repDesignation?: string;
    customerRemarks?: string;
    acknowledgementText?: string;
    acknowledgedCheckbox?: boolean;
    signatureDataUrl?: string;
    exceptionReason?: string;
  },
) {
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
  });
  if (!report) throw new NotFoundError('Service report not found');
  await assertEngineerOrCoordinatorAccess(prisma, input.branchId, report.callId, input.actorUserId, input.permissions, false);
  if (!['Draft', 'Correction Requested'].includes(report.status)) throw new ConflictError('Report is locked.');

  let sigSha256: string | null = null;
  if (input.outcome === 'signed') {
    if (!input.repName?.trim()) throw new BadRequestError('Customer representative name is required.');
    if (!input.acknowledgedCheckbox) throw new BadRequestError('Customer must confirm the service acknowledgement checkbox.');
    const m = typeof input.signatureDataUrl === 'string'
      ? input.signatureDataUrl.match(/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/)
      : null;
    if (!m || Buffer.from(m[1]!, 'base64').length < 120) {
      throw new BadRequestError('A valid non-empty customer signature is required.');
    }
    try {
      const bytes = Buffer.from(m[1]!, 'base64');
      if (bytes.length > 1048576 || bytes.readUInt32BE(16) > 4096 || bytes.readUInt32BE(20) > 2048) throw Error();
      const { data } = PNG.sync.read(bytes);
      if (!data.some((v, i) => i % 4 === 3 && v && data[i - 3]! < 240)) throw Error();
    } catch {
      throw new BadRequestError('Invalid or blank signature image.');
    }
    sigSha256 = createHash('sha256').update(m[1]!).digest('hex');
  } else if (!input.exceptionReason?.trim()) {
    throw new BadRequestError('Exception reason is required when customer signature cannot be obtained.');
  }

  const ackText = input.acknowledgementText?.trim()
    || 'I acknowledge that the documented service visit and inspection activities were performed. This does not constitute financial invoice approval.';

  return prisma.$transaction(async tx => {
    await tx.serviceReportAcknowledgement.updateMany({
      where: { reportId: report.id, revisionNo: report.currentRevision, isInvalidated: false },
      data: { isInvalidated: true, invalidatedAt: new Date(), invalidationReason: 'Superseded by newer acknowledgement' },
    });
    const ack = await tx.serviceReportAcknowledgement.create({
      data: {
        branchId: input.branchId,
        reportId: report.id,
        revisionNo: report.currentRevision,
        outcome: input.outcome,
        repName: (input.repName ?? '').trim(),
        repDesignation: (input.repDesignation ?? '').trim(),
        customerRemarks: (input.customerRemarks ?? '').trim(),
        acknowledgementText: ackText,
        acknowledgedCheckbox: Boolean(input.acknowledgedCheckbox),
        signatureDataUrl: input.outcome === 'signed' ? input.signatureDataUrl! : null,
        signatureSha256: sigSha256,
        exceptionReason: (input.exceptionReason ?? '').trim(),
        capturedById: input.actorUserId,
      },
    });
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      actorRef: input.actorRef,
      action: `fsr.acknowledgement_${input.outcome}`,
      subjectRef: `service_report:${report.id}`,
      outcome: 'succeeded',
      metadata: { revisionNo: report.currentRevision, repName: ack.repName },
    });
    return ack;
  });
}

export async function submitServiceReport(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    engineerAckName?: string;
    engineerSigData?: string | null;
  },
) {
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
    include: {
      tasks: true,
      acknowledgements: { where: { isInvalidated: false } },
    },
  });
  if (!report) throw new NotFoundError('Service report not found');
  const access = await assertEngineerOrCoordinatorAccess(prisma, input.branchId, report.callId, input.actorUserId, input.permissions, false);

  if (report.status !== 'Draft' && report.status !== 'Correction Requested') {
    throw new ConflictError(`Report is already in "${report.status}" state and cannot be re-submitted.`);
  }
  if (!report.actualIssue.trim() || !report.workPerformed.trim()) {
    throw new BadRequestError('Actual issue identified and Work performed are required before submitting.');
  }

  const incompleteMandatory = report.tasks.filter(t => t.isMandatory && t.status === 'Pending');
  if (
    incompleteMandatory.length > 0
    && (report.resolutionStatus === 'Resolved')
  ) {
    throw new BadRequestError(
      `Complete all mandatory service tasks before submitting as Resolved (${incompleteMandatory.map(t => t.title).join(', ')}).`,
    );
  }

  const validAck = report.acknowledgements.find(a => a.revisionNo === report.currentRevision && !a.isInvalidated);
  if (!validAck) {
    throw new BadRequestError('Customer signature or documented customer-unavailable/refusal exception is required for this report revision.');
  }

  const now = new Date();
  const companyBranding = report.brandingSnapshot ? null : await getCompanySettings(prisma);
  return prisma.$transaction(async tx => {
    const submitted = await tx.serviceReport.update({
      where: { id: report.id, status: report.status, currentRevision: report.currentRevision },
      data: {
        status: 'Submitted',
        submittedAt: now,
        workCompletedAt: report.workCompletedAt ?? now,
        serviceDurationMin: diffMinutes(report.workStartedAt ?? report.arrivedAt, report.workCompletedAt ?? now),
        engineerAckAt: now,
        engineerAckById: input.actorUserId,
        engineerAckName: access.engineerName,
        engineerSigData: input.engineerSigData ?? null,
        completedById: report.primaryEngineerId ?? access.engineerId ?? report.completedById,
        ...(companyBranding ? { brandingSnapshot: companyBranding } : {}),
        updatedBy: input.actorUserId,
      },
      include: {
        tasks: { orderBy: { sortOrder: 'asc' } },
        parts: { orderBy: { id: 'asc' } },
        evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
        acknowledgements: { orderBy: { capturedAt: 'desc' } },
        revisions: { orderBy: { revisionNo: 'desc' } },
      },
    });

    await tx.serviceReportRevision.upsert({
      where: { reportId_revisionNo: { reportId: report.id, revisionNo: report.currentRevision } },
      create: {
        branchId: input.branchId,
        reportId: report.id,
        revisionNo: report.currentRevision,
        status: 'Submitted',
        changeSummary: `Submitted for coordinator review (${submitted.resolutionStatus})`,
        changedBy: input.actorUserId,
        snapshotJson: {
          reportNo: submitted.reportNo,
          revisionNo: report.currentRevision,
          resolutionStatus: submitted.resolutionStatus,
          ackOutcome: validAck.outcome,
        },
      },
      update: {
        status: 'Submitted',
        changeSummary: `Submitted for coordinator review (${submitted.resolutionStatus})`,
        changedBy: input.actorUserId,
        snapshotJson: {
          reportNo: submitted.reportNo,
          revisionNo: report.currentRevision,
          resolutionStatus: submitted.resolutionStatus,
          ackOutcome: validAck.outcome,
        },
      },
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      actorRef: input.actorRef,
      action: 'fsr.submitted',
      subjectRef: `service_report:${report.id}`,
      outcome: 'succeeded',
      metadata: { reportNo: report.reportNo, resolutionStatus: report.resolutionStatus },
    });

    return submitted;
  });
}

export async function reviewServiceReport(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    actorUserId: bigint | null;
    actorRef: string;
    permissions: string[];
    decision: 'Under Review' | 'Correction Requested' | 'Approved';
    reviewNotes?: string;
    correctionReason?: string;
  },
) {
  await assertEngineerOrCoordinatorAccess(prisma, input.branchId, 0n, input.actorUserId, input.permissions, true);
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
  });
  if (!report) throw new NotFoundError('Service report not found');
  if (!['Submitted','Under Review'].includes(report.status)) throw new ConflictError('Only submitted reports can be reviewed.');
  if (input.decision === 'Correction Requested' && !input.correctionReason?.trim()) {
    throw new BadRequestError('Correction reason is required when requesting corrections.');
  }

  const now = new Date();
  return prisma.$transaction(async tx => {
    const updated = await tx.serviceReport.update({
      where: { id: report.id, status: report.status, currentRevision: report.currentRevision },
      data: {
        status: input.decision,
        reviewedAt: now,
        reviewedById: input.actorUserId,
        reviewNotes: input.reviewNotes?.trim() ?? report.reviewNotes,
        correctionReason: input.decision === 'Correction Requested' ? (input.correctionReason?.trim() ?? '') : '',
        approvedAt: input.decision === 'Approved' ? now : report.approvedAt,
        approvedById: input.decision === 'Approved' ? input.actorUserId : report.approvedById,
        updatedBy: input.actorUserId,
      },
      include: {
        tasks: { orderBy: { sortOrder: 'asc' } },
        parts: { orderBy: { id: 'asc' } },
        evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
        acknowledgements: { orderBy: { capturedAt: 'desc' } },
        revisions: { orderBy: { revisionNo: 'desc' } },
      },
    });

    if (input.decision === 'Approved') {
      const nextCallStatus = report.resolutionStatus === 'Resolved'
        ? 'Completed'
        : report.resolutionStatus === 'Pending Spare Parts'
          ? 'Awaiting Material'
          : report.resolutionStatus === 'Pending Customer Approval'
            ? 'Awaiting Approval'
            : 'Reschedule Required';

      await tx.serviceCall.update({
        where: { id: report.callId },
        data: {
          workDone: report.workPerformed,
          completedById: report.completedById ?? report.primaryEngineerId,
          status: nextCallStatus,
          ...(nextCallStatus === 'Completed' ? { completedAt: now } : {}),
          updatedBy: input.actorUserId,
        },
      });
    }

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      actorRef: input.actorRef,
      action: `fsr.review_${input.decision.toLowerCase().replace(/\s+/g, '_')}`,
      subjectRef: `service_report:${report.id}`,
      outcome: 'succeeded',
      metadata: { decision: input.decision },
    });

    return updated;
  });
}

export async function getServiceReportCounts(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    actorUserId: bigint | null;
    roleCode: string;
    permissions: string[];
  },
) {
  const isCoordinator =
    input.permissions.includes('*')
    || input.permissions.includes('tickets:close')
    || input.permissions.includes('calls:approve')
    || input.permissions.includes('reports:approve');

  let engineerId: bigint | null = null;
  let assignedCallIds: bigint[] | null = null;
  if (!isCoordinator) {
    if (!input.actorUserId || input.roleCode.toLowerCase() !== 'engineer') {
      return { assignedJobs: 0, draft: 0, submitted: 0, approved: 0, hasEngineerProfile: false };
    }
    const eng = await prisma.engineer.findFirst({
      where: { branchId: input.branchId, userId: input.actorUserId, isDeleted: false },
      select: { id: true },
    });
    if (!eng) {
      return { assignedJobs: 0, draft: 0, submitted: 0, approved: 0, hasEngineerProfile: false };
    }
    engineerId = eng.id;
    const ces = await prisma.callEngineer.findMany({ where: { engineerId: eng.id }, select: { callId: true } });
    assignedCallIds = ces.map(c => c.callId);
  }

  const callWhere = {
    branchId: input.branchId,
    isDeleted: false,
    status: { not: 'Cancelled' },
    ...(engineerId ? { engineers: { some: { engineerId } } } : { engineers: { some: {} } }),
  };

  const reportBaseWhere = {
    branchId: input.branchId,
    isDeleted: false,
    isConsolidated: false,
    ...(assignedCallIds ? { callId: { in: assignedCallIds } } : {}),
  };

  const [assignedJobs, grouped] = await Promise.all([
    prisma.serviceCall.count({ where: callWhere }),
    prisma.serviceReport.groupBy({
      by: ['status'],
      where: reportBaseWhere,
      _count: { _all: true },
    }),
  ]);

  let draft = 0;
  let submitted = 0;
  let approved = 0;
  for (const g of grouped) {
    if (g.status === 'Draft' || g.status === 'Correction Requested') draft += g._count._all;
    else if (g.status === 'Submitted' || g.status === 'Under Review') submitted += g._count._all;
    else if (g.status === 'Approved') approved += g._count._all;
  }

  return {
    assignedJobs,
    draft,
    submitted,
    approved,
    hasEngineerProfile: isCoordinator || engineerId !== null,
  };
}

export async function listEligibleCallsForServiceReports(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    actorUserId: bigint | null;
    roleCode: string;
    permissions: string[];
    q?: string;
  },
) {
  const isCoordinator =
    input.permissions.includes('*')
    || input.permissions.includes('tickets:close')
    || input.permissions.includes('calls:approve')
    || input.permissions.includes('reports:approve');

  let engineerId: bigint | null = null;
  if (!isCoordinator) {
    if (!input.actorUserId || input.roleCode.toLowerCase() !== 'engineer') {
      throw new ForbiddenError('Field service access required.');
    }
    const eng = await prisma.engineer.findFirst({
      where: { branchId: input.branchId, userId: input.actorUserId, isDeleted: false },
      select: { id: true },
    });
    if (!eng) {
      return { items: [], hasEngineerProfile: false };
    }
    engineerId = eng.id;
  }

  const q = input.q?.trim().toLowerCase();
  const rawCalls = await prisma.serviceCall.findMany({
    where: {
      branchId: input.branchId,
      isDeleted: false,
      status: { not: 'Cancelled' },
      ...(engineerId ? { engineers: { some: { engineerId } } } : { engineers: { some: {} } }),
    },
    include: {
      engineers: true,
      visitDays: {
        orderBy: [{ visitDate: 'asc' }, { id: 'asc' }],
      },
    },
    orderBy: [{ scheduledDate: 'desc' }, { id: 'desc' }],
    take: 150,
  });

  const callIds = rawCalls.map(c => c.id);
  const customerIds = [...new Set(rawCalls.map(c => c.customerId))];
  const siteIds = [...new Set(rawCalls.map(c => c.siteId))];
  const ticketIds = [...new Set(rawCalls.map(c => c.ticketId).filter((id): id is bigint => id !== null))];
  const engIds = [...new Set(rawCalls.flatMap(c => c.engineers.map(e => e.engineerId)))];

  const [customers, sites, tickets, engineers, reports] = await Promise.all([
    customerIds.length
      ? prisma.customer.findMany({ where: { branchId: input.branchId, id: { in: customerIds } }, select: { id: true, name: true } })
      : [],
    siteIds.length
      ? prisma.site.findMany({
          where: { branchId: input.branchId, id: { in: siteIds } },
          select: { id: true, siteCode: true, siteName: true, address: true, city: true, state: true, latitude: true, longitude: true },
        })
      : [],
    ticketIds.length
      ? prisma.ticket.findMany({
          where: { branchId: input.branchId, id: { in: ticketIds } },
          select: { id: true, ticketNumber: true, localId: true, summary: true, localStatus: true, coverageType: true },
        })
      : [],
    engIds.length
      ? prisma.engineer.findMany({ where: { branchId: input.branchId, id: { in: engIds } }, select: { id: true, displayName: true } })
      : [],
    callIds.length
      ? prisma.serviceReport.findMany({
          where: { branchId: input.branchId, callId: { in: callIds }, isDeleted: false, isConsolidated: false },
          select: { id: true, callId: true, reportNo: true, visitDayId: true, visitDate: true, status: true, resolutionStatus: true, updatedAt: true },
          orderBy: [{ visitDate: 'desc' }, { id: 'desc' }],
        })
      : [],
  ]);

  const customerMap = new Map(customers.map(c => [c.id.toString(), c]));
  const siteMap = new Map(sites.map(s => [s.id.toString(), s]));
  const ticketMap = new Map(tickets.map(t => [t.id.toString(), t]));
  const engMap = new Map(engineers.map(e => [e.id.toString(), e]));
  const reportMap = new Map<string, typeof reports>();
  for (const r of reports) {
    const k = r.callId.toString();
    const arr = reportMap.get(k) ?? [];
    arr.push(r);
    reportMap.set(k, arr);
  }

  let items = rawCalls.map(c => ({
    ...c,
    customer: customerMap.get(c.customerId.toString()) ?? null,
    site: siteMap.get(c.siteId.toString()) ?? null,
    ticket: c.ticketId ? (ticketMap.get(c.ticketId.toString()) ?? null) : null,
    serviceReports: reportMap.get(c.id.toString()) ?? [],
    engineers: c.engineers.map(e => ({
      ...e,
      engineer: engMap.get(e.engineerId.toString()) ?? null,
    })),
  }));

  if (q) {
    items = items.filter(c =>
      c.callNo.toLowerCase().includes(q)
      || c.subject.toLowerCase().includes(q)
      || (c.customer?.name ?? '').toLowerCase().includes(q)
      || (c.site?.siteName ?? '').toLowerCase().includes(q)
      || (c.site?.address ?? '').toLowerCase().includes(q)
      || (c.ticket?.ticketNumber ?? '').toLowerCase().includes(q),
    );
  }

  return { items: items.slice(0, 100), hasEngineerProfile: true };
}
