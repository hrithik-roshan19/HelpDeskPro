import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium, firefox, webkit } from '@playwright/test';
import request from 'supertest';
import { startServer } from '../src/server/index.ts';
import { createServer as createVite } from 'vite';
import { once } from 'node:events';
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
process.env.WHATSAPP_MODE = 'simulated';
process.env.EMAIL_MODE = 'simulated';

const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

const WIDTHS = [360, 390, 768, 960, 1024, 1280, 1440, 1920];

test(
  'Create Call redesign: catalog separation, customer context, financial recalculation, draft->create lifecycle, and cross-browser responsive UI',
  { skip: !canRun },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-cc-attach-'));
    const shotDir = resolve('reports/ui-repair/screenshots/create-call');
    mkdirSync(shotDir, { recursive: true });

    let server: import('node:http').Server | null = null;
    try {
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "number_sequences", "ChargeRate", "PriceBook", "ErpnextSyncLog" RESTART IDENTITY CASCADE',
      );

      const tenant = await prisma.tenant.create({ data: { code: 'default' } });
      const branch = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'DHN' } });
      const role = await prisma.role.create({ data: { code: 'administrator' } });
      const perm = await prisma.permission.create({ data: { code: '*' } });
      await prisma.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });

      const user = await prisma.user.create({
        data: {
          login: 'cc.admin@example.com',
          fullName: 'CreateCall Admin',
          passwordHash: hashPassword('Pass#CC123'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: user.id, branchId: branch.id, roleId: role.id } });

      await seedStageBPrototypeDefaults(prisma, { branchId: branch.id });

      await prisma.appSetting.upsert({ where: { key: 'default_tax_rate' }, create: { key: 'default_tax_rate', value: '18' }, update: { value: '18' } });
      await prisma.erpnextItem.createMany({ data: ['RAM', 'BATTERY', 'TONER & CARTRIDGE', 'SOFTWARE'].map(itemGroup => ({
        branchId: branch.id, itemCode: 'FIX-' + itemGroup, itemName: 'Fixture ' + itemGroup, itemGroup,
      })) });
      // Seed distinct SERVICE items and Spare Parts items in ErpnextItem + ChargeRate + PriceBook
      await prisma.erpnextItem.createMany({
        data: [
          {
            branchId: branch.id,
            itemCode: 'SVC-001',
            itemName: 'Preventive Maintenance Visit',
            itemGroup: 'SERVICE',
          },
          {
            branchId: branch.id,
            itemCode: 'SVC-002',
            itemName: 'Installation & Commissioning',
            itemGroup: 'SERVICE',
          },
          {
            branchId: branch.id,
            itemCode: 'PRT-001',
            itemName: 'Fuser Assembly Unit',
            itemGroup: 'Spare Parts',
            brand: 'Canon',
          },
        ],
      });

      await prisma.chargeRate.createMany({
        data: [
          {
            branchId: branch.id,
            lineType: 'service',
            itemCode: 'SVC-001',
            name: 'Preventive Maintenance Visit',
            unit: 'Visit',
            rate: 1500,
            isActive: true,
          },
          {
            branchId: branch.id,
            lineType: 'service',
            name: 'Diagnostic Inspection Fee',
            unit: 'Visit',
            rate: 750,
            isActive: true,
          },
          {
            branchId: branch.id,
            lineType: 'Material',
            itemCode: 'PRT-001',
            name: 'Fuser Assembly Unit',
            unit: 'Nos',
            rate: 4200,
            isActive: true,
          },
        ],
      });

      const priceBook = await prisma.priceBook.create({
        data: {
          branchId: branch.id,
          code: 'PB-STD',
          name: 'Standard Service Price Book',
          isDefault: true,
          isActive: true,
        },
      });

      const customer = await prisma.customer.create({
        data: {
          branchId: branch.id,
          erpnextId: 'CUST-BHARAT-01',
          name: 'Bharat School Lucknow',
          defaultAddressText: '14 Gomti Nagar, Lucknow',
        },
      });
      const contact = await prisma.contact.create({
        data: {
          branchId: branch.id,
          customerId: customer.id,
          name: 'Ramesh Verma',
          phone: '9876543210',
          email: 'ramesh@bharatschool.edu.in',
        },
      });
      const site = await prisma.site.create({
        data: {
          branchId: branch.id,
          customerId: customer.id,
          siteCode: 'SITE-BSL-01',
          siteName: 'Main Academic Block',
          address: '14 Gomti Nagar',
          city: 'Lucknow',
          state: 'Uttar Pradesh',
          zipCode: '226010',
          zone: 'Lucknow',
        },
      });
      const asset = await prisma.asset.create({
        data: {
          branchId: branch.id,
          customerId: customer.id,
          siteId: site.id,
          assetCode: 'AST-PRN-101',
          label: 'Canon IR-2625 MFP',
          serialNumber: 'CN2625-9988',
          warrantyEnd: new Date(Date.now() + 60 * 86400_000),
          warrantyExpiry: new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10),
        },
      });
      await prisma.contract.create({
        data: {
          branchId: branch.id,
          customerId: customer.id,
          kind: 'AMC',
          title: 'AMC-2026-01',
          companyName: 'Bharat School Lucknow',
          startDate: new Date(Date.now() - 30 * 86400_000),
          endDate: new Date(Date.now() + 335 * 86400_000),
          status: 'Active',
          createdAtUtc: new Date(),
        },
      });

      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'z'.repeat(64),
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', line => console.error(line)),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      const agent = request(app);
      const loginRes = await agent.post('/api/auth/login').send({
        login: 'cc.admin@example.com',
        password: 'Pass#CC123',
      });
      assert.equal(loginRes.status, 200);

      const hdr = { Authorization: `Bearer ${loginRes.body.token}`, 'X-Branch-Id': branch.id.toString() };

      // Real index.ts initialization and the project's Vite proxy, isolated on ephemeral ports.
      Object.assign(process.env, { DATABASE_URL: testDbUrl!, NODE_ENV: 'test', HOST: '127.0.0.1',
        HELPDESK_SESSION_SECRET: env.sessionSecret });
      const runtime = await startServer({ ephemeral: true });
      let vite: Awaited<ReturnType<typeof createVite>> | undefined;
      try {
        if (!runtime.server.listening) await once(runtime.server, 'listening');
        const port = (runtime.server.address() as { port: number }).port;
        process.env.PORT = String(port);
        vite = await createVite({ server: { port: 0, host: '127.0.0.1', hmr: false }, logLevel: 'error' });
        await vite.listen();
        for (const base of ['http://127.0.0.1:' + port, vite.resolvedUrls!.local[0]!.replace(/\/$/, '')]) {
          const client = request(base);
          assert.equal((await client.get('/api/create-call/catalog').set(hdr)).status, 200);
          assert.equal((await client.get('/api/create-call/customer-context/' + customer.id).set(hdr)).status, 200);
          assert.equal((await client.post('/api/create-call/preview-totals').set(hdr).send({ lineItems: [] })).status, 200);
          const draft = await client.post('/api/create-call').set(hdr).send({
            mode: 'draft', summary: 'Runtime smoke', customerId: String(customer.id), contactName: contact.name,
          });
          assert.equal(draft.status, 200);
          assert.equal((await client.get('/api/create-call/draft/' + draft.body.ticket.localId).set(hdr)).status, 200);
          const submit = () => client.post('/api/create-call').set(hdr).send({
            mode: 'create', draftLocalId: draft.body.ticket.localId, summary: 'Runtime native submission',
            customerId: String(customer.id), siteId: String(site.id), contactId: String(contact.id),
          });
          const submitted = await Promise.all([submit(), submit()]);
          assert.deepEqual(submitted.map(r => r.status).sort(), [201, 409]);
          assert.ok(submitted.find(r => r.status === 201)?.body.ticket.ticketNumber);
        }
      } finally {
        await vite?.close();
        await runtime.shutdown('test');
      }

      // 1. Verify catalog separates SERVICE items + ChargeRates from Spare Parts
      const catRes = await agent.get('/api/create-call/catalog').set(hdr);
      assert.equal(catRes.status, 200);
      const serviceCodes = catRes.body.services.map((s: { code: string }) => s.code);
      const serviceNames = catRes.body.services.map((s: { name: string }) => s.name);
      const partCodes = catRes.body.parts.map((p: { code: string }) => p.code);
      assert.ok(serviceCodes.includes('SVC-001'), 'Catalog services must include ErpnextItem SERVICE');
      assert.ok(serviceNames.includes('Diagnostic Inspection Fee'), 'Catalog services must include active ChargeRate');
      assert.ok(!serviceCodes.includes('PRT-001'), 'Catalog services must NOT include Spare Parts');
      assert.deepEqual([...partCodes].sort(), ['FIX-BATTERY', 'FIX-RAM', 'FIX-TONER & CARTRIDGE', 'PRT-001']);
      assert.ok(partCodes.includes('PRT-001'), 'Catalog parts must include Spare Parts');
      assert.ok(!partCodes.includes('SVC-001'), 'Catalog parts must NOT include SERVICE items');
      assert.ok(catRes.body.priceBooks.some((pb: { code: string }) => pb.code === 'PB-STD'));

      // 2. Verify customer-context loads customer contacts, sites, assets, contracts
      const ctxRes = await agent.get(`/api/create-call/customer-context/${customer.id}`).set(hdr);
      assert.equal(ctxRes.status, 200);
      assert.equal(ctxRes.body.contacts.length, 1);
      assert.equal(ctxRes.body.sites.length, 1);
      assert.equal(ctxRes.body.assets.length, 1);
      assert.equal(ctxRes.body.contracts.length, 1);

      // 3. Verify server-side financial recalculation & negative validation
      const badRes = await agent.post('/api/create-call/preview-totals').set(hdr).send({
        lineItems: [{ lineKind: 'service', itemName: 'Bad', qty: -1, unitRate: 100, taxRate: 18, discountPct: 0 }],
      });
      assert.equal(badRes.status, 400);

      const previewRes = await agent.post('/api/create-call/preview-totals').set(hdr).send({
        lineItems: [
          { lineKind: 'service', itemCode: 'SVC-001', itemName: 'Preventive Maintenance Visit', qty: 1, unitRate: 1500, taxRate: 18, discountPct: 0 },
          { lineKind: 'part', itemCode: 'PRT-001', itemName: 'Fuser Assembly Unit', qty: 2, unitRate: 4200, taxRate: 18, discountPct: 10 },
        ],
        discountType: 'fixed',
        discountValue: 500,
        adjustmentAmount: -60,
      });
      assert.equal(previewRes.status, 200);
      // 1500 + (2 * 4200 * 0.9 = 7560) => subtotal 9060; tax = 18% of 9060 = 1630.80; grand = 9060 + 1630.80 - 500 - 60 = 10130.80
      assert.equal(previewRes.body.subtotalAmount, 9060);
      assert.equal(previewRes.body.taxAmount, 1630.8);
      assert.equal(previewRes.body.grandTotal, 10130.8);

      // 4. API Draft -> Resume -> Create Call + Duplicate rejection
      const draftRes = await agent.post('/api/create-call').set(hdr).send({
        mode: 'draft',
        summary: 'Draft API Call',
        customerId: customer.id.toString(),
        contactId: contact.id.toString(),
        contactName: contact.name,
        email: contact.email,
        phone: contact.phone,
        siteId: site.id.toString(),
        assetIds: [asset.id.toString()],
        priceBookId: priceBook.id.toString(),
        lineItems: [
          { lineKind: 'service', itemCode: 'SVC-001', itemName: 'Preventive Maintenance Visit', qty: 1, unitRate: 1500, taxRate: 18, discountPct: 0 },
        ],
        serviceTasks: [{ title: 'Clean optics', instructions: 'Use lint-free cloth', assetId: asset.id.toString() }],
      });
      assert.equal(draftRes.status, 200, `draftRes failed: ${JSON.stringify(draftRes.body)}`);
      const draftLocalId = draftRes.body.ticket.localId;

      const getDraft = await agent.get(`/api/create-call/draft/${draftLocalId}`).set(hdr);
      assert.equal(getDraft.status, 200, `getDraft failed: ${JSON.stringify(getDraft.body)}`);
      assert.equal(getDraft.body.ticket.lineItems.length, 1);
      assert.equal(getDraft.body.ticket.serviceTasks.length, 1);

      const createRes = await agent.post('/api/create-call').set(hdr).send({
        mode: 'create',
        draftLocalId,
        summary: 'API Created Call with Service & Task',
        priority: 'High',
        callType: 'Service',
        customerId: customer.id.toString(),
        contactId: contact.id.toString(),
        contactName: contact.name,
        siteId: site.id.toString(),
        assetIds: [asset.id.toString()],
        categoryId: catRes.body.categories[0]?.id ?? null,
        priceBookId: priceBook.id.toString(),
        lineItems: [
          { lineKind: 'service', itemCode: 'SVC-001', itemName: 'Preventive Maintenance Visit', qty: 1, unitRate: 1500, taxRate: 18, discountPct: 0 },
        ],
        serviceTasks: [{ title: 'Clean optics', instructions: 'Use lint-free cloth', assetId: asset.id.toString() }],
        createServiceCall: true,
      });
      assert.equal(createRes.status, 201, `createRes failed: ${JSON.stringify(createRes.body)}`);
      assert.ok(createRes.body.ticket.ticketNumber);
      assert.ok(createRes.body.serviceCall?.callNo);

      assert.equal((await agent.get('/api/create-call/draft/' + draftLocalId).set(hdr)).status, 404);
      assert.equal((await agent.post('/api/create-call').set(hdr).send({
        mode: 'draft', customerId: String(customer.id), priceBookId: '999999999',
      })).status, 400);

      // Duplicate submission rejected
      const dupRes = await agent.post('/api/create-call').set(hdr).send({
        mode: 'create',
        draftLocalId,
        summary: 'Duplicate attempt',
        customerId: customer.id.toString(),
      });
      assert.equal(dupRes.status, 409);

      // 5. Real Browser Verification (Chromium + Firefox + WebKit + Responsive + Screenshots)
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;

      const chromePath = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ].find(p => existsSync(p));

      const browserTypes = [
        { name: 'chromium', type: chromium },
        { name: 'firefox', type: firefox },
        { name: 'webkit', type: webkit },
      ];

      for (const b of browserTypes) {
        let browser: import('@playwright/test').Browser | null = null;
        try {
          browser = await b.type.launch({
            ...(b.name === 'chromium' && chromePath ? { executablePath: chromePath } : {}),
            headless: true,
          });
          const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
          const page = await context.newPage();
          const pageErrors: string[] = [];
          const serverErrors: string[] = [];
          page.on('pageerror', err => pageErrors.push(err.message));
          page.on('response', r => {
            if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`);
          });

          await page.goto(baseUrl, { waitUntil: 'networkidle' });
          await page.fill('#login-username', 'cc.admin@example.com');
          await page.fill('#login-password', 'Pass#CC123');
          await page.click('button[type="submit"]');
          await page.waitForSelector('text=Home Command Centre');
          await page.click('[data-nav="new-call"]');
          await page.waitForSelector('h1:has-text("Create Call")');
          await page.waitForSelector('text=Find the customer');
          if (b.name === 'chromium') await page.screenshot({ path: join(shotDir, '00-find-customer.png') });
          await page.fill('#cc-company', `Bharat School Lucknow`);
          await page.press('#cc-company', 'Enter');
          await page.getByRole('button', { name: `Bharat School Lucknow`, exact: true }).click();
          await page.waitForSelector('text=3 Services | 4 Parts');

          if (b.name === 'chromium') {
            await page.screenshot({ path: join(shotDir, '01-full-form-desktop.png'), fullPage: false });

            // Service combobox
            await page.locator('#cc-add-service').scrollIntoViewIfNeeded();
            await page.click('#cc-add-service');
            await page.waitForSelector('[role="option"]:has-text("Preventive Maintenance Visit")');
            await page.screenshot({ path: join(shotDir, '02-service-dropdown.png') });
            await page.keyboard.press('Escape');

            const refresh = page.waitForResponse(r => r.url().includes('/fsm-data.json?refresh=1'));
            await page.getByRole('button', { name: 'Refresh Master Data', exact: true }).first().click();
            assert.equal((await refresh).status(), 200);

            // Customer, contact, asset
            await page.locator('#cc-company').scrollIntoViewIfNeeded();
            await page.click('#cc-company');
            await page.fill('#cc-company', 'Bharat School Lucknow');
            await page.click('[role="option"]:has-text("Bharat School Lucknow")');
            await page.click('#cc-contact');
            await page.waitForSelector('[role="option"]:has-text("Ramesh Verma")');
            await page.click('[role="option"]:has-text("Ramesh Verma")');
            await page.click('#cc-site');
            await page.click('[role="option"]:has-text("Main Academic Block")');
            await page.click('#cc-asset');
            await page.click('[role="option"]:has-text("AST-PRN-101")');
            await page.getByLabel('Service Category', {exact: true}).selectOption({index: 1});
            await page.getByText('Warranty (Auto)', {exact: true}).waitFor();
            await page.click('#cc-price-book');
            await page.click('[role="option"]:has-text("Standard Service Price Book")');
            await page.screenshot({ path: join(shotDir, '03-customer-contact-asset.png') });

            // Diagnostics Hindi/Hinglish
            await page.fill('#cc-summary', 'Fuser overheating & print smudge');
            await page.fill('#cc-problem', 'प्रिंटर में पेपर जाम और धुंधला प्रिंट आ रहा है');
            await page.click('button:has-text("Generate Questions")');
            await page.waitForSelector('input[value*="Printer"]');
            await page.locator('#cc-problem').scrollIntoViewIfNeeded();
            await page.screenshot({ path: join(shotDir, '06-diagnostics-hindi.png') });

            // Add Service & Part line items via searchable comboboxes
            await page.locator('#cc-add-service').scrollIntoViewIfNeeded();
            await page.click('#cc-add-service');
            await page.click('[role="option"]:has-text("Preventive Maintenance Visit")');
            await page.click('#cc-add-part');
            await page.locator('[role="option"]:has-text("Fuser Assembly Unit")').waitFor();
            await page.screenshot({ path: join(shotDir, '10-part-dropdown.png') });
            await page.click('[role="option"]:has-text("Fuser Assembly Unit")');
            await page.locator('#cc-add-service').scrollIntoViewIfNeeded();
            await page.screenshot({ path: join(shotDir, '04-services-parts.png') });
            await page.locator('text=Grand Total').scrollIntoViewIfNeeded();
            await page.screenshot({ path: join(shotDir, '05-financial-summary.png') });

            // Save Draft & screenshot
            await page.click('button:has-text("Save Draft")');
            await page.waitForSelector('text=Draft saved (');
            await page.screenshot({ path: join(shotDir, '07-saved-draft.png') });

            // Submit Create Call & screenshot
            await page.click('#cc-submit-btn');
            await page.waitForSelector('text=Call Created:');
            const assignment = page.getByRole('region', { name: 'Assign Engineer' });
            await assignment.getByText('Available Engineers', { exact: false }).waitFor();
            await page.screenshot({ path: join(shotDir, '08-created-call.png') });
            await assignment.getByRole('button', { name: '+ Assign', exact: true }).first().click();
            await assignment.getByRole('button', { name: 'Assign & Schedule' }).click();
            await page.waitForSelector('text=Assigned to visit');
            await page.waitForSelector('[data-testid="ticket-assign-engineer-btn"]');
            await page.screenshot({ path: join(shotDir, '11-assigned-ticket.png') });
          }

          if (b.name === 'chromium') {
            // A controlled 4xx exercises Retry without suppressing unexpected server errors.
            const path = '**/api/create-call/catalog';
            await page.route(path, route => route.fulfill({ status: 409, json: {error: 'Synthetic catalog conflict'} }));
            await page.reload();
            await page.waitForSelector('text=Home Command Centre');
            await page.click('[data-nav="new-call"]');
            await page.fill('#cc-company', `Bharat School Lucknow`);
            await page.press('#cc-company', 'Enter');
            await page.getByRole('button', { name: `Bharat School Lucknow`, exact: true }).click();
            await page.getByRole('button', {name: 'Retry', exact: true}).waitFor();
            await page.unroute(path);
            await page.getByRole('button', {name: 'Retry', exact: true}).click();
            await page.waitForSelector('text=3 Services | 4 Parts');
          }

          // Responsive width checks on all widths
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: [800,844,1024,980,768,720,900,1080][WIDTHS.indexOf(width)]! });
            await page.waitForTimeout(100);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
            assert.equal(overflow, false, `${b.name} horizontal overflow at width ${width}`);
            if (b.name === 'chromium' && width === 390) {
              await page.screenshot({ path: join(shotDir, '09-mobile-390.png'), fullPage: false });
            }
          }

          assert.deepEqual(pageErrors, [], `${b.name} page errors: ${pageErrors.join('; ')}`);
          assert.deepEqual(serverErrors, [], `${b.name} server 5xx errors: ${serverErrors.join('; ')}`);
          await context.close();
        } finally {
          if (browser) await browser.close();
        }
      }
    } finally {
      if (server) await new Promise<void>(res => server!.close(() => res()));
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);

test(
  'Create Call customer-context returns structured addresses, billing/service defaults, and zoneName fallback',
  { skip: !canRun },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const branch = await prisma.branch.findFirstOrThrow({ orderBy: { id: 'asc' } });
    const role = await prisma.role.findFirstOrThrow({ where: { code: 'administrator' } });
    const suffix = Date.now().toString(36);
    const adminUser = await prisma.user.create({
      data: {
        login: `ctx.admin.${suffix}@example.com`,
        fullName: 'Context Admin',
        passwordHash: hashPassword('Pass#Ctx123'),
        disabled: false,
        isActive: true,
      },
    });
    await prisma.branchGrant.create({ data: { userId: adminUser.id, branchId: branch.id, roleId: role.id } });
    const cust = await prisma.customer.create({
      data: {
        branchId: branch.id,
        erpnextId: `CTX-CUST-${suffix}`,
        name: `Graphic Era Test ${suffix}`,
        status: 'Active',
        defaultBillingAddressId: `CTX-CUST-${suffix}-Billing`,
        createdBy: null,
        updatedBy: null,
      },
    });
    await prisma.customerAddress.create({
      data: {
        branchId: branch.id,
        customerId: cust.id,
        erpnextAddressId: `CTX-CUST-${suffix}-Billing`,
        addressTitle: `Graphic Era Test ${suffix}`,
        addressType: 'Billing',
        addressLine1: 'Bell Road, Clement Town',
        city: 'Dehradun',
        state: 'Uttarakhand',
        pincode: '248002',
        country: 'India',
        formattedAddress: 'Bell Road, Clement Town, Dehradun, Uttarakhand 248002',
        isPrimary: false,
        isShipping: false,
        disabled: false,
      },
    });
    await prisma.serviceZone.upsert({
      where: { branchId_zoneName: { branchId: branch.id, zoneName: 'Dehradun' } },
      create: { branchId: branch.id, zoneName: 'Dehradun', state: null, cities: [], isActive: true },
      update: { isActive: true },
    });

    const cust2 = await prisma.customer.create({
      data: {
        branchId: branch.id,
        erpnextId: `NOADDR-CUST-${suffix}`,
        name: `NoAddress Switch Co ${suffix}`,
        status: 'Active',
        createdBy: null,
        updatedBy: null,
      },
    });
    await prisma.site.create({
      data: {
        branchId: branch.id,
        customerId: cust.id,
        siteCode: `SITE-CTX-${suffix.slice(-4)}`,
        siteName: 'Billing - Dehradun',
        address: 'Bell Road, Clement Town',
        city: 'Dehradun',
        state: 'Uttarakhand',
        zipCode: '248002',
        zone: 'Dehradun',
        addressType: 'Billing',
        erpnextAddressId: `CTX-CUST-${suffix}-Billing`,
        status: 'Active',
      },
    });

    const attachDir = mkdtempSync(join(tmpdir(), 'hd-ctx-'));
    const env = loadEnv({
      ...process.env,
      NODE_ENV: 'test',
      DATABASE_URL: testDbUrl!,
      HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'z'.repeat(64),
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
    let server: import('node:http').Server | null = null;
    try {
      const loginRes = await request(app).post('/api/auth/login').send({
        login: `ctx.admin.${suffix}@example.com`,
        password: 'Pass#Ctx123',
      });
      assert.equal(loginRes.status, 200);
      const token = loginRes.body.token as string;
      const ctxRes = await request(app)
        .get(`/api/create-call/customer-context/${cust.id}`)
        .set({ Authorization: `Bearer ${token}`, 'x-branch-id': String(branch.id) });

      assert.equal(ctxRes.status, 200);
      assert.equal(ctxRes.body.addresses.length, 1);
      assert.equal(ctxRes.body.billingAddress.city, 'Dehradun');
      assert.equal(ctxRes.body.serviceAddress.city, 'Dehradun');
      assert.equal(ctxRes.body.serviceAddressSource, 'primary_fallback');
      assert.equal(ctxRes.body.recommendedZone, 'Dehradun');
      assert.equal(ctxRes.body.recommendedPlaceOfSupply, 'Uttarakhand');

      const chromePath = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ].find(p => existsSync(p));
      if (chromePath) {
        server = await new Promise<import('node:http').Server>(res => {
          const s = app.listen(0, '127.0.0.1', () => res(s));
        });
        const port = (server.address() as { port: number }).port;
        const browser = await chromium.launch({ executablePath: chromePath, headless: true });
        try {
          const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
          const pageErrors: string[] = [];
          const serverErrors: string[] = [];
          page.on('pageerror', err => pageErrors.push(err.message));
          page.on('response', r => { if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`); });

          await page.addInitScript(([t, b]) => {
            localStorage.setItem('helpdesk_auth_token', t);
            localStorage.setItem('helpdesk_active_branch', b);
          }, [token, String(branch.id)]);

          await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
          await page.click('[data-nav="new-call"]');
          await page.waitForSelector('text=Find the customer');
          await page.fill('#cc-company', `Graphic Era Test ${suffix}`);
          await page.press('#cc-company', 'Enter');
          await page.getByRole('button', { name: `Graphic Era Test ${suffix}`, exact: true }).click();

          const refreshRes = page.waitForResponse(r => r.url().includes('/fsm-data.json?refresh=1'));
          await page.getByRole('button', { name: 'Refresh Master Data', exact: true }).first().click();
          assert.equal((await refreshRes).status(), 200);

          // Select Graphic Era Test -> auto-populates addresses, Dehradun zone, Uttarakhand
          await page.click('#cc-company');
          await page.fill('#cc-company', `Graphic Era Test ${suffix}`);
          await page.click(`[role="option"]:has-text("Graphic Era Test ${suffix}")`);
          await page.waitForSelector('text=Billing - Dehradun');
          const svcVal = await page.locator('textarea').first().inputValue();
          assert.ok(svcVal.includes('Bell Road'), `Expected Bell Road in service address, got: ${svcVal}`);

          // Switch to customer with no addresses -> previous address cleared + missing-address banner shown
          await page.click('#cc-company');
          await page.fill('#cc-company', `NoAddress Switch Co ${suffix}`);
          await page.click(`[role="option"]:has-text("NoAddress Switch Co ${suffix}")`);
          await page.waitForSelector('text=No address configured in ERPNext for this customer');
          const clearedVal = await page.locator('textarea').first().inputValue();
          assert.equal(clearedVal, '', 'Previous customer address must be cleared on customer switch');

          // Verify Sites Billing Address + Location not configured badges
          await page.click('[data-nav="sites"]');
          await page.waitForSelector('text=Billing Address');
          await page.waitForSelector('text=Location not configured');

          // Verify Home Command Centre & Company Branding
          await page.click('[data-nav="today"]');
          await page.waitForSelector('text=Home Command Centre');
          await page.click('[data-nav="settings"]');
          await page.waitForSelector('text=Company & Branding');

          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflow, false, 'Expected no horizontal overflow');
          assert.deepEqual(pageErrors, []);
          assert.deepEqual(serverErrors, []);
        } finally {
          await browser.close();
        }
      }
    } finally {
      if (server) await new Promise<void>(res => server!.close(() => res()));
      await prisma.site.deleteMany({ where: { branchId: branch.id, customerId: cust.id } });
      await prisma.customerAddress.deleteMany({ where: { branchId: branch.id, customerId: cust.id } });
      await prisma.customer.deleteMany({ where: { id: { in: [cust.id, cust2.id] } } });
      await prisma.branchGrant.deleteMany({ where: { userId: adminUser.id } });
      await prisma.user.delete({ where: { id: adminUser.id } });
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);
