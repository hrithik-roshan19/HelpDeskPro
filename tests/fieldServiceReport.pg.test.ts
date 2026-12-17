import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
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
      step('1. Truncate & seed fixtures');
      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe(
          'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "service_reports", "number_sequences" RESTART IDENTITY CASCADE',
        );
      }, { timeout: 25_000, maxWait: 10_000 });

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

      await seedStageBPrototypeDefaults(prisma, { branchId: b1.id });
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

      // 2. Unauthorized engineer & cross-branch isolation
      step('3. Create/get FSR');
      assert.equal((await request(app).post(`/api/service-reports/from-call/${call.id}`).set(hdrEng2).send({})).status, 403);
      const createRep = await request(app).post(`/api/service-reports/from-call/${call.id}`).set(hdrEng1).send({});
      assert.equal(createRep.status, 200);
      const reportId = createRep.body.report.id as string;
      assert.match(createRep.body.report.reportNo, /^FSR-\d{4}-\d{5}$/);
      assert.equal((await request(app).get(`/api/service-reports/${reportId}`).set(hdrEng2)).status, 403);
      assert.equal((await request(app).get(`/api/service-reports/${reportId}`).set(hdrBranch2)).status, 404);

      // 3. Invalid evidence upload rejected (bad magic bytes), valid PNG accepted
      step('4. Evidence upload');
      const badEv = await request(app).post(`/api/service-reports/${reportId}/evidence`).set(hdrEng1).send({
        originalName: 'fake.png', mimeType: 'image/png', category: 'before',
        base64Data: Buffer.from('not-a-png').toString('base64'),
      });
      assert.equal(badEv.status, 400);

      const goodEv = await request(app).post(`/api/service-reports/${reportId}/evidence`).set(hdrEng1).send({
        originalName: 'before-printer.png', mimeType: 'image/png', category: 'before', caption: 'Fuser roller before service',
        base64Data: TINY_PNG_B64,
      });
      assert.equal(goodEv.status, 201);
      assert.equal((await request(app).get('/api/service-reports/' + reportId + '/evidence/' + goodEv.body.evidence.id).set(hdrEng2)).status, 403);
      assert.equal((await request(app).post('/api/service-reports/' + reportId + '/review').set(hdrEng1).send({decision:'Approved'})).status,403);

      // 4. Update draft (Hindi/Hinglish + mandatory task completion + consumed part)
      step('5. Update draft');
      const taskId = createRep.body.report.tasks[0].id as string;
      const saveDraft = await request(app).put(`/api/service-reports/${reportId}`).set(hdrEng1).send({
        actualIssue: 'फ्यूज़र रोलर घिस गया था (Fuser roller worn out)',
        workPerformed: 'Replaced fuser roller and tested 20 pages; प्रिंटिंग अब बिल्कुल साफ है।',
        resolutionStatus: 'Resolved',
        tasks: [{ id: taskId, title: 'Inspect fuser assembly', status: 'Completed', remarks: 'Replaced worn roller', isMandatory: true }],
        parts: [{ itemCode: 'PRT-001', itemName: 'Fuser Roller Kit', qty: 1, unit: 'Nos', coverageType: 'Warranty', isEstimated: false }],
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

      // 6. Coordinator review & approval + PDF generation + Customer/Asset History
      step('7. Coordinator review & PDF');
      assert.equal((await request(app).post(`/api/service-reports/${reportId}/review`).set(hdrEng1).send({ decision: 'Approved' })).status, 403);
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

      const custHist = await request(app).get(`/api/service-history/customer/${cust.id}`).set(hdrCoord);
      assert.equal(custHist.status, 200);
      assert.equal(custHist.body.items.length, 1);
      const assetHist = await request(app).get(`/api/service-history/asset/${asset.id}`).set(hdrCoord);
      assert.equal(assetHist.status, 200);
      assert.equal(assetHist.body.items.length, 1);

      // 7. Cross-browser Playwright UI verification (Chromium, Firefox, WebKit at mobile/tablet/desktop)
      step('8. Playwright cross-browser UI');
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const chromePath = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => existsSync(p));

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
            }, [loginCoord.body.token, String(b1.id)]);
            await page.goto(baseUrl, { waitUntil: 'networkidle' });
            page.setDefaultTimeout(8000);
            const menu = page.getByLabel('Open navigation');
            if (await menu.isVisible()) await menu.click();
            await page.click('[data-nav="service-reports"]');
            await page.waitForSelector('text=Digital Field Service Reports');
            await page.waitForSelector(`text=${createRep.body.report.reportNo}`);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
            assert.equal(overflow, false, `${b.name} ${vp.tag} overflow`);
            if (b.name === 'chromium' && vp.tag === 'desktop') {
              await page.screenshot({ path: join(shotDir, '01-service-reports-desktop.png') });
              await page.click('button:has-text("View / Review")');
              await page.waitForSelector('text=Technical Inspection & Work Performed');
              await page.screenshot({ path: join(shotDir, '02-service-report-modal.png') });
            }
            if (b.name === 'chromium' && vp.tag === 'mobile') {
              await page.screenshot({ path: join(shotDir, '03-service-reports-mobile.png') });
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
