import { PNG } from 'pngjs';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { generateAndStoreFsrPdf } from '../src/server/services/fieldServiceReportPdfService.ts';

function makeEquipmentPng(width: number, height: number, accentR: number, accentG: number, accentB: number): Buffer {
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (width * y + x) << 2;
      const border = x < 6 || y < 6 || x >= width - 6 || y >= height - 6;
      const panel = x > width * 0.15 && x < width * 0.85 && y > height * 0.2 && y < height * 0.8;
      const indicator = Math.hypot(x - width * 0.75, y - height * 0.3) < Math.min(width, height) * 0.08;
      if (border) {
        png.data[idx] = 15; png.data[idx + 1] = 110; png.data[idx + 2] = 86;
      } else if (indicator) {
        png.data[idx] = 220; png.data[idx + 1] = 38; png.data[idx + 2] = 38;
      } else if (panel) {
        png.data[idx] = accentR; png.data[idx + 1] = accentG; png.data[idx + 2] = accentB;
      } else {
        png.data[idx] = 235; png.data[idx + 1] = 240; png.data[idx + 2] = 244;
      }
      png.data[idx + 3] = 255;
    }
  }
  return PNG.sync.write(png);
}

function makeSigPngDataUrl(): string {
  const png = new PNG({ width: 200, height: 64 });
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 200; x++) {
      const idx = (200 * y + x) << 2;
      const waveY = Math.round(32 + Math.sin(x / 10) * 14);
      const ink = Math.abs(y - waveY) <= 1 && x > 14 && x < 186;
      png.data[idx] = ink ? 17 : 255;
      png.data[idx + 1] = ink ? 24 : 255;
      png.data[idx + 2] = ink ? 39 : 255;
      png.data[idx + 3] = 255;
    }
  }
  return `data:image/png;base64,${PNG.sync.write(png).toString('base64')}`;
}

test(
  'Unified Employee Mapping (Lystloc + ERPNext + Engineer) & Final FSR PDF Suite (Short, Detailed, Hindi, Multi-Visit, Chargeable)',
  { timeout: 120_000 },
  async () => {
    loadLocalEnvFile();
    const testDbUrl = resolveTestDatabaseUrl(process.env);
    assert.ok(testDbUrl, 'Test database URL required');
    const prisma = createPrismaClient(testDbUrl, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'helpdesk-unified-'));
    const shotDir = resolve('reports/fsr/screenshots/unified');
    const pdfOutDir = resolve('reports/fsr');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;

    try {
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "service_reports", "number_sequences", "LystlocEmployee", "LystlocAttendance" RESTART IDENTITY CASCADE',
      );

      const tenant = await prisma.tenant.create({ data: { code: 't-unified' } });
      const b1 = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'DHN' } });
      const [adminRole, engRole, pAll, pRead] = await Promise.all([
        prisma.role.create({ data: { code: 'Admin' } }),
        prisma.role.create({ data: { code: 'Engineer' } }),
        prisma.permission.create({ data: { code: '*' } }),
        prisma.permission.create({ data: { code: 'tickets:read' } }),
      ]);
      await prisma.rolePermission.createMany({
        data: [
          { roleId: adminRole.id, permissionId: pAll.id },
          { roleId: engRole.id, permissionId: pRead.id },
        ],
      });

      const adminUser = await prisma.user.create({
        data: { login: 'admin.unified@example.com', passwordHash: hashPassword('Pass#Unified1'), fullName: 'Unified Admin', isActive: true, disabled: false },
      });
      const engUserA = await prisma.user.create({
        data: { login: 'hrithik.a@example.com', passwordHash: hashPassword('Pass#Unified1'), fullName: 'Hrithik', employeeCode: 'EMP-003', isActive: true, disabled: false },
      });
      const engUserB = await prisma.user.create({
        data: { login: 'hrithik.b@example.com', passwordHash: hashPassword('Pass#Unified1'), fullName: 'Hrithik', employeeCode: 'EMP-009', isActive: true, disabled: false },
      });
      await prisma.branchGrant.createMany({
        data: [
          { branchId: b1.id, userId: adminUser.id, roleId: adminRole.id },
          { branchId: b1.id, userId: engUserA.id, roleId: engRole.id },
          { branchId: b1.id, userId: engUserB.id, roleId: engRole.id },
        ],
      });

      await seedStageBPrototypeDefaults(prisma, { branchId: b1.id });
      const cat = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId: b1.id } });
      const cust = await prisma.customer.create({
        data: { branchId: b1.id, erpnextId: 'CUST-UNI-1', name: 'Graphic Era Hill University — Dehradun Campus', status: 'Active' },
      });
      const site = await prisma.site.create({
        data: {
          branchId: b1.id, customerId: cust.id, siteCode: 'SITE-GEHU', siteName: 'Academic Block A',
          address: 'Society Area, Clement Town', city: 'Dehradun', state: 'Uttarakhand', zipCode: '248002', status: 'Active',
        },
      });
      const asset = await prisma.asset.create({
        data: { branchId: b1.id, customerId: cust.id, siteId: site.id, assetCode: 'AST-BIOMETRIC-01', label: 'Biometric Access Controller', serialNumber: 'BIO-2026-99' },
      });

      // Duplicate-name Engineers + Lystloc staff with leading zeros (0003, 0007, 0011)
      const engA = await prisma.engineer.create({
        data: { branchId: b1.id, userId: engUserA.id, displayName: 'Hrithik', erpnextEmployeeId: 'HR-EMP-0003', email: 'hrithik.a@example.com', phone: '9876500003', designation: 'Senior Field Engineer', status: 'Active', canLead: true },
      });
      const engB = await prisma.engineer.create({
        data: { branchId: b1.id, userId: engUserB.id, displayName: 'Hrithik', erpnextEmployeeId: 'HR-EMP-0009', email: 'hrithik.b@example.com', phone: '9876500009', designation: 'Junior Field Engineer', status: 'Active' },
      });
      const engSug = await prisma.engineer.create({
        data: { branchId: b1.id, displayName: 'Vikram Singh', erpnextEmployeeId: 'HR-EMP-0007', email: 'vikram@example.com', phone: '9876500007', designation: 'Field Engineer', status: 'Active' },
      });

      await prisma.lystlocEmployee.createMany({
        data: [
          { branchId: b1.id, empId: '0003', name: 'Hrithik Kumar', erpnextEmployeeId: 'HR-EMP-0003', email: 'hrithik.a@example.com', mobile: '9876500003' },
          { branchId: b1.id, empId: '0007', name: 'Vikram S.', erpnextEmployeeId: 'HR-EMP-0007', email: 'vikram@example.com', mobile: '9876500007' },
          { branchId: b1.id, empId: '0011', name: 'Neha Accounts', email: 'neha@example.com', mobile: '9876500011' },
          { branchId: b1.id, empId: '0015', name: 'Ramesh New Staff', erpnextEmployeeId: 'HR-EMP-0015', email: 'ramesh.new@example.com', mobile: '9876500015' },
        ],
      });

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
        logger: new StructuredLogger('error', l => console.error(l)),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      const loginAdmin = await request(app).post('/api/auth/login').send({ login: 'admin.unified@example.com', password: 'Pass#Unified1' });
      assert.equal(loginAdmin.status, 200);
      const hdrAdmin = { Authorization: `Bearer ${loginAdmin.body.token}`, 'x-branch-id': String(b1.id) };

      // 1. Verify Unified Employee Directory, Suggestions, Leading Zeros & Duplicate Review
      const dirRes = await request(app).get('/api/lystloc/staff').set(hdrAdmin);
      assert.equal(dirRes.status, 200);
      assert.ok(dirRes.body.summary.totalStaff >= 4);
      assert.equal(dirRes.body.duplicateReview.length, 1);
      assert.equal(dirRes.body.duplicateReview[0].displayName, 'Hrithik');
      assert.equal(dirRes.body.duplicateReview[0].count, 2);

      const emp0003 = dirRes.body.staff.find((s: { empId: string }) => s.empId === '0003');
      const emp0007 = dirRes.body.staff.find((s: { empId: string }) => s.empId === '0007');
      assert.ok(emp0003, 'Leading-zero empId 0003 preserved');
      assert.equal(emp0007.suggestion.engineerId, String(engSug.id));

      // 2. Bulk confirm verified suggestions + classify non-field staff + create & invite new engineer
      const bulkRes = await request(app).post('/api/lystloc/staff/bulk-link').set(hdrAdmin).send({
        mappings: [{ empId: '0007', engineerId: String(engSug.id) }],
      });
      assert.equal(bulkRes.status, 200);
      assert.equal(bulkRes.body.count, 1);

      // Conflict check: linking 0003 to engB when 0003 isn't held yet succeeds, then linking 0003 to engA fails with 409!
      assert.equal((await request(app).put('/api/lystloc/staff/0003').set(hdrAdmin).send({ engineerId: String(engA.id) })).status, 200);
      assert.equal((await request(app).put('/api/lystloc/staff/0003').set(hdrAdmin).send({ engineerId: String(engB.id) })).status, 409);

      const clsRes = await request(app).put('/api/lystloc/staff/0011/classify').set(hdrAdmin).send({ classification: 'not_field_engineer' });
      assert.equal(clsRes.status, 200);

      const createEngRes = await request(app).post('/api/lystloc/staff/0015/create-engineer').set(hdrAdmin).send({
        displayName: 'Ramesh New Field Engineer',
        erpnextEmployeeId: 'HR-EMP-0015',
        email: 'ramesh.new@example.com',
        phone: '9876500015',
        designation: 'Field Service Engineer',
        baseZone: 'Dehradun',
        createInvite: true,
        loginEmail: 'ramesh.new@example.com',
      });
      assert.equal(createEngRes.status, 201);
      assert.ok(createEngRes.body.inviteUrl);

      // 2b. Verify Create Call catalog returns Support Agents + all active Field Engineers & assigns Field Engineer on ServiceCall
      const catRes = await request(app).get('/api/create-call/catalog').set(hdrAdmin);
      assert.equal(catRes.status, 200);
      assert.ok(catRes.body.supportAgents.some((a: { id: string }) => a.id === String(adminUser.id)));
      const engIdsInCat = new Set(catRes.body.fieldEngineers.map((e: { id: string }) => e.id));
      assert.ok(engIdsInCat.has(String(engA.id)), 'Hrithik A present in fieldEngineers');
      assert.ok(engIdsInCat.has(String(engB.id)), 'Hrithik B present in fieldEngineers');
      assert.ok(engIdsInCat.has(String(createEngRes.body.engineerId)), 'Newly created Engineer present in fieldEngineers');

      const ccRes = await request(app).post('/api/create-call').set(hdrAdmin).send({
        mode: 'create',
        summary: 'Test Create Call Field Engineer assignment',
        priority: 'Medium',
        callType: 'Service',
        customerId: String(cust.id),
        siteId: String(site.id),
        categoryId: String(cat.id),
        assignedAgentId: String(adminUser.id),
        agentName: 'Unified Admin',
        assignedFieldEngineerId: String(engA.id),
        createServiceCall: true,
      });
      assert.equal(ccRes.status, 201);
      assert.equal(ccRes.body.serviceCall.status, 'Scheduled');
      const ceCheck = await prisma.callEngineer.findUnique({
        where: { callId_engineerId: { callId: BigInt(ccRes.body.serviceCall.id), engineerId: engA.id } },
      });
      assert.ok(ceCheck && ceCheck.isLead, 'Field Engineer assigned to linked ServiceCall');

      // 3. Configure Company Branding + Generate 5 Distinct FSR PDFs + Verify Signature Revision Integrity
      await request(app).put('/api/admin/branding').set(hdrAdmin).send({
        companyName: 'Dreamzcraft Infomatics Pvt. Ltd.',
        appName: 'HelpDesk Pro',
        shortName: 'Dreamzcraft',
        primaryColor: '#0f6e56',
        address: 'Rajpur Road, Dehradun, Uttarakhand 248001',
        phone: '+91-135-2740100',
        email: 'support@dreamzcraft.example',
        website: 'https://dreamzcraft.example',
        gstin: '05AAACD1234E1Z5',
        cin: 'U72900UR2020PTC010001',
      });

      const sigUrl = makeSigPngDataUrl();
      const loginEngA = await request(app).post('/api/auth/login').send({ login: 'hrithik.a@example.com', password: 'Pass#Unified1' });
      const hdrEngA = { Authorization: `Bearer ${loginEngA.body.token}`, 'x-branch-id': String(b1.id) };

      const createAndApprovePdf = async (opts: {
        callNo: string;
        coverage: string;
        chargeType: string;
        actualIssue: string;
        workPerformed: string;
        photos: Array<{ name: string; w: number; h: number; rgb: [number, number, number]; cat: string; caption: string }>;
        parts?: Array<{ itemCode: string; itemName: string; qty: number; coverageType: 'Warranty' | 'AMC' | 'Chargeable'; unitRate: number }>;
        chargeLines?: Array<{ lineType: string; description: string; qty: number; rate: number; amount: number }>;
        outPdfName: string;
      }) => {
        const t = await prisma.ticket.create({
          data: {
            branchId: b1.id, localId: `LOC-${opts.callNo}`, ticketNumber: `TKT-${opts.callNo}`,
            customerId: cust.id, companyName: cust.name, serviceSiteId: site.id, categoryId: cat.id,
            summary: opts.callNo, description: opts.actualIssue, localStatus: 'In Progress', priority: 'P2', coverageType: opts.coverage, createdAtUtc: new Date(),
          },
        });
        await prisma.ticketAsset.create({ data: { branchId: b1.id, ticketId: t.id, assetId: asset.id } });
        const sc = await prisma.serviceCall.create({
          data: {
            branchId: b1.id, callNo: opts.callNo, ticketId: t.id, callType: 'Breakdown',
            customerId: cust.id, siteId: site.id, categoryId: cat.id,
            subject: opts.callNo, priority: 'P2', coverage: opts.coverage, chargeType: opts.chargeType,
            status: 'In Progress', scheduledDate: new Date('2026-12-17T00:00:00Z'),
            estimatedTotal: opts.chargeLines ? 2350 : 0, taxRate: 18,
          },
        });
        await prisma.callEngineer.create({ data: { callId: sc.id, engineerId: engA.id, isLead: true, acceptedAt: new Date(), reachedAt: new Date(), workStartedAt: new Date() } });
        if (opts.chargeLines) {
          await prisma.serviceChargeLine.createMany({
            data: opts.chargeLines.map((l, idx) => ({ callId: sc.id, ...l, sortOrder: idx })),
          });
        }
        const rep = await request(app).post(`/api/service-reports/from-call/${sc.id}`).set(hdrEngA).send({});
        const rid = rep.body.report.id as string;
        await request(app).put(`/api/service-reports/${rid}`).set(hdrEngA).send({
          actualIssue: opts.actualIssue,
          inspectionFindings: 'Inspected power rail, relay module, and sensor bus.',
          rootCause: 'Oxidized terminal pin on controller board.',
          workPerformed: opts.workPerformed,
          testingPerformed: 'Verified 10 consecutive biometric scans and door strike release.',
          recommendations: 'Keep UPS backup online and inspect quarterly.',
          resolutionStatus: 'Resolved',
          ...(opts.parts ? { parts: opts.parts } : {}),
        });
        for (const ph of opts.photos) {
          const buf = makeEquipmentPng(ph.w, ph.h, ph.rgb[0], ph.rgb[1], ph.rgb[2]);
          await request(app).post(`/api/service-reports/${rid}/evidence`).set(hdrEngA).send({
            originalName: ph.name, mimeType: 'image/png', category: ph.cat, caption: ph.caption,
            base64Data: buf.toString('base64'),
          });
        }
        await request(app).post(`/api/service-reports/${rid}/acknowledgement`).set(hdrEngA).send({
          outcome: 'signed', repName: 'Prof. Rawat', repDesignation: 'Campus Estate Officer',
          customerRemarks: 'Satisfied with prompt repair', acknowledgedCheckbox: true, signatureDataUrl: sigUrl,
        });
        const sub = await request(app).post(`/api/service-reports/${rid}/submit`).set(hdrEngA).send({ engineerAckName: 'Hrithik' });
        assert.equal(sub.status, 200);
        // Signature revision integrity: submitting does NOT bump currentRevision past the signed revision!
        assert.equal(sub.body.report.currentRevision, 1);

        const appRes = await request(app).post(`/api/service-reports/${rid}/review`).set(hdrAdmin).send({ decision: 'Approved', reviewNotes: 'Approved & verified' });
        assert.equal(appRes.status, 200);
        assert.equal(appRes.body.report.currentRevision, 1);
        assert.equal(appRes.body.report.acknowledgements[0].revisionNo, 1);

        const { buffer } = await generateAndStoreFsrPdf(prisma, { branchId: b1.id, reportId: BigInt(rid), attachmentsDir: attachDir });
        writeFileSync(join(pdfOutDir, opts.outPdfName), buffer);
        return buffer;
      };

      const shortBuf = await createAndApprovePdf({
        callNo: 'CALL-SHORT-01', coverage: 'Warranty', chargeType: 'Free (Warranty)',
        actualIssue: 'Door relay loose terminal.', workPerformed: 'Re-crimped terminal & tested.',
        photos: [], outPdfName: 'sample-fsr-short.pdf',
      });
      // Short report without photos must fit on 1 single page!
      assert.match(shortBuf.toString('latin1'), /\/Count 1\b|Page 1 of 1/);

      await createAndApprovePdf({
        callNo: 'CALL-DETAILED-01', coverage: 'AMC', chargeType: 'Free (AMC)',
        actualIssue: 'Controller board voltage drop & enclosure dust buildup.',
        workPerformed: 'Cleaned PCB, replaced 12V SMPS, calibrated door delay to 4.5s, and ran soak test.',
        photos: [
          { name: 'before-landscape.png', w: 480, h: 300, rgb: [180, 120, 90], cat: 'before', caption: 'Before: Oxidized power terminal' },
          { name: 'during-portrait.png', w: 300, h: 420, rgb: [90, 130, 180], cat: 'during', caption: 'During: SMPS voltage calibration' },
          { name: 'after-landscape.png', w: 480, h: 300, rgb: [34, 150, 110], cat: 'after', caption: 'After: Normal green status LED' },
        ],
        parts: [{ itemCode: 'SMPS-12V', itemName: '12V 5A Industrial SMPS', qty: 1, coverageType: 'AMC', unitRate: 1850 }],
        outPdfName: 'sample-fsr-detailed.pdf',
      });

      await createAndApprovePdf({
        callNo: 'CALL-HINDI-01', coverage: 'AMC', chargeType: 'Free (AMC)',
        actualIssue: 'बायोमेट्रिक सेंसर और मुख्य कंट्रोलर बोर्ड में वोल्टेज की समस्या (Voltage fluctuation on controller).',
        workPerformed: 'नया 12V एडॉप्टर लगाया गया और ₹48,000.00 वार्षिक AMC के अंतर्गत पूरी जांच की गई। प्रिंट और लॉग सही हैं।',
        photos: [{ name: 'hindi-check.png', w: 420, h: 280, rgb: [34, 150, 110], cat: 'after', caption: 'सफल परीक्षण (Successful test)' }],
        outPdfName: 'sample-fsr-hindi.pdf',
      });

      await createAndApprovePdf({
        callNo: 'CALL-MULTI-01', coverage: 'Warranty', chargeType: 'Free (Warranty)',
        actualIssue: 'Day 2 follow-up: Replaced magnetic lock strike.',
        workPerformed: 'Installed replacement EM lock and verified fire-alarm interlock.',
        photos: [{ name: 'em-lock.png', w: 420, h: 280, rgb: [55, 140, 120], cat: 'replaced', caption: 'Replaced 600lb EM Lock' }],
        outPdfName: 'sample-fsr-multi-visit.pdf',
      });

      await createAndApprovePdf({
        callNo: 'CALL-CHARGE-01', coverage: 'Chargeable', chargeType: 'Paid Service',
        actualIssue: 'Physical cable cut by third-party renovation.',
        workPerformed: 'Laid 25m armoured Cat6 cable and re-terminated RJ45 connectors.',
        photos: [{ name: 'cable-repair.png', w: 420, h: 280, rgb: [120, 140, 160], cat: 'after', caption: 'Armoured Cat6 conduit installed' }],
        parts: [{ itemCode: 'CAT6-ARM', itemName: 'Armoured Cat6 Cable (25m)', qty: 1, coverageType: 'Chargeable', unitRate: 1500 }],
        chargeLines: [
          { lineType: 'Visiting charge', description: 'Dehradun site visit', qty: 1, rate: 500, amount: 500 },
          { lineType: 'Service charge', description: 'Cabling & termination', qty: 1, rate: 350, amount: 350 },
        ],
        outPdfName: 'sample-fsr-chargeable.pdf',
      });

      // 4. Playwright Browser Verification on Unified Employee Mapping UI + Rendered PDFs
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const chromePath = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => existsSync(p));
      const browser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true });
      try {
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();
        page.setDefaultTimeout(10000);
        await page.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginAdmin.body.token, String(b1.id)]);
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.click('[data-nav="lystloc-field"]');
        await page.click('button:has-text("Staff & Engineer Mapping")');
        await page.waitForSelector('text=Unified Employee Integration & Mapping');
        await page.waitForSelector('text=Duplicate / Ambiguous Engineer Name Review');
        await page.screenshot({ path: join(shotDir, '01-unified-employee-mapping.png') });
        await ctx.close();

        const mobCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
        const mPage = await mobCtx.newPage();
        await mPage.addInitScript(([t, br]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', br);
        }, [loginAdmin.body.token, String(b1.id)]);
        await mPage.goto(baseUrl, { waitUntil: 'networkidle' });
        const menu = mPage.getByLabel('Open navigation');
        if (await menu.isVisible()) await menu.click();
        await mPage.click('[data-nav="lystloc-field"]');
        await mPage.click('button:has-text("Staff & Engineer Mapping")');
        await mPage.waitForSelector('text=Unified Employee Integration & Mapping');
        assert.equal(await mPage.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), false);
        await mPage.screenshot({ path: join(shotDir, '02-mobile-employee-mapping.png') });
        await mobCtx.close();

        // Render sample-fsr-short.pdf and sample-fsr-hindi.pdf and sample-fsr-chargeable.pdf in Chromium
        for (const pdfName of ['sample-fsr-short.pdf', 'sample-fsr-hindi.pdf', 'sample-fsr-chargeable.pdf']) {
          const pCtx = await browser.newContext({ viewport: { width: 1200, height: 1500 } });
          const pPage = await pCtx.newPage();
          await pPage.goto(`file:///${join(pdfOutDir, pdfName).replace(/\\/g, '/')}`, { waitUntil: 'networkidle' }).catch(() => {});
          await pPage.waitForTimeout(800);
          await pPage.screenshot({ path: join(shotDir, `${pdfName}.png`) });
          await pCtx.close();
        }
      } finally {
        await browser.close();
      }
    } finally {
      if (server) {
        await new Promise<void>(resolveClose => { server!.close(() => resolveClose()); server!.closeAllConnections(); });
      }
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);
