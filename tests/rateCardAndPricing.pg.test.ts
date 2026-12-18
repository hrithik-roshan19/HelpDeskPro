import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
process.env.LYSTLOC_MODE = 'simulated';

const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

test(
  'Rate Card & Create Call pricing: configured, missing, zero-authorized, AMC/Warranty, overrides, duplicates, RBAC & browser UI',
  { skip: !canRun },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-pricing-attach-'));
    const shotDir = resolve('reports/ui-repair/screenshots/rate-card-pricing');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;

    try {
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "number_sequences", "ChargeRate", "PriceBook", "ErpnextSyncLog" RESTART IDENTITY CASCADE',
      );

      const tenant = await prisma.tenant.create({ data: { code: 'default' } });
      const b1 = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'DHN' } });
      const b2 = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'BLR' } });

      const adminRole = await prisma.role.create({ data: { code: 'administrator' } });
      const agentRole = await prisma.role.create({ data: { code: 'support_agent' } });
      const pWild = await prisma.permission.create({ data: { code: '*' } });
      const pTktR = await prisma.permission.create({ data: { code: 'tickets:read' } });
      const pTktW = await prisma.permission.create({ data: { code: 'tickets:write' } });
      const pMasR = await prisma.permission.create({ data: { code: 'masters:read' } });
      await prisma.rolePermission.create({ data: { roleId: adminRole.id, permissionId: pWild.id } });
      await prisma.rolePermission.createMany({
        data: [pTktR, pTktW, pMasR].map(p => ({ roleId: agentRole.id, permissionId: p.id })),
      });

      const adminUser = await prisma.user.create({
        data: { login: 'rc.admin@example.com', fullName: 'Rate Admin', passwordHash: hashPassword('Pass#RC123'), disabled: false, isActive: true },
      });
      await prisma.branchGrant.create({ data: { userId: adminUser.id, branchId: b1.id, roleId: adminRole.id } });

      const agentUser = await prisma.user.create({
        data: { login: 'rc.agent@example.com', fullName: 'Support Agent', passwordHash: hashPassword('Pass#RC123'), disabled: false, isActive: true },
      });
      await prisma.branchGrant.create({ data: { userId: agentUser.id, branchId: b1.id, roleId: agentRole.id } });

      const b2User = await prisma.user.create({
        data: { login: 'rc.b2@example.com', fullName: 'B2 Admin', passwordHash: hashPassword('Pass#RC123'), disabled: false, isActive: true },
      });
      await prisma.branchGrant.create({ data: { userId: b2User.id, branchId: b2.id, roleId: adminRole.id } });

      await seedStageBPrototypeDefaults(prisma, { branchId: b1.id });

      await prisma.erpnextItem.createMany({
        data: [
          { branchId: b1.id, itemCode: 'SVC-CONF', itemName: 'Configured PM Service', itemGroup: 'SERVICE' },
          { branchId: b1.id, itemCode: 'SVC-MISS', itemName: 'Unpriced Custom Service', itemGroup: 'SERVICE' },
          { branchId: b1.id, itemCode: 'SVC-ZERO', itemName: 'Free Onboarding Check', itemGroup: 'SERVICE' },
          { branchId: b1.id, itemCode: 'PRT-CONF', itemName: 'Configured Roller Kit', itemGroup: 'PRINTER' },
        ],
      });

      const customer = await prisma.customer.create({
        data: { branchId: b1.id, erpnextId: 'CUST-RC-1', name: 'Pricing Test School' },
      });
      const site = await prisma.site.create({
        data: { branchId: b1.id, customerId: customer.id, siteCode: 'SITE-RC-1', siteName: 'Main Campus', city: 'Dehradun', state: 'Uttarakhand', zone: 'Dehradun' },
      });

      const env = loadEnv({
        NODE_ENV: 'test',
        PORT: '43992',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'q'.repeat(64),
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', () => {}),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      const loginAdmin = await request(app).post('/api/auth/login').send({ login: 'rc.admin@example.com', password: 'Pass#RC123' });
      const loginAgent = await request(app).post('/api/auth/login').send({ login: 'rc.agent@example.com', password: 'Pass#RC123' });
      const loginB2 = await request(app).post('/api/auth/login').send({ login: 'rc.b2@example.com', password: 'Pass#RC123' });
      const hdrAdmin = { Authorization: `Bearer ${loginAdmin.body.token}`, 'X-Branch-Id': b1.id.toString() };
      const hdrAgent = { Authorization: `Bearer ${loginAgent.body.token}`, 'X-Branch-Id': b1.id.toString() };
      const hdrCross = { Authorization: `Bearer ${loginB2.body.token}`, 'X-Branch-Id': b1.id.toString() };

      // 1. Reject zero rate without explicit isZeroAuthorized
      const badZero = await request(app).post('/api/rate-card').set(hdrAdmin).send({
        lineType: 'Special service',
        itemCode: 'SVC-ZERO',
        name: 'Free Onboarding Check',
        unit: 'Visit',
        rate: 0,
        isZeroAuthorized: false,
      });
      assert.equal(badZero.status, 400);

      // 2. Reject unauthorized Rate Card creation by support_agent
      const unauthRc = await request(app).post('/api/rate-card').set(hdrAgent).send({
        lineType: 'Special service',
        itemCode: 'SVC-CONF',
        name: 'Configured PM Service',
        unit: 'Visit',
        rate: 1200,
      });
      assert.equal(unauthRc.status, 403);

      // 3. Reject cross-branch access
      const crossRc = await request(app).get('/api/rate-card').set(hdrCross);
      assert.equal(crossRc.status, 403);

      // 4. Create valid Configured, Zero-Authorized, and Material rates
      const rcConf = await request(app).post('/api/rate-card').set(hdrAdmin).send({
        lineType: 'Special service',
        itemCode: 'SVC-CONF',
        name: 'Configured PM Service',
        unit: 'Visit',
        rate: 1200,
        taxRate: 18,
      });
      assert.equal(rcConf.status, 201);

      const rcZero = await request(app).post('/api/rate-card').set(hdrAdmin).send({
        lineType: 'Special service',
        itemCode: 'SVC-ZERO',
        name: 'Free Onboarding Check',
        unit: 'Visit',
        rate: 0,
        isZeroAuthorized: true,
      });
      assert.equal(rcZero.status, 201);

      const rcPart = await request(app).post('/api/rate-card').set(hdrAdmin).send({
        lineType: 'Material',
        itemCode: 'PRT-CONF',
        name: 'Configured Roller Kit',
        unit: 'Nos',
        rate: 2500,
      });
      assert.equal(rcPart.status, 201);

      // 5. Duplicate prevention by name and by itemCode
      const dupCode = await request(app).post('/api/rate-card').set(hdrAdmin).send({
        lineType: 'Special service',
        itemCode: 'SVC-CONF',
        name: 'Different Name Same Code',
        unit: 'Visit',
        rate: 999,
      });
      assert.equal(dupCode.status, 409);

      // 6. Catalog distinguishes configured, zero_authorized, and missing
      const cat = await request(app).get('/api/create-call/catalog').set(hdrAdmin);
      assert.equal(cat.status, 200);
      const svcConf = cat.body.services.find((s: { code: string }) => s.code === 'SVC-CONF');
      const svcZero = cat.body.services.find((s: { code: string }) => s.code === 'SVC-ZERO');
      const svcMiss = cat.body.services.find((s: { code: string }) => s.code === 'SVC-MISS');
      const prtConf = cat.body.parts.find((p: { code: string }) => p.code === 'PRT-CONF');
      assert.equal(svcConf.pricingStatus, 'configured');
      assert.equal(svcConf.rate, 1200);
      assert.equal(svcZero.pricingStatus, 'zero_authorized');
      assert.equal(svcZero.pricingConfigured, true);
      assert.equal(svcMiss.pricingStatus, 'missing');
      assert.equal(svcMiss.pricingConfigured, false);
      assert.equal(prtConf.pricingStatus, 'configured');
      assert.equal(prtConf.rate, 2500);

      // 7. Draft allowed with missing price, Chargeable Create Call blocked with missing price
      const missDraft = await request(app).post('/api/create-call').set(hdrAgent).send({
        mode: 'draft',
        summary: 'Draft with missing price',
        customerId: customer.id.toString(),
        lineItems: [{ lineKind: 'service', itemCode: 'SVC-MISS', itemName: 'Unpriced Custom Service', qty: 1, unitRate: 0, taxRate: 18, discountPct: 0 }],
      });
      assert.equal(missDraft.status, 200);

      const missCreate = await request(app).post('/api/create-call').set(hdrAgent).send({
        mode: 'create',
        summary: 'Chargeable blocked on missing price',
        customerId: customer.id.toString(),
        lineItems: [{ lineKind: 'service', itemCode: 'SVC-MISS', itemName: 'Unpriced Custom Service', qty: 1, unitRate: 0, taxRate: 18, discountPct: 0 }],
      });
      assert.equal(missCreate.status, 400);

      // 8. AMC / Warranty covered call allowed even with missing catalog rate
      const amcCreate = await request(app).post('/api/create-call').set(hdrAgent).send({
        mode: 'create',
        summary: 'AMC covered service call',
        customerId: customer.id.toString(),
        coverageOverride: 'AMC',
        coverageOverrideReason: 'Active annual contract',
        chargeType: 'Free (AMC)',
        lineItems: [{ lineKind: 'service', itemCode: 'SVC-MISS', itemName: 'Unpriced Custom Service', qty: 1, unitRate: 0, taxRate: 18, discountPct: 0 }],
      });
      assert.equal(amcCreate.status, 201);

      // 9. Unauthorized price override rejected (403); admin override without reason rejected (400); admin override with reason succeeds & audits (201)
      const unauthOverride = await request(app).post('/api/create-call').set(hdrAgent).send({
        mode: 'create',
        summary: 'Unauthorized override',
        customerId: customer.id.toString(),
        lineItems: [{ lineKind: 'service', itemCode: 'SVC-CONF', itemName: 'Configured PM Service', qty: 1, unitRate: 900, taxRate: 18, discountPct: 0, overrideReason: 'Discount' }],
      });
      assert.equal(unauthOverride.status, 403);

      const noReasonOverride = await request(app).post('/api/create-call').set(hdrAdmin).send({
        mode: 'create',
        summary: 'Override without reason',
        customerId: customer.id.toString(),
        lineItems: [{ lineKind: 'service', itemCode: 'SVC-CONF', itemName: 'Configured PM Service', qty: 1, unitRate: 900, taxRate: 18, discountPct: 0, overrideReason: '' }],
      });
      assert.equal(noReasonOverride.status, 400);

      const okOverride = await request(app).post('/api/create-call').set(hdrAdmin).send({
        mode: 'create',
        summary: 'Authorized override with reason',
        customerId: customer.id.toString(),
        siteId: site.id.toString(),
        lineItems: [
          { lineKind: 'service', itemCode: 'SVC-CONF', itemName: 'Configured PM Service', qty: 1, unitRate: 950, taxRate: 18, discountPct: 0, overrideReason: 'Approved loyalty discount' },
          { lineKind: 'part', itemCode: 'PRT-CONF', itemName: 'Configured Roller Kit', qty: 1, unitRate: 2500, taxRate: 18, discountPct: 0 },
        ],
      });
      assert.equal(okOverride.status, 201);
      assert.equal(okOverride.body.financials.subtotalAmount, 3450);

      const auditEvents = await prisma.auditEvent.findMany({
        where: { branchId: b1.id, action: { in: ['rate_card.create', 'create_call.price_override'] } },
      });
      assert.ok(auditEvents.some(a => a.action === 'rate_card.create'));
      assert.ok(auditEvents.some(a => a.action === 'create_call.price_override'));

      // 10. Browser UI verification & screenshots (Rate Card + Create Call)
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const chromePath = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ].find(p => existsSync(p));
      // Price Book CRUD & Duplicate prevention + Performance Settings + Integration Status Local Pricing
      const pbCreate = await request(app)
        .post('/api/price-books')
        .set('Authorization', `Bearer ${loginAdmin.body.token}`)
        .set('X-Branch-Id', b1.id.toString())
        .send({ code: 'AMC-2026', name: 'AMC Contract Rates 2026', isDefault: true });
      assert.equal(pbCreate.status, 201);
      const pbDup = await request(app)
        .post('/api/price-books')
        .set('Authorization', `Bearer ${loginAdmin.body.token}`)
        .set('X-Branch-Id', b1.id.toString())
        .send({ code: 'AMC-2026', name: 'Duplicate Book' });
      assert.equal(pbDup.status, 409);
      const pbList = await request(app)
        .get('/api/price-books')
        .set('Authorization', `Bearer ${loginAdmin.body.token}`)
        .set('X-Branch-Id', b1.id.toString());
      assert.equal(pbList.status, 200);
      assert.ok((pbList.body.items as Array<{ code: string }>).some(pb => pb.code === 'AMC-2026'));

      const perfSetPut = await request(app)
        .put('/api/reports/performance/settings')
        .set('Authorization', `Bearer ${loginAdmin.body.token}`)
        .set('X-Branch-Id', b1.id.toString())
        .send({ minSample: 3, defaultDays: 90 });
      assert.equal(perfSetPut.status, 200);
      assert.equal(perfSetPut.body.minSample, 3);
      assert.equal(perfSetPut.body.defaultDays, 90);

      const intStatus = await request(app)
        .get('/api/integrations/status')
        .set('Authorization', `Bearer ${loginAdmin.body.token}`)
        .set('X-Branch-Id', b1.id.toString());
      assert.equal(intStatus.status, 200);
      assert.equal(intStatus.body.localPricing?.enabled, true);
      assert.equal(intStatus.body.lystlocStatus?.liveGpsStatus, 'Live GPS API access pending from Lystloc.');

      const browser = await chromium.launch({ ...(chromePath ? { executablePath: chromePath } : {}), headless: true });
      try {
        const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
        const page = await ctx.newPage();
        await page.addInitScript(([t, b]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', b);
        }, [loginAdmin.body.token, b1.id.toString()]);

        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.click('[data-nav="rate-card"]');
        await page.waitForSelector('text=Standard Charge Rate Card');
        await page.waitForSelector('text=Configured PM Service');
        await page.screenshot({ path: join(shotDir, '01-rate-card-desktop.png') });

        await page.click('[data-nav="new-call"]');
        await page.waitForSelector('h1:has-text("Create Call")');
        await page.fill('#cc-company', `Pricing Test School`);
        await page.press('#cc-company', 'Enter');
        await page.getByRole('button', { name: `Pricing Test School`, exact: true }).click();
        await page.click('#cc-add-service');
        await page.click('[role="option"]:has-text("Configured PM Service")');
        await page.click('#cc-add-service');
        await page.click('[role="option"]:has-text("Unpriced Custom Service")');
        await page.waitForSelector('text=Pricing Attention Required');
        await page.screenshot({ path: join(shotDir, '02-create-call-pricing-warning.png') });

        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(150);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow, false, 'Mobile 390px overflow');
        await page.screenshot({ path: join(shotDir, '03-create-call-pricing-mobile.png') });
      } finally {
        await browser.close();
      }
    } finally {
      if (server) await new Promise<void>(res => server!.close(() => res()));
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);
