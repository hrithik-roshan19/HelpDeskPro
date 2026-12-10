import express, { type RequestHandler } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext } from '../auth.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { generateLocalTicketId } from '../services/ticketService.ts';
import { readMasterDataCache, refreshMasterDataForBranch, syncStatusesForBranch } from '../services/syncService.ts';
import { istDateString, parseCalendarDate } from '../utils/calendar.ts';

const ATTACH_MAX_BYTES = 52_428_800; // 50 MiB
const ATTACH_ALLOWED: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/x-msvideo': 'avi',
  'video/webm': 'webm',
  'application/pdf': 'pdf',
};

function detectMimeFromBuffer(buf: Buffer): string | null {
  if (buf.length >= 4 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46) return 'application/pdf';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 6 && (buf.subarray(0, 6).toString('ascii') === 'GIF87a' || buf.subarray(0, 6).toString('ascii') === 'GIF89a')) return 'image/gif';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'AVI ') return 'video/x-msvideo';
  if (buf.length >= 4 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'video/webm';
  if (buf.length >= 12 && buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii');
    if (brand === 'heic' || brand === 'heix') return 'image/heic';
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

function kindFromMime(mime: string): string {
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  return 'document';
}

const AMC_STATUSES = {
  active: 'Active',
  expired: 'Expired',
  cancelled: 'Cancelled',
  ended: 'Ended',
} as const;

function amcCountdown(startStr: string, endStr: string, status = 'active') {
  const effectiveStatus = status.trim() || 'active';
  if (effectiveStatus === 'cancelled' || effectiveStatus === 'ended') {
    return {
      days: null,
      state: effectiveStatus,
      label: effectiveStatus === 'cancelled' ? 'Cancelled' : 'Ended',
    };
  }
  const todayMs = Date.parse(istDateString() + 'T00:00:00Z');
  const fromMs = Date.parse(startStr + 'T00:00:00Z');
  if (!Number.isFinite(fromMs)) return { days: null, state: 'unknown', label: 'No start date' };

  if (!endStr) {
    const running = Math.max(0, Math.round((todayMs - fromMs) / 86400_000));
    return { days: null, state: 'open', label: `Open ended · running ${running} days` };
  }
  const toMs = Date.parse(endStr + 'T00:00:00Z');
  if (!Number.isFinite(toMs)) return { days: null, state: 'unknown', label: 'End date not readable' };

  if (todayMs < fromMs) {
    const days = Math.round((fromMs - todayMs) / 86400_000);
    return { days, state: 'upcoming', label: `Starts in ${days} days` };
  }
  if (todayMs > toMs) {
    const days = Math.round((todayMs - toMs) / 86400_000);
    return { days: -days, state: 'expired', label: `Expired ${days} days ago` };
  }
  const days = Math.round((toMs - todayMs) / 86400_000);
  const total = Math.max(1, Math.round((toMs - fromMs) / 86400_000));
  const due = days <= 30;
  return {
    days,
    state: due ? 'expiring' : 'active',
    label: `${days} day${days === 1 ? '' : 's'} left`,
    renewal: due,
    renewal_note: due ? `Renewal due — expires on ${endStr}, ${days} days away.` : null,
    percent: Math.round(((total - days) / total) * 100),
    total,
  };
}

export function createAmcChargesAttachmentsRouter(options: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
  attachmentsDir: string;
  distDir?: string;
}) {
  const router = express.Router();
  const { prisma, authenticate, attachmentsDir, distDir } = options;

  // --- AMC ---
  router.get('/amc.json', authenticate, requireBranchAccess('amc:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);

    if (req.query.report) {
      const id = Number(req.query.report);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ success: false, error: 'Invalid contract id.' });
        return;
      }
      const amc = await prisma.contract.findUnique({ where: { branchId_id: { branchId, id: BigInt(id) } } });
      if (!amc) {
        res.status(404).json({ success: false, error: 'Contract not found.' });
        return;
      }
      const startStr = amc.startDate ? amc.startDate.toISOString().slice(0, 10) : '';
      const endStr = amc.endDate ? amc.endDate.toISOString().slice(0, 10) : '';
      const tickets = await prisma.ticket.findMany({
        where: { branchId, OR: [{ contractId: amc.id }, { legacyAmcId: amc.id.toString() }] },
        orderBy: { id: 'desc' },
      });
      let open = 0;
      let closed = 0;
      for (const t of tickets) {
        if (t.localStatus === 'closed' || t.localStatus === 'completed') closed++;
        else open++;
      }
      res.status(200).json({
        success: true,
        amc: {
          id: Number(amc.id),
          title: amc.title,
          company_id: amc.legacyCompanyId,
          company_name: amc.companyName,
          contact_name: amc.contactName,
          phone: amc.phone,
          start_date: startStr,
          end_date: endStr,
          value: amc.value,
          notes: amc.notes,
          covered_products: amc.coveredProducts,
          status: amc.status ?? 'active',
          countdown: amcCountdown(startStr, endStr, amc.status ?? 'active'),
        },
        tickets: tickets.map(t => ({
          local_id: t.localId,
          ticket_no: t.ticketNo,
          created_at: t.createdAtUtc?.toISOString() ?? null,
          contact_name: t.contactName,
          summary: t.summary,
          category: t.category,
          priority: t.priority,
          agent: t.agent,
          local_status: t.localStatus,
          fsm_status: t.fsmStatus,
          zoho_record_id: t.zohoRecordId,
        })),
        summary: { total: tickets.length, open, closed },
      });
      return;
    }

    if (req.query.company_id) {
      const cid = String(req.query.company_id).trim();
      const todayDate = parseCalendarDate(istDateString());
      const rows = await prisma.contract.findMany({
        where: {
          branchId,
          legacyCompanyId: cid,
          OR: [{ status: null }, { status: '' }, { status: 'active' }],
          AND: [{ OR: [{ endDate: null }, { endDate: { gte: todayDate } }] }],
        },
        orderBy: { endDate: 'asc' },
      });
      res.status(200).json({
        success: true,
        amc: rows.map(r => ({
          id: Number(r.id),
          title: r.title,
          company_name: r.companyName,
          start_date: r.startDate?.toISOString().slice(0, 10) ?? '',
          end_date: r.endDate?.toISOString().slice(0, 10) ?? '',
          status: r.status ?? 'active',
        })),
      });
      return;
    }

    const [contracts, ticketCounts] = await Promise.all([
      prisma.contract.findMany({ where: { branchId }, orderBy: { endDate: 'asc' } }),
      prisma.ticket.findMany({
        where: { branchId, OR: [{ contractId: { not: null } }, { legacyAmcId: { not: null } }] },
        select: { contractId: true, legacyAmcId: true, localStatus: true },
      }),
    ]);

    const used = new Map<string, { tickets: number; closed: number }>();
    for (const t of ticketCounts) {
      const key = t.contractId?.toString() ?? t.legacyAmcId ?? '';
      if (!key) continue;
      const cur = used.get(key) ?? { tickets: 0, closed: 0 };
      cur.tickets++;
      if (t.localStatus === 'closed' || t.localStatus === 'completed') cur.closed++;
      used.set(key, cur);
    }

    const renewals: Array<Record<string, unknown>> = [];
    const list = contracts.map(r => {
      const startStr = r.startDate?.toISOString().slice(0, 10) ?? '';
      const endStr = r.endDate?.toISOString().slice(0, 10) ?? '';
      let st = r.status || 'active';
      const countdown = amcCountdown(startStr, endStr, st);
      if (countdown.state === 'expired' && st === 'active') st = 'expired';
      if (countdown.state === 'expiring' || countdown.state === 'expired') {
        renewals.push({
          id: Number(r.id),
          company: r.companyName,
          end: endStr,
          days: countdown.days,
          state: countdown.state,
          label: countdown.label,
        });
      }
      const stats = used.get(r.id.toString()) ?? { tickets: 0, closed: 0 };
      return {
        id: Number(r.id),
        title: r.title,
        company_id: r.legacyCompanyId,
        company_name: r.companyName,
        contact_name: r.contactName,
        phone: r.phone,
        start_date: startStr,
        end_date: endStr,
        value: r.value,
        notes: r.notes,
        covered_products: r.coveredProducts,
        status: st,
        created_at: r.createdAtUtc.toISOString(),
        countdown,
        tickets: stats.tickets,
        closed: stats.closed,
      };
    });

    res.status(200).json({
      success: true,
      amc: list,
      statuses: AMC_STATUSES,
      renewals,
    });
  });

  router.post('/amc.json', authenticate, requireBranchAccess('amc:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (body.delete_id) {
      const id = BigInt(Number(body.delete_id));
      await prisma.$transaction(async tx => {
        await tx.ticket.updateMany({
          where: { branchId, OR: [{ contractId: id }, { legacyAmcId: id.toString() }] },
          data: { contractId: null, legacyAmcId: null },
        });
        await tx.contract.deleteMany({ where: { branchId, id } });
      });
      res.status(200).json({ success: true });
      return;
    }

    const company = String(body.company_name ?? '').trim();
    const startStr = String(body.start_date ?? '').trim();
    const endStr = String(body.end_date ?? '').trim();
    if (!company) {
      res.status(400).json({ success: false, error: 'Pick the customer.' });
      return;
    }
    if (!startStr) {
      res.status(400).json({ success: false, error: 'Give a start date.' });
      return;
    }
    if (endStr && endStr <= startStr) {
      res.status(400).json({ success: false, error: 'The end date must be after the start date.' });
      return;
    }

    const startDate = parseCalendarDate(startStr);
    const endDate = endStr ? parseCalendarDate(endStr) : null;
    const status = String(body.status ?? '').trim() || 'active';
    const title = String(body.title ?? '').trim() || `${company} AMC`;
    const id = Number(body.id ?? 0);

    if (id > 0) {
      await prisma.contract.updateMany({
        where: { branchId, id: BigInt(id) },
        data: {
          title,
          legacyCompanyId: String(body.company_id ?? '').trim() || null,
          companyName: company,
          contactName: String(body.contact_name ?? '').trim() || null,
          phone: String(body.phone ?? '').trim() || null,
          startDate,
          startDateSource: startStr,
          endDate,
          endDateSource: endStr,
          value: String(body.value ?? '').trim() || null,
          notes: String(body.notes ?? '').trim() || null,
          coveredProducts: String(body.covered_products ?? '').trim() || null,
          status,
        },
      });
      res.status(200).json({ success: true, id });
      return;
    }

    const now = new Date();
    const created = await prisma.contract.create({
      data: {
        branchId,
        kind: 'AMC',
        title,
        legacyCompanyId: String(body.company_id ?? '').trim() || null,
        companyName: company,
        contactName: String(body.contact_name ?? '').trim() || null,
        phone: String(body.phone ?? '').trim() || null,
        startDate,
        startDateSource: startStr,
        endDate,
        endDateSource: endStr,
        value: String(body.value ?? '').trim() || null,
        notes: String(body.notes ?? '').trim() || null,
        coveredProducts: String(body.covered_products ?? '').trim() || null,
        status,
        createdAtUtc: now,
        createdAtUtcSource: now.toISOString(),
      },
    });
    res.status(200).json({ success: true, id: Number(created.id) });
  });

  // --- Charges ---
  router.get('/charges.json', authenticate, requireBranchAccess('charges:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const localId = String(req.query.id ?? '').trim();
    const ticket = localId
      ? await prisma.ticket.findUnique({ where: { branchId_localId: { branchId, localId } } })
      : null;

    if (!ticket) {
      res.status(404).json({ success: false, error: 'Ticket not found.' });
      return;
    }

    let localLines: Array<Record<string, unknown>> = [];
    if (ticket.chargeLines) {
      try {
        const parsed = JSON.parse(ticket.chargeLines);
        if (Array.isArray(parsed)) localLines = parsed as Array<Record<string, unknown>>;
      } catch {
        localLines = [];
      }
    }

    const lines = localLines.map(li => {
      const qty = Math.max(0, Number(li.quantity ?? 1) || 0);
      const listPrice = Math.max(0, Number(li.list_price ?? 0) || 0);
      const disc = Math.max(0, Number(li.discount ?? 0) || 0);
      const amount = Number(li.amount ?? Math.round((qty * listPrice - disc) * 100) / 100);
      return {
        id: String(li.id ?? ''),
        service_id: String(li.service_id ?? ''),
        service: String(li.service ?? ''),
        quantity: qty,
        unit: String(li.unit ?? 'Each'),
        list_price: listPrice,
        discount: disc,
        amount,
        tax_name: String(li.tax_name ?? 'GST18'),
        tax_pct: Number(li.tax_pct ?? 18),
        tax_id: String(li.tax_id ?? ''),
        description: String(li.description ?? ''),
      };
    });

    const subTotal = lines.reduce((acc, l) => acc + l.amount, 0);
    const taxAmount = lines.reduce((acc, l) => acc + Math.round(l.amount * (l.tax_pct / 100) * 100) / 100, 0);

    res.status(200).json({
      success: true,
      record_id: ticket.zohoRecordId ?? ticket.localId,
      name: ticket.ticketNo ?? ticket.localId,
      status: ticket.localStatus ?? 'open',
      lines,
      totals: {
        sub_total: Math.round(subTotal * 100) / 100,
        tax_amount: Math.round(taxAmount * 100) / 100,
        discount: 0,
        adjustment: 0,
        grand_total: Math.round((subTotal + taxAmount) * 100) / 100,
      },
      billing_status: ticket.localStatus === 'closed' ? 'Invoiced' : 'Not Yet Invoiced',
      locked: ticket.localStatus === 'closed',
    });
  });

  router.post('/charges.json', authenticate, requireBranchAccess('charges:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (body.update_rates) {
      const rates = Array.isArray(body.rates) ? (body.rates as Array<Record<string, unknown>>) : [];
      const updated: string[] = [];
      const failed: string[] = [];
      for (const r of rates) {
        const sid = String(r.service_id ?? '').trim();
        const price = Number(r.price ?? 0);
        if (!sid || price < 0) {
          failed.push(`${sid || 'unknown'}: invalid service rate`);
          continue;
        }
        if (/^\d+$/.test(sid)) {
          const upd = await prisma.chargeRate.updateMany({
            where: { branchId, id: BigInt(sid) },
            data: { rate: price },
          });
          if (upd.count > 0) updated.push(String(r.service ?? sid));
          else failed.push(`${String(r.service ?? sid)}: rate not found`);
        } else {
          failed.push(`${String(r.service ?? sid)}: invalid rate id`);
        }
      }
      res.status(200).json({ success: failed.length === 0, updated, failed });
      return;
    }

    const localId = String(body.local_id ?? '').trim();
    const lines = Array.isArray(body.lines) ? (body.lines as Array<Record<string, unknown>>) : [];
    const ticket = localId
      ? await prisma.ticket.findUnique({ where: { branchId_localId: { branchId, localId } } })
      : null;

    if (!ticket) {
      res.status(404).json({ success: false, error: 'Ticket not found.' });
      return;
    }
    if (!lines.length) {
      res.status(400).json({ success: false, error: 'A work order needs at least one service line.' });
      return;
    }

    await prisma.ticket.update({
      where: { branchId_id: { branchId, id: ticket.id } },
      data: { chargeLines: JSON.stringify(lines) },
    });

    res.status(200).json({ success: true, lines });
  });

  // --- Attachments ---
  router.post('/upload', authenticate, requireBranchAccess('attachments:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);

    const webReq = new Request('http://localhost/upload', {
      method: 'POST',
      headers: req.headers as Record<string, string>,
      body: req as unknown as BodyInit,
      duplex: 'half',
    } as RequestInit);

    const formData = await webReq.formData();
    const batch = String(formData.get('batch_id') ?? '').trim();
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(batch)) {
      res.status(400).json({ success: false, error: 'Invalid upload batch.' });
      return;
    }
    const fileEntry = formData.get('file');
    if (!(fileEntry instanceof File)) {
      res.status(400).json({ success: false, error: 'No file received.' });
      return;
    }
    if (fileEntry.size > ATTACH_MAX_BYTES) {
      res.status(400).json({ success: false, error: 'File is over the 50 MB limit.' });
      return;
    }

    const buf = Buffer.from(await fileEntry.arrayBuffer());
    const detectedMime = detectMimeFromBuffer(buf);
    if (!detectedMime || !(detectedMime in ATTACH_ALLOWED)) {
      res.status(400).json({
        success: false,
        error: 'That file type is not accepted. Use a photo, video or PDF.',
      });
      return;
    }

    const ext = ATTACH_ALLOWED[detectedMime];
    const storedName = `${randomBytes(8).toString('hex')}.${ext}`;
    const targetDir = join(attachmentsDir, branch.branchId, batch);
    await mkdir(targetDir, { recursive: true });
    await writeFile(join(targetDir, storedName), buf);

    const originalName = fileEntry.name.replace(/[\r\n\t]/g, '').slice(0, 180) || storedName;
    const shaDigest = createHash('sha256').update(buf).digest();
    const sha256 = new Uint8Array(new ArrayBuffer(shaDigest.length));
    sha256.set(shaDigest);
    const now = new Date();
    const created = await prisma.attachment.create({
      data: {
        branchId,
        batchId: batch,
        originalName,
        storedName,
        mimeType: detectedMime,
        kind: kindFromMime(detectedMime),
        sizeBytes: BigInt(buf.length),
        sha256,
        uploadedAtUtc: now,
        uploadedAtUtcSource: now.toISOString(),
        fsmStatus: 'not_sent',
      },
    });

    res.status(200).json({
      success: true,
      file: {
        id: Number(created.id),
        name: originalName,
        kind: created.kind,
        size: buf.length,
        url: `/attachment?id=${created.id.toString()}`,
      },
    });
  });

  router.get('/attachment', authenticate, requireBranchAccess('attachments:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const id = Number(req.query.id ?? 0);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).send('Bad request');
      return;
    }
    const row = await prisma.attachment.findFirst({
      where: { branchId, id: BigInt(id) },
    });
    if (!row) {
      res.status(404).send('Not found');
      return;
    }
    const filePath = join(attachmentsDir, branch.branchId, row.batchId, row.storedName);
    if (!existsSync(filePath)) {
      res.status(404).send('File missing on disk');
      return;
    }
    const bytes = await readFile(filePath);
    res.setHeader('Content-Type', row.mimeType || 'application/octet-stream');
    res.setHeader('Content-Length', bytes.length);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', `inline; filename="${row.originalName.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=600');
    res.status(200).send(bytes);
  });

  router.post('/attachment-delete', authenticate, requireBranchAccess('attachments:write'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const id = Number(body.id ?? 0);
    const batch = String(body.batch_id ?? '').trim();
    if (!Number.isInteger(id) || id <= 0 || !batch) {
      res.status(200).json({ success: false });
      return;
    }

    const row = await prisma.attachment.findFirst({
      where: { branchId, id: BigInt(id), batchId: batch, ticketId: null },
    });
    if (!row) {
      res.status(200).json({ success: false });
      return;
    }
    try {
      await unlink(join(attachmentsDir, branch.branchId, row.batchId, row.storedName));
    } catch {
      // File already missing
    }
    await prisma.attachment.delete({ where: { id: row.id } });
    res.status(200).json({ success: true });
  });

  // --- Master Data, Sync, Import FSM ---
  router.get('/fsm-data.json', authenticate, requireBranchAccess('master:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const force = req.query.refresh === '1';

    if (!force) {
      // Ordinary read: strictly reads published CacheSnapshot from MySQL, never calls Zoho
      const cached = await readMasterDataCache(prisma, branchId);
      res.status(200).json(cached);
      return;
    }

    const refreshed = await refreshMasterDataForBranch(prisma, branchId);
    res.status(200).json(refreshed);
  });

  router.get('/sync-status-state.json', authenticate, requireBranchAccess('sync:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const branchId = BigInt(branch.branchId);
    const state = await prisma.syncState.findUnique({
      where: { branchId_stream: { branchId, stream: 'status_sync' } },
    });
    res.status(200).json({
      success: true,
      state: {
        last_attempt_at: state?.lastAttemptUtc?.toISOString() ?? null,
        last_success_at: state?.lastSuccessUtc?.toISOString() ?? null,
        last_error: state?.lastError ?? null,
        snapshot_refreshed: state?.snapshotRefreshed ?? null,
        snapshot_warning: state?.snapshotWarning ?? null,
      },
    });
  });

  router.post('/sync-status.json', authenticate, requireBranchAccess('sync:trigger'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const auth = getAuthContext(req)!;
    const branchId = BigInt(branch.branchId);
    const result = await syncStatusesForBranch(prisma, branchId);
    await recordAuditEvent(prisma, {
      branchId,
      action: 'sync.status',
      actorRef: auth.login,
      subjectRef: 'status_sync',
      outcome: result.success ? 'succeeded' : 'failed',
      metadata: { checked: result.checked, updated: result.updated },
    });
    res.status(200).json(result);
  });

  router.post('/import-fsm.json', authenticate, requireBranchAccess('tickets:import'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const auth = getAuthContext(req)!;
    const branchId = BigInt(branch.branchId);
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;

    if (body.remove) {
      const imported = await prisma.ticket.findMany({
        where: { branchId, zohoStatus: 'imported' },
        select: { id: true },
      });
      if (imported.length) {
        await prisma.ticket.deleteMany({
          where: { branchId, id: { in: imported.map(i => i.id) } },
        });
      }
      res.status(200).json({
        success: true,
        removed: imported.length,
        message: `${imported.length} historical imported ticket(s) removed.`,
      });
      return;
    }

    res.status(200).json({
      success: true,
      scanned: 0,
      imported: 0,
      skipped: 0,
      message: 'Zoho FSM import has been retired. HelpDesk Pro manages tickets natively in PostgreSQL.',
    });
  });

  // --- SPA HTML Entry Points ---
  const serveSpaShell: RequestHandler = async (_req, res) => {
    const builtIndex = distDir ? resolve(distDir, 'index.html') : '';
    if (builtIndex && existsSync(builtIndex)) {
      const html = await readFile(builtIndex, 'utf8');
      res.setHeader('Content-Type', 'text/html; charset=UTF-8');
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).send(html);
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=UTF-8');
    res.setHeader('Cache-Control', 'no-store');
    res
      .status(200)
      .send('<!doctype html><html><head><meta charset="utf-8"><title>HelpDesk Pro SERN</title></head><body><div id="root">HelpDesk Pro SERN API ready. Run Vite build for UI assets.</div></body></html>');
  };

  router.get('/', serveSpaShell);
  router.get('/index.php', serveSpaShell);
  router.get('/feedback', serveSpaShell);

  return router;
}
