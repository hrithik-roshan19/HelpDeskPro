import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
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
const canRunBrowser = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && Boolean(chromePath) && distExists;

async function resetTestDb(prisma: ReturnType<typeof connectDb>) {
  await prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe(
      'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "RoleProfile", "AppSetting", "ChargeRate", "ServiceCall", "AppNotification", "PushSubscription" RESTART IDENTITY CASCADE',
    );

    await tx.tenant.create({ data: { id: 1n, code: 'tenant-e2e' } });
    await tx.branch.createMany({
      data: [
        { id: 1n, tenantId: 1n, code: 'B1' },
        { id: 2n, tenantId: 1n, code: 'B2' },
      ],
    });
    const adminRole = await tx.role.create({ data: { code: 'administrator' } });
    const wildcard = await tx.permission.create({ data: { code: '*' } });
    await tx.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wildcard.id } });
    const u1 = await tx.user.create({
      data: { id: 1n, login: 'admin.e2e@example.com', passwordHash: hashPassword('Pass#E2E123'), disabled: false },
    });
    await tx.branchGrant.createMany({
      data: [
        { branchId: 1n, userId: u1.id, roleId: adminRole.id },
        { branchId: 2n, userId: u1.id, roleId: adminRole.id },
      ],
    });
    const cust = await tx.customer.create({
      data: { branchId: 1n, name: 'Bharat School Lucknow', defaultAddressText: 'Gomti Nagar, Lucknow', status: 'Active' },
    });
    await tx.site.create({
      data: { branchId: 1n, customerId: cust.id, siteCode: 'SITE-9001', siteName: 'Main Campus', address: 'Gomti Nagar, Lucknow' },
    });
    await tx.contact.create({
      data: { branchId: 1n, customerId: cust.id, name: 'Priya Sharma', phone: '9876500001', email: 'priya@bharatschool.example' },
    });
    await tx.chargeRate.create({
      data: { branchId: 1n, lineType: 'service', name: 'Printer Onsite Support', unit: 'Each', rate: 650 },
    });
    await tx.serviceZone.create({
      data: { branchId: 1n, zoneName: 'Lucknow Metro', sortOrder: 1 },
    });
    await tx.engineer.create({
      data: { branchId: 1n, legacyAgentId: 'emp-e2e-1', displayName: 'Vikram Singh', roleTitle: 'Field Engineer', email: 'vikram@example.com', status: 'Active' },
    });
  }, { timeout: 25000 }); // Allow the isolated fixture cascade to finish on slower disks.
}

test(
  'Playwright browser E2E: login, Hindi diagnostics, draft->final ticket, planner toggle, blocker, public feedback, branch switch, mobile drawer',
  { skip: !canRunBrowser },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-e2e-attach-'));
    let server: import('node:http').Server | null = null;
    let browser: import('@playwright/test').Browser | null = null;

    try {
      await resetTestDb(prisma);

      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'y'.repeat(64),
      });
      const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}), attachmentsDir: attachDir, distDir: resolve('dist/client') });

      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      browser = await chromium.launch({ executablePath: chromePath, headless: true });

    const context = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    const page = await context.newPage();
    const pageErrors: string[] = [];
    const serverErrors: string[] = [];
    page.on('pageerror', err => pageErrors.push(err.message));
    page.on('response', r => {
      if (r.status() >= 500) serverErrors.push(`${r.status()} ${r.url()}`);
    });

    // 1. Login & Native Master Data refresh
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.fill('#login-username', 'admin.e2e@example.com');
    await page.fill('#login-password', 'Pass#E2E123');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Home Command Centre');
    await page.click('[data-nav="new-call"]');
    await page.waitForSelector('h1:has-text("Create Call")');
    await page.fill('#cc-company', '9876500001');
    await page.press('#cc-company', 'Enter');
    await page.getByRole('button', { name: 'Bharat School Lucknow', exact: true }).click();

    await Promise.all([
      page.waitForResponse(r => r.url().includes('/fsm-data.json?refresh=1') && r.status() === 200),
      page.click('button:has-text("Refresh Master Data")'),
    ]);

    // Verify consolidated Engineers & Skills module loads
    await page.click('[data-nav="engineers"]');
    await page.waitForSelector('h2:has-text("Engineers & Skill Matrix")');

    // 2. Hindi/Hinglish diagnostics + Draft save + Completion without duplicate
    await page.click('[data-nav="new-call"]');
    await page.waitForSelector('text=Find the customer');
    await page.fill('#cc-company', 'Bharat School Lucknow');
    await page.click('form button[type="submit"]');
    await page.getByRole('button', { name: 'Bharat School Lucknow', exact: true }).click();
    await page.fill('#cc-summary', 'Printer not printing');
    await page.fill('#cc-problem', 'प्रिंटर से प्रिंट नहीं निकल रहा');
    await page.click('button:has-text("Generate Questions")');
    await page.waitForSelector('input[value*="Printer"]');

    const [draftResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/create-call') && r.request().method() === 'POST'),
      page.click('button:has-text("Save Draft")'),
    ]);
    assert.equal(draftResp.status(), 200, `Draft failed: ${await draftResp.text()}`);
    await page.waitForSelector('text=Draft saved (');

    await page.click('[data-nav="native-tickets"]');
    await page.click('button:has-text("All Tickets & Drafts")');
    await page.waitForSelector('table >> text=Bharat School Lucknow');
    await page.click('button:has-text("Resume")');
    await page.waitForSelector('text=Loaded draft');
    const [submitResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/api/create-call') && r.request().method() === 'POST'),
      page.click('#cc-submit-btn'),
    ]);
    const submitJson = await submitResp.json();
    assert.equal(submitResp.status(), 201, `Expected 201 on /api/create-call, got ${submitResp.status()}: ${JSON.stringify(submitJson)}`);
    assert.ok(submitJson.ticket?.ticketNumber, `Expected ticketNumber, got: ${JSON.stringify(submitJson)}`);
    await page.waitForSelector('text=Call Created:');

    // 3. Call Planner + Show/Hide persistence + Convert to Call
    await page.click('[data-nav="planner"]');
    await page.fill('input[placeholder="Visit summary"]', 'Inspect core switch');
    await page.selectOption('select[aria-label="Plan engineer"]', 'Vikram Singh');
    await page.click('button:has-text("Add to Plan")');
    await page.waitForSelector('text=Inspect core switch');

    await page.click('button:has-text("Hide Call Planner")');
    await page.waitForSelector('button:has-text("Show Call Planner")');
    await page.click('[data-nav="today"]');
    await page.click('[data-nav="planner"]');
    await page.waitForSelector('button:has-text("Show Call Planner")');
    await page.click('button:has-text("Show Call Planner")');
    await page.waitForSelector('text=Inspect core switch');

    // 4. Ticket detail -> partial visit opens blocker -> feedback link -> submit on /feedback
    await page.click('[data-nav="native-tickets"]');
    await page.click('button:has-text("All Tickets & Drafts")');
    await page.click('button:has-text("Open") >> nth=0');
    await page.waitForSelector('h3:has-text("Log Visit")');
    const visitNotes = page.getByLabel(/Visit notes/);
    assert.equal(await visitNotes.evaluate(el => (el as HTMLTextAreaElement).required), false);
    await page.selectOption('select[aria-label="Visit outcome"]', 'partial');
    assert.equal(await visitNotes.evaluate(el => (el as HTMLTextAreaElement).required), true);
    assert.equal(await visitNotes.locator('..').locator('[aria-hidden="true"]').textContent(), '*');
    await page.fill('textarea[placeholder*="Visit notes"]', 'Power tripped at building wing');
    await page.click('button:has-text("Record Visit")');
    await page.waitForSelector('text=Power tripped at building wing');
    await page.waitForTimeout(200);
    await page.click('button:has-text("Generate Shareable Feedback Link")');
    const linkInput = await page.waitForSelector('input[readonly].mono');
    const feedbackUrl = await linkInput.inputValue();
    assert.match(feedbackUrl, /\/feedback\?t=/);
    await page.click('button:has-text("Close")');

    // Submit public feedback in separate incognito context (unauthenticated customer)
    const pubCtx = await browser.newContext();
    const pubPage = await pubCtx.newPage();
    await pubPage.goto(feedbackUrl, { waitUntil: 'networkidle' });
    await pubPage.click('button[aria-label="Rate overall 4 stars"]');
    await pubPage.click('button:has-text("Yes, fully")');
    await pubPage.fill('#pub-fb-comments', 'Quick response by technician');
    await pubPage.click('button[type="submit"]');
    await pubPage.waitForSelector('text=Thank you for your feedback!');
    await pubPage.reload({ waitUntil: 'networkidle' });
    await pubPage.waitForSelector('text=already been received');
    await pubCtx.close();

    // 5. Switch branch to B2 and verify strict tenant/branch UI isolation
    await page.selectOption('select[aria-label="Active Branch"]', '2');
    await page.click('[data-nav="native-tickets"]');
    await page.click('button:has-text("All Tickets & Drafts")');
    await page.waitForSelector('text=No matching tickets found.');

    // 6. Mobile viewport drawer & overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    const toggleBtn = await page.waitForSelector('button[aria-label="Open navigation"]');
    await toggleBtn.click();
    await page.waitForSelector('#app-sidebar');
    const noHorizontalOverflow = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
    assert.equal(noHorizontalOverflow, true, 'Mobile layout must not overflow horizontally');

    assert.deepEqual(pageErrors, []);
    assert.deepEqual(serverErrors, []);
    await context.close();
    } finally {
      if (browser) await browser.close();
      if (server) await new Promise<void>(res => server!.close(() => res()));
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
