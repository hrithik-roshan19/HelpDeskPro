import { istDateString } from '../src/server/utils/calendar.ts';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';

loadLocalEnvFile();

const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = process.env.HELPDESK_APPROVED_TEST_DB === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

function findChrome(): string | undefined {
  return [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].find(p => existsSync(p));
}

test(
  'Create Call to Engineer Assignment: upstream Assign view, multi-engineer lead/helper, reassign, unassign, My Jobs, FSR eligibility & browser assignment page',
  { skip: !canRun, timeout: 120_000 },
  async () => {
    process.env.ERPNEXT_MODE = 'simulated';
    process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
    process.env.LYSTLOC_MODE = 'simulated';

    const baseEnv = loadEnv();
    const prisma = createPrismaClient(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-c2a-'));
    const shotDir = resolve('reports/create-call-to-assignment/screenshots');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    let browser: import('@playwright/test').Browser | null = null;

    try {
      // Notification references are polymorphic and do not cascade from ServiceCall.
      // Reset them too, since this fixture reuses numeric call IDs.
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "AppNotification", "Tenant", "User", "Role", "Permission", "ServiceCall", "Ticket", "service_reports", "number_sequences" RESTART IDENTITY CASCADE',
      );

      await prisma.tenant.create({ data: { id: 1n, code: 't-c2a' } });
      await prisma.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
      await prisma.branch.create({ data: { id: 2n, tenantId: 1n, code: 'HLD' } });

      const adminRole = await prisma.role.create({ data: { code: 'Admin' } });
      const engRole = await prisma.role.create({ data: { code: 'Engineer' } });
      const wild = await prisma.permission.create({ data: { code: '*' } });
      const tRead = await prisma.permission.create({ data: { code: 'tickets:read' } });
      const tWrite = await prisma.permission.create({ data: { code: 'tickets:write' } });
      await prisma.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wild.id } });
      await prisma.rolePermission.create({ data: { roleId: engRole.id, permissionId: tRead.id } });
      await prisma.rolePermission.create({ data: { roleId: engRole.id, permissionId: tWrite.id } });

      const coordUser = await prisma.user.create({
        data: {
          login: 'coord.c2a@test.local',
          fullName: 'Coordinator C2A',
          passwordHash: hashPassword('CoordPass!2026'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: coordUser.id, branchId: 1n, roleId: adminRole.id } });

      const eng1User = await prisma.user.create({
        data: {
          login: 'eng1.c2a@test.local',
          fullName: 'Arjun Engineer',
          passwordHash: hashPassword('EngPass!2026'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: eng1User.id, branchId: 1n, roleId: engRole.id } });

      const eng2User = await prisma.user.create({
        data: {
          login: 'eng2.c2a@test.local',
          fullName: 'Karan Helper',
          passwordHash: hashPassword('EngPass!2026'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { userId: eng2User.id, branchId: 1n, roleId: engRole.id } });

      const eng1 = await prisma.engineer.create({
        data: {
          branchId: 1n,
          displayName: 'Arjun Engineer',
          designation: 'Senior Field Engineer',
          baseZone: 'Dehradun',
          canLead: true,
          maxJobsPerDay: 4,
          status: 'Active',
          userId: eng1User.id,
        },
      });
      const eng2 = await prisma.engineer.create({
        data: {
          branchId: 1n,
          displayName: 'Karan Helper',
          designation: 'Field Technician',
          baseZone: 'Rishikesh',
          canLead: false,
          maxJobsPerDay: 4,
          status: 'Active',
          userId: eng2User.id,
        },
      });

      // Other-branch engineer (must never appear in branch 1 assign view)
      await prisma.engineer.create({
        data: {
          branchId: 2n,
          displayName: 'Haldwani Outsider',
          baseZone: 'Haldwani',
          canLead: true,
          maxJobsPerDay: 4,
          status: 'Active',
        },
      });

      const customer = await prisma.customer.create({
        data: { branchId: 1n, name: 'Graphic Era Test', status: 'Active' },
      });
      const site = await prisma.site.create({
        data: {
          branchId: 1n,
          customerId: customer.id,
          siteCode: 'SITE-C2A-1',
          siteName: 'Clement Town Campus',
          address: '566/6 Bell Road',
          city: 'Dehradun',
          state: 'Uttarakhand',
          zone: 'Dehradun',
          latitude: 30.2686,
          longitude: 77.9949,
        },
      });
      const cat = await prisma.ticketCategory.create({ data: { branchId: 1n, name: 'Networking' } });

      const app = createApp({
        env: { ...baseEnv, DATABASE_URL: testDbUrl! },
        prisma,
        logger: new StructuredLogger(),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      // Login coordinator + engineers
      const coordLogin = await request(app).post('/api/auth/login').send({ login: coordUser.login, password: 'CoordPass!2026' });
      assert.equal(coordLogin.status, 200);
      const coordHdr = { Authorization: `Bearer ${coordLogin.body.token}`, 'X-Branch-Id': '1' };

      const eng1Login = await request(app).post('/api/auth/login').send({ login: eng1User.login, password: 'EngPass!2026' });
      const eng1Hdr = { Authorization: `Bearer ${eng1Login.body.token}`, 'X-Branch-Id': '1' };

      const eng2Login = await request(app).post('/api/auth/login').send({ login: eng2User.login, password: 'EngPass!2026' });
      const eng2Hdr = { Authorization: `Bearer ${eng2Login.body.token}`, 'X-Branch-Id': '1' };

      // 1. Create Call via /api/create-call (without initial engineer assignment)
      const submit = () => request(app).post('/api/create-call').set(coordHdr)
        .send({
          mode: 'create',
          batchId: 'batch-c2a-001',
          chargeType: 'Quoted',
          summary: 'Core switch port flap',
          description: 'Uplink port dropping packets every 5 mins',
          priority: 'P2',
          callType: 'Complaint',
          customerId: customer.id.toString(),
          siteId: site.id.toString(),
          categoryId: cat.id.toString(),
          visitNeeded: true,
        });
      const bySite = await request(app).get('/api/create-call/find-customer?q=Clement%20Town').set(coordHdr);
      assert.deepEqual(bySite.body.map((row: { id: string }) => row.id), [customer.id.toString()]);
      const responses = await Promise.all([submit(), submit()]);
      assert.deepEqual(responses.map(r => r.status).sort(), [201, 409]);
      const createRes = responses.find(r => r.status === 201)!;

      assert.equal(createRes.status, 201);
      const ticketId = createRes.body.ticket.id as string;

      // 2. Load upstream Assign Engineer view (branch-isolated & zone-ranked)
      const today = istDateString();
      const assignViewRes = await request(app)
        .get(`/api/native/tickets/${ticketId}/assign?date=${today}`)
        .set(coordHdr);
      assert.equal(assignViewRes.status, 200);
      assert.equal(assignViewRes.body.ticket.zoneName, 'Dehradun');
      assert.equal(assignViewRes.body.engineers.length, 2);
      assert.equal(assignViewRes.body.engineers[0].name, 'Arjun Engineer');
      assert.equal(assignViewRes.body.engineers[0].zoneMatch, true);

      const skill = await prisma.skill.create({ data: { branchId: 1n, skillName: 'Switch repair' } });
      await prisma.ticketCategory.update({ where: { id: cat.id }, data: { skillId: skill.id } });
      await prisma.engineerSkill.create({ data: { branchId: 1n, engineerId: eng2.id, skillId: skill.id, level: 2 } });
      const ranked = await request(app).get(`/api/native/tickets/${ticketId}/assign?date=${today}`).set(coordHdr);
      assert.equal(ranked.body.engineers[0].id, eng2.id.toString());
      assert.equal(ranked.body.engineers[0].score, 120);
      assert.equal(ranked.body.engineers[1].score, 108);

      const assignmentUrl = `/api/native/tickets/${ticketId}/assign-engineer`;
      assert.equal((await request(app).post(assignmentUrl).send({})).status, 401);
      assert.equal((await request(app).post(assignmentUrl).set(eng1Hdr).send({})).status, 403);
      assert.equal((await request(app).get('/api/native/tickets/9999999/assign').set(coordHdr)).status, 404);
      const rejected = await request(app)
        .post(`/api/native/tickets/${ticketId}/assign-engineer`)
        .set(coordHdr)
        .send({ engineerIds: ['9999999'], scheduledDate: today });
      assert.equal(rejected.status, 400, JSON.stringify(rejected.body));
      assert.equal(await prisma.serviceCall.count({ where: { ticketId: BigInt(ticketId) } }), 0);

      // 3. Assign Arjun (Lead) + Karan (Helper) via upstream endpoint
      const assignRes = await request(app)
        .post(`/api/native/tickets/${ticketId}/assign-engineer`)
        .set(coordHdr)
        .send({
          engineerIds: [eng1.id.toString(), eng2.id.toString()],
          leadEngineerId: eng1.id.toString(),
          scheduledDate: today,
          slotStart: '10:00',
          slotEnd: '12:00',
          note: 'Bring fiber patch cord',
        });
      assert.equal(assignRes.status, 200);
      assert.equal(assignRes.body.created, true);
      const callId = assignRes.body.call.id as string;
      assert.equal(assignRes.body.call.status, 'Scheduled');
      assert.equal(assignRes.body.call.chargeType, 'Quoted');
      assert.equal(assignRes.body.call.engineers.length, 2);

      // 4. Both assigned engineers see the job in My Jobs AND FSR eligible-calls
      const [mj1, mj2, elig1] = await Promise.all([
        request(app).get('/api/my-jobs').set(eng1Hdr),
        request(app).get('/api/my-jobs').set(eng2Hdr),
        request(app).get('/api/service-reports/eligible-calls').set(eng1Hdr),
      ]);
      assert.equal(mj1.status, 200);
      assert.equal(mj1.body.items.length, 1);
      assert.equal(mj2.status, 200);
      assert.equal(mj2.body.items.length, 1);
      assert.equal(elig1.status, 200);
      assert.equal(elig1.body.items.length, 1);

      const changeWithoutReason = await request(app)
        .post(`/api/native/tickets/${ticketId}/assign-engineer`).set(coordHdr)
        .send({ engineerIds: [eng1.id.toString()], scheduledDate: today });
      assert.equal(changeWithoutReason.status, 400);
      assert.equal(await prisma.callEngineer.count({ where: { callId: BigInt(callId) } }), 2);
      const notifications = await prisma.appNotification.findMany({
        where: { branchId: 1n, kind: 'call_assigned', refModule: 'Call', refId: BigInt(callId) },
        select: { userId: true },
      });
      assert.deepEqual(notifications.map(n => String(n.userId)).sort(), [String(eng1User.id), String(eng2User.id)].sort());

      // 5. Reassign to Arjun only -> Karan no longer sees the job
      const reassignRes = await request(app)
        .post(`/api/native/tickets/${ticketId}/assign-engineer`)
        .set(coordHdr)
        .send({
          engineerIds: [eng1.id.toString()],
          leadEngineerId: eng1.id.toString(),
          scheduledDate: today,
          requestedBy: 'Customer',
          reason: 'Site opens in the afternoon',
          slotStart: '14:00',
          slotEnd: '16:00',
        });
      assert.equal(reassignRes.status, 200);
      assert.equal(reassignRes.body.created, false);
      const changes = await prisma.callReschedule.findMany({ where: { callId: BigInt(callId) } });
      assert.equal(changes.length, 1);
      assert.equal(changes[0]?.fromSlot, '10:00-12:00');
      assert.equal(changes[0]?.toSlot, '14:00-16:00');
      const mj2After = await request(app).get('/api/my-jobs').set(eng2Hdr);
      assert.equal(mj2After.body.items.length, 0);

      // 6. Unassign call -> returns to Pending Assignment and Arjun no longer sees it
      const unassignRes = await request(app)
        .post(`/api/calls/${callId}/unassign`)
        .set(coordHdr)
        .send({ reason: 'Customer postponed visit' });
      assert.equal(unassignRes.status, 200);
      assert.equal(unassignRes.body.call.status, 'Pending Assignment');
      const mj1After = await request(app).get('/api/my-jobs').set(eng1Hdr);
      assert.equal(mj1After.body.items.length, 0);

      // 7. Browser verification of AssignEngineerView from Tickets Workspace
      await new Promise<void>(r => {
        server = app.listen(0, '127.0.0.1', () => r());
      });
      const addr = server!.address() as import('node:net').AddressInfo;
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      browser = await chromium.launch({ executablePath: findChrome(), headless: true });
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
      const page = await ctx.newPage();
      await page.addInitScript(([t]) => {
        localStorage.setItem('helpdesk_auth_token', t);
        localStorage.setItem('helpdesk_active_branch', '1');
      }, [coordLogin.body.token]);

      await page.goto(baseUrl, { waitUntil: 'networkidle' });
      await page.click('[data-nav="native-tickets"]');
      await page.click('button:has-text("Open Workspace")');
      await page.waitForSelector('[data-testid="ticket-assign-engineer-btn"]');
      await page.click('[data-testid="ticket-assign-engineer-btn"]');
      await page.waitForSelector('text=Available Engineers (Ranked by Skill, Zone & Load)');
      await page.screenshot({ path: join(shotDir, 'assign-engineer-page.png') });
      for (const width of [360, 390, 768, 1024, 1280, 1440, 1920]) {
        await page.setViewportSize({ width, height: 900 });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false, 'Overflow at ' + width);
        if (width === 390) await page.screenshot({ path: join(shotDir, 'assign-mobile.png'), fullPage: true });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.locator('[aria-label="Assign Engineer"] button:has-text("+ Assign")').first().click();
      await page.click('button:has-text("Assign & Schedule")');
      await page.waitForSelector('text=Assigned to visit');
      await ctx.close();

      // The picker ranked the skilled helper first. Verify identity through FSR creation.
      const reportUrl = `/api/service-reports/from-call/${callId}`;
      assert.equal((await request(app).post(reportUrl).set(eng1Hdr).send({})).status, 403);
      const draft = await request(app).post(reportUrl).set(eng2Hdr).send({});
      assert.equal(draft.status, 200, JSON.stringify(draft.body));
      assert.match(draft.body.report.reportNo, /^FSR-/);
      const retry = await request(app).post(reportUrl).set(eng2Hdr).send({});
      assert.equal(retry.body.report.id, draft.body.report.id);

      await prisma.ticket.update({ where: { id: BigInt(ticketId) }, data: { localStatus: 'Closed', isClosed: 1n } });
      for (const endpoint of [assignmentUrl, `/api/calls/${callId}/assign`]) {
        const denied = await request(app).post(endpoint).set(coordHdr)
          .send({ engineerIds: [eng1.id.toString()], scheduledDate: today });
        assert.equal(denied.status, 409, endpoint);
      }
    } finally {
      if (browser) await browser.close().catch(() => {});
      if (server) await new Promise<void>(r => server!.close(() => r()));
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
