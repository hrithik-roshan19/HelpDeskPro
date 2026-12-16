import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit } from '@playwright/test';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';

const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

const VIEWPORTS = [
  { width: 360, height: 800, name: 'mobile-360' },
  { width: 390, height: 844, name: 'mobile-390' },
  { width: 430, height: 932, name: 'mobile-430' },
  { width: 768, height: 1024, name: 'tablet-768' },
  { width: 960, height: 980, name: 'desktop-960' },
  { width: 1024, height: 768, name: 'desktop-1024' },
  { width: 1280, height: 720, name: 'desktop-1280' },
  { width: 1366, height: 768, name: 'desktop-1366' },
  { width: 1440, height: 900, name: 'desktop-1440' },
  { width: 1920, height: 1080, name: 'desktop-1920' },
];

const NINE_STATUSES = [
  'New',
  'Acknowledged',
  'In Progress',
  'Visit Required',
  'On Hold: Customer',
  'On Hold: Material',
  'Resolved',
  'Closed',
  'Cancelled',
];

async function assertLayoutInvariants(page: import('@playwright/test').Page, width: number, expectCollapsedDesktop: boolean) {
  const metrics = await page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth > window.innerWidth;
    const aside = document.getElementById('app-sidebar');
    const main = document.querySelector('main');
    const h1 = document.querySelector('header h1');
    const asideRect = aside?.getBoundingClientRect();
    const mainRect = main?.getBoundingClientRect();
    const h1Rect = h1?.getBoundingClientRect();
    const collapsedAttr = aside?.getAttribute('data-collapsed') === 'true';
    const navLabelCount = document.querySelectorAll('#app-sidebar .nav-label').length;
    const navIconCount = document.querySelectorAll('#app-sidebar [data-nav] svg').length;
    const toggleBtn = document.querySelector('button[aria-label="Toggle sidebar"]');
    const toggleVisible = toggleBtn ? getComputedStyle(toggleBtn).display !== 'none' : false;
    const branchSel = document.querySelector('select[aria-label="Active Branch"]') as HTMLSelectElement | null;
    const branchText = branchSel?.selectedOptions?.[0]?.textContent?.trim() ?? '';
    const cards = [...document.querySelectorAll('main .hd-card')].map(c => {
      const r = c.getBoundingClientRect();
      return { left: r.left, right: r.right, width: r.width };
    });
    return {
      innerWidth: window.innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      docOverflow,
      asideRect: asideRect ? { left: asideRect.left, right: asideRect.right, width: asideRect.width } : null,
      mainRect: mainRect ? { left: mainRect.left, right: mainRect.right, width: mainRect.width } : null,
      h1Rect: h1Rect ? { left: h1Rect.left, right: h1Rect.right } : null,
      collapsedAttr,
      navLabelCount,
      navIconCount,
      toggleVisible,
      branchText,
      cards,
    };
  });

  assert.equal(metrics.docOverflow, false, `Horizontal overflow at width=${width}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`);
  assert.ok(metrics.branchText.length > 0, `Active Branch dropdown must not be blank at width=${width}`);

  if (width >= 768) {
    assert.equal(metrics.toggleVisible, true, `Sidebar toggle must be visible at width=${width}`);
    assert.ok(metrics.asideRect && metrics.mainRect && metrics.h1Rect);
    assert.ok(metrics.asideRect.right <= metrics.mainRect.left + 1, `Sidebar overlaps main at width=${width}`);
    assert.ok(metrics.h1Rect.left >= metrics.asideRect.right - 1, `Header title overlaps sidebar at width=${width}`);
    if (expectCollapsedDesktop) {
      assert.equal(metrics.collapsedAttr, true);
      assert.ok(metrics.asideRect.width <= 72, `Collapsed sidebar width too wide: ${metrics.asideRect.width}`);
      assert.equal(metrics.navLabelCount, 0, 'Nav labels must be completely hidden in collapsed mode');
      assert.ok(metrics.navIconCount >= 10, 'Nav SVG icons must be visible in collapsed mode');
    } else {
      assert.equal(metrics.collapsedAttr, false);
      assert.ok(metrics.asideRect.width >= 245 && metrics.asideRect.width <= 275);
      assert.ok(metrics.navLabelCount >= 10, 'Nav labels must be visible in expanded mode');
    }
  } else {
    assert.equal(metrics.toggleVisible, false, `Desktop sidebar toggle must be hidden on mobile width=${width}`);
  }

  for (const c of metrics.cards) {
    assert.ok(c.right <= metrics.innerWidth + 2, `Card overflows viewport at width=${width}: right=${c.right}`);
  }
}

test(
  'Responsive Layout, Collapsed Icon Sidebar, Multi-Viewport (360..1920), Cross-Browser & Zoom Verification',
  { skip: !canRun, timeout: 120_000 },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-uilayout-'));
    const shotDir = resolve('reports/ui-repair/screenshots/after');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    const browsers: import('@playwright/test').Browser[] = [];

    try {
      await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
      const seeded = await seedStageBPrototypeDefaults(prisma);
      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: 'u'.repeat(64),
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
      const tok = signSessionToken(seeded.userIds.get('Admin')!.toString(), env.sessionSecret);

      const chromePath = [
        'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
        'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      ].find(p => existsSync(p));

      for (const [engineName, launcher] of [['chromium', chromium], ['firefox', firefox], ['webkit', webkit]] as const) {
        const browser = await launcher.launch({
          ...(engineName === 'chromium' && chromePath ? { executablePath: chromePath } : {}),
          headless: true,
        });
        browsers.push(browser);
        const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
        const page = await ctx.newPage();
        await page.addInitScript(([t, b]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', b);
        }, [tok, seeded.branchId.toString()]);

        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.waitForSelector('[data-nav="native-dashboard"]');
        await page.click('[data-nav="native-dashboard"]');
        await page.waitForSelector('text=9-Status Breakdown');

        // Verify all 9 ticket statuses are visible
        for (const st of NINE_STATUSES) {
          await page.getByText(st, { exact: true }).waitFor();
        }

        // Check all 10 viewports in expanded mode
        for (const vp of VIEWPORTS) {
          await page.setViewportSize({ width: vp.width, height: vp.height });
          await page.waitForTimeout(120);
          await assertLayoutInvariants(page, vp.width, false);
          if (engineName === 'chromium') {
            if (vp.width === 1440) await page.screenshot({ path: join(shotDir, 'dashboard-expanded.png') });
            if (vp.width === 960) await page.screenshot({ path: join(shotDir, 'dashboard-960x980.png') });
            if (vp.width === 768) await page.screenshot({ path: join(shotDir, 'dashboard-tablet.png') });
            if (vp.width === 390) await page.screenshot({ path: join(shotDir, 'dashboard-mobile.png') });
          }
        }

        // Mobile drawer open/close & body scroll lock at 390x844
        await page.setViewportSize({ width: 390, height: 844 });
        await page.click('button[aria-label="Open navigation"]');
        await page.waitForTimeout(220);
        assert.equal(await page.evaluate(() => document.body.style.overflow), 'hidden');
        if (engineName === 'chromium') {
          await page.screenshot({ path: join(shotDir, 'mobile-drawer.png') });
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
        assert.equal(await page.evaluate(() => document.body.style.overflow), '');

        // Desktop collapsed mode + persistence across reload + zoom (100%, 125%, 150%)
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.click('button[aria-label="Toggle sidebar"]');
        await page.waitForFunction(() => {
          const sidebar = document.querySelector('#app-sidebar[data-collapsed="true"]');
          return sidebar && sidebar.getBoundingClientRect().width <= 72;
        });
        await assertLayoutInvariants(page, 1440, true);
        if (engineName === 'chromium') {
          await page.screenshot({ path: join(shotDir, 'dashboard-collapsed.png') });
        }

        await page.reload({ waitUntil: 'networkidle' });
        await page.waitForSelector('#app-sidebar[data-collapsed="true"]');
        await assertLayoutInvariants(page, 1440, true);

        // Verify mobile drawer still shows full labels even when desktop collapsed is persisted!
        await page.setViewportSize({ width: 390, height: 844 });
        await page.click('button[aria-label="Open navigation"]');
        await page.waitForTimeout(220);
        assert.ok((await page.locator('#app-sidebar .nav-label').count()) >= 10, 'Mobile drawer must show full labels even when desktop is collapsed');
        await page.keyboard.press('Escape');

        if (engineName === 'chromium') {
          await page.setViewportSize({ width: 1440, height: 900 });
          await page.click('button[aria-label="Toggle sidebar"]'); // back to expanded
          for (const zoom of [1, 1.25, 1.5]) {
            await page.evaluate(z => { (document.documentElement.style as unknown as { zoom: string }).zoom = String(z); }, zoom);
            await page.waitForTimeout(100);
            assert.equal(
              await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2),
              true,
              `Overflow at zoom=${zoom}`,
            );
          }
          await page.evaluate(() => { (document.documentElement.style as unknown as { zoom: string }).zoom = '1'; });

          // Capture key module screenshots
          for (const [navId, file] of [
            ['customers', 'customers.png'],
            ['assets', 'assets-quicksite.png'],
            ['service-zones', 'zone-master.png'],
            ['live-map', 'live-map.png'],
            ['integrations', 'erpnext-status.png'],
          ] as const) {
            await page.click(`[data-nav="${navId}"]`);
            await page.waitForTimeout(300);
            await assertLayoutInvariants(page, 1440, false);
            await page.screenshot({ path: join(shotDir, file) });
          }
        }

        await ctx.close();
      }
    } finally {
      for (const b of browsers) await b.close();
      if (server) {
        server.close();
        server.closeAllConnections?.();
      }
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
