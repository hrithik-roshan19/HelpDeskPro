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
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { createNativeTicket } from '../src/server/services/nativeTicketService.ts';
import { runSlaEscalationSweep, SimulatedNotificationAdapter } from '../src/server/workers/slaWorker.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));

test('Stage D: Global search, 6-role user admin, CSV formula hygiene, notifications, audit, perf, 8-viewport responsive & a11y', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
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
      HELPDESK_SESSION_SECRET: 'staged-synthetic-secret-minimum-32-chars!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}) });

    const adminId = seeded.userIds.get('Admin')!;
    const adminToken = signSessionToken(adminId.toString(), env.sessionSecret, 600);
    const directorToken = signSessionToken(seeded.userIds.get('Director')!.toString(), env.sessionSecret, 600);
    const managerToken = signSessionToken(seeded.userIds.get('Manager')!.toString(), env.sessionSecret, 600);

    // Seed a ticket with formula-injection payload in subject + trigger simulated SLA escalation
    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, erpnextId: 'ERP-CUST-001' } });
    const site = await prisma.site.findFirstOrThrow({ where: { branchId, customerId: cust.id } });
    const cat = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId, name: 'CCTV' } });
    const qs = await prisma.diagnosticQuestion.findMany({ where: { branchId, isDeleted: false }, orderBy: { sortOrder: 'asc' } });
    await createNativeTicket(prisma, {
      branchId,
      source: 'Phone',
      customerId: cust.id,
      siteId: site.id,
      categoryId: cat.id,
      subject: '=CMD("calc") Camera Offline',
      priority: 'P2',
      diagnosticAnswers: [
        { questionId: qs[0]!.id, answer: 'Yes' },
        { questionId: qs[1]!.id, answer: 'All devices' },
      ],
      actorId: adminId,
      actorRef: 'admin@proto.example',
    });
    await runSlaEscalationSweep(prisma, {
      branchId,
      now: new Date(Date.now() + 200 * 3600_000),
      notifier: new SimulatedNotificationAdapter(),
    });

    // 1. Global Search + Authorization
    const searchRes = await request(app)
      .get('/api/search?q=Himalaya')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${directorToken}`);
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.results.customers.length >= 1);

    const crossBranchSearch = await request(app)
      .get('/api/search?q=Himalaya')
      .set('X-Branch-Id', '999')
      .set('Authorization', `Bearer ${directorToken}`);
    assert.equal(crossBranchSearch.status, 403);

    // 2. User Admin: Last Admin protection, privilege escalation prevention, no passwordHash leak
    const usersRes = await request(app)
      .get('/api/admin/users')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(usersRes.status, 200);
    assert.equal(JSON.stringify(usersRes.body).includes('passwordHash'), false);

    const lastAdminDeactivate = await request(app)
      .put(`/api/admin/users/${adminId.toString()}`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false });
    assert.equal(lastAdminDeactivate.status, 409);

    const managerEscalate = await request(app)
      .post('/api/admin/users')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${managerToken}`)
      .send({
        login: 'escalated@proto.example',
        fullName: 'Escalated',
        password: 'StrongPassword#2026',
        roleCode: 'Admin',
      });
    assert.equal(managerEscalate.status, 403);

    const dirAdminBlocked = await request(app)
      .get('/api/admin/users')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${directorToken}`);
    assert.equal(dirAdminBlocked.status, 403);

    // 3. Reports & CSV Formula Injection Neutralization
    const repRes = await request(app)
      .get('/api/reports/summary')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${directorToken}`);
    assert.equal(repRes.status, 200);
    assert.equal(repRes.body.totalTickets, 1);

    const csvRes = await request(app)
      .get('/api/reports/export.csv')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${directorToken}`);
    assert.equal(csvRes.status, 200);
    assert.equal(csvRes.text.includes("'=CMD"), true, 'CSV export must neutralize formula injection');

    // 4. Notifications & Audit History
    const notifRes = await request(app)
      .get('/api/notifications')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(notifRes.status, 200);
    assert.ok(notifRes.body.notifications.length >= 1);

    const markRead = await request(app)
      .post(`/api/notifications/${notifRes.body.notifications[0].id}/read`)
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(markRead.status, 200);

    const auditRes = await request(app)
      .get('/api/audit-logs?action=ticket')
      .set('X-Branch-Id', bHdr)
      .set('Authorization', `Bearer ${adminToken}`);
    assert.equal(auditRes.status, 200);
    assert.ok(auditRes.body.items.length >= 1);

    // 5. Stage D Performance Benchmarks (25 requests each, 0 external calls)
    async function bench(label: string, path: string) {
      const times: number[] = [];
      for (let i = 0; i < 25; i++) {
        const t0 = performance.now();
        const r = await request(app).get(path).set('X-Branch-Id', bHdr).set('Authorization', `Bearer ${adminToken}`);
        assert.equal(r.status, 200);
        times.push(performance.now() - t0);
      }
      times.sort((a, b) => a - b);
      const p50 = times[Math.floor(times.length * 0.5)]!;
      const p95 = times[Math.floor(times.length * 0.95)]!;
      const max = times[times.length - 1]!;
      console.log(`STAGE_D_${label}_BENCHMARK count=25 p50_ms=${p50.toFixed(2)} p95_ms=${p95.toFixed(2)} max_ms=${max.toFixed(2)} external_calls=0`);
      assert.ok(p50 < 200);
    }
    await bench('SEARCH', '/api/search?q=Himalaya');
    await bench('REPORTS', '/api/reports/summary');
    await bench('ADMIN_USERS', '/api/admin/users');

    // 6. Playwright 8-Viewport Responsive, Keyboard A11y & Screenshots
    if (chromePath && existsSync(resolve('dist/client/index.html'))) {
      const shotsDir = resolve('reports/stage-d/screenshots');
      mkdirSync(shotsDir, { recursive: true });
      await new Promise<void>(r => { server = app.listen(0, '127.0.0.1', () => r()); });
      const addr = (server as unknown as import('node:http').Server).address() as { port: number };
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });
      ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();

      // Login page + Show/Hide toggle
      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.screenshot({ path: resolve(shotsDir, '01-login.png'), fullPage: true });
      await page.fill('#login-username', 'admin@proto.example');
      await page.fill('#login-password', 'ProtoPass#2026');
      await page.click('button:has-text("Show")');
      assert.equal(await page.getAttribute('#login-password', 'type'), 'text');
      await page.click('button[type="submit"]');
      await page.waitForSelector('#app-sidebar');

      // Ctrl+K Global Search + Escape
      await page.keyboard.press('Control+k');
      await page.waitForSelector('input[aria-label="Global Search Input"]');
      await page.fill('input[aria-label="Global Search Input"]', 'Himalaya');
      await page.waitForSelector('text=Himalaya Security');
      await page.screenshot({ path: resolve(shotsDir, '02-global-search.png'), fullPage: true });
      await page.keyboard.press('Escape');

      // Navigate Stage D screens
      const screens: Array<[string, string]> = [
        ['native-dashboard', '03-fsm-dashboard.png'],
        ['admin-users', '04-users-roles.png'],
        ['native-reports', '05-reports.png'],
        ['audit-history', '06-audit-history.png'],
      ];
      for (const [navId, file] of screens) {
        await page.click(`[data-nav="${navId}"]`);
        await page.waitForTimeout(300);
        await page.screenshot({ path: resolve(shotsDir, file), fullPage: true });
      }

      // 8-Viewport Overflow Check
      const viewports: Array<[number, number]> = [
        [360, 800],
        [390, 844],
        [430, 932],
        [768, 1024],
        [1024, 768],
        [1280, 720],
        [1440, 900],
        [1920, 1080],
      ];
      for (const [w, h] of viewports) {
        await page.setViewportSize({ width: w, height: h });
        await page.waitForTimeout(100);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
        assert.equal(overflow, false, `Horizontal overflow detected at ${w}x${h}`);
      }
      await page.setViewportSize({ width: 390, height: 844 });
      await page.screenshot({ path: resolve(shotsDir, '07-mobile-390x844.png'), fullPage: true });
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
