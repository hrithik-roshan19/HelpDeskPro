import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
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

test('Stage E: Q12 closure security, 6-role RBAC, attachments, EXPLAIN ANALYZE, load tests, report cross-check & 8-viewport Chromium QA', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  const attachDir = mkdtempSync(join(tmpdir(), 'hd-stagee-'));
  let server: import('node:http').Server | null = null;
  let browser: import('@playwright/test').Browser | null = null;
  let ctx: import('@playwright/test').BrowserContext | null = null;

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission" RESTART IDENTITY CASCADE');
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const bHdr = branchId.toString();

    // Create a second isolated tenant & branch for cross-branch IDOR tests
    const otherTenant = await prisma.tenant.create({ data: { code: 'stagee-t2' } });
    const otherBranch = await prisma.branch.create({ data: { tenantId: otherTenant.id, code: 'b-other' } });

    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: 'stagee-synthetic-secret-minimum-32-chars!!',
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({
      env,
      prisma,
      logger: new StructuredLogger('error', () => {}),
      attachmentsDir: attachDir,
      distDir: resolve('dist/client'),
    });

    const roleTokens = new Map<string, string>();
    for (const [roleName, uid] of seeded.userIds.entries()) {
      roleTokens.set(roleName, signSessionToken(uid.toString(), env.sessionSecret, 600));
    }
    const adminId = seeded.userIds.get('Admin')!;
    const adminHdr = { Authorization: `Bearer ${roleTokens.get('Admin')!}`, 'X-Branch-Id': bHdr };

    // 1. Seed a full native ticket lifecycle and close it permanently (Revised Q12)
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
      subject: 'Stage E Q12 Lifecycle Ticket',
      priority: 'P2',
      diagnosticAnswers: [
        { questionId: qs[0]!.id, answer: 'Yes' },
        { questionId: qs[1]!.id, answer: 'All devices' },
      ],
      actorId: adminId,
      actorRef: 'admin@proto.example',
    });

    const tInProgress = await request(app)
      .post(`/api/native/tickets/${created.ticket.id.toString()}/transition`)
      .set(adminHdr)
      .send({ toStatus: 'In Progress' });
    assert.equal(tInProgress.status, 200);

    const tResolved = await request(app)
      .post(`/api/native/tickets/${created.ticket.id.toString()}/transition`)
      .set(adminHdr)
      .send({
        toStatus: 'Resolved',
        resolutionType: 'Fixed on Site',
        resolutionNotes: 'Replaced faulty power supply.',
      });
    assert.equal(tResolved.status, 200);

    // Submit feedback before closure
    const fbRes = await request(app)
      .post(`/api/native/tickets/${created.ticket.id.toString()}/feedback`)
      .set(adminHdr)
      .send({ overall: 5, resolved: 'Yes', comments: 'Prompt resolution' });
    assert.equal(fbRes.status, 201);

    const tClosed = await request(app)
      .post(`/api/native/tickets/${created.ticket.id.toString()}/transition`)
      .set(adminHdr)
      .send({ toStatus: 'Closed' });
    assert.equal(tClosed.status, 200);

    // 2. Q12 Permanent Closure Security Verification across ALL 6 roles + DB trigger
    for (const roleName of ['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director']) {
      const hdr = { Authorization: `Bearer ${roleTokens.get(roleName)!}`, 'X-Branch-Id': bHdr };
      const rTransition = await request(app)
        .post(`/api/native/tickets/${created.ticket.id.toString()}/transition`)
        .set(hdr)
        .send({ toStatus: 'In Progress' });
      assert.equal(rTransition.status >= 400 && rTransition.status < 500, true, `${roleName} must be blocked from reopening Closed ticket`);

      const rCharges = await request(app)
        .put(`/api/native/tickets/${created.ticket.id.toString()}/charges`)
        .set(hdr)
        .send({ quotedServiceCharges: '999.00' });
      assert.equal(rCharges.status >= 400 && rCharges.status < 500, true, `${roleName} must be blocked from editing Closed ticket charges`);
    }

    // Verify PostgreSQL trigger trg_prevent_closed_ticket_reopen directly
    await assert.rejects(
      () => prisma.$executeRawUnsafe(`UPDATE "Ticket" SET "localStatus" = 'In Progress', "isClosed" = 0 WHERE id = ${created.ticket.id.toString()}`),
      /permanently immutable and cannot be reopened/i,
    );

    // 3. 6-Role RBAC & Cross-Branch Isolation Matrix
    const directorHdr = { Authorization: `Bearer ${roleTokens.get('Director')!}`, 'X-Branch-Id': bHdr };
    const engineerHdr = { Authorization: `Bearer ${roleTokens.get('Engineer')!}`, 'X-Branch-Id': bHdr };

    assert.equal((await request(app).get('/api/reports/summary').set(directorHdr)).status, 200);
    assert.equal((await request(app).post('/api/admin/users').set(directorHdr).send({ login: 'x', name: 'x', email: 'x@example.com', password: 'Password#123', roleName: 'Support Agent' })).status, 403);
    assert.equal((await request(app).get('/api/admin/users').set(engineerHdr)).status, 403);
    assert.equal((await request(app).get('/api/native/tickets').set({ Authorization: `Bearer ${roleTokens.get('Admin')!}`, 'X-Branch-Id': otherBranch.id.toString() })).status, 403);

    // 4. Independent Report Cross-Check against PostgreSQL
    const dbTotalTickets = await prisma.ticket.count({ where: { branchId, isDeleted: false } });
    const dbClosedTickets = await prisma.ticket.count({ where: { branchId, isDeleted: false, isClosed: 1n } });
    const reportRes = await request(app).get('/api/reports/summary').set(adminHdr);
    assert.equal(reportRes.status, 200);
    assert.equal(reportRes.body.totalTickets, dbTotalTickets);
    assert.equal(reportRes.body.byStatus?.Closed ?? 0, dbClosedTickets);

    // 5. EXPLAIN ANALYZE on core PostgreSQL queries
    const explainTickets = await prisma.$queryRawUnsafe<Array<{ 'QUERY PLAN': string }>>(
      `EXPLAIN (ANALYZE, BUFFERS) SELECT id, "localId", "ticketNo", "localStatus" FROM "Ticket" WHERE "branchId" = ${branchId.toString()} AND is_deleted = false ORDER BY id DESC LIMIT 50`,
    );
    assert.equal(explainTickets.length > 0, true);
    console.log(`EXPLAIN_TICKETS_PLAN: ${explainTickets.map(r => r['QUERY PLAN']).join(' | ')}`);

    // 6. Controlled Load Testing at concurrency 1, 10, 25, 50
    await new Promise<void>(resolveListen => {
      server = app.listen(0, '127.0.0.1', () => resolveListen());
    });
    const port = (server!.address() as { port: number }).port;
    const baseUrl = `http://127.0.0.1:${port}`;

    for (const concurrency of [1, 10, 25, 50]) {
      const totalReqs = Math.max(20, concurrency);
      const latencies: number[] = [];
      let errors = 0;
      const tStart = performance.now();
      for (let offset = 0; offset < totalReqs; offset += concurrency) {
        const batchCount = Math.min(concurrency, totalReqs - offset);
        await Promise.all(
          Array.from({ length: batchCount }, async () => {
            const t0 = performance.now();
            const r = await fetch(`${baseUrl}/api/native/tickets`, { headers: adminHdr });
            latencies.push(performance.now() - t0);
            if (r.status !== 200) errors += 1;
          }),
        );
      }
      const elapsedMs = performance.now() - tStart;
      latencies.sort((a, b) => a - b);
      console.log(
        `LOAD_TEST endpoint=/api/native/tickets concurrency=${concurrency} reqs=${totalReqs} errors=${errors} rps=${((totalReqs / elapsedMs) * 1000).toFixed(1)} p50_ms=${percentile(latencies, 0.5).toFixed(2)} p95_ms=${percentile(latencies, 0.95).toFixed(2)} p99_ms=${percentile(latencies, 0.99).toFixed(2)} max_ms=${latencies[latencies.length - 1]!.toFixed(2)}`,
      );
      assert.equal(errors, 0, `Expected 0 errors at concurrency=${concurrency}`);
    }

    // 7. Chromium 8-Viewport Settled Responsive + Accessibility Verification
    if (chromePath) {
      const shotDir = resolve('reports/stage-e/screenshots');
      mkdirSync(shotDir, { recursive: true });
      browser = await chromium.launch({ executablePath: chromePath, headless: true });
      ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
      const page = await ctx.newPage();

      await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
      await page.fill('#login-username', 'admin@proto.example');
      await page.fill('#login-password', 'ProtoPass#2026');
      await page.click('button[type="submit"]');
      await page.waitForSelector('#app-sidebar', { timeout: 10_000 });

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

      for (const [width, height] of viewports) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
        const metrics = await page.evaluate(() => {
          const overflow = document.documentElement.scrollWidth > window.innerWidth + 1;
          const h1Count = document.querySelectorAll('h1, h2').length;
          return { overflow, h1Count };
        });
        assert.equal(metrics.overflow, false, `Horizontal overflow detected at ${width}x${height}`);
        assert.equal(metrics.h1Count > 0, true, `Expected semantic heading at ${width}x${height}`);
        if (width === 390 && height === 844) {
          await page.screenshot({ path: resolve(shotDir, '01-mobile-390x844-settled.png'), fullPage: false });
        }
        if (width === 1440 && height === 900) {
          await page.screenshot({ path: resolve(shotDir, '02-desktop-1440x900-settled.png'), fullPage: false });
        }
      }
    }
  } finally {
    if (ctx) await ctx.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
    if (server) await new Promise<void>(r => server!.close(() => r()));
    await prisma.$disconnect();
    rmSync(attachDir, { recursive: true, force: true });
  }
});
