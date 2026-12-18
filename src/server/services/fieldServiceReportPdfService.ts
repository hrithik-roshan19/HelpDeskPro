import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import PDFDocument from 'pdfkit';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { NotFoundError } from '../errors.ts';
import { getCompanyLogoImage, getCompanySettings, type CompanyBranding } from './companyBrandingService.ts';

const PAGE_W = 595.28;
const MARGIN_X = 36;
const CONTENT_W = PAGE_W - MARGIN_X * 2; // 523.28pt
const TOP_Y = 30;
const CONT_TOP_Y = 50;
const PAGE_BOTTOM = 776;

type FontSet = {
  latin: string;
  latinBold: string;
  deva: string;
  devaBold: string;
};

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

function registerPortableFonts(doc: InstanceType<typeof PDFDocument>): FontSet {
  const notoReg = resolve('assets/fonts/NotoSans-Regular.ttf');
  const notoBold = resolve('assets/fonts/NotoSans-Bold.ttf');
  const devaReg = resolve('assets/fonts/NotoSansDevanagari-Regular.ttf');
  const devaBold = resolve('assets/fonts/NotoSansDevanagari-Bold.ttf');

  if (existsSync(notoReg) && existsSync(devaReg)) {
    doc.registerFont('FsrLatin', notoReg);
    doc.registerFont('FsrLatinBold', existsSync(notoBold) ? notoBold : notoReg);
    doc.registerFont('FsrDeva', devaReg);
    doc.registerFont('FsrDevaBold', existsSync(devaBold) ? devaBold : devaReg);
    return {
      latin: 'FsrLatin',
      latinBold: 'FsrLatinBold',
      deva: 'FsrDeva',
      devaBold: 'FsrDevaBold',
    };
  }

  return {
    latin: 'Helvetica',
    latinBold: 'Helvetica-Bold',
    deva: 'Helvetica',
    devaBold: 'Helvetica-Bold',
  };
}

function splitScriptRuns(text: string): Array<{ text: string; isDeva: boolean }> {
  const runs: Array<{ text: string; isDeva: boolean }> = [];
  const regex = /([\u0900-\u097F\u200C\u200D]+(?:\s+[\u0900-\u097F\u200C\u200D]+)*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      runs.push({ text: text.slice(lastIndex, match.index), isDeva: false });
    }
    runs.push({ text: match[0], isDeva: true });
    lastIndex = regex.lastIndex;
  }
  if (lastIndex < text.length) {
    runs.push({ text: text.slice(lastIndex), isDeva: false });
  }
  return runs.length > 0 ? runs : [{ text: '', isDeva: false }];
}

function hasDevanagari(text: string): boolean {
  return /[\u0900-\u097F]/.test(text);
}

function drawRichText(
  doc: InstanceType<typeof PDFDocument>,
  text: string,
  x: number,
  y: number,
  opts: { width: number; align?: 'left' | 'right' | 'center'; lineBreak?: boolean; ellipsis?: boolean; fontSize?: number; bold?: boolean },
  fonts: FontSet,
) {
  const size = opts.fontSize ?? 8.5;
  doc.fontSize(size);
  if (!hasDevanagari(text)) {
    doc.font(opts.bold ? fonts.latinBold : fonts.latin).text(text, x, y, {
      width: opts.width,
      align: opts.align,
      lineBreak: opts.lineBreak,
      ellipsis: opts.ellipsis,
    });
    return;
  }

  const runs = splitScriptRuns(text);
  runs.forEach((run, idx) => {
    const isLast = idx === runs.length - 1;
    const fontName = run.isDeva
      ? (opts.bold ? fonts.devaBold : fonts.deva)
      : (opts.bold ? fonts.latinBold : fonts.latin);
    doc.font(fontName);
    if (idx === 0) {
      doc.text(run.text, x, y, {
        width: opts.width,
        align: opts.align,
        continued: !isLast,
      });
    } else {
      doc.text(run.text, {
        width: opts.width,
        continued: !isLast,
      });
    }
  });
}

function measureRichHeight(
  doc: InstanceType<typeof PDFDocument>,
  text: string,
  width: number,
  fontSize: number,
  fonts: FontSet,
  bold = false,
): number {
  const clean = text || '-';
  doc.fontSize(fontSize).font(
    hasDevanagari(clean)
      ? (bold ? fonts.devaBold : fonts.deva)
      : (bold ? fonts.latinBold : fonts.latin),
  );
  // Add slight buffer when mixed-script wrapping occurs
  const h = doc.heightOfString(clean, { width });
  return hasDevanagari(clean) ? h + 2 : h;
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

  const [liveCompany, logoImg, serviceCall, visitDays, previousReport] = await Promise.all([
    getCompanySettings(prisma),
    getCompanyLogoImage(prisma, 'light'),
    prisma.serviceCall.findFirst({
      where: { id: report.callId, branchId: input.branchId },
      include: { chargeLines: { orderBy: { sortOrder: 'asc' } } },
    }),
    prisma.callVisitDay.findMany({
      where: { branchId: input.branchId, callId: report.callId },
      orderBy: [{ visitDate: 'asc' }, { id: 'asc' }],
    }),
    prisma.serviceReport.findFirst({
      where: { branchId: input.branchId, callId: report.callId, id: { lt: report.id }, isDeleted: false },
      orderBy: { id: 'desc' },
      select: { reportNo: true, visitDate: true, status: true },
    }),
  ]);

  const company: CompanyBranding = (report.brandingSnapshot as unknown as CompanyBranding | null) ?? liveCompany;

  const custSnap = (report.customerSnapshot ?? {}) as Record<string, unknown>;
  const siteSnap = (report.siteSnapshot ?? {}) as Record<string, unknown>;
  const assetSnaps = Array.isArray(report.assetSnapshots) ? (report.assetSnapshots as Array<Record<string, unknown>>) : [];
  const engineersSnap = Array.isArray(custSnap.engineers) ? (custSnap.engineers as Array<Record<string, unknown>>) : [];
  const activeAck = report.acknowledgements[0] ?? null;

  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: TOP_Y, bottom: 16, left: MARGIN_X, right: MARGIN_X },
    bufferPages: true,
    compress: true,
  });
  const chunks: Buffer[] = [];
  doc.on('data', chunk => chunks.push(chunk as Buffer));

  const fonts = registerPortableFonts(doc);
  const accent = company.primaryColor || '#0f6e56';

  const drawContinuationHeader = () => {
    doc.rect(MARGIN_X, 20, CONTENT_W, 20).fill('#f1f5f9');
    doc.fillColor(accent).font(fonts.latinBold).fontSize(8).text(
      `${company.companyName}  •  Digital Field Service Report`,
      MARGIN_X + 8,
      26,
      { width: 320, lineBreak: false, ellipsis: true },
    );
    doc.fillColor('#334155').font(fonts.latinBold).fontSize(8).text(
      `${report.reportNo}  |  ${report.status}  |  Rev ${report.currentRevision}`,
      MARGIN_X + CONTENT_W - 190,
      26,
      { width: 182, align: 'right', lineBreak: false },
    );
    doc.x = MARGIN_X;
    doc.y = CONT_TOP_Y;
  };

  const ensureSpace = (needed: number) => {
    if (doc.y + needed > PAGE_BOTTOM) {
      doc.addPage();
      drawContinuationHeader();
    }
  };

  // ── 1. Page 1 Header Banner ──
  const bannerH = 72;
  doc.rect(MARGIN_X, TOP_Y, CONTENT_W, bannerH).fill(accent);
  let textStartX = MARGIN_X + 12;
  if (logoImg && (logoImg.type === 'image/png' || logoImg.type === 'image/jpeg')) {
    try {
      doc.roundedRect(MARGIN_X + 10, TOP_Y + 12, 46, 46, 4).fill('#ffffff');
      doc.image(logoImg.bytes, MARGIN_X + 12, TOP_Y + 14, { fit: [42, 42], align: 'center', valign: 'center' });
      textStartX = MARGIN_X + 66;
    } catch {
      // Fallback monogram below
    }
  }
  if (textStartX === MARGIN_X + 12) {
    // Clean monogram fallback emblem when no logo is configured
    const initials = (company.shortName || company.companyName || 'HD')
      .split(/\s+/)
      .slice(0, 2)
      .map(w => w[0]?.toUpperCase() ?? '')
      .join('') || 'HD';
    doc.roundedRect(MARGIN_X + 10, TOP_Y + 13, 44, 44, 6).fill('#ffffff');
    doc.fillColor(accent).font(fonts.latinBold).fontSize(15).text(initials, MARGIN_X + 10, TOP_Y + 26, {
      width: 44,
      align: 'center',
      lineBreak: false,
    });
    textStartX = MARGIN_X + 64;
  }

  const leftBannerW = 305;
  doc.fillColor('#ffffff');
  drawRichText(
    doc,
    company.companyName || 'Dreamzcraft Infomatics Pvt. Ltd.',
    textStartX,
    TOP_Y + 9,
    { width: leftBannerW, fontSize: 13, bold: true, lineBreak: false, ellipsis: true },
    fonts,
  );
  doc.font(fonts.latin).fontSize(8.5).text(
    `${company.appName || 'HelpDesk Pro'} — Digital Field Service Report`,
    textStartX,
    TOP_Y + 27,
    { width: leftBannerW, lineBreak: false, ellipsis: true },
  );

  const metaLine1 = [
    company.gstin ? `GSTIN: ${company.gstin}` : '',
    company.cin ? `CIN: ${company.cin}` : '',
    company.phone,
  ].filter(Boolean).join('  |  ');
  const metaLine2 = [company.email, company.website, company.address].filter(Boolean).join('  |  ');
  if (metaLine1) {
    doc.fontSize(7.2).text(metaLine1, textStartX, TOP_Y + 41, { width: leftBannerW, lineBreak: false, ellipsis: true });
  }
  if (metaLine2) {
    doc.fontSize(7).text(metaLine2, textStartX, TOP_Y + 53, { width: leftBannerW, lineBreak: false, ellipsis: true });
  }

  const rightBoxX = MARGIN_X + CONTENT_W - 152;
  doc.font(fonts.latinBold).fontSize(11).text(report.reportNo, rightBoxX, TOP_Y + 12, {
    width: 140,
    align: 'right',
    lineBreak: false,
  });
  doc.font(fonts.latin).fontSize(8).text(`Status: ${report.status}`, rightBoxX, TOP_Y + 30, {
    width: 140,
    align: 'right',
    lineBreak: false,
  });
  doc.fontSize(8).text(`Revision: ${report.currentRevision}`, rightBoxX, TOP_Y + 43, {
    width: 140,
    align: 'right',
    lineBreak: false,
  });

  doc.x = MARGIN_X;
  doc.y = TOP_Y + bannerH + 10;
  doc.fillColor('#111827').font(fonts.latin).fontSize(8.5);

  const sectionTitle = (title: string) => {
    ensureSpace(36);
    doc.moveDown(0.25);
    const y = doc.y;
    doc.font(fonts.latinBold).fontSize(9).fillColor(accent).text(title.toUpperCase(), MARGIN_X, y, {
      width: CONTENT_W,
    });
    const lineY = doc.y + 1.5;
    doc.moveTo(MARGIN_X, lineY).lineTo(MARGIN_X + CONTENT_W, lineY).strokeColor('#cbd5e1').lineWidth(0.7).stroke();
    doc.x = MARGIN_X;
    doc.y = lineY + 5;
    doc.fillColor('#111827').font(fonts.latin).fontSize(8.2);
  };

  const drawKvRow = (label: string, value: string | null | undefined) => {
    const cleanVal = (value ?? '').trim();
    if (!cleanVal) return; // Omit blank optional technical fields cleanly
    const labelW = 136;
    const valW = CONTENT_W - labelW - 8;
    doc.font(fonts.latinBold).fontSize(8.2);
    const lh = doc.heightOfString(`${label}:`, { width: labelW });
    const vh = measureRichHeight(doc, cleanVal, valW, 8.2, fonts, false);
    const rowH = Math.max(lh, vh) + 3;
    ensureSpace(rowH + 3);
    const y = doc.y;
    doc.font(fonts.latinBold).fontSize(8.2).fillColor('#374151').text(`${label}:`, MARGIN_X, y, { width: labelW });
    doc.fillColor('#111827');
    drawRichText(doc, cleanVal, MARGIN_X + labelW + 8, y, { width: valW, fontSize: 8.2 }, fonts);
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
    ['Contact', contactText],
    ['Service Address', siteAddress],
    ['Ticket / Call #', `${String(custSnap.ticketNumber ?? '-')} / ${String(custSnap.callNo ?? '-')}`],
  ];
  const rightColItems: Array<[string, string]> = [
    ['Assigned Engineer', engineerNames],
    ['Visit Date', report.visitDate.toISOString().slice(0, 10)],
    ['Coverage', String(custSnap.coverage ?? serviceCall?.coverage ?? '-')],
    ['Durations', `Travel: ${report.travelDurationMin ?? '-'} min | Service: ${report.serviceDurationMin ?? '-'} min`],
  ];

  const colW = (CONTENT_W - 24) / 2;
  const measureCol = (items: Array<[string, string]>) =>
    items.reduce((sum, [k, v]) => sum + measureRichHeight(doc, `${k}: ${v}`, colW, 7.8, fonts) + 2.5, 0);
  const timestampsText = `Arrived: ${fmtIst(report.arrivedAt)}  |  Work Start: ${fmtIst(report.workStartedAt)}  |  Completed: ${fmtIst(report.workCompletedAt)}  |  Departed: ${fmtIst(report.departedAt)}`;
  const tsHeight = measureRichHeight(doc, `Timestamps: ${timestampsText}`, CONTENT_W - 16, 7.8, fonts);
  const assetsText = assetSnaps.length > 0
    ? assetSnaps.map(a => `${a.assetCode ?? ''} ${a.label ?? ''}${a.serialNumber ? ` (S/N: ${a.serialNumber})` : ''}`).join('; ')
    : '';
  const assetHeight = assetsText ? measureRichHeight(doc, `Assets: ${assetsText}`, CONTENT_W - 16, 7.8, fonts) + 3 : 0;

  let multiVisitText = '';
  if (visitDays.length > 0 || previousReport) {
    const idx = report.visitDayId
      ? visitDays.findIndex(v => v.id === report.visitDayId)
      : visitDays.findIndex(v => v.visitDate.toISOString().slice(0, 10) === report.visitDate.toISOString().slice(0, 10));
    const visitPos = idx >= 0 ? `Visit ${idx + 1} of ${visitDays.length}` : visitDays.length > 0 ? `${visitDays.length} Scheduled Visits` : '';
    const nextVisit = idx >= 0 && idx + 1 < visitDays.length
      ? `Next Visit: ${visitDays[idx + 1]!.visitDate.toISOString().slice(0, 10)}`
      : '';
    multiVisitText = [
      visitPos,
      serviceCall ? `Call Status: ${serviceCall.status}` : '',
      previousReport ? `Prev Report: ${previousReport.reportNo}` : '',
      nextVisit,
    ].filter(Boolean).join('  |  ');
  }
  const multiVisitHeight = multiVisitText ? measureRichHeight(doc, `Multi-Visit Info: ${multiVisitText}`, CONTENT_W - 16, 7.8, fonts) + 3 : 0;

  const boxH = Math.max(measureCol(leftColItems), measureCol(rightColItems)) + tsHeight + assetHeight + multiVisitHeight + 18;

  ensureSpace(boxH + 4);
  const boxY = doc.y;
  doc.roundedRect(MARGIN_X, boxY, CONTENT_W, boxH, 4).fillAndStroke('#f8fafc', '#cbd5e1');
  doc.fillColor('#111827');

  let ly = boxY + 7;
  for (const [k, v] of leftColItems) {
    drawRichText(doc, `${k}: ${v}`, MARGIN_X + 8, ly, { width: colW, fontSize: 7.8 }, fonts);
    ly = doc.y + 2.5;
  }

  let ry = boxY + 7;
  const rightColX = MARGIN_X + colW + 16;
  for (const [k, v] of rightColItems) {
    drawRichText(doc, `${k}: ${v}`, rightColX, ry, { width: colW, fontSize: 7.8 }, fonts);
    ry = doc.y + 2.5;
  }

  let bottomInnerY = Math.max(ly, ry) + 2;
  drawRichText(doc, `Timestamps: ${timestampsText}`, MARGIN_X + 8, bottomInnerY, { width: CONTENT_W - 16, fontSize: 7.8 }, fonts);
  bottomInnerY = doc.y + 2.5;
  if (assetsText) {
    drawRichText(doc, `Assets: ${assetsText}`, MARGIN_X + 8, bottomInnerY, { width: CONTENT_W - 16, fontSize: 7.8 }, fonts);
    bottomInnerY = doc.y + 2.5;
  }
  if (multiVisitText) {
    drawRichText(doc, `Multi-Visit Info: ${multiVisitText}`, MARGIN_X + 8, bottomInnerY, { width: CONTENT_W - 16, fontSize: 7.8 }, fonts);
  }

  doc.x = MARGIN_X;
  doc.y = boxY + boxH + 6;

  // ── 3. Technical Documentation ──
  sectionTitle('Technical Inspection & Work Performed');
  drawKvRow('Reported Problem', report.reportedProblem);
  drawKvRow('Actual Issue Identified', report.actualIssue);
  drawKvRow('Inspection Findings', report.inspectionFindings);
  drawKvRow('Root Cause', report.rootCause);
  drawKvRow('Condition Before', report.conditionBefore);
  drawKvRow('Work Performed', report.workPerformed);
  drawKvRow('Repair / Maintenance', [report.repairDetails, report.maintenanceActivities].filter(Boolean).join(' | '));
  drawKvRow('Replaced Components', report.replacedComponents);
  drawKvRow('Testing Performed', report.testingPerformed);
  drawKvRow('Condition After', report.conditionAfter);
  drawKvRow('Resolution Status', report.resolutionStatus);
  drawKvRow('Resolution Notes', report.finalResolutionNotes);
  drawKvRow('Recommendations', report.recommendations);

  // ── Helper for Structured Tables with Repeated Headers ──
  const drawTable = (
    title: string,
    columns: Array<{ label: string; width: number; align?: 'left' | 'right' | 'center' }>,
    rows: string[][],
  ) => {
    sectionTitle(title);
    const drawHeader = () => {
      ensureSpace(22);
      const hy = doc.y;
      doc.rect(MARGIN_X, hy, CONTENT_W, 17).fill('#e6f4f1');
      let cx = MARGIN_X + 5;
      doc.font(fonts.latinBold).fontSize(7.8).fillColor(accent);
      for (const col of columns) {
        doc.text(col.label, cx, hy + 4.5, { width: col.width - 8, align: col.align ?? 'left', lineBreak: false });
        cx += col.width;
      }
      doc.x = MARGIN_X;
      doc.y = hy + 19;
    };

    drawHeader();
    rows.forEach((cells, rIdx) => {
      const rowH = Math.max(
        15,
        ...cells.map((cell, cIdx) => measureRichHeight(doc, cell || '-', columns[cIdx]!.width - 8, 7.8, fonts) + 5),
      );
      if (doc.y + rowH > PAGE_BOTTOM) {
        doc.addPage();
        drawContinuationHeader();
        drawHeader();
      }
      const ry2 = doc.y;
      if (rIdx % 2 === 1) {
        doc.rect(MARGIN_X, ry2, CONTENT_W, rowH).fill('#f8fafc');
      }
      doc.moveTo(MARGIN_X, ry2 + rowH).lineTo(MARGIN_X + CONTENT_W, ry2 + rowH).strokeColor('#e2e8f0').lineWidth(0.5).stroke();
      let cx = MARGIN_X + 5;
      doc.fillColor('#111827');
      cells.forEach((cell, cIdx) => {
        drawRichText(
          doc,
          cell || '-',
          cx,
          ry2 + 3.5,
          { width: columns[cIdx]!.width - 8, align: columns[cIdx]!.align ?? 'left', fontSize: 7.8 },
          fonts,
        );
        cx += columns[cIdx]!.width;
      });
      doc.x = MARGIN_X;
      doc.y = ry2 + rowH;
    });
    doc.moveDown(0.2);
  };

  // ── 4. Service Task Checklist Table ──
  if (report.tasks.length > 0) {
    drawTable(
      `Service Task Checklist (${report.tasks.length})`,
      [
        { label: 'Task', width: 245 },
        { label: 'Status', width: 85 },
        { label: 'Remarks', width: CONTENT_W - 330 },
      ],
      report.tasks.map(t => [
        t.title + (t.isMandatory ? ' *' : ''),
        t.status,
        t.remarks || (t.completedByName ? `Completed by ${t.completedByName}` : '-'),
      ]),
    );
  }

  // ── 5. Parts & Materials Table + Coverage & Financial Summary ──
  if (report.parts.length > 0) {
    drawTable(
      `Parts & Materials (${report.parts.length})`,
      [
        { label: 'Item Code & Description', width: 230 },
        { label: 'Qty', width: 42, align: 'right' },
        { label: 'Unit', width: 52 },
        { label: 'Coverage & Reference Value', width: CONTENT_W - 324 },
      ],
      report.parts.map(p => [
        `${p.itemCode ? `${p.itemCode} — ` : ''}${p.itemName}${p.serialNumber ? ` (S/N: ${p.serialNumber})` : ''}`,
        String(p.qty),
        p.unit || 'Nos',
        `${p.coverageType}${p.unitRate != null ? ` (Ref: ${fmtInrPdf(p.unitRate.toString())})` : ''}${p.isEstimated ? ' [Est]' : ''}`,
      ]),
    );
  }

  if (serviceCall) {
    const coverageMode = serviceCall.coverage || 'Warranty';
    const isCovered = coverageMode === 'Warranty' || coverageMode === 'AMC' || serviceCall.chargeType.startsWith('Free');
    const coveredRefTotal = report.parts
      .filter(p => p.coverageType === 'Warranty' || p.coverageType === 'AMC')
      .reduce((sum, p) => sum + Number(p.qty) * Number(p.unitRate ?? 0), 0);
    const chargeablePartsTotal = report.parts
      .filter(p => p.coverageType === 'Chargeable')
      .reduce((sum, p) => sum + Number(p.qty) * Number(p.unitRate ?? 0), 0);
    const visitingLines = serviceCall.chargeLines
      .filter(l => l.lineType.toLowerCase().includes('visit'))
      .reduce((sum, l) => sum + Number(l.amount), 0);
    const serviceLines = serviceCall.chargeLines
      .filter(l => !l.lineType.toLowerCase().includes('visit') && !l.lineType.toLowerCase().includes('part'))
      .reduce((sum, l) => sum + Number(l.amount), 0);

    const payableBase = isCovered
      ? 0
      : Number(serviceCall.actualCharge ?? serviceCall.approvedAmount ?? serviceCall.estimatedTotal ?? (visitingLines + serviceLines + chargeablePartsTotal));
    const taxRate = serviceCall.taxRate != null ? Number(serviceCall.taxRate) : null;
    const taxAmount = isCovered || taxRate == null ? 0 : Math.round(payableBase * (taxRate / 100) * 100) / 100;
    const totalPayable = isCovered ? 0 : Math.round((payableBase + taxAmount) * 100) / 100;

    sectionTitle('Coverage & Financial Clarity');
    drawKvRow('Service Coverage', `${coverageMode} (${serviceCall.chargeType})`);
    if (coveredRefTotal > 0) {
      drawKvRow('Covered Material Reference Value', `${fmtInrPdf(coveredRefTotal)} (Covered under ${coverageMode} — Not Billed to Customer)`);
    }
    if (isCovered) {
      drawKvRow('Customer-Payable Charges', '₹0.00 (Free under Warranty / AMC Coverage)');
    } else {
      drawKvRow('Visiting / Inspection Charges', fmtInrPdf(visitingLines));
      drawKvRow('Service / Labor Charges', fmtInrPdf(serviceLines || payableBase));
      if (chargeablePartsTotal > 0) drawKvRow('Chargeable Parts Total', fmtInrPdf(chargeablePartsTotal));
      drawKvRow(
        taxRate != null ? `Applicable Tax (${taxRate}%)` : 'Applicable Tax',
        taxRate != null ? fmtInrPdf(taxAmount) : 'Tax rate not configured',
      );
      drawKvRow('Total Customer-Payable Amount', fmtInrPdf(totalPayable));
    }
  }

  // ── 6. Photographic Evidence (2-Column Grid, compact height) ──
  const imageEvidences = report.evidences.filter(e => e.mimeType.startsWith('image/'));
  if (imageEvidences.length > 0) {
    sectionTitle(`Photographic Evidence (${imageEvidences.length})`);
    const cardGap = 13;
    const cardW = (CONTENT_W - cardGap) / 2;
    const cardH = 134;

    for (let i = 0; i < imageEvidences.length; i += 2) {
      ensureSpace(cardH + 6);
      const rowY = doc.y;
      for (let col = 0; col < 2; col++) {
        const ev = imageEvidences[i + col];
        if (!ev) break;
        const cx = MARGIN_X + col * (cardW + cardGap);
        doc.roundedRect(cx, rowY, cardW, cardH, 4).fillAndStroke('#ffffff', '#cbd5e1');
        doc.font(fonts.latinBold).fontSize(7.2).fillColor(accent).text(
          `${ev.category.toUpperCase()}  •  ${fmtIst(ev.uploadedAt)}`,
          cx + 8,
          rowY + 5,
          { width: cardW - 16, lineBreak: false, ellipsis: true },
        );
        const filePath = resolve(input.attachmentsDir, 'fsr', ev.storedName);
        if (existsSync(filePath)) {
          try {
            const imgBytes = await readFile(filePath);
            doc.image(imgBytes, cx + 8, rowY + 17, { fit: [cardW - 16, 94], align: 'center', valign: 'center' });
          } catch {
            doc.font(fonts.latin).fontSize(7.5).fillColor('#6b7280').text('(Image preview unavailable)', cx + 8, rowY + 58, { width: cardW - 16, align: 'center' });
          }
        } else {
          doc.font(fonts.latin).fontSize(7.5).fillColor('#6b7280').text('(Evidence file missing)', cx + 8, rowY + 58, { width: cardW - 16, align: 'center' });
        }
        drawRichText(
          doc,
          ev.caption || ev.originalName,
          cx + 8,
          rowY + 116,
          { width: cardW - 16, fontSize: 7.4, lineBreak: false, ellipsis: true },
          fonts,
        );
      }
      doc.x = MARGIN_X;
      doc.y = rowY + cardH + 8;
    }
  }

  // ── 7. Customer & Engineer Acknowledgement (Dynamic Height, never orphan heading) ──
  const hasSig = Boolean(activeAck?.outcome === 'signed' && activeAck.signatureDataUrl);
  const ackLeftW = hasSig ? 314 : CONTENT_W - 20;
  const ackLines: Array<[string, string]> = [];
  if (activeAck) {
    ackLines.push(['Outcome', `${activeAck.outcome} (Signed Revision ${activeAck.revisionNo})`]);
    if (activeAck.outcome === 'signed') {
      ackLines.push(['Customer Representative', `${activeAck.repName}${activeAck.repDesignation ? ` (${activeAck.repDesignation})` : ''}`]);
      if (activeAck.customerRemarks) ackLines.push(['Customer Remarks', activeAck.customerRemarks]);
      ackLines.push(['Acknowledgement Statement', activeAck.acknowledgementText]);
      ackLines.push(['Signed At', fmtIst(activeAck.capturedAt)]);
    } else {
      ackLines.push(['Exception Reason', activeAck.exceptionReason || '-']);
      ackLines.push(['Recorded At', fmtIst(activeAck.capturedAt)]);
    }
  } else {
    ackLines.push(['Customer Status', 'Pending customer acknowledgement']);
  }
  ackLines.push([
    'Engineer Confirmation',
    report.engineerAckName ? `${report.engineerAckName} (${fmtIst(report.engineerAckAt)})` : 'Pending',
  ]);
  ackLines.push([
    'Coordinator Approval',
    report.approvedAt ? `Approved at ${fmtIst(report.approvedAt)}${report.reviewNotes ? ` — ${report.reviewNotes}` : ''}` : report.status,
  ]);

  const textAckH = ackLines.reduce((sum, [k, v]) => sum + measureRichHeight(doc, `${k}: ${v}`, ackLeftW, 7.8, fonts) + 2.5, 0) + 14;
  const ackBoxH = Math.max(hasSig ? 88 : 60, textAckH);
  ensureSpace(40 + ackBoxH);
  sectionTitle('Customer & Engineer Acknowledgement');
  const ackY = doc.y;
  doc.roundedRect(MARGIN_X, ackY, CONTENT_W, ackBoxH, 4).fillAndStroke('#f8fafc', '#cbd5e1');
  doc.fillColor('#111827');

  let ay = ackY + 7;
  for (const [k, v] of ackLines) {
    drawRichText(doc, `${k}: ${v}`, MARGIN_X + 10, ay, { width: ackLeftW, fontSize: 7.8 }, fonts);
    ay = doc.y + 2.5;
  }

  if (hasSig && activeAck?.signatureDataUrl) {
    const sigX = MARGIN_X + CONTENT_W - 188;
    doc.roundedRect(sigX, ackY + 8, 178, 70, 3).fillAndStroke('#ffffff', '#cbd5e1');
    const b64 = activeAck.signatureDataUrl.replace(/^data:image\/png;base64,/, '');
    try {
      doc.image(Buffer.from(b64, 'base64'), sigX + 6, ackY + 11, { fit: [166, 50], align: 'center', valign: 'center' });
    } catch {
      // Ignore malformed signature image
    }
    doc.font(fonts.latin).fontSize(7).fillColor('#6b7280').text(
      `Customer Digital Signature (Rev ${activeAck.revisionNo})`,
      sigX,
      ackY + 65,
      { width: 178, align: 'center', lineBreak: false },
    );
  }

  doc.x = MARGIN_X;
  doc.y = ackY + ackBoxH + 6;

  // ── 8. Page Numbering Footer on Every Page ──
  const range = doc.bufferedPageRange();
  const generatedText = `${report.reportNo}  •  Rev ${report.currentRevision}  •  Generated ${fmtIst(new Date())}  •  ${company.companyName}`;
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);
    doc.moveTo(MARGIN_X, 788).lineTo(MARGIN_X + CONTENT_W, 788).strokeColor('#e2e8f0').lineWidth(0.6).stroke();
    doc.font(fonts.latin).fontSize(7.2).fillColor('#6b7280').text(generatedText, MARGIN_X, 794, {
      width: 400,
      align: 'left',
      lineBreak: false,
    });
    doc.text(`Page ${i + 1} of ${range.count}`, MARGIN_X + CONTENT_W - 115, 794, {
      width: 115,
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
