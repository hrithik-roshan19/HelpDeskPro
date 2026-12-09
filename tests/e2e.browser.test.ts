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
import { ZohoFsmClient, type ZohoHttpRequest, type ZohoHttpResponse, type ZohoTransport } from '../src/server/integrations/zohoClient.ts';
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

class E2eZohoTransport implements ZohoTransport {
  woCounter = 95000;

  async request(req: ZohoHttpRequest): Promise<ZohoHttpResponse> {
    if (req.url.includes('/oauth/v2/token')) {
      return { httpCode: 200, body: { access_token: 'e2e-token', expires_in: 3600 }, raw: '{}', error: null };
    }
    if (req.url.includes('/fsm/v1/Companies')) {
      return {
        httpCode: 200,
        body: {
          data: {
            Companies: [{ id: 'comp-e2e-1', Company_Name: 'Bharat School Lucknow', Service_Address: { id: 'addr-e2e-1', Street_1: 'Gomti Nagar', City: 'Lucknow' } }],
          },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.url.includes('/fsm/v1/Contacts')) {
      return {
        httpCode: 200,
        body: {
          data: {
            Contacts: [{ id: 'cont-e2e-1', Full_Name: 'Priya Sharma', First_Name: 'Priya', Last_Name: 'Sharma', Mobile: '9876500001', Email: 'priya@bharatschool.example', Company: { id: 'comp-e2e-1' } }],
          },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.url.includes('/fsm/v1/Service_And_Parts')) {
      return {
        httpCode: 200,
        body: {
          data: { Service_And_Parts: [{ id: 'svc-e2e-1', Name: 'Printer Onsite Support', Type: 'Service', Unit_Price: 650, Unit: 'Each' }] },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.url.includes('/fsm/v1/Territories')) {
      return {
        httpCode: 200,
        body: { data: { Territories: [{ id: 'terr-e2e-1', Name: 'Lucknow Metro' }] }, info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.url.includes('/fsm/v1/Users')) {
      return {
        httpCode: 200,
        body: {
          users: [{ id: 'eng-e2e-1', full_name: 'Vikram Singh', email: 'vikram@example.com', profile: { name: 'Field Engineer' }, status: 'active' }],
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'POST' && req.url.endsWith('/fsm/v1/Work_Orders')) {
      this.woCounter += 1;
      const id = String(this.woCounter);
      return { httpCode: 201, body: { status: 'success', data: [{ id, Name: `WO-${id}` }] }, raw: '{}', error: null };
    }
    if (req.method === 'PUT' && req.url.includes('/fsm/v1/Work_Orders/')) {
      return { httpCode: 200, body: { status: 'success', data: [{ id: '95001' }] }, raw: '{}', error: null };
    }
    return { httpCode: 200, body: { data: {}, info: { more_records: false } }, raw: '{}', error: null };
  }
}

async function resetTestDb(prisma: ReturnType<typeof connectDb>) {
  await prisma.$transaction(async tx => {
    await tx.auditEvent.deleteMany();
    await tx.ticketHistory.deleteMany();
    await tx.diagnosticResponse.deleteMany();
    await tx.appointmentTechnician.deleteMany();
    await tx.serviceAppointment.deleteMany();
    await tx.workOrder.deleteMany();
    await tx.planAssignment.deleteMany();
    await tx.visit.deleteMany();
    await tx.blocker.deleteMany();
    await tx.attachment.deleteMany();
    await tx.feedback.deleteMany();
    await tx.fsmFeedback.deleteMany();
    await tx.callPlan.deleteMany();
    await tx.deletedTicket.deleteMany();
    await tx.asset.deleteMany();
    await tx.externalMapping.deleteMany();
    await tx.syncState.deleteMany();
    await tx.cacheSnapshot.deleteMany();
    await tx.backgroundJob.deleteMany();
    await tx.integrationEvent.deleteMany();
    await tx.branchSetting.deleteMany();
    await tx.ticket.deleteMany();
    await tx.contract.deleteMany();
    await tx.contact.deleteMany();
    await tx.site.deleteMany();
    await tx.customer.deleteMany();
    await tx.engineer.deleteMany();
    await tx.importRecord.deleteMany();
    await tx.branchGrant.deleteMany();
    await tx.rolePermission.deleteMany();
    await tx.permission.deleteMany();
    await tx.user.deleteMany();
    await tx.role.deleteMany();
    await tx.branch.deleteMany();
    await tx.tenant.deleteMany();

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
  });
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

      const zoho = new ZohoFsmClient(
        {
          region: 'com',
          accountsUrl: 'https://accounts.zoho.com',
          baseUrl: 'https://fsm.zoho.com',
          clientId: 'cid',
          clientSecret: 'csec',
          refreshToken: 'rtok',
          workOrderType: 'Service',
          taxId: 'tax-1',
          taxName: 'GST18',
          taxPercentage: 18,
          recordUrlTemplate: '',
          autoPrice: false,
          statusCompleted: 'Completed',
          statusCancelled: 'Cancelled',
          dispatchStatus: 'Dispatched',
          defaultServiceId: 'svc-e2e-1',
          defaultTerritoryId: 'terr-e2e-1',
          dayStart: '09:00',
          dayEnd: '19:00',
          allowOverlap: false,
          bookUnassigned: true,
          timeoutMs: 5000,
        },
        new E2eZohoTransport(),
      );

      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: process.env.HELPDESK_SESSION_SECRET || 'y'.repeat(64),
      });
      const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}), zoho, attachmentsDir: attachDir, distDir: resolve('dist/client') });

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

    // 1. Login & Zoho refresh
    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.fill('#login-username', 'admin.e2e@example.com');
    await page.fill('#login-password', 'Pass#E2E123');
    await page.click('button[type="submit"]');
    await page.waitForSelector('text=Register New Call');

    await page.click('button:has-text("Refresh from Zoho")');
    await page.waitForSelector('option:has-text("Bharat School Lucknow")', { state: 'attached' });

    // Import agent so dropdown has Vikram Singh
    await page.click('[data-nav="agents"]');
    await page.click('button:has-text("Import from Zoho FSM")');
    await page.waitForSelector('text=Vikram Singh');

    // 2. Hindi/Hinglish diagnostics + Draft save + Completion without duplicate
    await page.click('[data-nav="new-call"]');
    await page.selectOption('#nc-company', 'comp-e2e-1');
    await page.waitForSelector('text=Service address:');
    await page.fill('#diagnostic-problem', 'प्रिंटर से प्रिंट नहीं निकल रहा');
    await page.click('button:has-text("Generate Questions")');
    await page.waitForSelector('text=Detected Printer issue');

    await page.click('button:has-text("Save Draft")');
    await page.waitForSelector('text=Saved draft ');

    await page.click('[data-nav="all-tickets"]');
    await page.waitForSelector('text=Bharat School Lucknow');
    await page.click('button:has-text("Resume")');
    await page.waitForSelector('#nc-service');
    await page.selectOption('#nc-service', 'svc-e2e-1');
    const [submitResp] = await Promise.all([
      page.waitForResponse(r => r.url().includes('/submit_ticket.php')),
      page.click('button:has-text("Create Ticket & Push to FSM")'),
    ]);
    const submitJson = await submitResp.json();
    assert.equal(submitResp.status(), 200, `Expected 200 on submit_ticket.php, got ${submitResp.status()}: ${JSON.stringify(submitJson)}`);
    assert.equal(submitJson.zoho?.synced, true, `Expected zoho synced=true, got: ${JSON.stringify(submitJson)}`);
    await page.waitForSelector('text=WO-95001');

    // 3. Call Planner + Show/Hide persistence + Convert to Call
    await page.click('[data-nav="planner"]');
    await page.fill('input[placeholder="Visit summary *"]', 'Inspect core switch');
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
    await page.click('[data-nav="all-tickets"]');
    await page.click('button:has-text("Open") >> nth=0');
    await page.waitForSelector('h3:has-text("Log Visit")');
    await page.selectOption('select[aria-label="Visit outcome"]', 'partial');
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
    await page.click('[data-nav="all-tickets"]');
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
