import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedRbacRoles, seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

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

test('Dev Auth & Vite Proxy: admin@helpdesk.local login, session persistence, logout, invalid/disabled rejection, and Stage B navigation', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  // Verify Vite proxy targets PORT (3001) rather than stale 3000
  const viteCfg = readFileSync(resolve('vite.config.ts'), 'utf8');
  assert.equal(viteCfg.includes('http://127.0.0.1:3000'), false, 'vite.config.ts must not hardcode port 3000');
  assert.equal(viteCfg.includes('apiTarget'), true);

  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;
  let ctx: import('@playwright/test').BrowserContext | null = null;

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
    // Exercise the development seed policy on the isolated database before fixtures.
    const configOnly = await seedStageBPrototypeDefaults(prisma, { includeDemoData: false });
    assert.equal(configOnly.userIds.size, 0);
    assert.equal(await prisma.user.count(), 0);
    assert.equal(await prisma.customer.count(), 0);
    assert.equal(await prisma.engineer.count(), 0);
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const roleIds = await seedRbacRoles(prisma);

    // Ephemeral test password generated at runtime (never hardcoded)
    const runtimeSecret = `DevTest#${randomBytes(8).toString('hex')}`;
    const devAdmin = await prisma.user.create({
      data: {
        login: 'admin@helpdesk.local',
        passwordHash: hashPassword(runtimeSecret),
        disabled: false,
        fullName: 'Development Administrator',
        isActive: true,
        isDeleted: false,
      },
    });
    await prisma.branchGrant.create({
      data: { branchId: seeded.branchId, userId: devAdmin.id, roleId: roleIds.get('Admin')! },
    });

    const disabledUser = await prisma.user.create({
      data: {
        login: 'disabled.dev@helpdesk.local',
        passwordHash: hashPassword(runtimeSecret),
        disabled: true,
        isActive: false,
        isDeleted: false,
      },
    });
    await prisma.branchGrant.create({
      data: { branchId: seeded.branchId, userId: disabledUser.id, roleId: roleIds.get('Support Agent')! },
    });

    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'dev-auth-test-secret-minimum-32-chars!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}) });

    // API rejection checks
    const badCreds = await request(app)
      .post('/api/auth/login')
      .send({ login: 'admin@helpdesk.local', password: 'WrongPassword#999' });
    assert.equal(badCreds.status, 401);

    const disabledLogin = await request(app)
      .post('/api/auth/login')
      .send({ login: 'disabled.dev@helpdesk.local', password: runtimeSecret });
    assert.equal(disabledLogin.status, 401);

    if (chromePath && existsSync(resolve('dist/client/index.html'))) {
      await new Promise<void>(r => { server = app.listen(0, '127.0.0.1', () => r()); });
      const addr = (server as unknown as import('node:http').Server).address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });
      ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();

      // 1. Invalid password rejected in UI
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.fill('#login-username', 'admin@helpdesk.local');
      await page.fill('input[type="password"]', 'WrongPassword#999');
      await page.click('button[type="submit"]');
      await page.waitForSelector('text=Invalid login or disabled account');

      // 2. Disabled account rejected in UI
      await page.fill('#login-username', 'disabled.dev@helpdesk.local');
      await page.fill('input[type="password"]', runtimeSecret);
      await page.click('button[type="submit"]');
      await page.waitForSelector('text=Invalid login or disabled account');

      // 3. Valid login -> Dashboard & Stage B master pages
      await page.fill('#login-username', 'admin@helpdesk.local');
      await page.fill('input[type="password"]', runtimeSecret);
      await page.click('button[type="submit"]');
      await page.waitForSelector('#app-sidebar');

      await page.click('[data-nav="native-dashboard"]');
      await page.waitForSelector('text=9-Status Breakdown');

      await page.click('[data-nav="customers"]');
      await page.waitForSelector('text=Himalaya Security');

      await page.click('[data-nav="sites"]');
      await page.waitForSelector('text=SITE-0001');

      await page.click('[data-nav="assets"]');
      await page.waitForSelector('text=AST-00001');

      // 4. Session persists across page refresh
      await page.reload({ waitUntil: 'networkidle' });
      await page.waitForSelector('#app-sidebar');

      // 5. Logout works cleanly
      await page.getByLabel('Account menu').click();
      const logoutBtn = page.locator('button:has-text("Sign out"), button:has-text("Logout")').first();
      await logoutBtn.click();
      await page.waitForSelector('#login-username');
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
  }
});
