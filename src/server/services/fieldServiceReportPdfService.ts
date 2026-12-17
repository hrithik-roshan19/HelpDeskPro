import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { NotFoundError } from '../errors.ts';
import { getCompanyLogoImage, getCompanySettings } from './companyBrandingService.ts';

const PAGE_W = 595.28;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 523.28pt
const TOP_Y = 32;
const PAGE_BOTTOM = 772;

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

function fmtInrPdf(val?: number | string | null): string {
  if (val === null || val === undefined || val === '') return '-';
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return '-';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function registerUnicodeFonts(doc: InstanceType<typeof PDFDocument>): { body: string; bold: string } {
  const bundledRegular = resolve('assets/fonts/NotoSansDevanagari-Regular.ttf');
  const bundledBold = resolve('assets/fonts/NotoSansDevanagari-Bold.ttf');
  if (existsSync(bundledRegular)) {
    doc.registerFont('FsrBody', bundledRegular);
    doc.registerFont('FsrBold', existsSync(bundledBold) ? bundledBold : bundledRegular);
    return { body: 'FsrBody', bold: 'FsrBold' };
  }

  const winNirmala = 'C:\\Windows\\Fonts\\Nirmala.ttc';
  if (existsSync(winNirmala)) {
    try {
      doc.registerFont('FsrBody', winNirmala, 'NirmalaUI');
      doc.registerFont('FsrBold', winNirmala, 'NirmalaUI-Bold');
      return { body: 'FsrBody', bold: 'FsrBold' };
    } catch {
      // Fall through to Arial / Helvetica
    }
  }

  const winArial = 'C:\\Windows\\Fonts\\arial.ttf';
  const winArialBold = 'C:\\Windows\\Fonts\\arialbd.ttf';
  if (existsSync(winArial)) {
    doc.registerFont('FsrBody', winArial);
    doc.registerFont('FsrBold', existsSync(winArialBold) ? winArialBold : winArial);
    return { body: 'FsrBody', bold: 'FsrBold' };
  }

  return { body: 'Helvetica', bold: 'Helvetica-Bold' };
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
  const engineersSnap = Array.isArray(custSnap.engineers) ? (custSnap.engineers as Array<Record<string, unknown>>) : [];
  const activeAck = report.acknowledgements[0] ?? null;

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP_Y, bottom: 16, left: MARGIN_X, right: MARGIN_X },
    bufferPages: true,
  });
  const chunks: Buffer[] = [];
  doc.on('data', chunk => chunks.push(chunk as Buffer));

  const fonts = registerUnicodeFonts(doc);
  const accent = company.primaryColor || '#0f6e56';

  const ensureSpace = (needed: number) => {
    if (doc.y + needed > PAGE_BOTTOM) {
      doc.addPage();
      doc.x = MARGIN_X;
      doc.y = TOP_Y;
    }
  };

  // ── 1. Header Banner ──
  const bannerH = 68;
  doc.rect(MARGIN_X, TOP_Y, CONTENT_W, bannerH).fill(accent);
  let textStartX = MARGIN_X + 12;
  if (logoImg && (logoImg.type === 'image/png' || logoImg.type === 'image/jpeg')) {
    try {
      doc.image(logoImg.bytes, MARGIN_X + 10, TOP_Y + 12, { fit: [44, 44] });
      textStartX = MARGIN_X + 62;
    } catch {
      // Ignore unsupported image decode
    }
  }

  const leftBannerW = 315;
  doc.fillColor('#ffffff').font(fonts.bold).fontSize(13.5).text(
    company.companyName || 'Dreamzcraft Infomatics Pvt. Ltd.',
    textStartX,
    TOP_Y + 10,
    { width: leftBannerW, lineBreak: false, ellipsis: true },
  );
  doc.font(fonts.body).fontSize(8.5).text(
    `${company.appName || 'HelpDesk Pro'} — Digital Field Service Report`,
    textStartX,
    TOP_Y + 29,
    { width: leftBannerW, lineBreak: false, ellipsis: true },
  );
  const contactLine = [
    company.gstin ? `GSTIN: ${company.gstin}` : '',
    company.phone,
    company.email,
  ].filter(Boolean).join('  |  ');
  if (contactLine) {
    doc.fontSize(7.5).text(contactLine, textStartX, TOP_Y + 44, {
      width: leftBannerW,
      lineBreak: false,
      ellipsis: true,
    });
  }

  const rightBoxX = MARGIN_X + CONTENT_W - 155;
  doc.font(fonts.bold).fontSize(11).text(report.reportNo, rightBoxX, TOP_Y + 12, {
    width: 143,
    align: 'right',
    lineBreak: false,
  });
  doc.font(fonts.body).fontSize(8).text(`Status: ${report.status}`, rightBoxX, TOP_Y + 30, {
    width: 143,
    align: 'right',
    lineBreak: false,
  });
  doc.fontSize(8).text(`Revision: ${report.currentRevision}`, rightBoxX, TOP_Y + 43, {
    width: 143,
    align: 'right',
    lineBreak: false,
  });

  // Explicitly reset both X and Y after header!
  doc.x = MARGIN_X;
  doc.y = TOP_Y + bannerH + 14;
  doc.fillColor('#111827').font(fonts.body).fontSize(9);

  const sectionTitle = (title: string) => {
    ensureSpace(44);
    doc.moveDown(0.35);
    const y = doc.y;
    doc.font(fonts.bold).fontSize(9.5).fillColor(accent).text(title.toUpperCase(), MARGIN_X, y, {
      width: CONTENT_W,
    });
    const lineY = doc.y + 2;
    doc.moveTo(MARGIN_X, lineY).lineTo(MARGIN_X + CONTENT_W, lineY).strokeColor('#cbd5e1').lineWidth(0.7).stroke();
    doc.x = MARGIN_X;
    doc.y = lineY + 6;
    doc.fillColor('#111827').font(fonts.body).fontSize(8.5);
  };

  const drawKvRow = (label: string, value: string | null | undefined) => {
    const cleanVal = (value ?? '').trim() || '-';
    const labelW = 142;
    const valW = CONTENT_W - labelW - 8;
    doc.font(fonts.bold).fontSize(8.5);
    const lh = doc.heightOfString(`${label}:`, { width: labelW });
    doc.font(fonts.body).fontSize(8.5);
    const vh = doc.heightOfString(cleanVal, { width: valW });
    const rowH = Math.max(lh, vh) + 4;
    ensureSpace(rowH + 4);
    const y = doc.y;
    doc.font(fonts.bold).fillColor('#374151').text(`${label}:`, MARGIN_X, y, { width: labelW });
    doc.font(fonts.body).fillColor('#111827').text(cleanVal, MARGIN_X + labelW + 8, y, { width: valW });
    doc.x = MARGIN_X;
    doc.y = y + rowH;
  };

  // ── 2. Customer & Service Call Summary Box ──
  sectionTitle('Customer & Service Call Information');
  const siteAddress = [
    siteSnap.siteCode,
    siteSnap.siteName,
    siteSnap.address,
    siteSnap.city,
    siteSnap.state,
    siteSnap.zipCode,
  ].filter(Boolean).join(', ') || '-';
  const engineerNames = engineersSnap.map(e => String(e.name ?? '')).filter(Boolean).join(', ')
    || report.engineerAckName
    || '-';
  const contactText = [custSnap.contactName, custSnap.contactPhone, custSnap.contactEmail].filter(Boolean).join(' | ') || '-';

  const leftColItems: Array<[string, string]> = [
    ['Customer', String(custSnap.name ?? '-')],
    ['Contact Person', contactText],
    ['Service Address', siteAddress],
    ['Ticket / Call #', `${String(custSnap.ticketNumber ?? '-')} / ${String(custSnap.callNo ?? '-')}`],
  ];
  const rightColItems: Array<[string, string]> = [
    ['Assigned Engineer', engineerNames],
    ['Visit Date', report.visitDate.toISOString().slice(0, 10)],
    ['Coverage', String(custSnap.coverage ?? '-')],
    ['Durations', `Travel: ${report.travelDurationMin ?? '-'} min | Service: ${report.serviceDurationMin ?? '-'} min`],
  ];

  const colW = (CONTENT_W - 24) / 2;
  const measureCol = (items: Array<[string, string]>) =>
    items.reduce((sum, [k, v]) => {
      doc.font(fonts.bold).fontSize(8);
      const kh = doc.heightOfString(`${k}: `, { width: colW });
      doc.font(fonts.body).fontSize(8);
      const vh = doc.heightOfString(`${k}: ${v}`, { width: colW });
      return sum + Math.max(kh, vh) + 3;
    }, 0);
  const timestampsText = `Arrived: ${fmtIst(report.arrivedAt)}  |  Work Start: ${fmtIst(report.workStartedAt)}  |  Completed: ${fmtIst(report.workCompletedAt)}  |  Departed: ${fmtIst(report.departedAt)}`;
  doc.font(fonts.body).fontSize(8);
  const tsHeight = doc.heightOfString(`Timestamps: ${timestampsText}`, { width: CONTENT_W - 16 });
  const assetsText = assetSnaps.length > 0
    ? assetSnaps.map(a => `${a.assetCode ?? ''} ${a.label ?? ''}${a.serialNumber ? ` (S/N: ${a.serialNumber})` : ''}`).join('; ')
    : '';
  const assetHeight = assetsText ? doc.heightOfString(`Assets: ${assetsText}`, { width: CONTENT_W - 16 }) + 4 : 0;
  const boxH = Math.max(measureCol(leftColItems), measureCol(rightColItems)) + tsHeight + assetHeight + 22;

  ensureSpace(boxH + 6);
  const boxY = doc.y;
  doc.roundedRect(MARGIN_X, boxY, CONTENT_W, boxH, 4).fillAndStroke('#f8fafc', '#cbd5e1');

  let ly = boxY + 8;
  for (const [k, v] of leftColItems) {
    doc.font(fonts.bold).fontSize(8).fillColor('#374151').text(`${k}: `, MARGIN_X + 8, ly, {
      width: colW,
      continued: true,
    });
    doc.font(fonts.body).fillColor('#111827').text(v, { width: colW });
    ly = doc.y + 3;
  }

  let ry = boxY + 8;
  const rightColX = MARGIN_X + colW + 16;
  for (const [k, v] of rightColItems) {
    doc.font(fonts.bold).fontSize(8).fillColor('#374151').text(`${k}: `, rightColX, ry, {
      width: colW,
      continued: true,
    });
    doc.font(fonts.body).fillColor('#111827').text(v, { width: colW });
    ry = doc.y + 3;
  }

  let bottomInnerY = Math.max(ly, ry) + 2;
  doc.font(fonts.bold).fontSize(8).fillColor('#374151').text('Timestamps: ', MARGIN_X + 8, bottomInnerY, {
    width: CONTENT_W - 16,
    continued: true,
  });
  doc.font(fonts.body).fillColor('#111827').text(timestampsText, { width: CONTENT_W - 16 });
  bottomInnerY = doc.y + 3;

  if (assetsText) {
    doc.font(fonts.bold).fontSize(8).fillColor('#374151').text('Assets: ', MARGIN_X + 8, bottomInnerY, {
      width: CONTENT_W - 16,
      continued: true,
    });
    doc.font(fonts.body).fillColor('#111827').text(assetsText, { width: CONTENT_W - 16 });
  }

  doc.x = MARGIN_X;
  doc.y = boxY + boxH + 10;

  // ── 3. Technical Documentation ──
  sectionTitle('Technical Inspection & Work Performed');
  drawKvRow('Reported Problem', report.reportedProblem);
  drawKvRow('Actual Issue Identified', report.actualIssue);
  drawKvRow('Inspection Findings', report.inspectionFindings);
  drawKvRow('Root Cause', report.rootCause);
  drawKvRow('Condition Before', report.conditionBefore);
  drawKvRow('Work Performed', report.workPerformed);
  if (report.repairDetails || report.maintenanceActivities) {
    drawKvRow('Repair / Maintenance', [report.repairDetails, report.maintenanceActivities].filter(Boolean).join(' | '));
  }
  if (report.replacedComponents) drawKvRow('Replaced Components', report.replacedComponents);
  drawKvRow('Testing Performed', report.testingPerformed);
  if (report.conditionAfter) drawKvRow('Condition After', report.conditionAfter);
  drawKvRow('Resolution Status', report.resolutionStatus);
  if (report.finalResolutionNotes) drawKvRow('Resolution Notes', report.finalResolutionNotes);
  drawKvRow('Recommendations', report.recommendations);

  // ── Helper for Structured Tables with Repeated Headers ──
  const drawTable = (
    title: string,
    columns: Array<{ label: string; width: number; align?: 'left' | 'right' | 'center' }>,
    rows: string[][],
  ) => {
    sectionTitle(title);
    const drawHeader = () => {
      ensureSpace(24);
      const hy = doc.y;
      doc.rect(MARGIN_X, hy, CONTENT_W, 18).fill('#e6f4f1');
      let cx = MARGIN_X + 5;
      doc.font(fonts.bold).fontSize(8).fillColor('#0f6e56');
      for (const col of columns) {
        doc.text(col.label, cx, hy + 5, { width: col.width - 8, align: col.align ?? 'left', lineBreak: false });
        cx += col.width;
      }
      doc.x = MARGIN_X;
      doc.y = hy + 20;
    };

    drawHeader();
    rows.forEach((cells, rIdx) => {
      doc.font(fonts.body).fontSize(8);
      const rowH = Math.max(
        16,
        ...cells.map((cell, cIdx) => doc.heightOfString(cell || '-', { width: columns[cIdx]!.width - 8 }) + 6),
      );
      if (doc.y + rowH > PAGE_BOTTOM) {
        doc.addPage();
        doc.x = MARGIN_X;
        doc.y = TOP_Y;
        drawHeader();
      }
      const ry2 = doc.y;
      if (rIdx % 2 === 1) {
        doc.rect(MARGIN_X, ry2, CONTENT_W, rowH).fill('#f8fafc');
      }
      doc.moveTo(MARGIN_X, ry2 + rowH).lineTo(MARGIN_X + CONTENT_W, ry2 + rowH).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
      let cx = MARGIN_X + 5;
      doc.fillColor('#111827').font(fonts.body).fontSize(8);
      cells.forEach((cell, cIdx) => {
        doc.text(cell || '-', cx, ry2 + 4, {
          width: columns[cIdx]!.width - 8,
          align: columns[cIdx]!.align ?? 'left',
        });
        cx += columns[cIdx]!.width;
      });
      doc.x = MARGIN_X;
      doc.y = ry2 + rowH;
    });
    doc.moveDown(0.3);
  };

  // ── 4. Service Task Checklist Table ──
  if (report.tasks.length > 0) {
    drawTable(
      `Service Task Checklist (${report.tasks.length})`,
      [
        { label: 'Task', width: 250 },
        { label: 'Status', width: 90 },
        { label: 'Remarks', width: CONTENT_W - 340 },
      ],
      report.tasks.map(t => [
        t.title + (t.isMandatory ? ' *' : ''),
        t.status,
        t.remarks || (t.completedByName ? `Completed by ${t.completedByName}` : '-'),
      ]),
    );
  }

  // ── 5. Parts & Materials Table ──
  if (report.parts.length > 0) {
    drawTable(
      `Parts & Materials (${report.parts.length})`,
      [
        { label: 'Item Code & Description', width: 235 },
        { label: 'Qty', width: 45, align: 'right' },
        { label: 'Unit', width: 55 },
        { label: 'Coverage / Rate', width: CONTENT_W - 335 },
      ],
      report.parts.map(p => [
        `${p.itemCode ? `${p.itemCode} — ` : ''}${p.itemName}${p.serialNumber ? ` (S/N: ${p.serialNumber})` : ''}`,
        String(p.qty),
        p.unit || 'Nos',
        `${p.coverageType}${p.unitRate != null ? ` (${fmtInrPdf(p.unitRate.toString())})` : ''}${p.isEstimated ? ' [Est]' : ''}`,
      ]),
    );
  }

  // ── 6. Photographic Evidence (2-Column Grid) ──
  const imageEvidences = report.evidences.filter(e => e.mimeType.startsWith('image/'));
  if (imageEvidences.length > 0) {
    sectionTitle(`Photographic Evidence (${imageEvidences.length})`);
    const cardGap = 13;
    const cardW = (CONTENT_W - cardGap) / 2;
    const cardH = 170;

    for (let i = 0; i < imageEvidences.length; i += 2) {
      ensureSpace(cardH + 8);
      const rowY = doc.y;
      for (let col = 0; col < 2; col++) {
        const ev = imageEvidences[i + col];
        if (!ev) break;
        const cx = MARGIN_X + col * (cardW + cardGap);
        doc.roundedRect(cx, rowY, cardW, cardH, 4).fillAndStroke('#ffffff', '#cbd5e1');
        doc.font(fonts.bold).fontSize(7.5).fillColor(accent).text(
          `${ev.category.toUpperCase()}  •  ${fmtIst(ev.uploadedAt)}`,
          cx + 8,
          rowY + 6,
          { width: cardW - 16, lineBreak: false, ellipsis: true },
        );
        const filePath = resolve(input.attachmentsDir, 'fsr', ev.storedName);
        if (existsSync(filePath)) {
          try {
            const imgBytes = await readFile(filePath);
            doc.image(imgBytes, cx + 8, rowY + 20, { fit: [cardW - 16, 120], align: 'center', valign: 'center' });
          } catch {
            doc.font(fonts.body).fontSize(8).fillColor('#6b7280').text('(Image preview unavailable)', cx + 8, rowY + 70, { width: cardW - 16, align: 'center' });
          }
        }
        doc.font(fonts.body).fontSize(7.5).fillColor('#111827').text(
          ev.caption || ev.originalName,
          cx + 8,
          rowY + 146,
          { width: cardW - 16, lineBreak: false, ellipsis: true },
        );
      }
      doc.x = MARGIN_X;
      doc.y = rowY + cardH + 10;
    }
  }

  // ── 7. Customer & Engineer Acknowledgement ──
  sectionTitle('Customer & Engineer Acknowledgement');
  const ackBoxH = activeAck?.outcome === 'signed' && activeAck.signatureDataUrl ? 148 : 96;
  ensureSpace(ackBoxH + 8);
  const ackY = doc.y;
  doc.roundedRect(MARGIN_X, ackY, CONTENT_W, ackBoxH, 4).fillAndStroke('#f8fafc', '#cbd5e1');

  let ay = ackY + 8;
  const ackLeftW = activeAck?.outcome === 'signed' && activeAck.signatureDataUrl ? 310 : CONTENT_W - 16;
  const writeAckLine = (lbl: string, val: string) => {
    doc.font(fonts.bold).fontSize(8).fillColor('#374151').text(`${lbl}: `, MARGIN_X + 10, ay, {
      width: ackLeftW,
      continued: true,
    });
    doc.font(fonts.body).fillColor('#111827').text(val || '-', { width: ackLeftW });
    ay = doc.y + 3;
  };

  if (activeAck) {
    writeAckLine('Outcome', `${activeAck.outcome} (Rev ${activeAck.revisionNo})`);
    if (activeAck.outcome === 'signed') {
      writeAckLine('Customer Representative', `${activeAck.repName}${activeAck.repDesignation ? ` (${activeAck.repDesignation})` : ''}`);
      writeAckLine('Customer Remarks', activeAck.customerRemarks || '-');
      writeAckLine('Signed At', fmtIst(activeAck.capturedAt));
      if (activeAck.signatureDataUrl) {
        const sigX = MARGIN_X + CONTENT_W - 190;
        doc.roundedRect(sigX, ackY + 10, 178, 72, 3).fillAndStroke('#ffffff', '#cbd5e1');
        const b64 = activeAck.signatureDataUrl.replace(/^data:image\/png;base64,/, '');
        try {
          doc.image(Buffer.from(b64, 'base64'), sigX + 6, ackY + 14, { fit: [166, 54], align: 'center', valign: 'center' });
        } catch {
          // Ignore malformed signature image
        }
        doc.font(fonts.body).fontSize(7).fillColor('#6b7280').text('Customer Digital Signature', sigX, ackY + 70, {
          width: 178,
          align: 'center',
          lineBreak: false,
        });
      }
    } else {
      writeAckLine('Exception Reason', activeAck.exceptionReason || '-');
      writeAckLine('Recorded At', fmtIst(activeAck.capturedAt));
    }
  } else {
    writeAckLine('Customer Status', 'Pending customer acknowledgement');
  }

  writeAckLine('Engineer Confirmation', report.engineerAckName ? `${report.engineerAckName} (${fmtIst(report.engineerAckAt)})` : 'Pending');
  writeAckLine(
    'Coordinator Approval',
    report.approvedAt ? `Approved at ${fmtIst(report.approvedAt)}${report.reviewNotes ? ` — ${report.reviewNotes}` : ''}` : report.status,
  );

  doc.x = MARGIN_X;
  doc.y = ackY + ackBoxH + 8;

  // ── 8. Page Numbering Footer on Every Page ──
  const range = doc.bufferedPageRange();
  const generatedText = `${report.reportNo}  •  Generated ${fmtIst(new Date())}  •  ${company.companyName}`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.moveTo(MARGIN_X, 788).lineTo(MARGIN_X + CONTENT_W, 788).strokeColor('#e2e8f0').lineWidth(0.6).stroke();
    doc.font(fonts.body).fontSize(7.5).fillColor('#6b7280').text(generatedText, MARGIN_X, 794, {
      width: 390,
      align: 'left',
      lineBreak: false,
    });
    doc.text(`Page ${i + 1} of ${range.count}`, MARGIN_X + CONTENT_W - 120, 794, {
      width: 120,
      align: 'right',
      lineBreak: false,
    });
  }

  await new Promise<void>((resolvePromise, rejectPromise) => {
    const timer = setTimeout(() => doc.destroy(new Error('PDF rendering timed out')), 15000);
    doc.once('error', err => { clearTimeout(timer); rejectPromise(err); });
    doc.once('end', () => { clearTimeout(timer); resolvePromise(); });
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
