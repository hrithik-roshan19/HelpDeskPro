import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { NotFoundError } from '../errors.ts';
import { getCompanyLogoImage, getCompanySettings } from './companyBrandingService.ts';

function fmtIst(d?: Date | string | null): string {
  if (!d) return '-';
  const dt = typeof d === 'string' ? new Date(d) : d;
  if (Number.isNaN(dt.getTime())) return '-';
  return dt.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export async function generateAndStoreFsrPdf(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    reportId: bigint;
    attachmentsDir: string;
  },
): Promise<{ buffer: Buffer; filename: string; reportNo: string }> {
  const report = await prisma.serviceReport.findFirst({
    where: { id: input.reportId, branchId: input.branchId, isDeleted: false },
    include: {
      tasks: { orderBy: { sortOrder: 'asc' } },
      parts: { orderBy: { id: 'asc' } },
      evidences: { where: { isDeleted: false }, orderBy: { uploadedAt: 'asc' } },
      acknowledgements: { where: { isInvalidated: false }, orderBy: { capturedAt: 'desc' } },
    },
  });
  if (!report) throw new NotFoundError('Service report not found');

  const [company, logoImg] = await Promise.all([
    getCompanySettings(prisma),
    getCompanyLogoImage(prisma, 'light'),
  ]);

  const custSnap = (report.customerSnapshot ?? {}) as Record<string, unknown>;
  const siteSnap = (report.siteSnapshot ?? {}) as Record<string, unknown>;
  const assetSnaps = Array.isArray(report.assetSnapshots) ? (report.assetSnapshots as Array<Record<string, unknown>>) : [];
  const activeAck = report.acknowledgements[0] ?? null;

  const doc = new PDFDocument({ size: 'A4', margin: 40, bufferPages: true });
  const chunks: Buffer[] = [];
  doc.on('data', chunk => chunks.push(chunk as Buffer));

  const accent = company.primaryColor || '#0f6e56';

  // Header Banner
  doc.rect(40, 36, 515, 58).fill(accent);
  if (logoImg && (logoImg.type === 'image/png' || logoImg.type === 'image/jpeg')) {
    try {
      doc.image(logoImg.bytes, 48, 44, { fit: [42, 42] });
    } catch {
      // Ignore unsupported image decode
    }
  }
  doc.fillColor('#ffffff').fontSize(15).font('Helvetica-Bold').text(company.companyName || 'Dreamzcraft Infomatics Pvt. Ltd.', 100, 44);
  doc.fontSize(9).font('Helvetica').text(`${company.appName || 'HelpDesk Pro'} — Digital Field Service Report`, 100, 63);
  doc.fontSize(11).font('Helvetica-Bold').text(report.reportNo, 400, 46, { width: 145, align: 'right' });
  doc.fontSize(8).font('Helvetica').text(`Status: ${report.status} | Rev ${report.currentRevision}`, 400, 64, { width: 145, align: 'right' });

  doc.fillColor('#111827');
  doc.y = 108;

  const sectionTitle = (title: string) => {
    if (doc.y > 720) doc.addPage();
    doc.moveDown(0.5);
    doc.fontSize(10).font('Helvetica-Bold').fillColor(accent).text(title.toUpperCase());
    doc.moveTo(40, doc.y + 2).lineTo(555, doc.y + 2).strokeColor('#d1d5db').lineWidth(0.6).stroke();
    doc.moveDown(0.4);
    doc.fillColor('#111827').font('Helvetica').fontSize(9);
  };

  const kvLine = (label: string, val: string) => {
    doc.font('Helvetica-Bold').text(`${label}: `, { continued: true }).font('Helvetica').text(val || '-');
  };

  sectionTitle('Customer & Service Call Information');
  kvLine('Customer', String(custSnap.name ?? '-'));
  kvLine('Contact', [custSnap.contactName, custSnap.contactPhone, custSnap.contactEmail].filter(Boolean).join(' | ') || '-');
  kvLine('Ticket / Call', `${custSnap.ticketNumber ?? '-'} / ${custSnap.callNo ?? '-'}`);
  kvLine('Coverage', String(custSnap.coverage ?? '-'));
  kvLine('Site', [siteSnap.siteCode, siteSnap.siteName, siteSnap.address, siteSnap.city, siteSnap.state, siteSnap.zipCode].filter(Boolean).join(', ') || '-');
  kvLine('Visit Date', report.visitDate.toISOString().slice(0, 10));
  kvLine('Timestamps', `Arrived: ${fmtIst(report.arrivedAt)} | Work Start: ${fmtIst(report.workStartedAt)} | Completed: ${fmtIst(report.workCompletedAt)} | Departed: ${fmtIst(report.departedAt)}`);
  kvLine('Durations', `Travel: ${report.travelDurationMin ?? '-'} min | Service: ${report.serviceDurationMin ?? '-'} min`);
  if (assetSnaps.length > 0) {
    kvLine('Assets', assetSnaps.map(a => `${a.assetCode ?? ''} ${a.label ?? ''} (S/N: ${a.serialNumber ?? 'N/A'})`).join('; '));
  }

  sectionTitle('Technical Inspection & Work Performed');
  kvLine('Reported Problem', report.reportedProblem);
  kvLine('Actual Issue Identified', report.actualIssue);
  kvLine('Inspection Findings', report.inspectionFindings);
  kvLine('Root Cause', report.rootCause);
  kvLine('Equipment Condition Before', report.conditionBefore);
  kvLine('Work Performed', report.workPerformed);
  kvLine('Repair / Maintenance Details', [report.repairDetails, report.maintenanceActivities].filter(Boolean).join(' | '));
  kvLine('Replaced Components', report.replacedComponents);
  kvLine('Testing Performed', report.testingPerformed);
  kvLine('Equipment Condition After', report.conditionAfter);
  kvLine('Resolution Status', report.resolutionStatus);
  kvLine('Final Resolution Notes', report.finalResolutionNotes);
  kvLine('Recommendations', report.recommendations);

  if (report.tasks.length > 0) {
    sectionTitle(`Service Task Checklist (${report.tasks.length})`);
    for (const t of report.tasks) {
      if (doc.y > 740) doc.addPage();
      doc.font('Helvetica-Bold').text(`[${t.status}] ${t.title}`, { continued: Boolean(t.remarks) });
      if (t.remarks) doc.font('Helvetica').text(` — ${t.remarks}`);
      if (t.completedByName) {
        doc.fontSize(8).fillColor('#4b5563').text(`Completed by ${t.completedByName} at ${fmtIst(t.completedAt)}`);
        doc.fontSize(9).fillColor('#111827');
      }
    }
  }

  if (report.parts.length > 0) {
    sectionTitle(`Parts & Materials Used (${report.parts.length})`);
    for (const p of report.parts) {
      if (doc.y > 740) doc.addPage();
      const tag = p.isEstimated ? 'Estimated' : 'Consumed';
      doc.text(`• [${tag}] ${p.itemCode ? `${p.itemCode} - ` : ''}${p.itemName} | Qty: ${p.qty} ${p.unit} | Coverage: ${p.coverageType}${p.serialNumber ? ` | S/N: ${p.serialNumber}` : ''}`);
      if (p.oldComponentDetails || p.replacementDetails) {
        doc.fontSize(8).fillColor('#4b5563').text(`  Old: ${p.oldComponentDetails || '-'} -> New: ${p.replacementDetails || '-'}`);
        doc.fontSize(9).fillColor('#111827');
      }
    }
  }

  const imageEvidences = report.evidences.filter(e => e.mimeType.startsWith('image/'));
  if (imageEvidences.length > 0) {
    sectionTitle(`Photographic Evidence (${imageEvidences.length})`);
    for (const ev of imageEvidences) {
      if (doc.y > 580) doc.addPage();
      doc.fontSize(8).font('Helvetica-Bold').text(`[${ev.category.toUpperCase()}] ${ev.caption || ev.originalName} (${fmtIst(ev.uploadedAt)})`);
      const filePath = resolve(input.attachmentsDir, 'fsr', ev.storedName);
      if (existsSync(filePath)) {
        try {
          const imgBytes = await readFile(filePath);
          doc.image(imgBytes, 45, doc.y + 4, { fit: [220, 140] });
          doc.y += 150;
        } catch {
          doc.font('Helvetica').text('(Image preview unavailable in PDF)');
        }
      }
      doc.fontSize(9).font('Helvetica');
    }
  }

  sectionTitle('Customer & Engineer Acknowledgement');
  if (activeAck) {
    kvLine('Outcome', activeAck.outcome);
    if (activeAck.outcome === 'signed') {
      kvLine('Customer Representative', `${activeAck.repName}${activeAck.repDesignation ? ` (${activeAck.repDesignation})` : ''}`);
      kvLine('Acknowledgement', activeAck.acknowledgementText);
      kvLine('Customer Remarks', activeAck.customerRemarks);
      kvLine('Signed At', fmtIst(activeAck.capturedAt));
      if (activeAck.signatureDataUrl) {
        const b64 = activeAck.signatureDataUrl.replace(/^data:image\/png;base64,/, '');
        try {
          if (doc.y > 680) doc.addPage();
          doc.image(Buffer.from(b64, 'base64'), 45, doc.y + 4, { fit: [180, 65] });
          doc.y += 74;
        } catch {
          // Ignore malformed image
        }
      }
    } else {
      kvLine('Exception Reason', activeAck.exceptionReason);
      kvLine('Recorded At', fmtIst(activeAck.capturedAt));
    }
  } else {
    doc.text('Pending customer acknowledgement.');
  }

  kvLine('Engineer Confirmation', report.engineerAckName ? `${report.engineerAckName} (${fmtIst(report.engineerAckAt)})` : 'Pending');
  kvLine('Coordinator Approval', report.approvedAt ? `Approved at ${fmtIst(report.approvedAt)} (${report.reviewNotes || 'OK'})` : report.status);

  // Page numbering footer
  const range = doc.bufferedPageRange();
  const generatedText = `Generated ${fmtIst(new Date())} | ${company.companyName}`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.fontSize(8).fillColor('#6b7280').text(generatedText, 40, 792, { width: 350, align: 'left' });
    doc.text(`Page ${i + 1} of ${range.count}`, 400, 792, { width: 155, align: 'right' });
  }

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => doc.destroy(new Error('PDF rendering timed out')), 15000);
    doc.once('error', err => { clearTimeout(timer); reject(err); });
    doc.once('end', () => { clearTimeout(timer); resolve(); });
    doc.end();
  });
  const buffer = Buffer.concat(chunks);

  const pdfDir = resolve(input.attachmentsDir, 'fsr-pdfs');
  await mkdir(pdfDir, { recursive: true });
  const filename = `${report.reportNo}-rev${report.currentRevision}.pdf`;
  await writeFile(join(pdfDir, filename), buffer);

  await prisma.serviceReport.update({
    where: { id: report.id },
    data: {
      pdfStoredName: filename,
      pdfGeneratedAt: new Date(),
      pdfRevision: report.currentRevision,
    },
  });

  return { buffer, filename, reportNo: report.reportNo };
}
