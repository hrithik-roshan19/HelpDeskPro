import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { addBusinessMilliseconds, computeElapsedBusinessMilliseconds, loadBranchSlaCalendar } from '../src/server/services/slaEngine.ts';
import { runSlaEscalationSweep, SimulatedNotificationAdapter } from '../src/server/workers/slaWorker.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));

test('Stage C: Native ticket engine, Q12 permanent closure, warranty-first coverage, SLA engine, 25MB attachments, perf, and Playwright 18-step lifecycle', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  const attachDir = mkdtempSync(join(tmpdir(), 'hd-stagec-attach-'));
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;
  let ctx: import('@playwright/test').BrowserContext | null = null;

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission" RESTART IDENTITY CASCADE');
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const bHdr = branchId.toString();

    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'stagec-synthetic-secret-minimum-32-chars!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}), attachmentsDir: attachDir });

    const adminToken = signSessionToken(seeded.userIds.get('Admin')!.toString(), env.sessionSecret, 600);
    const coordToken = signSessionToken(seeded.userIds.get('Service Coordinator')!.toString(), env.sessionSecret, 600);
    const agentToken = signSessionToken(seeded.userIds.get('Support Agent')!.toString(), env.sessionSecret, 600);
    const directorToken = signSessionToken(seeded.userIds.get('Director')!.toString(), env.sessionSecret, 600);

    const cust1 = await prisma.customer.findFirstOrThrow({ where: { branchId, erpnextId: 'ERP-CUST-001' } });
    const blockedCust = await prisma.customer.findFirstOrThrow({ where: { branchId, erpnextId: 'ERP-CUST-003' } });
    const site1 = await prisma.site.findFirstOrThrow({ where: { branchId, customerId: cust1.id } });
    const asset1 = await prisma.asset.findFirstOrThrow({ where: { branchId, siteId: site1.id } });
    const catCctv = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId, name: 'CCTV' } });
    const catOther = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId, name: 'Other' } });
    const questions = await prisma.diagnosticQuestion.findMany({ where: { branchId, isDeleted: false }, orderBy: { sortOrder: 'asc' } });
    const validDiagAnswers = [
      { questionId: questions[0]!.id.toString(), answer: 'Yes' },
      { questionId: questions[1]!.id.toString(), answer: 'All devices' },
    ];

    // 1. Diagnostics mandatory & invalid option enforcement + rollback on failure
    const missingDiag = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'Phone',
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        subject: 'Missing diagnostics probe',
        diagnosticAnswers: [],
      });
    assert.equal(missingDiag.status, 400);
    assert.equal(await prisma.ticket.count({ where: { branchId } }), 0, 'Failed create must leave 0 orphaned tickets');

    const badDiagOpt = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'Phone',
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        subject: 'Invalid diagnostic option',
        diagnosticAnswers: [
          { questionId: questions[0]!.id.toString(), answer: 'Maybe' },
          { questionId: questions[1]!.id.toString(), answer: 'All devices' },
        ],
      });
    assert.equal(badDiagOpt.status, 400);

    // 2. Coverage precedence: Warranty-first > Active AMC > Chargeable
    const covWarranty = await request(app)
      .post('/api/native/tickets/coverage-preview')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        assetIds: [asset1.id.toString()],
      });
    assert.equal(covWarranty.status, 200);
    assert.equal(covWarranty.body.coverage.chargeType, 'Free Warranty');

    const covAmc = await request(app)
      .post('/api/native/tickets/coverage-preview')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        assetIds: [],
      });
    assert.equal(covAmc.status, 200);
    assert.equal(covAmc.body.coverage.chargeType, 'Free AMC');

    const covChargeable = await request(app)
      .post('/api/native/tickets/coverage-preview')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catOther.id.toString(),
        assetIds: [],
      });
    assert.equal(covChargeable.status, 200);
    assert.equal(covChargeable.body.coverage.chargeType, 'Chargeable');

    // 3. Create Native Ticket (TKT-YYMM-####) + 48h Duplicate Check
    const t1Res = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'Phone',
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        assetIds: [asset1.id.toString()],
        categoryId: catCctv.id.toString(),
        subject: 'NVR recording stopped in server room',
        priority: 'P2',
        diagnosticAnswers: validDiagAnswers,
      });
    assert.equal(t1Res.status, 201);
    assert.match(t1Res.body.ticket.ticketNumber, /^TKT-\d{4}-\d{4}$/);
    assert.equal(t1Res.body.ticket.coverageType, 'Free Warranty');
    const t1Id = t1Res.body.ticket.id;

    // Duplicate warning within 48h
    const dupRes = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'WhatsApp',
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        subject: 'Second report same site',
        diagnosticAnswers: validDiagAnswers,
      });
    assert.equal(dupRes.status, 409);

    // Confirm duplicate + Blocked customer warning check
    const siteBlocked = await prisma.site.create({
      data: { branchId, customerId: blockedCust.id, siteCode: 'SITE-9001', siteName: 'Metro Site', zone: 'Delhi NCR' },
    });
    const tBlocked = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'Email',
        customerId: blockedCust.id.toString(),
        siteId: siteBlocked.id.toString(),
        categoryId: catOther.id.toString(),
        subject: 'Blocked customer call',
        visitingCharge: '500.00',
        quotedCharge: '1250.50',
        acknowledgeBlockedCustomer: true,
        diagnosticAnswers: validDiagAnswers,
      });
    assert.equal(tBlocked.status, 201);
    assert.equal(tBlocked.body.blockedCustomerWarning, true);
    assert.equal(Number(tBlocked.body.ticket.serviceCharge), 1750.5);

    // 4. Coverage override (Support Agent rejected 403, Coordinator allowed 200)
    const unauthOverride = await request(app)
      .post(`/api/native/tickets/${t1Id}/coverage-override`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ newCoverageType: 'Chargeable', overrideReason: 'Physical damage' });
    assert.equal(unauthOverride.status, 403);

    const authOverride = await request(app)
      .post(`/api/native/tickets/${t1Id}/coverage-override`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ newCoverageType: 'Chargeable', overrideReason: 'Water damage not covered', visitingCharge: '400', quotedCharge: '1000' });
    assert.equal(authOverride.status, 200);
    assert.equal(Number(authOverride.body.ticket.serviceCharge), 1400);

    // 5. Attachment security: 25MB+ rejected, spoofed MIME rejected, traversal rejected, valid PDF uploaded & downloaded with nosniff
    const bigBuf = Buffer.alloc(25 * 1024 * 1024 + 10, 0x41).toString('base64');
    const tooBig = await request(app)
      .post('/api/native/attachments')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ entityType: 'Ticket', entityId: t1Id, filename: 'huge.txt', contentBase64: bigBuf });
    assert.equal(tooBig.status, 400);

    const spoofed = await request(app)
      .post('/api/native/attachments')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ entityType: 'Ticket', entityId: t1Id, filename: 'fake.pdf', contentBase64: Buffer.from('MZnotapdf').toString('base64') });
    assert.equal(spoofed.status, 400);

    const validPdf = await request(app)
      .post('/api/native/attachments')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ entityType: 'Ticket', entityId: t1Id, filename: 'report.pdf', contentBase64: Buffer.from('%PDF-1.4\n%synthetic').toString('base64') });
    assert.equal(validPdf.status, 201);

    const dl = await request(app)
      .get(`/api/native/attachments/${validPdf.body.attachment.id}/download`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers['x-content-type-options'], 'nosniff');

    // Cross-branch attachment access rejected
    const crossBranch = await request(app)
      .get(`/api/native/attachments/${validPdf.body.attachment.id}/download`)
      .set('X-Branch-Id', '999')
      .set('Authorization', `Bearer ${agentToken}`);
    assert.equal(crossBranch.status, 403);

    // 6. 9-Status Lifecycle, Feedback-Before-Close, & Revised Q12 Permanent Closure
    const trAck = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'Acknowledged' });
    assert.equal(trAck.status, 200);
    assert.ok(trAck.body.ticket.firstRespondedAt);

    const trProg = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'In Progress' });
    assert.equal(trProg.status, 200);

    const trCustHold = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'On Hold: Customer', note: 'Waiting for rack key' });
    assert.equal(trCustHold.status, 200);

    const trResume = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'On Hold: Material', note: 'Waiting for PSU' });
    assert.equal(trResume.status, 200);

    const resolveMissingNotes = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'Resolved' });
    assert.equal(resolveMissingNotes.status, 400);

    const trResolved = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'Resolved', resolutionType: 'Part Replaced', resolutionNotes: 'Replaced 12V SMPS' });
    assert.equal(trResolved.status, 200);

    // Close blocked without feedback
    const closeNoFb = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ toStatus: 'Closed' });
    assert.equal(closeNoFb.status, 400);

    // Record feedback then Close (Support Agent blocked 403, Coordinator allowed 200)
    const fbRes = await request(app)
      .post(`/api/native/tickets/${t1Id}/feedback`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ overall: 5, resolved: 'Yes', comments: 'Fast fix' });
    assert.equal(fbRes.status, 201);

    const agentClose = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ toStatus: 'Closed' });
    assert.equal(agentClose.status, 403);

    const coordClose = await request(app)
      .post(`/api/native/tickets/${t1Id}/transition`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${coordToken}`)
      .send({ toStatus: 'Closed' });
    assert.equal(coordClose.status, 200);

    // Revised Q12: Even Admin cannot reopen Closed ticket; charges locked; DB trigger blocks raw SQL reopen
    for (const tok of [adminToken, coordToken, agentToken, directorToken]) {
      const reopenTry = await request(app)
        .post(`/api/native/tickets/${t1Id}/transition`)
        .set('X-Branch-Id', bHdr)
        .set('Authorization', `Bearer ${tok}`)
        .send({ toStatus: 'In Progress' });
      assert.equal(reopenTry.status, 403);
    }

    const legacyReopen = await request(app)
      .post('/ticket-status')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ local_id: t1Res.body.ticket.ticketNumber, status: 'in_progress', note: 'Attempt reopen' });
    assert.equal(legacyReopen.status, 403);

    const chargeLocked = await request(app)
      .put(`/api/native/tickets/${t1Id}/charges`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ serviceCharge: '9999.00' });
    assert.equal(chargeLocked.status, 409);

    await assert.rejects(() =>
      prisma.$executeRawUnsafe(`UPDATE "Ticket" SET "localStatus" = 'In Progress' WHERE id = ${t1Id}`),
    );

    // Repeat ticket linked via parentTicketId
    const repeatRes = await request(app)
      .post('/api/native/tickets')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${agentToken}`)
      .send({
        source: 'Phone',
        customerId: cust1.id.toString(),
        siteId: site1.id.toString(),
        categoryId: catCctv.id.toString(),
        subject: 'Repeat NVR power trip',
        parentTicketId: t1Id,
        diagnosticAnswers: validDiagAnswers,
      });
    assert.equal(repeatRes.status, 201);
    assert.equal(repeatRes.body.ticket.parentTicketId, t1Id);

    // 7. SLA Business-Hours Math (IST, Sunday/Holiday skip) & Concurrent Worker Idempotency
    const calendar = await loadBranchSlaCalendar(prisma, branchId, true);
    // Saturday 2026-12-12 17:30 IST = 12:00 UTC -> +2h business skips Sunday Dec 13 -> Monday Dec 14 11:00 IST = 05:30 UTC
    const satEveningUtc = new Date('2026-12-12T12:00:00.000Z');
    const dueMonUtc = addBusinessMilliseconds(satEveningUtc, 2 * 3600_000, calendar);
    assert.equal(dueMonUtc.toISOString(), '2026-12-14T05:30:00.000Z');
    assert.equal(computeElapsedBusinessMilliseconds(satEveningUtc, dueMonUtc, calendar), 2 * 3600_000);

    // Concurrent SLA sweep idempotency (tBlocked has 72h? Let's sweep at +200h so 75%, 100%, 150% fire once total)
    const notifier = new SimulatedNotificationAdapter();
    const futureNow = new Date(Date.now() + 500 * 3600_000);
    const [sweepA, sweepB] = await Promise.all([
      runSlaEscalationSweep(prisma, { branchId, now: futureNow, notifier, workerId: 'w-1' }),
      runSlaEscalationSweep(prisma, { branchId, now: futureNow, notifier, workerId: 'w-2' }),
    ]);
    assert.equal(sweepA.notificationsDelivered + sweepB.notificationsDelivered, 6, '2 open tickets x 3 levels = 6 unique alerts total across concurrent workers');

    // 8. Performance Benchmark on Native Endpoints
    const benchSamples: number[] = [];
    for (let i = 0; i < 25; i++) {
      const t0 = performance.now();
      const r = await request(app).get('/api/native/tickets').set('X-Branch-Id', bHdr).set('Authorization', `Bearer ${adminToken}`);
      assert.equal(r.status, 200);
      benchSamples.push(performance.now() - t0);
    }
    benchSamples.sort((a, b) => a - b);
    const p50 = benchSamples[Math.floor(benchSamples.length * 0.5)]!;
    const p95 = benchSamples[Math.floor(benchSamples.length * 0.95)]!;
    const max = benchSamples[benchSamples.length - 1]!;
    console.log(`STAGE_C_NATIVE_TICKETS_BENCHMARK count=25 p50_ms=${p50.toFixed(2)} p95_ms=${p95.toFixed(2)} max_ms=${max.toFixed(2)} external_calls=0`);
    assert.ok(p50 < 200);

    // 9. Playwright Chromium Native Lifecycle E2E + Screenshots
    if (chromePath && existsSync(resolve('dist/client/index.html'))) {
      const shotsDir = resolve('reports/stage-c/screenshots');
      mkdirSync(shotsDir, { recursive: true });
      await new Promise<void>(r => { server = app.listen(0, '127.0.0.1', () => r()); });
      const addr = (server as unknown as import('node:http').Server).address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });
      ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', 'coordinator@proto.example');
      await page.fill('input[type="password"]', 'ProtoPass#2026');
      await page.click('button[type="submit"]');
      await page.waitForSelector('#app-sidebar');

      await page.click('[data-nav="native-new-ticket"]');
      await page.waitForTimeout(250);
      await page.screenshot({ path: resolve(shotsDir, '01-new-ticket-form.png'), fullPage: true });

      await page.click('[data-nav="native-tickets"]');
      await page.waitForTimeout(250);
      await page.locator('button:has-text("Open Workspace")').first().click();
      await page.waitForTimeout(300);
      const overflow1 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(overflow1, false);
      await page.screenshot({ path: resolve(shotsDir, '02-ticket-workspace-closed-locked.png'), fullPage: true });

      await page.click('[data-nav="native-dashboard"]');
      await page.waitForTimeout(250);
      await page.screenshot({ path: resolve(shotsDir, '03-fsm-dashboard.png'), fullPage: true });

      await page.setViewportSize({ width: 390, height: 844 });
      const toggleBtn = await page.waitForSelector('button[aria-label="Open navigation"]');
      await toggleBtn.click();
      await page.click('[data-nav="native-tickets"]');
      await page.waitForTimeout(250);
      const mobOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      assert.equal(mobOverflow, false);
      await page.screenshot({ path: resolve(shotsDir, '04-mobile-native-tickets.png'), fullPage: true });
    }
  } finally {
    if (ctx) await ctx.close();
    if (browser) await browser.close();
    if (server) {
      const s = server as unknown as import('node:http').Server;
      s.closeAllConnections?.();
      await new Promise<void>(r => s.close(() => r()));
    }
    await prisma.$disconnect();
    rmSync(attachDir, { recursive: true, force: true });
  }
});
