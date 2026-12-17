import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && Boolean(chromePath) && distExists;

const MOJIBAKE_RE = /\u00E2\u20AC|\u00C3[\u0080-\u00BF\u20AC-\u2122]|\u00C2[\u0080-\u00BF\u00A0]|\uFFFD/;

test(
  'Zoho-free startup, UTF-8 encoding across pages, and collapsible sidebar persistence & RBAC',
  { skip: !canRun, timeout: 60_000 },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-uishell-'));
    const shotDir = resolve('reports/ui-polish/screenshots', process.env.UI_CAPTURE_STAGE ?? 'after');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    let browser: import('@playwright/test').Browser | null = null;

    try {
      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe(
          'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "RoleProfile", "AppSetting", "ChargeRate", "ServiceCall", "AppNotification", "PushSubscription" RESTART IDENTITY CASCADE',
        );
        await tx.tenant.create({ data: { id: 1n, code: 't-ui' } });
        await tx.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });

        await tx.branch.create({ data: { id: 2n, tenantId: 1n, code: 'BLR' } });
        const adminRole = await tx.role.create({ data: { code: 'administrator' } });
        const engRole = await tx.role.create({ data: { code: 'engineer' } });
        const wild = await tx.permission.create({ data: { code: '*' } });
        const ticketsRead = await tx.permission.create({ data: { code: 'tickets:read' } });
        await tx.rolePermission.createMany({
          data: [
            { roleId: adminRole.id, permissionId: wild.id },
            { roleId: engRole.id, permissionId: ticketsRead.id },
          ],
        });

        const adminUser = await tx.user.create({
          data: { login: 'admin.ui@example.com', passwordHash: hashPassword('Pass#Ui123'), disabled: false },
        });
        const engUser = await tx.user.create({
          data: { login: 'eng.ui@example.com', passwordHash: hashPassword('Pass#Ui123'), disabled: false },
        });
        await tx.branchGrant.createMany({
          data: [
            { branchId: 1n, userId: adminUser.id, roleId: adminRole.id },
            { branchId: 2n, userId: adminUser.id, roleId: adminRole.id },
            { branchId: 1n, userId: engUser.id, roleId: engRole.id },
          ],
        });
      }, { timeout: 20_000, maxWait: 10_000 });

      // Add a customer with 0 sites, 0 assets, 0 AMCs to match the reported case verbatim
      await prisma.customer.create({
        data: {
          branchId: 1n,
          erpnextId: 'CUST-ZERO-01',
          name: 'Zero Count Synthetic Co',
          customerGroup: 'Commercial',
          status: 'Active',
        },
      });

      await prisma.contract.create({ data: {
        branchId: 1n, kind: 'AMC', companyName: 'Synthetic Co', title: 'Synthetic contract',
        value: '48000.00', createdAtUtc: new Date(),
      } });

      // Zoho-independent env: no ZOHO_* env vars required
      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: 'z'.repeat(64),
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', () => {}),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });

      const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      assert.match((await page.request.get(baseUrl)).headers()['content-type'], /charset=utf-8/i);
      assert.equal(await page.locator('label[for="login-password"] span').evaluate(el => getComputedStyle(el).color), 'rgb(220, 38, 38)');
      await page.screenshot({ path: join(shotDir, 'login.png') });
      await page.fill('#login-username', 'admin.ui@example.com');
      await page.fill('#login-password', 'Pass#Ui123');
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-nav-group="Workspace"]');

      const branches = page.getByRole('combobox', { name: 'Active Branch' });
      assert.deepEqual((await branches.locator('option').allTextContents()).sort(), ['BLR', 'DHN']);
      await branches.selectOption('2');
      await branches.selectOption('1');
      await page.reload();
      await branches.waitFor();
      assert.equal(await branches.locator('option:checked').textContent(), 'DHN');

      // Verify Customers page encoding & exact "0 sites | 0 assets | 0 AMCs" string
      await page.click('[data-nav="customers"]');
      await page.waitForSelector('text=Zero Count Synthetic Co');
      await page.waitForSelector('text=0 sites | 0 assets | 0 AMCs');
      await page.screenshot({ path: join(shotDir, 'customers-clean.png') });

      for (const navId of ['customers', 'contacts', 'sites', 'assets', 'amc-contracts', 'native-tickets', 'planner', 'native-reports']) {
        await page.click(`[data-nav="${navId}"]`);
        await page.waitForTimeout(150);
        if (navId === 'amc-contracts') {
          await page.getByText('₹48,000.00').waitFor();
          await page.screenshot({ path: join(shotDir, 'amc-contracts.png') });
        }
        const bodyText = await page.evaluate(() => document.body.innerText);
        assert.equal(MOJIBAKE_RE.test(bodyText), false, `Mojibake detected on ${navId}`);
      }

      // Collapsible sidebar checks: expand/collapse + persistence + keyboard + active auto-expand
      await page.click('[data-nav="native-dashboard"]');
      const mastersBtn = page.locator('[data-nav-group="Masters"]');
      const workspaceBtn = page.locator('[data-nav-group="Workspace"]');
      assert.equal(await mastersBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(await workspaceBtn.getAttribute('aria-expanded'), 'true');

      await mastersBtn.click();
      assert.equal(await mastersBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('[data-nav="customers"]').count(), 0);
      assert.equal(await workspaceBtn.getAttribute('aria-expanded'), 'true');
      await page.screenshot({ path: join(shotDir, 'sidebar-collapsible.png') });

      // Keyboard toggle on Workforce
      const workforceBtn = page.locator('[data-nav-group="Workforce"]');
      await workforceBtn.focus();
      await page.keyboard.press('Enter');
      assert.equal(await workforceBtn.getAttribute('aria-expanded'), 'false');

      // Reload preserves collapsed state in localStorage
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('[data-nav-group="Masters"]');
      assert.equal(await page.locator('[data-nav-group="Masters"]').getAttribute('aria-expanded'), 'false');
      assert.equal(await page.locator('[data-nav-group="Workforce"]').getAttribute('aria-expanded'), 'false');

      // Navigating via Global Search to Customers auto-expands Masters
      await page.keyboard.press('Control+k');
      await page.waitForSelector('input[placeholder*="Search"]');
      await page.fill('input[placeholder*="Search"]', 'Zero Count');
      await page.waitForSelector('text=Zero Count Synthetic Co');
      await page.click('button:has-text("Zero Count Synthetic Co")');
      await page.waitForSelector('text=0 sites | 0 assets | 0 AMCs');
      assert.equal(await page.locator('[data-nav-group="Masters"]').getAttribute('aria-expanded'), 'true');

      // Mobile drawer screenshot
      await page.setViewportSize({ width: 390, height: 844 });
      await page.click('button[aria-label="Open navigation"]');
      await page.waitForTimeout(200);
      await page.screenshot({ path: join(shotDir, 'sidebar-mobile.png') });

      // Role-based section hiding for engineer
      await page.getByLabel('Account menu').click();
      await page.waitForSelector('button:has-text("Account settings")');
      await page.click('button:has-text("Sign out")');
      await page.waitForSelector('#login-username');
      await page.fill('#login-username', 'eng.ui@example.com');
      await page.fill('#login-password', 'Pass#Ui123');
      await page.click('button[type="submit"]');
      await page.waitForSelector('[data-nav-group="Workspace"]');
      assert.equal(await page.locator('[data-nav-group="Masters"]').count(), 0);
      assert.equal(await page.locator('[data-nav-group="Workforce"]').count(), 0);
      assert.equal(await page.locator('[data-nav-group="Configuration"]').count(), 0);
      assert.deepEqual(await branches.locator('option').allTextContents(), ['DHN']);
      await context.close();
    } finally {
      if (browser) await browser.close();
      if (server) {
        server.close();
        server.closeAllConnections?.();
      }
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
