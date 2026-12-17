import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium, firefox, webkit } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
process.env.LYSTLOC_MODE = 'simulated';

const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = process.env.HELPDESK_APPROVED_TEST_DB === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

const signature = new PNG({ width: 160, height: 48 });
signature.data.fill(255);
for (let x = 0; x < 160; x++) {
  const offset = (160 * Math.round(22 + 15 * Math.sin(x / 9)) + x) * 4;
  signature.data.fill(0, offset, offset + 3);
}
const TINY_PNG_B64 = PNG.sync.write(signature).toString('base64');
const SIG_PNG_DATA_URL = 'data:image/png;base64,' + TINY_PNG_B64;

test(
  'Digital Field Service Report: full lifecycle, evidence, signature invalidation, PDF, history, RBAC & cross-browser UI',
  { skip: !canRun, timeout: 120_000 },
  async () => {
    const prisma = createPrismaClient(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-fsr-'));
    const shotDir = resolve('reports/fsr/screenshots');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    const step = (msg: string) => console.log(`[FSR-STEP] ${new Date().toISOString()} ${msg}`);

    try {
      step('1a. Truncate');
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "service_reports", "number_sequences" RESTART IDENTITY CASCADE',
      );
      step('1b. Create tenant/branch/users');

      const tenant = await prisma.tenant.create({ data: { code: 't-fsr' } });
      const b1 = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'DHN' } });
      const b2 = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'BLR' } });

      const adminRole = await prisma.role.create({ data: { code: 'administrator' } });
      const engRole = await prisma.role.create({ data: { code: 'engineer' } });
      const pAll = await prisma.permission.create({ data: { code: '*' } });
      const pRead = await prisma.permission.create({ data: { code: 'tickets:read' } });
      await prisma.rolePermission.createMany({
        data: [
          { roleId: adminRole.id, permissionId: pAll.id },
          { roleId: engRole.id, permissionId: pRead.id },
        ],
      });

      const coordUser = await prisma.user.create({
        data: { login: 'coord.fsr@example.com', fullName: 'FSR Coordinator', passwordHash: hashPassword('Pass#Fsr123'), disabled: false, isActive: true },
      });
      const engUser1 = await prisma.user.create({
        data: { login: 'eng1.fsr@example.com', fullName: 'Rohan Engineer', passwordHash: hashPassword('Pass#Fsr123'), disabled: false, isActive: true },
      });
      const engUser2 = await prisma.user.create({
        data: { login: 'eng2.fsr@example.com', fullName: 'Other Engineer', passwordHash: hashPassword('Pass#Fsr123'), disabled: false, isActive: true },
      });
      await prisma.branchGrant.createMany({
        data: [
          { branchId: b1.id, userId: coordUser.id, roleId: adminRole.id },
          { branchId: b1.id, userId: engUser1.id, roleId: engRole.id },
          { branchId: b1.id, userId: engUser2.id, roleId: engRole.id },
          { branchId: b2.id, userId: coordUser.id, roleId: adminRole.id },
        ],
      });

      step('1c. seedStageBPrototypeDefaults');
      await seedStageBPrototypeDefaults(prisma, { branchId: b1.id });
      step('1d. Create customer/site/asset/ticket/call');
      const cust = await prisma.customer.create({
        data: { branchId: b1.id, erpnextId: 'FSR-CUST-1', name: 'Graphic Era FSR Test', status: 'Active' },
      });
      const site = await prisma.site.create({
        data: {
          branchId: b1.id, customerId: cust.id, siteCode: 'SITE-FSR-1', siteName: 'Main Block',
          address: 'Bell Road', city: 'Dehradun', state: 'Uttarakhand', zipCode: '248002', zone: 'Dehradun', status: 'Active',
        },
      });
      const asset = await prisma.asset.create({
        data: { branchId: b1.id, customerId: cust.id, siteId: site.id, assetCode: 'AST-FSR-1', label: 'Laser Printer M404', category: 'Printer', serialNumber: 'SN-FSR-01' },
      });
      const cat = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId: b1.id } });
      const eng1 = await prisma.engineer.create({
        data: { branchId: b1.id, userId: engUser1.id, displayName: 'Rohan Engineer', status: 'Active', canLead: true },
      });
      await prisma.engineer.create({
        data: { branchId: b1.id, userId: engUser2.id, displayName: 'Other Engineer', status: 'Active' },
      });

      const ticket = await prisma.ticket.create({
        data: {
          branchId: b1.id, localId: 'LOC-FSR-1', ticketNumber: 'TKT-FSR-0001',
          customerId: cust.id, companyName: cust.name, serviceSiteId: site.id,
          categoryId: cat.id, summary: 'Paper jam & fuser error', description: 'Printer jamming in Tray 2',
          localStatus: 'In Progress', priority: 'P2', coverageType: 'Warranty', createdAtUtc: new Date(),
        },
      });
      await prisma.ticketAsset.create({ data: { branchId: b1.id, ticketId: ticket.id, assetId: asset.id } });
      await prisma.ticketServiceTask.create({
        data: { branchId: b1.id, ticketId: ticket.id, title: 'Inspect fuser assembly', instructions: 'Check roller wear', status: 'Pending', sortOrder: 0 },
      });

      const call = await prisma.serviceCall.create({
        data: {
          branchId: b1.id, callNo: 'CALL-FSR-0001', ticketId: ticket.id, callType: 'Breakdown',
          customerId: cust.id, siteId: site.id, categoryId: cat.id,
          subject: 'Paper jam & fuser error', priority: 'P2', coverage: 'Warranty',
          status: 'Scheduled', scheduledDate: new Date('2026-12-17T00:00:00Z'), chargeType: 'Visit charge',
        },
      });
      await prisma.callEngineer.create({ data: { callId: call.id, engineerId: eng1.id, isLead: true } });

      const call2 = await prisma.serviceCall.create({
        data: {
          branchId: b1.id, callNo: 'CALL-FSR-0002', ticketId: ticket.id, callType: 'Breakdown',
          customerId: cust.id, siteId: site.id, categoryId: cat.id,
          subject: 'Browser E2E multi-day visit check', priority: 'P2', coverage: 'Warranty',
          status: 'Scheduled', scheduledDate: new Date('2026-12-17T00:00:00Z'), chargeType: 'Visit charge',
        },
      });
      await prisma.callEngineer.create({ data: { callId: call2.id, engineerId: eng1.id, isLead: true } });
      const vd1 = await prisma.callVisitDay.create({
        data: { branchId: b1.id, callId: call2.id, engineerNames: 'Rohan Engineer', visitDate: new Date('2026-12-17T00:00:00Z'), note: 'Day 1 inspection' },
      });
      const vd2 = await prisma.callVisitDay.create({
        data: { branchId: b1.id, callId: call2.id, engineerNames: 'Rohan Engineer', visitDate: new Date('2026-12-18T00:00:00Z'), note: 'Day 2 follow-up' },
      });

      const cancelledCall = await prisma.serviceCall.create({
        data: {
          branchId: b1.id, callNo: 'CALL-FSR-CANCEL', ticketId: ticket.id, callType: 'Breakdown',
          customerId: cust.id, siteId: site.id, categoryId: cat.id,
          subject: 'Cancelled call check', priority: 'P3', coverage: 'Warranty',
          status: 'Cancelled', scheduledDate: new Date('2026-12-17T00:00:00Z'), chargeType: 'Visit charge',
        },
      });
      await prisma.callEngineer.create({ data: { callId: cancelledCall.id, engineerId: eng1.id, isLead: true } });

      const env = loadEnv({
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'f'.repeat(64),
        ERPNEXT_MODE: 'simulated',
        LYSTLOC_MODE: 'simulated',
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', line => console.error(line)),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      const loginCoord = await request(app).post('/api/auth/login').send({ login: 'coord.fsr@example.com', password: 'Pass#Fsr123' });
      const loginEng1 = await request(app).post('/api/auth/login').send({ login: 'eng1.fsr@example.com', password: 'Pass#Fsr123' });
      const loginEng2 = await request(app).post('/api/auth/login').send({ login: 'eng2.fsr@example.com', password: 'Pass#Fsr123' });
      assert.equal(loginCoord.status, 200);
      assert.equal(loginEng1.status, 200);
      assert.equal(loginEng2.status, 200);
      const hdrCoord = { Authorization: `Bearer ${loginCoord.body.token}`, 'x-branch-id': String(b1.id) };
      const hdrEng1 = { Authorization: `Bearer ${loginEng1.body.token}`, 'x-branch-id': String(b1.id) };
      const hdrEng2 = { Authorization: `Bearer ${loginEng2.body.token}`, 'x-branch-id': String(b1.id) };
      const hdrBranch2 = { Authorization: `Bearer ${loginCoord.body.token}`, 'x-branch-id': String(b2.id) };

      // 1. Job lifecycle: Accept -> On the Way -> Reached (missing GPS blocked without reason, allowed with reason) -> Start Work
      step('2. Job actions');
      assert.equal((await request(app).post(`/api/calls/${call.id}/job-action`).set(hdrEng1).send({ action: 'accept' })).status, 200);
      assert.equal((await request(app).post(`/api/calls/${call.id}/job-action`).set(hdrEng1).send({ action: 'on_the_way' })).status, 200);
      assert.equal((await request(app).post(`/api/calls/${call.id}/job-action`).set(hdrEng1).send({ action: 'reached' })).status, 400);
      assert.equal((await request(app).post(`/api/calls/${call.id}/job-action`).set(hdrEng1).send({ action: 'reached', manualReason: 'Site GPS not configured; verified at reception' })).status, 200);
      const startRes = await request(app).post(`/api/calls/${call.id}/job-action`).set(hdrEng1).send({ action: 'start_work' });
      assert.equal(startRes.status, 200);
      assert.equal(startRes.body.call.status, 'In Progress');

      // 2. Eligible calls, unauthorized engineer, duplicate prevention & cross-branch isolation
      step('3. Eligible calls & Create/get FSR');
      const eligEng1 = await request(app).get('/api/service-reports/eligible-calls').set(hdrEng1);
      assert.equal(eligEng1.status, 200);
      assert.equal(eligEng1.body.hasEngineerProfile, true);
      assert.equal(eligEng1.body.items.length, 2); // excludes cancelledCall
      assert.equal((await request(app).get('/api/service-reports/eligible-calls').set(hdrEng2)).body.items.length, 0);
      assert.equal((await request(app).post(`/api/service-reports/from-call/${cancelledCall.id}`).set(hdrEng1).send({})).status, 400);

      assert.equal((await request(app).post(`/api/service-reports/from-call/${call.id}`).set(hdrEng2).send({})).status, 403);
      const createRep = await request(app).post(`/api/service-reports/from-call/${call.id}`).set(hdrEng1).send({});
      assert.equal(createRep.status, 200);
      const reportId = createRep.body.report.id as string;
      assert.match(createRep.body.report.reportNo, /^FSR-\d{4}-\d{5}$/);
      // Duplicate call returns exact same draft ID
      const dupRep = await request(app).post(`/api/service-reports/from-call/${call.id}`).set(hdrEng1).send({});
      assert.equal(dupRep.status, 200);
      assert.equal(dupRep.body.report.id, reportId);
      assert.equal((await request(app).get(`/api/service-reports/${reportId}`).set(hdrEng2)).status, 403);
      assert.equal((await request(app).get(`/api/service-reports/${reportId}`).set(hdrBranch2)).status, 404);

      // Multi-day visit day 1 report check (day 2 remains separate for browser E2E)
      const vd1Rep = await request(app).post(`/api/service-reports/from-call/${call2.id}`).set(hdrEng1).send({
        visitDayId: String(vd1.id),
        visitDate: '2026-12-17',
      });
      assert.equal(vd1Rep.status, 200);
      assert.notEqual(vd1Rep.body.report.id, reportId);
      assert.ok(vd2.id > vd1.id);

      // 3. Invalid evidence upload rejected (bad magic bytes), valid PNG accepted
      step('4. Evidence upload');
      const badEv = await request(app).post(`/api/service-reports/${reportId}/evidence`).set(hdrEng1).send({
        originalName: 'fake.png', mimeType: 'image/png', category: 'before',
        base64Data: Buffer.from('not-a-png').toString('base64'),
      });
      assert.equal(badEv.status, 400);

      const goodEv = await request(app).post(`/api/service-reports/${reportId}/evidence`).set(hdrEng1).send({
        originalName: 'before-printer.png', mimeType: 'image/png', category: 'before', caption: 'Fuser roller before service (फ्यूज़र रोलर)',
        base64Data: TINY_PNG_B64,
      });
      assert.equal(goodEv.status, 201);
      const afterEv = await request(app).post(`/api/service-reports/${reportId}/evidence`).set(hdrEng1).send({
        originalName: 'after-printer.png', mimeType: 'image/png', category: 'after', caption: 'Cleaned & calibrated printer (₹48,000.00 AMC)',
        base64Data: TINY_PNG_B64,
      });
      assert.equal(afterEv.status, 201);
      assert.equal((await request(app).get('/api/service-reports/' + reportId + '/evidence/' + goodEv.body.evidence.id).set(hdrEng2)).status, 403);
      assert.equal((await request(app).post('/api/service-reports/' + reportId + '/review').set(hdrEng1).send({decision:'Approved'})).status,403);

      // 4. Update draft (Hindi/Hinglish + mandatory task completion + consumed part)
      step('5. Update draft');
      const taskId = createRep.body.report.tasks[0].id as string;
      const saveDraft = await request(app).put(`/api/service-reports/${reportId}`).set(hdrEng1).send({
        actualIssue: 'फ्यूज़र रोलर घिस गया था (Fuser roller worn out)',
        inspectionFindings: 'Thermal fuse and pickup roller inspected; ₹48,000.00 AMC coverage verified.',
        rootCause: 'High print volume wear on fuser sleeve (अत्यधिक प्रिंटिंग के कारण खराबी)',
        workPerformed: 'Replaced fuser roller and tested 20 pages; प्रिंटिंग अब बिल्कुल साफ है।',
        recommendations: 'Schedule preventive maintenance every 90 days (नियमित जांच कराएं).',
        resolutionStatus: 'Resolved',
        tasks: [{ id: taskId, title: 'Inspect fuser assembly', status: 'Completed', remarks: 'Replaced worn roller', isMandatory: true }],
        parts: [{ itemCode: 'PRT-001', itemName: 'Fuser Roller Kit', qty: 1, unit: 'Nos', coverageType: 'Warranty', isEstimated: false, unitRate: 4500 }],
      });
      assert.equal(saveDraft.status, 200);

      // 5. Signature validation (reject empty signature), capture signature, verify material edit invalidates signature!
      step('6. Signature & material edit invalidation');
      const emptySig = await request(app).post(`/api/service-reports/${reportId}/acknowledgement`).set(hdrEng1).send({
        outcome: 'signed', repName: 'Dr. Sharma', acknowledgedCheckbox: true, signatureDataUrl: 'data:image/png;base64,AA==',
      });
      assert.equal(emptySig.status, 400);

      const validSig = await request(app).post(`/api/service-reports/${reportId}/acknowledgement`).set(hdrEng1).send({
        outcome: 'signed', repName: 'Dr. Sharma', repDesignation: 'IT Head', acknowledgedCheckbox: true, signatureDataUrl: SIG_PNG_DATA_URL,
      });
      assert.equal(validSig.status, 201);

      const materialEdit = await request(app).put(`/api/service-reports/${reportId}`).set(hdrEng1).send({
        workPerformed: 'Replaced fuser roller + cleaned pickup tray; प्रिंटिंग अब बिल्कुल साफ है।',
      });
      assert.equal(materialEdit.status, 200);
      assert.equal(materialEdit.body.signatureInvalidated, true);

      // Submitting without re-signing must fail, then succeed after re-signing, and block duplicate submit
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/submit`).set(hdrEng1).send({})).status, 400);
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/acknowledgement`).set(hdrEng1).send({
        outcome: 'signed', repName: 'Dr. Sharma', repDesignation: 'IT Head', acknowledgedCheckbox: true, signatureDataUrl: SIG_PNG_DATA_URL,
      })).status, 201);
      const subRes = await request(app).post(`/api/service-reports/${reportId}/submit`).set(hdrEng1).send({ engineerAckName: 'Rohan Engineer' });
      assert.equal(subRes.status, 200);
      assert.equal(subRes.body.report.status, 'Submitted');
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/submit`).set(hdrEng1).send({})).status, 409);

      // 6. Coordinator Correction Requested -> Engineer Resubmit -> Approval + PDF generation + Customer/Asset History
      step('7. Coordinator review, correction & PDF');
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/review`).set(hdrEng1).send({ decision: 'Approved' })).status, 403);
      const corrRes = await request(app).post(`/api/service-reports/${reportId}/review`).set(hdrCoord).send({
        decision: 'Correction Requested', correctionReason: 'Add testing notes before final approval',
      });
      assert.equal(corrRes.status, 200);
      assert.equal(corrRes.body.report.status, 'Correction Requested');

      // Engineer updates correction, re-signs, and resubmits
      assert.equal((await request(app).put(`/api/service-reports/${reportId}`).set(hdrEng1).send({
        testingPerformed: 'Printed 25 test pages with zero jams',
      })).status, 200);
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/acknowledgement`).set(hdrEng1).send({
        outcome: 'signed', repName: 'Dr. Sharma', repDesignation: 'IT Head', acknowledgedCheckbox: true, signatureDataUrl: SIG_PNG_DATA_URL,
      })).status, 201);
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/submit`).set(hdrEng1).send({ engineerAckName: 'Rohan Engineer' })).status, 200);

      const appRes = await request(app).post(`/api/service-reports/${reportId}/review`).set(hdrCoord).send({
        decision: 'Approved', reviewNotes: 'Verified with before photo & customer signature',
      });
      assert.equal(appRes.status, 200);
      assert.equal(appRes.body.report.status, 'Approved');

      assert.equal((await request(app).get(`/api/service-reports/${reportId}/pdf`).set(hdrEng2)).status, 403);
      assert.deepEqual((await request(app).get('/api/service-reports').set(hdrEng2)).body.items, []);
      const pdfRes = await request(app).get(`/api/service-reports/${reportId}/pdf`).set(hdrCoord);
      assert.equal(pdfRes.status, 200);
      assert.equal(pdfRes.headers['content-type'], 'application/pdf');
      assert.ok(Buffer.from(pdfRes.body).subarray(0, 4).toString('ascii') === '%PDF');
      writeFileSync(resolve('reports/fsr/sample-fsr.pdf'), Buffer.from(pdfRes.body));

      const custHist = await request(app).get(`/api/service-history/customer/${cust.id}`).set(hdrCoord);
      assert.equal(custHist.status, 200);
      assert.equal(custHist.body.items.length, 2);
      const assetHist = await request(app).get(`/api/service-history/asset/${asset.id}`).set(hdrCoord);
      assert.equal(assetHist.status, 200);
      assert.equal(assetHist.body.items.length, 2);

      // 7. End-to-End Browser Workflow (Engineer My Jobs + Service Reports + Create Report Modal + Photo + Signature + Coordinator Approval)
      step('8. Playwright E2E Engineer & Coordinator Workflow');
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const chromePath = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => existsSync(p));

      // 7a. Full Engineer -> Coordinator workflow in Chromium Desktop
      const e2eBrowser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true });
      let createdE2eReportNo = '';
      try {
        const engCtx = await e2eBrowser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await engCtx.newPage();
        page.setDefaultTimeout(10000);
        await page.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginEng1.body.token, String(b1.id)]);
        await page.goto(baseUrl, { waitUntil: 'networkidle' });

        // Engineer lands on My Jobs; perform lifecycle actions for CALL-FSR-0002
        await page.waitForSelector('text=CALL-FSR-0002');
        const call2Card = page.locator('div.rounded', { hasText: 'CALL-FSR-0002' }).first();
        await call2Card.locator('button:has-text("Accept Job")').click();
        await call2Card.locator('button:has-text("Accepted")').waitFor();
        await call2Card.locator('button:has-text("On the Way")').click();
        await call2Card.locator('button:has-text("On the Way ✓")').waitFor();
        await call2Card.locator('button:has-text("Reached Site")').click();
        await page.waitForSelector('text=Confirm Site Arrival');
        await page.click('button:has-text("Confirm Arrival")');
        await call2Card.locator('button:has-text("Reached Site ✓")').waitFor();
        await call2Card.locator('button:has-text("Start Work")').click();
        await call2Card.locator('button:has-text("Work Started ✓")').waitFor();
        await page.screenshot({ path: join(shotDir, '01-engineer-my-jobs.png') });

        // Open Service Reports page and verify "+ Create Report" button
        await page.click('[data-nav="service-reports"]');
        await page.waitForSelector('text=Digital Field Service Reports');
        await page.waitForSelector('button:has-text("+ Create Report")');
        await page.screenshot({ path: join(shotDir, '02-engineer-service-reports-create-btn.png') });

        // Open Create Report modal, select Day 2 visit for CALL-FSR-0002, and create report
        await page.click('button:has-text("+ Create Report")');
        await page.waitForSelector('text=Create Field Service Report');
        const modalCard = page.locator('div.rounded-lg', { hasText: 'CALL-FSR-0002' }).first();
        await modalCard.waitFor();
        await page.screenshot({ path: join(shotDir, '03-create-report-modal.png') });
        await modalCard.locator('button:has-text("Create Service Report")').click();

        // Verify auto-populated customer/site/asset details inside ServiceReportModal
        await page.waitForSelector('text=Technical Inspection & Work Performed');
        await page.waitForSelector('text=Graphic Era FSR Test');
        await page.waitForSelector('text=AST-FSR-1');
        const headingText = await page.locator('h2:has-text("Field Service Report:")').innerText();
        createdE2eReportNo = headingText.replace('Field Service Report:', '').trim();

        // Document work, complete mandatory task, save draft, upload PNG, sign, reload browser, reopen draft, submit
        await page.locator('textarea').nth(0).fill('Fuser thermistor drift detected on Day 2');
        await page.locator('textarea').nth(3).fill('Calibrated thermistor and ran 15-page burn-in test.');
        await page.locator('select:has(option[value="Completed"])').first().selectOption('Completed');
        await page.click('button:has-text("Save Draft")');
        await page.waitForSelector('text=All changes saved');

        // Upload valid PNG photograph via file input
        const tmpPngPath = join(attachDir, 'e2e-photo.png');
        writeFileSync(tmpPngPath, Buffer.from(TINY_PNG_B64, 'base64'));
        await page.setInputFiles('input[type="file"][accept*="image/png"]', tmpPngPath);
        await page.waitForSelector('text=e2e-photo.png');

        // Capture customer digital signature on canvas
        await page.fill('input[placeholder*="Customer Rep Name"]', 'Dr. Sharma');
        await page.locator('input[type="checkbox"]').check();
        const canvas = page.locator('canvas').first();
        const box = await canvas.boundingBox();
        assert.ok(box, 'Signature canvas bounding box missing');
        await page.mouse.move(box.x + 20, box.y + 30);
        await page.mouse.down();
        await page.mouse.move(box.x + 120, box.y + 50);
        await page.mouse.up();
        await page.click('button:has-text("Confirm Signature")');
        await page.waitForSelector('img[alt="Customer Signature"]');
        await page.screenshot({ path: join(shotDir, '04-fsr-form-photo-sig.png') });

        // Reload page to verify persistence before submitting
        await page.reload({ waitUntil: 'networkidle' });
        await page.click('[data-nav="service-reports"]');
        await page.waitForSelector(`text=${createdE2eReportNo}`);
        const row = page.locator('tr', { hasText: createdE2eReportNo });
        await row.locator('button:has-text("Continue Draft")').click();
        await page.waitForSelector('text=e2e-photo.png');
        await page.click('button:has-text("Submit Service Report")');
        await page.waitForSelector('text=Status: Submitted');
        await engCtx.close();

        // 7b. Coordinator logs in, reviews and approves the submitted report
        const coordCtx = await e2eBrowser.newContext({ viewport: { width: 1440, height: 900 } });
        const cPage = await coordCtx.newPage();
        cPage.setDefaultTimeout(10000);
        await cPage.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginCoord.body.token, String(b1.id)]);
        await cPage.goto(baseUrl, { waitUntil: 'networkidle' });
        await cPage.click('[data-nav="service-reports"]');
        await cPage.waitForSelector(`text=${createdE2eReportNo}`);
        const cRow = cPage.locator('tr', { hasText: createdE2eReportNo });
        await cRow.locator('button:has-text("Review Report")').click();
        await cPage.waitForSelector('text=Coordinator / Manager Review');
        await cPage.fill('input[placeholder="Review notes..."]', 'Approved after reviewing photo & signature');
        await cPage.click('button:has-text("Approve Report & Finalize PDF")');
        await cPage.waitForSelector('text=Status: Approved');
        await cPage.screenshot({ path: join(shotDir, '05-coordinator-review.png') });
        await coordCtx.close();

        // 7b-2. Admin creates a brand-new Engineer via /api/admin/users (auto-creates Engineer profile), activates, checks 0-jobs state in Create Report modal
        const newEngCreate = await request(app).post('/api/admin/users').set(hdrCoord).send({
          login: 'hrithik.test@example.com',
          fullName: 'Hrithik Test Engineer',
          roleCode: 'Engineer',
          mode: 'invite',
          createEngineerProfile: true,
          mobile: '9876543210',
        });
        assert.equal(newEngCreate.status, 201);
        assert.ok(newEngCreate.body.inviteUrl);
        const invToken = new URLSearchParams(newEngCreate.body.inviteUrl.split('?')[1]).get('token');
        const actRes = await request(app).post('/api/auth/activate').send({ token: invToken, password: 'Pass#NewEng123', confirmPassword: 'Pass#NewEng123' });
        assert.equal(actRes.status, 200);
        const loginNewEng = await request(app).post('/api/auth/login').send({ login: 'hrithik.test@example.com', password: 'Pass#NewEng123' });
        assert.equal(loginNewEng.status, 200);

        const zeroCtx = await e2eBrowser.newContext({ viewport: { width: 1440, height: 900 } });
        const zPage = await zeroCtx.newPage();
        zPage.setDefaultTimeout(10000);
        await zPage.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginNewEng.body.token, String(b1.id)]);
        await zPage.goto(baseUrl, { waitUntil: 'networkidle' });
        await zPage.click('[data-nav="service-reports"]');
        await zPage.click('button:has-text("+ Create Report")');
        await zPage.waitForSelector('text=No eligible service calls are currently assigned to you.');
        await zPage.screenshot({ path: join(shotDir, '07-new-engineer-zero-jobs.png') });
        await zeroCtx.close();

        // Admin Users page shows Engineer Mapping badges and allows linking an unlinked Engineer
        const unlinkedUser = await request(app).post('/api/admin/users').set(hdrCoord).send({
          login: 'unlinked.eng@example.com',
          fullName: 'Unlinked Engineer',
          roleCode: 'Engineer',
          mode: 'temp_password',
          password: 'Pass#Unlinked1',
          createEngineerProfile: false,
        });
        assert.equal(unlinkedUser.status, 201);
        const adminCtx = await e2eBrowser.newContext({ viewport: { width: 1440, height: 900 } });
        const aPage = await adminCtx.newPage();
        aPage.setDefaultTimeout(10000);
        await aPage.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginCoord.body.token, String(b1.id)]);
        await aPage.goto(baseUrl, { waitUntil: 'networkidle' });
        await aPage.click('[data-nav="admin-users"]');
        await aPage.waitForSelector('text=Mapped: Hrithik Test Engineer');
        await aPage.waitForSelector('text=Unlinked Engineer');
        await aPage.screenshot({ path: join(shotDir, '08-admin-engineer-mapping.png') });
        await adminCtx.close();

        // Render sample-fsr.pdf in headless Chrome to verify visual layout
        const pdfCtx = await e2eBrowser.newContext({ viewport: { width: 1200, height: 1600 } });
        const pdfPage = await pdfCtx.newPage();
        const pdfFileUrl = `file:///${resolve('reports/fsr/sample-fsr.pdf').replace(/\\/g, '/')}`;
        await pdfPage.goto(pdfFileUrl, { waitUntil: 'networkidle' }).catch(() => {});
        await pdfPage.waitForTimeout(1000);
        await pdfPage.screenshot({ path: join(shotDir, 'pdf-rendered.png') });
        await pdfCtx.close();
      } finally {
        await e2eBrowser.close();
      }

      // 7c. Cross-browser responsive check (Chromium, Firefox, WebKit at mobile/tablet/desktop)
      for (const b of [
        { name: 'chromium', type: chromium, opts: chromePath ? { executablePath: chromePath } : {} },
        { name: 'firefox', type: firefox, opts: {} },
        { name: 'webkit', type: webkit, opts: {} },
      ]) {
        const browser = await b.type.launch({ ...b.opts, headless: true });
        try {
          for (const vp of [{ w: 390, h: 844, tag: 'mobile' }, { w: 768, h: 1024, tag: 'tablet' }, { w: 1440, h: 900, tag: 'desktop' }]) {
            const ctx = await browser.newContext({ viewport: { width: vp.w, height: vp.h } });
            const page = await ctx.newPage();
            await page.addInitScript(([t, br]) => {
              localStorage.setItem('helpdesk_auth_token', t);
              localStorage.setItem('helpdesk_active_branch', br);
            }, [loginEng1.body.token, String(b1.id)]);
            await page.goto(baseUrl, { waitUntil: 'networkidle' });
            page.setDefaultTimeout(8000);
            const menu = page.getByLabel('Open navigation');
            if (await menu.isVisible()) await menu.click();
            await page.click('[data-nav="service-reports"]');
            await page.waitForSelector('text=Digital Field Service Reports');
            await page.waitForSelector('button:has-text("+ Create Report")');
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
            assert.equal(overflow, false, `${b.name} ${vp.tag} overflow`);
            if (b.name === 'chromium' && vp.tag === 'mobile') {
              await page.screenshot({ path: join(shotDir, '06-mobile-service-reports.png') });
            }
            await ctx.close();
          }
        } finally {
          await browser.close();
        }
      }
    } finally {
      step('9. Teardown');
      if (server) {
        await new Promise<void>(resolve => { server!.close(() => resolve()); server!.closeAllConnections(); });
      }
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);
