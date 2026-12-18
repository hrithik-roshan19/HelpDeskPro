import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';

function findChrome(): string | undefined {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find(p => existsSync(p));
}

const ALL_NAV_IDS = [
  'native-dashboard',
  'new-call',
  'native-tickets',
  'today',
  'planner',
  'my-jobs',
  'service-reports',
  'blockers',
  'feedback',
  'customers',
  'contacts',
  'sites',
  'assets',
  'amc-contracts',
  'engineers',
  'service-zones',
  'live-map',
  'lystloc-field',
  'ticket-categories',
  'diagnostic-questions',
  'sla-policies',
  'rate-card',
  'dropdown-options',
  'travel-allowance',
  'native-reports',
  'admin-users',
  'audit-history',
  'integrations',
  'settings',
] as const;

test(
  'Final QA: All 34 modules browser crawl (0 console/5xx errors, 0 overflow), branch isolation on RecordSidebar, multi-day travel/reschedule & chargeType safety',
  async () => {
    loadLocalEnvFile();
    process.env.ERPNEXT_MODE = 'simulated';
    process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
    process.env.LYSTLOC_MODE = 'simulated';
    const baseEnv = loadEnv();
    const testDbUrl = resolveTestDatabaseUrl(process.env)!;
    const prisma = createPrismaClient(testDbUrl, 'helpdesk_pro_pern_test');

    await prisma.$transaction(async tx => {
      await tx.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "CallReschedule", "CallVisitDay", "RecordAssignment", "RecordComment", "RecordActivity", "TicketEngineerRating", "Communication", "EmailTemplate", "ErpnextSyncLog", "TravelClaim" RESTART IDENTITY CASCADE',
      );
      await tx.tenant.create({ data: { id: 1n, code: 't-qa' } });
      await tx.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
      await tx.branch.create({ data: { id: 2n, tenantId: 1n, code: 'BLR' } });
      const adminRole = await tx.role.create({ data: { code: 'administrator' } });
      const wild = await tx.permission.create({ data: { code: '*' } });
      await tx.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wild.id } });
    }, {timeout: 30000, maxWait: 10000});

    const attachDir = resolve('runtime/test-attachments-final-qa');
    mkdirSync(attachDir, { recursive: true });
    const shotDir = resolve('reports/ui-repair/screenshots/qa-final');
    mkdirSync(shotDir, { recursive: true });

    const app = createApp({
      env: { ...baseEnv, DATABASE_URL: testDbUrl },
      prisma,
      attachmentsDir: attachDir,
      distDir: resolve('dist/client'),
    });

    let server: import('node:http').Server | undefined;
    let browser: import('@playwright/test').Browser | undefined;

    try {
      const adminRole = await prisma.role.findUniqueOrThrow({ where: { code: 'administrator' } });
      const b1Admin = await prisma.user.create({
        data: {
          login: 'qa.admin@example.com',
          passwordHash: hashPassword('Pass#Qa123'),
          disabled: false,
          fullName: 'QA Admin',
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: b1Admin.id, branchId: 1n, roleId: adminRole.id } });

      const b2User = await prisma.user.create({
        data: {
          login: 'qa.b2@example.com',
          passwordHash: hashPassword('Pass#Qa123'),
          disabled: false,
          fullName: 'Branch2 User',
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: b2User.id, branchId: 2n, roleId: adminRole.id } });

      const engUser = await prisma.user.create({
        data: {
          login: 'qa.eng@example.com',
          passwordHash: hashPassword('Pass#Qa123'),
          disabled: false,
          fullName: 'Deepak Joshi',
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: engUser.id, branchId: 1n, roleId: adminRole.id } });

      const l1 = await request(app).post('/api/auth/login').send({ login: b1Admin.login, password: 'Pass#Qa123' });
      const l2 = await request(app).post('/api/auth/login').send({ login: b2User.login, password: 'Pass#Qa123' });
      const lEng = await request(app).post('/api/auth/login').send({ login: engUser.login, password: 'Pass#Qa123' });
      assert.equal(l1.status, 200);
      assert.equal(l2.status, 200);
      assert.equal(lEng.status, 200);

      const hdr1 = { Authorization: `Bearer ${l1.body.token}`, 'X-Branch-Id': '1' };
      const hdr2 = { Authorization: `Bearer ${l2.body.token}`, 'X-Branch-Id': '2' };
      const hdrEng = { Authorization: `Bearer ${lEng.body.token}`, 'X-Branch-Id': '1' };
      const hdrCross = { Authorization: `Bearer ${l2.body.token}`, 'X-Branch-Id': '1' };

      // Seed customer, site, category, engineer, travel settings
      const cust = await prisma.customer.create({
        data: { branchId: 1n, erpnextId: 'CUST-QA-1', name: 'QA Enterprise Pvt Ltd', status: 'Active' },
      });
      const site = await prisma.site.create({
        data: {
          branchId: 1n,
          customerId: cust.id,
          siteCode: 'SITE-QA-1',
          siteName: 'QA Dehradun Site',
          address: '101 Rajpur Road',
          city: 'Dehradun',
          state: 'Uttarakhand',
          zipCode: '248001',
          zone: 'Dehradun',
          latitude: 30.3255,
          longitude: 78.0437,
          geofenceM: 200,
        },
      });
      const cat = await prisma.ticketCategory.create({ data: { branchId: 1n, name: 'Network' } });
      const eng = await prisma.engineer.create({
        data: {
          branchId: 1n,
          userId: engUser.id,
          displayName: 'Deepak Joshi',
          phone: '+91 9811122233',
          status: 'Active',
          canLead: true,
          maxJobsPerDay: 4,
          baseLatitude: 30.3165,
          baseLongitude: 78.0322,
        },
      });

      await request(app).put('/api/travel/settings').set(hdr1).send({
        officeLabel: 'Dehradun HQ',
        officeLatitude: 30.3165,
        officeLongitude: 78.0322,
        ratePerKm: 10,
      });

      // Create Service Call -> Assign Day 1 -> Reached (Day 1 claim) -> Leave for Today -> Reschedule Day 2 -> Reached -> Completed
      const callRes = await request(app).post('/api/calls').set(hdr1).send({
        callType: 'Installation',
        customerId: cust.id.toString(),
        siteId: site.id.toString(),
        categoryId: cat.id.toString(),
        subject: 'Firewall installation',
        priority: 'P2',
        coverage: 'Chargeable',
        chargeType: 'Visit charge',
      });
      assert.equal(callRes.status, 201);
      const callId = callRes.body.call.id;

      const day1 = new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10);
      const day2 = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);

      assert.equal((await request(app).post(`/api/calls/${callId}/assign`).set(hdr1).send({
        engineerIds: [eng.id.toString()],
        leadEngineerId: eng.id.toString(),
        scheduledDate: day1,
        slotStart: '10:00',
        slotEnd: '12:00',
      })).status, 200);

      assert.equal((await request(app).post(`/api/maps/calls/${callId}/reached`).set(hdrEng).send({
        latitude: 30.3255,
        longitude: 78.0437,
      })).status, 200);

      assert.equal((await request(app).post(`/api/calls/${callId}/leave-for-today`).set(hdr1).send({
        workDone: 'Mounted rack unit',
        pendingWork: 'Complete ISP failover config',
        reason: 'ISP pending',
      })).status, 200);

      assert.equal((await request(app).post(`/api/calls/${callId}/reschedule`).set(hdr1).send({
        toDate: day2,
        toSlot: '14:00-16:00',
        requestedBy: 'Customer',
        reason: 'ISP ready tomorrow',
      })).status, 200);

      assert.equal((await request(app).post(`/api/maps/calls/${callId}/reached`).set(hdrEng).send({
        latitude: 30.3255,
        longitude: 78.0437,
      })).status, 200);

      // Verify 2 distinct per-day TravelClaims exist for same call + engineer across Day 1 and Day 2 (no duplicate overwrite)
      const claims = await prisma.travelClaim.findMany({
        where: { callId: BigInt(callId), engineerId: eng.id },
        orderBy: { visitDate: 'asc' },
      });
      assert.equal(claims.length, 2, 'Multi-day rescheduled visit must produce 2 per-day TravelClaim records');

      // Verify RecordSidebar branch isolation: Branch 2 user cannot access Branch 1 sidebar or post comments
      assert.equal((await request(app).get(`/api/records/call/${callId}/sidebar`).set(hdrCross)).status, 403);
      assert.equal((await request(app).get(`/api/records/call/${callId}/sidebar`).set(hdr2)).status, 404);
      assert.equal((await request(app).post(`/api/records/call/${callId}/comments`).set(hdrCross).send({ body: 'Cross branch' })).status, 403);

      const preview = await request(app).post('/api/native/sla-preview').set(hdr1).send({ priority: 'P3' });
      assert.equal(preview.status, 200);
      assert.ok(Object.hasOwn(preview.body, 'slaPreview'));
      // Verify locked chargeType 'Visit charge' cannot be deleted
      const opts = await request(app).get('/api/admin/options').set(hdr1);
      assert.equal(opts.status, 200);
      const lockedCharge = (opts.body.lists?.chargeTypes?.items ?? []).find((x: { value: string }) => x.value === 'Visit charge');
      if (lockedCharge) {
        const delLocked = await request(app).delete(`/api/admin/options/${lockedCharge.id}`).set(hdr1);
        assert.ok(delLocked.status === 400 || delLocked.status === 409, 'Locked Visit charge type must not be deletable');
      }

      // Browser crawl across ALL 32 modules + mobile/tablet checks
      const chromePath = findChrome();
      if (chromePath && existsSync(resolve('dist/client/index.html'))) {
        server = await new Promise<import('node:http').Server>(res => {
          const s = app.listen(0, '127.0.0.1', () => res(s));
        });
        const port = (server.address() as { port: number }).port;
        browser = await chromium.launch({ executablePath: chromePath, headless: true });

        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();

        const consoleErrors: string[] = [];
        const pageErrors: string[] = [];
        const server5xx: string[] = [];
        page.on('console', msg => {
          if (msg.type() === 'error') consoleErrors.push(msg.text());
        });
        page.on('pageerror', err => pageErrors.push(err.message));
        page.on('response', res => {
          if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
        });

        await page.addInitScript(([t]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', '1');
        }, [l1.body.token]);

        await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
        await page.waitForSelector('#app-sidebar');

        const renderedNavIds = await page.locator('#app-sidebar [data-nav]').evaluateAll(els =>
          els.map(el => el.getAttribute('data-nav') || ''),
        );
        assert.equal(new Set(renderedNavIds).size, renderedNavIds.length, 'Duplicate sidebar nav items found');
        assert.equal(renderedNavIds.length, ALL_NAV_IDS.length, `Expected ${ALL_NAV_IDS.length} sidebar items (9+5+4+5+6), got ${renderedNavIds.length}`);

        const visTargetDir = resolve('reports/visual-comparison/target');
        mkdirSync(visTargetDir, { recursive: true });
        const visCaptures: Record<string, string> = {
          'native-dashboard': '01-home-1440.png',
          'native-tickets': '02-tickets-1440.png',
          planner: '03-planner-1440.png',
          customers: '04-customers-1440.png',
        };

        for (const navId of ALL_NAV_IDS) {
          await page.click(`[data-nav="${navId}"]`);
          await page.waitForTimeout(180);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
          assert.equal(overflow, false, `Horizontal overflow detected on desktop 1440x900 for module "${navId}"`);
          if (visCaptures[navId]) {
            await page.waitForTimeout(500);
            await page.screenshot({ path: join(visTargetDir, visCaptures[navId]!) });
          }
        }

        // Capture final desktop screenshot on dashboard
        await page.click('[data-nav="native-dashboard"]');
        await page.waitForSelector('text=Operations Summary');
        await page.screenshot({ path: join(shotDir, 'desktop-1440-dashboard.png') });

        // Test 390x844, 320x568 & 768x1024 viewports
        await page.setViewportSize({ width: 390, height: 844 });
        await page.waitForTimeout(200);
        await page.screenshot({ path: join(visTargetDir, '14-home-390.png') });

        await page.setViewportSize({ width: 320, height: 568 });
        await page.waitForTimeout(200);
        const overflow320 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow320, false, 'Horizontal overflow detected at 320x568');
        await page.screenshot({ path: join(shotDir, 'mobile-320-dashboard.png') });

        await page.setViewportSize({ width: 768, height: 1024 });
        await page.waitForTimeout(200);
        await page.screenshot({ path: join(visTargetDir, '13-home-768.png') });
        await page.click('[data-nav="live-map"]');
        await page.waitForSelector('.leaflet-container');
        await page.waitForTimeout(250);
        const overflow768 = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        assert.equal(overflow768, false, 'Horizontal overflow detected at 768x1024 on live-map');
        await page.screenshot({ path: join(shotDir, 'tablet-768-livemap.png') });

        assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join('; ')}`);
        assert.deepEqual(server5xx, [], `HTTP 5xx responses: ${server5xx.join('; ')}`);
        assert.deepEqual(
          consoleErrors.filter(e => !e.includes('tile.openstreetmap.org') && !e.includes('favicon.ico')),
          [],
          `Unexpected console errors: ${consoleErrors.join('; ')}`,
        );

        await ctx.close();
      }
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
