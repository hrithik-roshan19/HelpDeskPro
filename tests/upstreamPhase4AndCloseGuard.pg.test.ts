import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';

loadLocalEnvFile();

const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = process.env.HELPDESK_APPROVED_TEST_DB === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

test(
  'Upstream Parity (653b0a2, 6dbb463): Call Planner reschedules, status=all, site coordinates & Ticket close guard',
  { skip: !canRun, timeout: 120_000 },
  async () => {
    process.env.ERPNEXT_MODE = 'simulated';
    process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
    process.env.LYSTLOC_MODE = 'simulated';

    const baseEnv = loadEnv();
    const prisma = createPrismaClient(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-p4cg-'));
    try {
      await prisma.$executeRawUnsafe(
        'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ServiceCall", "CallReschedule", "Ticket", "service_reports", "number_sequences" RESTART IDENTITY CASCADE',
      );

      await prisma.tenant.create({ data: { id: 1n, code: 't-p4cg' } });
      await prisma.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
      await prisma.branch.create({ data: { id: 2n, tenantId: 1n, code: 'HLD' } });
      const adminRole = await prisma.role.create({ data: { code: 'administrator' } });
      const wild = await prisma.permission.create({ data: { code: '*' } });
      await prisma.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wild.id } });

      const user = await prisma.user.create({
        data: {
          login: 'p4cg_admin@test.local',
          fullName: 'Phase4 Admin',
          passwordHash: hashPassword('AdminPass!2026'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({
        data: { userId: user.id, branchId: 1n, roleId: adminRole.id },
      });

      const customer = await prisma.customer.create({
        data: { branchId: 1n, name: 'Test Org Dehradun', status: 'Active' },
      });
      const site = await prisma.site.create({
        data: {
          branchId: 1n,
          customerId: customer.id,
          siteCode: 'SITE-P4-1',
          siteName: 'HQ Site',
          city: 'Dehradun',
          state: 'Uttarakhand',
          latitude: 30.3165,
          longitude: 78.0322,
        },
      });
      const cat = await prisma.ticketCategory.create({
        data: { branchId: 1n, name: 'Hardware' },
      });

      const ticket1 = await prisma.ticket.create({
        data: {
          branchId: 1n,
          localId: 'LOC-P4-1',
          ticketNumber: 'TKT-P4-001',
          customerId: customer.id,
          serviceSiteId: site.id,
          categoryId: cat.id,
          subject: 'Server UPS Check',
          localStatus: 'Resolved',
          priority: 'P2',
          resolutionType: 'Fixed',
          resolutionNotes: 'Replaced battery',
        },
      });
      await prisma.feedback.create({
        data: {
          branchId: 1n,
          ticketId: ticket1.id,
          localId: 'LOC-P4-1',
          tokenHash: Buffer.from('test-fb-1'),
          expiresAtUtc: new Date(Date.now() + 86400_000),
          overall: '5',
          resolved: 'Yes',
          submittedAtUtc: new Date(),
          createdAtUtc: new Date(),
        },
      });

      const ticket2 = await prisma.ticket.create({
        data: {
          branchId: 1n,
          localId: 'LOC-P4-2',
          ticketNumber: 'TKT-P4-002',
          customerId: customer.id,
          serviceSiteId: site.id,
          categoryId: cat.id,
          subject: 'Firewall Inspection',
          localStatus: 'Resolved',
          priority: 'P3',
          resolutionType: 'Fixed',
          resolutionNotes: 'Inspected',
        },
      });
      await prisma.feedback.create({
        data: {
          branchId: 1n,
          ticketId: ticket2.id,
          localId: 'LOC-P4-2',
          tokenHash: Buffer.from('test-fb-2'),
          expiresAtUtc: new Date(Date.now() + 86400_000),
          overall: '5',
          resolved: 'Yes',
          submittedAtUtc: new Date(),
          createdAtUtc: new Date(),
        },
      });

      const call1 = await prisma.serviceCall.create({
        data: {
          branchId: 1n,
          callNo: 'CALL-2612-0001',
          ticketId: ticket1.id,
          callType: 'Complaint',
          status: 'Completed',
          customerId: customer.id,
          siteId: site.id,
          categoryId: cat.id,
          subject: 'UPS Visit',
          priority: 'P2',
          coverage: 'Warranty',
          chargeType: 'Free (Warranty)',
          scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
        },
      });
      const call2 = await prisma.serviceCall.create({
        data: {
          branchId: 1n,
          callNo: 'CALL-2612-0002',
          ticketId: ticket2.id,
          callType: 'Inspection',
          status: 'Completed',
          customerId: customer.id,
          siteId: site.id,
          categoryId: cat.id,
          subject: 'Firewall Visit',
          priority: 'P3',
          coverage: 'Warranty',
          chargeType: 'Free (Warranty)',
          scheduledDate: new Date('2026-12-18T00:00:00.000Z'),
        },
      });
      // Reschedule records (branch 1 + branch 2 for isolation)
      await prisma.callReschedule.create({
        data: {
          branchId: 1n,
          callId: call1.id,
          fromDate: new Date('2026-12-17T00:00:00.000Z'),
          fromSlot: '10:00–12:00',
          toDate: new Date('2026-12-18T00:00:00.000Z'),
          toSlot: '14:00–16:00',
          requestedBy: 'Customer',
          reason: 'Site closed on 17th',
          userId: user.id,
        },
      });
      const branch2Customer = await prisma.customer.create({
        data: { branchId: 2n, name: 'Haldwani Org', status: 'Active' },
      });
      const branch2Site = await prisma.site.create({
        data: { branchId: 2n, customerId: branch2Customer.id, siteCode: 'SITE-HLD-1', siteName: 'HLD Site', city: 'Haldwani', state: 'Uttarakhand' },
      });
      const branch2Cat = await prisma.ticketCategory.create({ data: { branchId: 2n, name: 'Hardware' } });
      const branch2Call = await prisma.serviceCall.create({
        data: {
          branchId: 2n,
          callNo: 'CALL-2612-9001',
          callType: 'Inspection',
          status: 'Scheduled',
          customerId: branch2Customer.id,
          siteId: branch2Site.id,
          categoryId: branch2Cat.id,
          subject: 'Other branch',
          priority: 'P3',
          coverage: 'Warranty',
          chargeType: 'Free (Warranty)',
        },
      });
      await prisma.callReschedule.create({
        data: {
          branchId: 2n,
          callId: branch2Call.id,
          toDate: new Date('2026-12-19T00:00:00.000Z'),
          requestedBy: 'Office',
          reason: 'Other branch reschedule',
        },
      });

      // Draft service report on call1
      const sr1 = await prisma.serviceReport.create({
        data: {
          branchId: 1n,
          reportNo: 'FSR-2612-0001',
          ticketId: ticket1.id,
          callId: call1.id,
          visitDate: new Date('2026-12-18T00:00:00.000Z'),
          customerId: customer.id,
          siteId: site.id,
          status: 'Draft',
        },
      });

      const logger = new StructuredLogger();
      const app = createApp({ env: baseEnv, prisma, logger, attachmentsDir: attachDir });
      const loginRes = await request(app).post('/api/auth/login').send({
        login: user.login,
        password: 'AdminPass!2026',
      });
      assert.equal(loginRes.status, 200);
      const token = loginRes.body.token as string;
      const authHeaders = {
        Authorization: `Bearer ${token}`,
        'X-Branch-Id': '1',
      };

      // 1. GET /api/calls?status=all includes customer & site coordinates
      const callsRes = await request(app).get('/api/calls?status=all').set(authHeaders);
      assert.equal(callsRes.status, 200);
      assert.equal(callsRes.body.items.length, 2);
      assert.equal(callsRes.body.items[0].customer.name, 'Test Org Dehradun');
      assert.ok(callsRes.body.items[0].site.latitude != null);

      // 2. GET /api/calls/reschedules enforces branch isolation & returns byWho counts
      const reschedRes = await request(app).get('/api/calls/reschedules?requestedBy=Customer').set(authHeaders);
      assert.equal(reschedRes.status, 200);
      assert.equal(reschedRes.body.total, 1);
      assert.equal(reschedRes.body.items[0].callNo, 'CALL-2612-0001');
      assert.equal(reschedRes.body.byWho[0].requestedBy, 'Customer');

      // 3. GET /api/native/tickets?status=all returns tickets across statuses
      const tktListRes = await request(app).get('/api/native/tickets?status=all').set(authHeaders);
      assert.equal(tktListRes.status, 200);
      assert.equal(tktListRes.body.total, 2);

      // 4. Ticket1 detail shows serviceCalls + closeCheck.waiting
      const detail1Res = await request(app).get(`/api/native/tickets/${ticket1.id}`).set(authHeaders);
      assert.equal(detail1Res.status, 200);
      assert.equal(detail1Res.body.serviceCalls[0].reportNo, 'FSR-2612-0001');
      assert.equal(detail1Res.body.closeCheck.waiting.length, 1);

      // 5. Closing Ticket1 is blocked while FSR is Draft
      const closeBlocked1 = await request(app)
        .post(`/api/native/tickets/${ticket1.id}/transition`)
        .set(authHeaders)
        .send({ toStatus: 'Closed' });
      assert.equal(closeBlocked1.status, 409);

      // Approve FSR -> Ticket1 closes cleanly
      await prisma.serviceReport.update({ where: { id: sr1.id }, data: { status: 'Approved' } });
      const closeOk1 = await request(app)
        .post(`/api/native/tickets/${ticket1.id}/transition`)
        .set(authHeaders)
        .send({ toStatus: 'Closed' });
      assert.equal(closeOk1.status, 200);
      assert.equal(closeOk1.body.ticket.localStatus, 'Closed');

      // Q12 permanent closure still blocks reopening
      const reopenBlocked = await request(app)
        .post(`/api/native/tickets/${ticket1.id}/transition`)
        .set(authHeaders)
        .send({ toStatus: 'In Progress' });
      assert.equal(reopenBlocked.status, 403);

      // 6. Ticket2 has completed visit with NO FSR -> blocked without >=10 char exceptionNote, succeeds with exceptionNote
      const closeBlocked2 = await request(app)
        .post(`/api/native/tickets/${ticket2.id}/transition`)
        .set(authHeaders)
        .send({ toStatus: 'Closed', exceptionNote: 'short' });
      assert.equal(closeBlocked2.status, 409);

      const closeOk2 = await request(app)
        .post(`/api/native/tickets/${ticket2.id}/transition`)
        .set(authHeaders)
        .send({ toStatus: 'Closed', exceptionNote: 'Customer confirmed verbal sign-off on site' });
      assert.equal(closeOk2.status, 200);
      assert.equal(closeOk2.body.ticket.localStatus, 'Closed');
    } finally {
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
