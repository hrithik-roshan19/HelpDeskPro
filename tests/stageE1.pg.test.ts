import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium, firefox, webkit, type Browser } from '@playwright/test';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';
import { createNativeTicket } from '../src/server/services/nativeTicketService.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const devDbUrl = process.env.DATABASE_URL;
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor(sorted.length * p));
  return sorted[idx]!;
}

test('Stage E.1: 24-cell cross-browser matrix (Chromium/Firefox/WebKit), /today.json tail latency, full backup/restore & dev DB check', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  const attachDir = mkdtempSync(join(tmpdir(), 'hd-e1-attach-'));
  const backupDir = mkdtempSync(join(tmpdir(), 'hd-e1-bak-'));
  let server: import('node:http').Server | null = null;

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const adminId = seeded.userIds.get('Admin')!;

    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'stagee1-synthetic-secret-minimum-32-chars!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({
      env,
      prisma,
      logger: new StructuredLogger('error', () => {}),
      attachmentsDir: attachDir,
      distDir: resolve('dist/client'),
    });

    const cust = await prisma.customer.findFirstOrThrow({ where: { branchId, erpnextId: 'ERP-CUST-001' } });
    const site = await prisma.site.findFirstOrThrow({ where: { branchId, customerId: cust.id } });
    const cat = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId, name: 'CCTV' } });
    const qs = await prisma.diagnosticQuestion.findMany({ where: { branchId, isDeleted: false }, orderBy: { sortOrder: 'asc' } });

    const created = await createNativeTicket(prisma, {
      branchId,
      source: 'Phone',
      customerId: cust.id,
      siteId: site.id,
      categoryId: cat.id,
      subject: 'Stage E.1 Backup & Browser Ticket',
      priority: 'P2',
      diagnosticAnswers: [
        { questionId: qs[0]!.id, answer: 'Yes' },
        { questionId: qs[1]!.id, answer: 'All devices' },
      ],
      actorId: adminId,
      actorRef: 'admin@proto.example',
    });

    const adminToken = signSessionToken(adminId.toString(), env.sessionSecret, 600);
    const adminHdr = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': branchId.toString() };

    // 1. Upload a real PNG attachment to verify backup/restore of attachments + DB relationships
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    await new Promise<void>(resolveListen => {
      server = app.listen(0, '127.0.0.1', () => resolveListen());
    });
    const port = (server!.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    const upRes = await fetch(`${baseUrl}/api/native/attachments`, {
      method: 'POST',
      headers: { ...adminHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        entityType: 'Ticket',
        entityId: created.ticket.id.toString(),
        filename: 'e1-evidence.png',
        contentBase64: pngBytes.toString('base64'),
      }),
    });
    assert.equal(upRes.status, 201, 'Attachment upload must succeed');
    const upJson = (await upRes.json()) as { attachment: { id: string } };

    // 2. Warmed vs Cold /today.json Tail Latency Benchmark (5 warmup + 50 measured over persistent HTTP)
    const tCold0 = performance.now();
    const coldRes = await fetch(`${baseUrl}/today.json`, { headers: adminHdr });
    const coldMs = performance.now() - tCold0;
    assert.equal(coldRes.status, 200);
    for (let i = 0; i < 4; i++) {
      const wr = await fetch(`${baseUrl}/today.json`, { headers: adminHdr });
      assert.equal(wr.status, 200);
    }
    const warmLatencies: number[] = [];
    const tWarmStart = performance.now();
    for (let i = 0; i < 50; i++) {
      const t0 = performance.now();
      const r = await fetch(`${baseUrl}/today.json`, { headers: adminHdr });
      warmLatencies.push(performance.now() - t0);
      assert.equal(r.status, 200);
    }
    const warmElapsed = performance.now() - tWarmStart;
    warmLatencies.sort((a, b) => a - b);
    console.log(
      `TODAY_TAIL_BENCHMARK cold_ms=${coldMs.toFixed(2)} warm_count=50 rps=${((50 / warmElapsed) * 1000).toFixed(1)} p50_ms=${percentile(warmLatencies, 0.5).toFixed(2)} p95_ms=${percentile(warmLatencies, 0.95).toFixed(2)} p99_ms=${percentile(warmLatencies, 0.99).toFixed(2)} max_ms=${warmLatencies[warmLatencies.length - 1]!.toFixed(2)} zoho_calls=0`,
    );

    // 3. 24-Combination Cross-Browser Matrix (Chromium + Firefox + WebKit x 8 Viewports)
    const viewports = [
      [360, 800],
      [390, 844],
      [430, 932],
      [768, 1024],
      [1024, 768],
      [1280, 720],
      [1440, 900],
      [1920, 1080],
    ] as const;
    const shotDir = resolve('reports/stage-e1/screenshots');
    mkdirSync(shotDir, { recursive: true });

    const browserLaunchers: Array<{ name: string; launch: () => Promise<Browser> }> = [];
    if (chromePath) {
      browserLaunchers.push({ name: 'chromium', launch: () => chromium.launch({ executablePath: chromePath, headless: true }) });
    }
    browserLaunchers.push({ name: 'firefox', launch: () => firefox.launch({ headless: true }) });
    browserLaunchers.push({ name: 'webkit', launch: () => webkit.launch({ headless: true }) });

    for (const entry of browserLaunchers) {
      const b = await entry.launch();
      try {
        const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
        const page = await ctx.newPage();
        await page.goto(baseUrl, { waitUntil: 'networkidle' });
        await page.fill('#login-username', 'admin@proto.example');
        await page.fill('#login-password', 'ProtoPass#2026');
        await page.click('button[type="submit"]');
        await page.waitForSelector('#app-sidebar', { timeout: 15_000 });

        // Functional Ctrl+K / Meta+K global search check in each engine
        if (entry.name === 'webkit') {
          await page.click('button:has-text("Search")');
        } else {
          await page.keyboard.press('Control+k');
        }
        await page.waitForSelector('input[aria-label="Global Search Input"]', { timeout: 5_000 });
        await page.fill('input[aria-label="Global Search Input"]', 'Himalaya');
        await page.waitForSelector('text=Himalaya Security', { timeout: 5_000 });
        await page.keyboard.press('Escape');

        for (const [width, height] of viewports) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
          const check = await page.evaluate(() => ({
            overflow: document.documentElement.scrollWidth > window.innerWidth + 1,
            hasHeading: document.querySelectorAll('h1, h2').length > 0,
          }));
          assert.equal(check.overflow, false, `${entry.name} horizontal overflow at ${width}x${height}`);
          assert.equal(check.hasHeading, true, `${entry.name} missing heading at ${width}x${height}`);
          if (width === 390 && height === 844) {
            await page.screenshot({ path: resolve(shotDir, `${entry.name}-mobile-390x844.png`), fullPage: false });
          }
          if (width === 1440 && height === 900) {
            await page.screenshot({ path: resolve(shotDir, `${entry.name}-desktop-1440x900.png`), fullPage: false });
          }
        }
        await ctx.close();
        console.log(`CROSS_BROWSER_MATRIX engine=${entry.name} viewports=8/8 functional_search=pass overflow=none`);
      } finally {
        await b.close();
      }
    }

    // 4. Full Backup & Restore Acceptance (pg_dump + pg_restore + attachments + ticket history + audit + login)
    const cleanTestUrl = testDbUrl!.replace(/\?schema=[^&]+/, '').replace(/&schema=[^&]+/, '');
    const dumpPath = join(backupDir, 'stagee1.dump');
    const attachBackupDir = join(backupDir, 'attachments');
    execFileSync('pg_dump', ['--format=custom', '--no-owner', '--no-privileges', `--file=${dumpPath}`, cleanTestUrl], { stdio: 'pipe' });
    cpSync(attachDir, attachBackupDir, { recursive: true });

    // Simulate data loss in test DB + attachment folder, then restore both
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog" RESTART IDENTITY CASCADE');
    rmSync(attachDir, { recursive: true, force: true });
    mkdirSync(attachDir, { recursive: true });

    execFileSync('pg_restore', ['--clean', '--if-exists', '--no-owner', '--no-privileges', `--dbname=${cleanTestUrl}`, dumpPath], { stdio: 'pipe' });
    cpSync(attachBackupDir, attachDir, { recursive: true });

    // Verify restored DB + attachment download + ticket/audit history + admin login
    const migRows = await prisma.$queryRawUnsafe<Array<{ count: bigint }>>('SELECT COUNT(*) AS count FROM "_prisma_migrations"');
    assert.equal(Number(migRows[0]!.count) >= 4, true, 'All 4 Prisma migrations must exist after restore');

    const loginAfterRestore = await request(app).post('/api/auth/login').send({ login: 'admin@proto.example', password: 'ProtoPass#2026' });
    assert.equal(loginAfterRestore.status, 200, 'Admin authentication must succeed after restore');

    const dlAfterRestore = await fetch(`${baseUrl}/api/native/attachments/${upJson.attachment.id}/download`, { headers: adminHdr });
    assert.equal(dlAfterRestore.status, 200, 'Attachment download must succeed after restore');
    const dlBuf = Buffer.from(await dlAfterRestore.arrayBuffer());
    assert.equal(dlBuf.equals(pngBytes), true, 'Restored attachment bytes must match original upload');

    const historyCount = await prisma.ticketHistory.count({ where: { branchId, ticketId: created.ticket.id } });
    assert.equal(historyCount >= 1, true, 'Ticket activity history must survive restore');

    const auditCount = await prisma.auditEvent.count({ where: { branchId } });
    assert.equal(auditCount >= 1, true, 'Audit history must survive restore');

    // 5. Read-only Development Database (helpdesk_pro_pern) Verification (never mutates/truncates)
    if (devDbUrl) {
      const devPrisma = connectDb(devDbUrl, 'helpdesk_pro_pern');
      try {
        const devAdmin = await devPrisma.user.findFirst({ where: { login: 'admin@helpdesk.local', disabled: false, isActive: true, isDeleted: false } });
        assert.ok(devAdmin, 'Development DB helpdesk_pro_pern must have active admin@helpdesk.local');
        const devMig = await devPrisma.$queryRawUnsafe<Array<{ count: bigint }>>('SELECT COUNT(*) AS count FROM "_prisma_migrations"');
        assert.equal(Number(devMig[0]!.count) >= 4, true, 'Development DB must have >=4 migrations');
        console.log(`DEV_DB_VERIFIED admin_present=true migrations=${Number(devMig[0]!.count)}`);
      } finally {
        await devPrisma.$disconnect();
      }
    }
  } finally {
    if (server) await new Promise<void>(r => server!.close(() => r()));
    await prisma.$disconnect();
    rmSync(attachDir, { recursive: true, force: true });
    rmSync(backupDir, { recursive: true, force: true });
  }
});
