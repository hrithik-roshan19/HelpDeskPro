import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { cleanErpNextAddress, ErpNextClient, ErpNextHttpError } from '../src/server/integrations/erpnextClient.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { computeAmcStatus } from '../src/server/services/amcLifecycleService.ts';
import { acquireErpNextSyncLock, computeOverlapModifiedSince } from '../src/server/services/erpnextSyncService.ts';
import { isValidIndiaCoordinates, isValidIndianPin, isValidMobile, normalizePhone, parseGpsCoordinates } from '../src/server/utils/phone.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));

test('Reference Integration: Phone/GPS, Contacts, Sites, Assets, AMC lifecycle/renewal/concurrency, Categories, ERPNext backoff & UI preservation', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  // 1. Pure unit checks: phone, geo, cleanErpNextAddress, AMC derived status, overlap watermark, sync lock
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('098765 43210'), '9876543210');
  assert.equal(isValidMobile('9876543210'), true);
  assert.equal(isValidMobile('1234567890'), false);
  assert.equal(isValidIndianPin('248001'), true);
  assert.equal(isValidIndianPin('048001'), false);
  assert.deepEqual(parseGpsCoordinates('30.3165, 78.0322'), { lat: 30.3165, lng: 78.0322 });
  assert.equal(isValidIndiaCoordinates(30.3165, 78.0322), true);
  assert.equal(isValidIndiaCoordinates(51.5, -0.1), false);
  assert.equal(cleanErpNextAddress('14 Rajpur Rd<br>Dehradun &amp; UK'), '14 Rajpur Rd\nDehradun & UK');
  assert.equal(computeAmcStatus({ isDraft: true }, '2026-12-10').status, 'Draft');
  assert.equal(computeAmcStatus({ isDraft: false, startDate: '2027-01-01', endDate: '2027-12-31' }, '2026-12-10').status, 'Upcoming');
  assert.equal(computeAmcStatus({ isDraft: false, startDate: '2026-01-01', endDate: '2026-12-20', renewalAlertDays: 30 }, '2026-12-10').status, 'Expiring');
  assert.equal(computeOverlapModifiedSince(new Date('2026-12-10T10:00:00Z'), 5), '2026-12-10T09:55:00.000Z');

  const releaseLock = acquireErpNextSyncLock(1n, 'erpnext_customers');
  assert.throws(() => acquireErpNextSyncLock(1n, 'erpnext_customers'), /already running/i);
  releaseLock();

  // ERPNext exponential backoff (retries 503, fails immediately on 401)
  let attempts503 = 0;
  const retryClient = new ErpNextClient({
    retryBaseMs: 1,
    maxRetries: 2,
    transport: {
      mode: 'simulated',
      async fetchPage() {
        attempts503 += 1;
        if (attempts503 < 3) throw new ErpNextHttpError(503, 'Service Unavailable');
        return { data: [] };
      },
    },
  });
  const connRes = await retryClient.verifyConnection();
  assert.equal(connRes.ok, true);
  assert.equal(attempts503, 3);

  let attempts401 = 0;
  const authFailClient = new ErpNextClient({
    retryBaseMs: 1,
    maxRetries: 3,
    transport: {
      mode: 'simulated',
      async fetchPage() {
        attempts401 += 1;
        throw new ErpNextHttpError(401, 'Unauthorized');
      },
    },
  });
  await assert.rejects(() => authFailClient.verifyConnection(), /Unauthorized/);
  assert.equal(attempts401, 1);

  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const adminToken = signSessionToken(seeded.userIds.get('Admin')!.toString(), 'ref-int-secret-minimum-32-characters!!', 600);
    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'ref-int-secret-minimum-32-characters!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}), distDir: resolve('dist/client') });
    const hdr = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': branchId.toString() };

    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, erpnextId: 'ERP-CUST-001' } });

    // 2. Contact normalization, duplicate mobile, primary replacement & primary deletion guard
    const c1 = await request(app).post('/api/contacts').set(hdr).send({
      customerId: cust.id.toString(),
      name: 'Ref Contact One',
      phone: '+91 98111-22334',
      isPrimary: true,
    });
    assert.equal(c1.status, 201);
    assert.equal(c1.body.contact.phone, '9811122334');
    assert.equal(c1.body.contact.whatsapp, '9811122334');

    const cDup = await request(app).post('/api/contacts').set(hdr).send({
      customerId: cust.id.toString(),
      name: 'Ref Contact Dup',
      phone: '098111 22334',
    });
    assert.equal(cDup.status, 409);

    // Search customer by contact mobile
    const custSearch = await request(app).get('/api/customers?search=9811122334').set(hdr);
    assert.equal(custSearch.status, 200);
    assert.equal(custSearch.body.items.some((x: { id: string }) => x.id === cust.id.toString()), true);

    // Primary contact cannot be deleted while other contacts exist
    const c1Del = await request(app).delete(`/api/contacts/${c1.body.contact.id}`).set(hdr);
    assert.equal(c1Del.status, 409);

    // 3. Site GPS paste, PIN validation, case-insensitive name uniqueness & zone uniqueness
    const sBadPin = await request(app).post('/api/sites').set(hdr).send({
      customerId: cust.id.toString(),
      siteName: 'Bad Pin Site',
      address: '100 Main Rd',
      city: 'Dehradun',
      state: 'Uttarakhand',
      zipCode: '048001',
      zone: 'Dehradun',
    });
    assert.equal(sBadPin.status, 400);

    const sOk = await request(app).post('/api/sites').set(hdr).send({
      customerId: cust.id.toString(),
      siteName: 'Ref Paste Site',
      address: '100 Main Rd',
      city: 'Dehradun',
      state: 'Uttarakhand',
      zipCode: '248001',
      zone: 'Dehradun',
      gpsPaste: '30.3165, 78.0322',
    });
    assert.equal(sOk.status, 201);
    assert.equal(sOk.body.site.latitude, '30.3165');

    const sDup = await request(app).post('/api/sites').set(hdr).send({
      customerId: cust.id.toString(),
      siteName: 'ref paste site',
      address: '100 Main Rd',
      city: 'Dehradun',
      state: 'Uttarakhand',
      zipCode: '248001',
      zone: 'Dehradun',
    });
    assert.equal(sDup.status, 409);

    const zDup = await request(app).post('/api/service-zones').set(hdr).send({ zoneName: 'dehradun' });
    assert.equal(zDup.status, 409);

    // 4. Asset IPv6, case-insensitive (brand, serialNumber) uniqueness, future install date & site delete guard
    const aOk = await request(app).post('/api/assets').set(hdr).send({
      customerId: cust.id.toString(),
      siteId: sOk.body.site.id,
      label: 'NVR IPv6',
      category: 'CCTV',
      brand: 'Hikvision',
      serialNumber: 'REF-SN-100',
      ipAddress: '2001:db8::1',
      installationDate: '2026-01-10',
      warrantyExpiry: '2027-01-10',
    });
    assert.equal(aOk.status, 201);

    const aDup = await request(app).post('/api/assets').set(hdr).send({
      customerId: cust.id.toString(),
      siteId: sOk.body.site.id,
      label: 'NVR Dup',
      category: 'CCTV',
      brand: 'hikvision',
      serialNumber: 'ref-sn-100',
    });
    assert.equal(aDup.status, 409);

    const sDelBlocked = await request(app).delete(`/api/sites/${sOk.body.site.id}`).set(hdr);
    assert.equal(sDelBlocked.status, 409);

    // 5. Advanced AMC Lifecycle: Labour Only parts guard, overlap detection, bulk link, concurrent renew & activate asset transfer
    const amcBadLabour = await request(app).post('/api/amc-contracts').set(hdr).send({
      customerId: cust.id.toString(),
      title: 'Bad Labour AMC',
      kind: 'Labour Only',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      value: 10000,
      siteIds: [sOk.body.site.id],
      categories: ['CCTV'],
      partsCovered: true,
    });
    assert.equal(amcBadLabour.status, 400);

    const amc1 = await request(app).post('/api/amc-contracts').set(hdr).send({
      customerId: cust.id.toString(),
      title: 'Ref Active AMC',
      kind: 'Comprehensive',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      value: 50000,
      siteIds: [sOk.body.site.id],
      categories: ['CCTV'],
      partsCovered: true,
    });
    assert.equal(amc1.status, 201);

    const amcOverlap = await request(app).post('/api/amc-contracts').set(hdr).send({
      customerId: cust.id.toString(),
      title: 'Overlapping AMC',
      kind: 'Comprehensive',
      startDate: '2026-06-01',
      endDate: '2027-05-31',
      value: 45000,
      siteIds: [sOk.body.site.id],
      categories: ['CCTV'],
    });
    assert.equal(amcOverlap.status, 409);

    const linkRes = await request(app).post(`/api/amc-contracts/${amc1.body.contract.id}/link-matching-assets`).set(hdr);
    assert.equal(linkRes.status, 200);
    assert.equal(linkRes.body.linkedCount >= 1, true);

    // Concurrent renewal: only 1 succeeds (201), duplicate fails (409)
    const [r1, r2] = await Promise.all([
      request(app).post(`/api/amc-contracts/${amc1.body.contract.id}/renew`).set(hdr),
      request(app).post(`/api/amc-contracts/${amc1.body.contract.id}/renew`).set(hdr),
    ]);
    const statuses = [r1.status, r2.status].sort((a, b) => a - b);
    assert.deepEqual(statuses, [201, 409]);
    const draftId = r1.status === 201 ? r1.body.draft.id : r2.body.draft.id;

    const actRes = await request(app).post(`/api/amc-contracts/${draftId}/activate`).set(hdr);
    assert.equal(actRes.status, 200);
    assert.equal(actRes.body.transferredAssets >= 1, true);

    // 6. Ticket Category 2-level hierarchy & cascade deactivation
    const topCat = await request(app).post('/api/ticket-categories').set(hdr).send({
      name: 'Ref Top Category',
      defaultPriority: 'P2',
      estHours: 1.5,
    });
    assert.equal(topCat.status, 201);

    const subCat = await request(app).post('/api/ticket-categories').set(hdr).send({
      name: 'Ref Sub Category',
      parentId: topCat.body.category.id,
    });
    assert.equal(subCat.status, 201);
    assert.equal(subCat.body.category.defaultPriority, 'P2');

    // 3rd level rejected
    const thirdCat = await request(app).post('/api/ticket-categories').set(hdr).send({
      name: 'Ref Third Level',
      parentId: subCat.body.category.id,
    });
    assert.equal(thirdCat.status, 400);

    // Deactivating parent cascades to subcategory
    const deactRes = await request(app).put(`/api/ticket-categories/${topCat.body.category.id}`).set(hdr).send({ isActive: false });
    assert.equal(deactRes.status, 200);
    const subRow = await prisma.ticketCategory.findFirstOrThrow({ where: { id: BigInt(subCat.body.category.id) } });
    assert.equal(subRow.isActive, false);

    // 6b. Engineer filters, SLA due-time preview, & Integrations Status + Incremental Sync
    const engFiltered = await request(app).get('/api/engineers?status=Active&canLead=true').set(hdr);
    assert.equal(engFiltered.status, 200);
    assert.equal(Array.isArray(engFiltered.body.items), true);
    assert.equal(engFiltered.body.items.every((e: { canLead: boolean; status: string }) => e.canLead && e.status === 'Active'), true);

    const slaPrev = await request(app).post('/api/native/sla-preview').set(hdr).send({ priority: 'P2', amcContractId: draftId });
    assert.equal(slaPrev.status, 200);
    assert.equal(slaPrev.body.slaPreview.priority, 'P2');
    assert.equal(typeof slaPrev.body.slaPreview.responseDueAt, 'string');
    assert.equal(typeof slaPrev.body.slaPreview.resolutionDueAt, 'string');

    const intStatus = await request(app).get('/api/integrations/status').set(hdr);
    assert.equal(intStatus.status, 200);
    assert.equal(intStatus.body.mode.nativeFsm, true);
    assert.equal(intStatus.body.erpnextConfig.liveAuthorized, false);

    const incSync = await request(app).post('/api/integrations/erpnext/sync').set(hdr).send({ stream: 'all', incremental: true });
    assert.equal(incSync.status, 200);
    assert.equal(incSync.body.results.length, 6);

    // 6c. Closed ticket attachment upload block (from upstream e3a6420)
    const closedTicket = await prisma.ticket.create({
      data: {
        branchId,
        localId: 'LOCAL-REF-CLOSED-1',
        ticketNumber: 'TKT-2612-9991',
        localStatus: 'Closed',
        isClosed: 1n,
        companyName: cust.name,
        customerId: cust.id,
        createdAtUtc: new Date(),
      },
    });
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const attBlocked = await request(app).post('/api/native/attachments').set(hdr).send({
      entityType: 'Ticket',
      entityId: closedTicket.id.toString(),
      filename: 'blocked.png',
      contentBase64: pngBytes.toString('base64'),
    });
    assert.equal(attBlocked.status, 409);

    // 7. Capture After-Screenshots in Chromium to prove UI Preservation
    if (chromePath && existsSync(resolve('dist/client/index.html'))) {
      const afterDir = resolve('reports/reference-integration/after');
      mkdirSync(afterDir, { recursive: true });
      await new Promise<void>(r => { server = app.listen(0, '127.0.0.1', () => r()); });
      const port = (server!.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.screenshot({ path: resolve(afterDir, '01-login.png'), fullPage: true });
      await page.fill('#login-username', 'admin@proto.example');
      await page.fill('#login-password', 'ProtoPass#2026');
      await page.click('button[type="submit"]');
      await page.waitForSelector('#app-sidebar');
      await page.screenshot({ path: resolve(afterDir, '03-desktop-1440x900.png'), fullPage: false });
      await page.click('button:has-text("FSM Dashboard")');
      await page.waitForTimeout(200);
      await page.screenshot({ path: resolve(afterDir, '02-fsm-dashboard.png'), fullPage: false });
      await ctx.close();
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise<void>(r => server!.close(() => r()));
    await prisma.$disconnect();
  }
});
