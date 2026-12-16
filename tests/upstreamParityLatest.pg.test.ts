import assert from 'node:assert/strict';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';

function findChrome(): string | undefined {
  const candidates = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  return candidates.find(p => existsSync(p));
}

test(
  'Upstream Parity (6cf3b35..0e39591): Reschedule, RecordSidebar, Home Dashboard, ChargeTypes, Email Templates, Comms, Ratings & Map Config',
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
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "CallReschedule", "CallVisitDay", "RecordAssignment", "RecordComment", "RecordActivity", "TicketEngineerRating", "Communication", "EmailTemplate" RESTART IDENTITY CASCADE',
      );
      await tx.tenant.create({ data: { id: 1n, code: 't-parity' } });
      await tx.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
      const adminRole = await tx.role.create({ data: { code: 'administrator' } });
      const wild = await tx.permission.create({ data: { code: '*' } });
      await tx.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wild.id } });
    });

    const attachDir = resolve('runtime/test-attachments-upstream-latest');
    mkdirSync(attachDir, { recursive: true });
    const shotDir = resolve('reports/ui-repair/screenshots/after');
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
      const adminUser = await prisma.user.create({
        data: {
          login: 'parity.admin@example.com',
          passwordHash: hashPassword('Pass#Parity123'),
          disabled: false,
          fullName: 'Parity Admin',
          isActive: true,
        },
      });
      await prisma.branchGrant.create({
        data: { userId: adminUser.id, branchId: 1n, roleId: adminRole.id },
      });

      const loginRes = await request(app).post('/api/auth/login').send({
        login: adminUser.login,
        password: 'Pass#Parity123',
      });
      assert.equal(loginRes.status, 200);
      const tok = loginRes.body.token as string;
      const hdr = { Authorization: `Bearer ${tok}`, 'X-Branch-Id': '1' };

      // 1. 0e39591: /api/public/map-config + Referrer-Policy header
      const mapCfg = await request(app).get('/api/public/map-config');
      assert.equal(mapCfg.status, 200);
      assert.match(mapCfg.headers['referrer-policy'] ?? '', /strict-origin-when-cross-origin/);
      assert.match(mapCfg.body.url, /tile\.openstreetmap\.org/);

      // 2. af88196: chargeTypes in /api/options
      const optRes = await request(app).get('/api/options').set(hdr);
      assert.equal(optRes.status, 200);
      assert.ok(optRes.body.editable.chargeTypes.visible.includes('Visit charge'));

      // 3. Seed customer, site, category, engineer, ticket, service call
      const cust = await prisma.customer.create({
        data: { branchId: 1n, erpnextId: 'CUST-PAR-1', name: 'Parity Telecom Ltd', status: 'Active' },
      });
      await prisma.contact.create({
        data: { branchId: 1n, customerId: cust.id, name: 'Ravi Verma', phone: '+91 9811100022', isPrimary: true },
      });
      const site = await prisma.site.create({
        data: { branchId: 1n, customerId: cust.id, siteCode: 'SITE-PAR-1', siteName: 'Rajpur Hub', address: 'Rajpur Rd', city: 'Dehradun', state: 'Uttarakhand', zipCode: '248001', zone: 'Dehradun' },
      });
      const cat = await prisma.ticketCategory.create({
        data: { branchId: 1n, name: 'CCTV' },
      });
      const eng = await prisma.engineer.create({
        data: { branchId: 1n, displayName: 'Vikram Bisht', phone: '+91 9800001122', status: 'Active', canLead: true, maxJobsPerDay: 4 },
      });
      const tkt = await prisma.ticket.create({
        data: { branchId: 1n, localId: 'TKT-PAR-1', ticketNumber: 'TKT-PAR-1', customerId: cust.id, serviceSiteId: site.id, summary: 'Camera offline', priority: 'P2', localStatus: 'Open' },
      });

      const callRes = await request(app).post('/api/calls').set(hdr).send({
        callType: 'Complaint',
        ticketId: tkt.id.toString(),
        customerId: cust.id.toString(),
        siteId: site.id.toString(),
        categoryId: cat.id.toString(),
        subject: 'Replace NVR HDD',
        priority: 'P2',
        coverage: 'Warranty',
        chargeType: 'Free (Warranty)',
      });
      assert.equal(callRes.status, 201);
      const callId = callRes.body.call.id;

      const futureDate = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
      const nextDate = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);
      assert.equal((await request(app).post(`/api/calls/${callId}/assign`).set(hdr).send({
        engineerIds: [eng.id.toString()],
        leadEngineerId: eng.id.toString(),
        scheduledDate: futureDate,
        slotStart: '10:00',
        slotEnd: '12:00',
      })).status, 200);

      // 4. 6cf3b35 & 8aab9eb: Leave for Today + Reschedule + Complete (completedById)
      const leaveRes = await request(app).post(`/api/calls/${callId}/leave-for-today`).set(hdr).send({
        workDone: 'Diagnosed faulty drive',
        pendingWork: 'Install replacement 4TB HDD',
        reason: 'Spare part pending',
      });
      assert.equal(leaveRes.status, 200);
      assert.equal(leaveRes.body.call.status, 'Reschedule Required');

      const reschedRes = await request(app).post(`/api/calls/${callId}/reschedule`).set(hdr).send({
        toDate: nextDate,
        toSlot: '14:00-16:00',
        requestedBy: 'Customer',
        reason: 'Site coordinator available afternoon',
      });
      assert.equal(reschedRes.status, 200);
      assert.equal(reschedRes.body.call.status, 'Scheduled');

      assert.equal((await request(app).post(`/api/calls/${callId}/transition`).set(hdr).send({ toStatus: 'In Progress' })).status, 200);
      const compRes = await request(app).post(`/api/calls/${callId}/transition`).set(hdr).send({
        toStatus: 'Completed',
        workDone: 'Replaced 4TB HDD and verified recording',
      });
      assert.equal(compRes.status, 200);
      assert.equal(compRes.body.call.completedById, adminUser.id.toString());

      // 5. 9244c7a & f9a388c: Record Sidebar (assign + comment + activity)
      assert.equal((await request(app).post(`/api/records/call/${callId}/assign`).set(hdr).send({ userId: adminUser.id.toString(), note: 'Follow-up' })).status, 201);
      assert.equal((await request(app).post(`/api/records/call/${callId}/comments`).set(hdr).send({ body: 'Customer confirmed recording OK' })).status, 201);
      const sidebarRes = await request(app).get(`/api/records/call/${callId}/sidebar`).set(hdr);
      assert.equal(sidebarRes.status, 200);
      assert.equal(sidebarRes.body.assignments.length, 1);
      assert.equal(sidebarRes.body.comments.length, 1);
      assert.ok(sidebarRes.body.activities.length >= 2);
      assert.equal((await request(app).delete(`/api/records/call/${callId}/assign/${adminUser.id}`).set(hdr)).status, 200);

      // 6. 4807e63: Home dashboard summary
      const homeRes = await request(app).get('/api/dashboard/home').set(hdr);
      assert.equal(homeRes.status, 200);
      assert.equal(homeRes.body.calls.completed, 1);
      assert.equal(homeRes.body.engineers.active, 1);

      // 7. e79558e, 1a0a7e8, 55de35f, 4a320ee: Email templates, Comms, Signature & Engineer Ratings
      const tplRes = await request(app).get('/api/email-templates').set(hdr);
      assert.equal(tplRes.status, 200);
      assert.equal(tplRes.body.items.length, 5);

      assert.equal((await request(app).put('/api/auth/email-signature').set(hdr).send({ emailSignature: 'Best regards, HelpDesk Pro' })).status, 200);
      const sigRes = await request(app).get('/api/auth/email-signature').set(hdr);
      assert.equal(sigRes.body.emailSignature, 'Best regards, HelpDesk Pro');

      const commRes = await request(app).post(`/api/customers/${cust.id}/communications`).set(hdr).send({
        channel: 'Email',
        toAddress: 'ravi@parity.example',
        subject: 'Visit scheduled',
        body: 'Engineer assigned',
      });
      assert.equal(commRes.status, 201);
      assert.equal(commRes.body.communication.status, 'Simulated');

      const rateRes = await request(app).post(`/api/tickets/${tkt.id}/engineer-ratings`).set(hdr).send({
        ratings: [{ engineerId: eng.id.toString(), rating: 5 }],
      });
      assert.equal(rateRes.status, 200);
      assert.equal(rateRes.body.ratings.length, 1);

      // 8. Browser UI Verification
      const chromePath = findChrome();
      if (chromePath && existsSync(resolve('dist/client/index.html'))) {
        server = await new Promise<import('node:http').Server>(res => {
          const s = app.listen(0, '127.0.0.1', () => res(s));
        });
        const port = (server.address() as { port: number }).port;
        browser = await chromium.launch({ executablePath: chromePath, headless: true });
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await page.addInitScript(([t]) => {
          localStorage.setItem('helpdesk_auth_token', t);
          localStorage.setItem('helpdesk_active_branch', '1');
        }, [tok]);
        await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
        await page.waitForSelector('[data-nav="native-dashboard"]');
        await page.click('[data-nav="native-dashboard"]');
        await page.waitForSelector('text=Operations Summary');
        await page.screenshot({ path: join(shotDir, 'dashboard-operations.png') });

        await page.click('[data-nav="customers"]');
        await page.waitForSelector('text=Customers (ERPNext-Owned Master)');
        try {
          await page.waitForSelector('text=Parity Telecom Ltd', { timeout: 10_000 });
        } catch (err) {
          const txt = await page.evaluate(() => document.body.innerText);
          throw new Error(`Parity Telecom Ltd not rendered. Body: ${txt.slice(0, 600)} | Orig: ${err}`);
        }
        await page.click('button:has-text("View Profile") >> nth=0');
        await page.waitForSelector('button:has-text("Communications & Email")');
        await page.click('button:has-text("Communications & Email")');
        await page.waitForSelector('#comm-tpl-select');
        await page.selectOption('#comm-tpl-select', { index: 1 });
        await page.click('button:has-text("Log Email")');
        await page.waitForSelector('text=Email →');
        await page.screenshot({ path: join(shotDir, 'customer-comms-sidebar.png') });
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
