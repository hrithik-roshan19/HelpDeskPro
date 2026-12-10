import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && Boolean(chromePath) && distExists;

test('Phase 2 UI Browser Verification & Screenshots (Dispatch, Calendar, Kanban, Calls, Rate Card)', {
  skip: canRun ? false : 'Requires helpdesk_pro_pern_test, Chrome/Edge, and built dist/client',
  timeout: 60_000,
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;
  let context: import('@playwright/test').BrowserContext | null = null;

  try {
    const screenshotsDir = resolve('reports/phase2/screenshots');
    mkdirSync(screenshotsDir, { recursive: true });

    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "RoleProfile", "AppSetting", "ChargeRate", "ServiceCall", "AppNotification", "PushSubscription" RESTART IDENTITY CASCADE',
    );
    await prisma.appSetting.upsert({
      where: { key: 'default_tax_rate' },
      create: { key: 'default_tax_rate', value: '18' },
      update: { value: '18' },
    });
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const customer = await prisma.customer.findFirstOrThrow({ where: { branchId } });
    const site = await prisma.site.findFirstOrThrow({ where: { branchId, customerId: customer.id } });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId } });

    await prisma.chargeRate.create({
      data: { branchId, lineType: 'Labour', name: 'Standard Visit', unit: 'per visit', rate: '1000.00', isActive: true },
    });
    await prisma.serviceCall.create({
      data: {
        branchId,
        callNo: 'CALL-2612-0001',
        callType: 'Preventive Maintenance',
        customerId: customer.id,
        siteId: site.id,
        categoryId: category.id,
        subject: 'Quarterly CCTV & Access Control PM',
        priority: 'P2',
        coverage: 'AMC',
        status: 'Scheduled',
        scheduledDate: new Date(),
        slotStart: '10:00',
        slotEnd: '12:00',
        chargeType: 'Free (AMC)',
        taxRate: '18.00',
        estimatedTotal: '0.00',
      },
    });

    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'phase2-browser-secret-minimum-32-chars!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}), distDir: resolve('dist/client') });
    await new Promise<void>(resolveListen => {
      server = app.listen(0, '127.0.0.1', () => resolveListen());
    });
    const port = (server!.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    browser = await chromium.launch({ executablePath: chromePath, headless: true });
    context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.fill('#login-username', 'admin@proto.example');
    await page.fill('#login-password', 'ProtoPass#2026');
    await page.click('button[type="submit"]');
    await page.waitForSelector('#app-sidebar', { timeout: 10000 });
    await page.waitForSelector('text=Call planner', { timeout: 10000 });

    await page.click('text=Call planner');
    await page.waitForSelector('text=Service Calls, Dispatch & Billing (Phase 2)', { timeout: 10000 });
    await page.waitForSelector('text=Engineer Capacity', { timeout: 10000 });
    await page.screenshot({ path: resolve(screenshotsDir, '01-dispatch-board.png'), fullPage: true });

    await page.click('button:has-text("Calendar")');
    await page.waitForSelector('text=CALL-2612-0001', { timeout: 10000 });
    await page.screenshot({ path: resolve(screenshotsDir, '02-calendar-planner.png'), fullPage: true });

    await page.click('button:has-text("Kanban")');
    await page.waitForSelector('text=Pending Assignment', { timeout: 10000 });
    await page.screenshot({ path: resolve(screenshotsDir, '03-kanban-board.png'), fullPage: true });

    await page.click('button:has-text("Service Calls & Billing")');
    await page.waitForSelector('text=CALL-2612-0001', { timeout: 10000 });
    await page.screenshot({ path: resolve(screenshotsDir, '04-service-calls-billing.png'), fullPage: true });

    await page.click('button:has-text("Rate Card & GST")');
    await page.waitForSelector('text=Standard Visit', { timeout: 10000 });
    await page.screenshot({ path: resolve(screenshotsDir, '05-rate-card-gst.png'), fullPage: true });

    assert.equal(pageErrors.length, 0, `Unexpected page errors: ${pageErrors.join('; ')}`);
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (server) {
      const srv = server as import('node:http').Server;
      srv.closeAllConnections?.();
      await new Promise<void>(r => srv.close(() => r()));
    }
    await prisma.$disconnect();
  }
});
