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
import { ErpNextClient, SimulatedErpNextTransport } from '../src/server/integrations/erpnextClient.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { syncErpNextStream } from '../src/server/services/erpnextSyncService.ts';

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

test('Stage B: ERPNext simulated sync, master modules, RBAC, performance, and Playwright UI + screenshots', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;
  let ctx: import('@playwright/test').BrowserContext | null = null;
  try {

  await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
  const seeded = await seedStageBPrototypeDefaults(prisma);

  const env = loadEnv({
    NODE_ENV: 'test',
    TZ: 'UTC',
    DATABASE_URL: testDbUrl,
    HELPDESK_SESSION_SECRET: 'stageb-synthetic-secret-minimum-32-chars!!',
  });
  const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}) });

  const adminToken = signSessionToken(seeded.userIds.get('Admin')!.toString(), env.sessionSecret, 300);
  const coordToken = signSessionToken(seeded.userIds.get('Service Coordinator')!.toString(), env.sessionSecret, 300);
  const agentToken = signSessionToken(seeded.userIds.get('Support Agent')!.toString(), env.sessionSecret, 300);
  const directorToken = signSessionToken(seeded.userIds.get('Director')!.toString(), env.sessionSecret, 300);

  // 1. ERPNext pagination + idempotency + failure snapshot preservation
  const pagedClient = new ErpNextClient({ pageSize: 2 });
  const sync1 = await syncErpNextStream(prisma, {
    branchId: seeded.branchId,
    stream: 'erpnext_customers',
    client: pagedClient,
    actorRef: 'admin@proto.example',
    actorId: seeded.userIds.get('Admin')!,
  });
  assert.equal(sync1.status, 'succeeded', `sync1 failed: ${sync1.error}`);
  assert.equal(sync1.pagesFetched, 2);
  const beforeFailState = await prisma.syncState.findUnique({
    where: { branchId_stream: { branchId: seeded.branchId, stream: 'erpnext_customers' } },
  });

  const failingTransport = new SimulatedErpNextTransport({ failOnDocType: 'Customer', failOnOffset: 2 });
  const failRes = await syncErpNextStream(prisma, {
    branchId: seeded.branchId,
    stream: 'erpnext_customers',
    client: new ErpNextClient({ transport: failingTransport, pageSize: 2, maxRetries: 0 }),
    actorRef: 'admin@proto.example',
    actorId: seeded.userIds.get('Admin')!,
  });
  assert.equal(failRes.status, 'failed');
  const afterFailState = await prisma.syncState.findUnique({
    where: { branchId_stream: { branchId: seeded.branchId, stream: 'erpnext_customers' } },
  });
  assert.equal(afterFailState?.publishedVersion, beforeFailState?.publishedVersion);
  assert.equal(afterFailState?.snapshotRefreshed, false);

  // 2. Customer read-only enforcement + Detail API
  const custList = await request(app).get('/api/customers').set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${directorToken}`);
  assert.equal(custList.status, 200, JSON.stringify(custList.body));
  assert.equal(custList.body.items.length, 3);
  const custId = custList.body.items[0].id;

  const custWriteBlocked = await request(app)
    .post('/api/customers')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`)
    .send({ name: 'Illegal Local Customer' });
  assert.equal(custWriteBlocked.status, 403);

  const custDetail = await request(app).get(`/api/customers/${custId}`).set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${directorToken}`);
  assert.equal(custDetail.status, 200);

  // 3. Director read-only RBAC & Agent admin:write restriction
  const dirWrite = await request(app)
    .post('/api/sites')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${directorToken}`)
    .send({ customerId: custId, siteName: 'Blocked', address: 'X', city: 'Dehradun', state: 'UK', zipCode: '248001', zone: 'Dehradun' });
  assert.equal(dirWrite.status, 403);

  const agentAdmin = await request(app)
    .post('/api/service-zones')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${agentToken}`)
    .send({ zoneName: 'Unauthorized Zone' });
  assert.equal(agentAdmin.status, 403);

  // 4. Contacts: mobile validation, WhatsApp default, single primary uniqueness
  const badMobile = await request(app)
    .post('/api/contacts')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({ customerId: custId, name: 'Bad', phone: '12345' });
  assert.equal(badMobile.status, 400);

  const goodContact = await request(app)
    .post('/api/contacts')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({ customerId: custId, name: 'Meera Joshi', phone: '9876501234', isPrimary: true });
  assert.equal(goodContact.status, 201);
  assert.equal(goodContact.body.contact.whatsapp, '9876501234');
  const primaryCount = await prisma.contact.count({
    where: { branchId: seeded.branchId, customerId: BigInt(custId), isPrimary: true, isDeleted: false },
  });
  assert.equal(primaryCount, 1);

  // 5. Sites: SITE-#### numbering, 6-digit PIN, default 200m geofence
  const siteRes = await request(app)
    .post('/api/sites')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({
      customerId: custId,
      siteName: 'Branch Office Kumaon',
      address: 'Mall Road, Nainital',
      city: 'Nainital',
      state: 'Uttarakhand',
      zipCode: '263001',
      zone: 'Kumaon',
      latitude: 29.3919,
      longitude: 79.4542,
    });
  assert.equal(siteRes.status, 201);
  assert.match(siteRes.body.site.siteCode, /^SITE-\d{4}$/);
  assert.equal(siteRes.body.site.geofenceM, 200);

  // 6. Assets: AST-#####, QR SVG, serial uniqueness, circular parent prevention
  const asset1 = await request(app)
    .post('/api/assets')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({
      customerId: custId,
      siteId: siteRes.body.site.id,
      label: 'Edge Switch 24P',
      category: 'Network',
      brand: 'Cisco',
      serialNumber: 'CS-2026-888',
      warrantyExpiry: '2027-12-31',
    });
  assert.equal(asset1.status, 201);
  assert.match(asset1.body.asset.assetCode, /^AST-\d{5}$/);

  const qrRes = await request(app).get(`/api/assets/${asset1.body.asset.id}/qr`).set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`);
  assert.equal(qrRes.status, 200);
  assert.match(qrRes.body.svg, /<svg/);

  const dupSerial = await request(app)
    .post('/api/assets')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({
      customerId: custId,
      siteId: siteRes.body.site.id,
      label: 'Dup Switch',
      category: 'Network',
      brand: 'Cisco',
      serialNumber: 'CS-2026-888',
    });
  assert.equal(dupSerial.status, 409);

  const selfParent = await request(app)
    .put(`/api/assets/${asset1.body.asset.id}`)
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({ parentAssetId: asset1.body.asset.id });
  assert.equal(selfParent.status, 400);

  // 7. AMC Contracts, Service Zone delete protection, Category circular check, SLA & Business Hours, Diagnostics
  const amcRes = await request(app)
    .post('/api/amc-contracts')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${coordToken}`)
    .send({
      customerId: custId,
      title: 'Kumaon Network AMC',
      kind: 'Non-Comprehensive',
      startDate: '2026-05-01',
      endDate: '2027-04-30',
      value: 24500.5,
      siteIds: [siteRes.body.site.id],
      categories: ['Network'],
    });
  assert.equal(amcRes.status, 201);
  assert.match(amcRes.body.contract.contractCode, /^AMC-\d{4}-\d{3}$/);

  const zones = await request(app).get('/api/service-zones').set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`);
  const kumaon = zones.body.items.find((z: { zoneName: string }) => z.zoneName === 'Kumaon');
  const delKumaon = await request(app).delete(`/api/service-zones/${kumaon.id}`).set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`);
  assert.equal(delKumaon.status, 409);

  const cats = await request(app).get('/api/ticket-categories').set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`);
  const cctvCat = cats.body.items[0];
  const selfCat = await request(app)
    .put(`/api/ticket-categories/${cctvCat.id}`)
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`)
    .send({ parentId: cctvCat.id });
  assert.equal(selfCat.status, 400);

  const badBh = await request(app)
    .put('/api/business-hours')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`)
    .send({ days: [{ dayOfWeek: 1, startTime: '18:00', endTime: '09:30', isWorking: true }] });
  assert.equal(badBh.status, 400);

  const badDiag = await request(app)
    .post('/api/diagnostic-questions')
    .set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`)
    .send({ questionText: 'Select one?', answerType: 'Select', options: ['Only one'] });
  assert.equal(badDiag.status, 400);

  // 8. Stage B Performance Benchmark (25 requests across Stage B endpoints)
  const samples: number[] = [];
  for (let i = 0; i < 25; i++) {
    const t0 = performance.now();
    const r = await request(app).get('/api/customers').set('X-Branch-Id', seeded.branchId.toString()).set('Authorization', `Bearer ${adminToken}`);
    assert.equal(r.status, 200);
    samples.push(performance.now() - t0);
  }
  samples.sort((a, b) => a - b);
  const p50 = samples[Math.floor(samples.length * 0.5)]!;
  const p95 = samples[Math.floor(samples.length * 0.95)]!;
  const max = samples[samples.length - 1]!;
  console.log(`STAGE_B_CUSTOMERS_BENCHMARK count=25 p50_ms=${p50.toFixed(2)} p95_ms=${p95.toFixed(2)} max_ms=${max.toFixed(2)} external_calls=0`);
  assert.ok(p50 < 200, `Expected Stage B /api/customers p50 < 200ms, got ${p50}`);

  // 9. Playwright Chromium Browser QA + Screenshots (Desktop 1440x900 & Mobile 390x844)
  if (chromePath && existsSync(resolve('dist/client/index.html'))) {
    const shotsDir = resolve('reports/stage-b/screenshots');
    mkdirSync(shotsDir, { recursive: true });
    await new Promise<void>(resolveListen => {
      server = app.listen(0, '127.0.0.1', () => resolveListen());
    });
    const addr = server!.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${addr.port}`;
    browser = await chromium.launch({ executablePath: chromePath, headless: true });

    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await ctx.newPage();
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.fill('#login-username', 'admin@proto.example');
    await page.fill('input[type="password"]', 'ProtoPass#2026');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#app-sidebar');

    const navShots: Array<[string, string]> = [
      ['customers', '01-customers.png'],
      ['contacts', '02-contacts.png'],
      ['sites', '03-sites.png'],
      ['assets', '04-assets-qr.png'],
      ['amc-contracts', '05-amc-contracts.png'],
      ['engineers', '06-engineers-skills.png'],
      ['sla-policies', '07-sla-business-hours.png'],
      ['diagnostic-questions', '08-diagnostic-questions.png'],
      ['integrations', '09-integration-status.png'],
    ];

    for (const [navId, file] of navShots) {
      await page.click(`[data-nav="${navId}"]`);
      await page.waitForTimeout(300);
      if (navId === 'customers') {
        const viewBtn = page.locator('button:has-text("View Profile")').first();
        if (await viewBtn.count()) await viewBtn.click();
        await page.waitForTimeout(200);
      }
      if (navId === 'assets') {
        const qrBtn = page.locator('button:has-text("Show QR")').first();
        if (await qrBtn.count()) await qrBtn.click();
        await page.waitForTimeout(200);
      }
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow, false, `Unexpected desktop horizontal overflow on ${navId}`);
      await page.screenshot({ path: resolve(shotsDir, file), fullPage: true });
    }

    // Mobile viewport check (390x844)
    await page.setViewportSize({ width: 390, height: 844 });
    const toggleBtn = await page.waitForSelector('button[aria-label="Open navigation"]');
    await toggleBtn.click();
    await page.click('[data-nav="sites"]');
    await page.waitForTimeout(250);
    const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(mobileOverflow, false, 'Unexpected mobile horizontal overflow on sites');
    await page.screenshot({ path: resolve(shotsDir, '10-mobile-sites.png'), fullPage: true });
  }
  } finally {
    if (ctx) await ctx.close();
    if (browser) await browser.close();
    if (server) {
      const s = server as import('node:http').Server;
      s.closeAllConnections?.();
      await new Promise<void>(r => s.close(() => r()));
    }
    await prisma.$disconnect();
  }
});
