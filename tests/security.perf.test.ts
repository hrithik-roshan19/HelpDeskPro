import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { ZohoFsmClient, type ZohoHttpRequest, type ZohoHttpResponse, type ZohoTransport } from '../src/server/integrations/zohoClient.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { publishCacheSnapshot } from '../src/server/services/syncService.ts';
import { istDateString } from '../src/server/utils/calendar.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

class SpyZeroZohoTransport implements ZohoTransport {
  calls: ZohoHttpRequest[] = [];
  async request(req: ZohoHttpRequest): Promise<ZohoHttpResponse> {
    this.calls.push(req);
    return { httpCode: 500, body: { error: 'Must not be called on ordinary reads' }, raw: '{}', error: null };
  }
}

test(
  'Phase 6 security & performance: RBAC, cross-branch isolation, upload validation, CSV/secret hygiene, and populated /today.json <200ms p50',
  { skip: !canRun },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-secperf-'));
    const loggedLines: string[] = [];

    try {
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

        await tx.tenant.createMany({ data: [{ id: 1n, code: 'sec-t1' }, { id: 2n, code: 'sec-t2' }] });
        await tx.branch.createMany({ data: [{ id: 1n, tenantId: 1n, code: 'b1' }, { id: 2n, tenantId: 2n, code: 'b2' }] });

        const adminRole = await tx.role.create({ data: { code: 'administrator' } });
        const agentRole = await tx.role.create({ data: { code: 'agent' } });
        const pWild = await tx.permission.create({ data: { code: '*' } });
        const pRead = await tx.permission.create({ data: { code: 'tickets:read' } });
        const pWrite = await tx.permission.create({ data: { code: 'tickets:write' } });
        const pMaster = await tx.permission.create({ data: { code: 'master:read' } });

        await tx.rolePermission.create({ data: { roleId: adminRole.id, permissionId: pWild.id } });
        await tx.rolePermission.createMany({
          data: [
            { roleId: agentRole.id, permissionId: pRead.id },
            { roleId: agentRole.id, permissionId: pWrite.id },
            { roleId: agentRole.id, permissionId: pMaster.id },
          ],
        });

        const adminUser = await tx.user.create({
          data: { id: 1n, login: 'sec.admin.b1', passwordHash: hashPassword('Sec#Admin1'), disabled: false },
        });
        const agentUser = await tx.user.create({
          data: { id: 2n, login: 'sec.agent.b1', passwordHash: hashPassword('Sec#Agent1'), disabled: false },
        });
        await tx.branchGrant.createMany({
          data: [
            { branchId: 1n, userId: adminUser.id, roleId: adminRole.id },
            { branchId: 1n, userId: agentUser.id, roleId: agentRole.id },
          ],
        });

        // Seed populated dataset for Branch 1 (250 tickets + 25 blockers + 25 visits) + 1 isolated ticket in Branch 2
        const now = new Date();
        const todayStr = istDateString(now);
        for (let i = 1; i <= 250; i++) {
          await tx.ticket.create({
            data: {
              branchId: 1n,
              localId: `LOCAL-PERF-${i}`,
              ticketNo: `TKT-PERF-${i}`,
              createdAtUtc: now,
              createdAtUtcSource: now.toISOString(),
              companyName: i === 1 ? '=CMD|calc!A0' : `Perf Customer ${i}`,
              contactName: `Contact ${i}`,
              summary: i === 1 ? '<script>alert(1)</script> Printer issue' : `Ticket issue summary #${i}`,
              priority: i % 4 === 0 ? 'Critical' : 'Medium',
              sla: '24',
              localStatus: i % 5 === 0 ? 'closed' : 'open',
              isClosed: i % 5 === 0 ? 1n : 0n,
              zohoStatus: 'success',
              zohoRecordId: `990${i}`,
              zohoRecordUid: `WO-990${i}`,
            },
          });
        }
        await tx.ticket.create({
          data: {
            branchId: 2n,
            localId: 'LOCAL-B2-SECRET',
            ticketNo: 'TKT-B2-SECRET',
            createdAtUtc: now,
            companyName: 'Branch 2 Confidential Co',
            summary: 'Confidential B2 issue',
            localStatus: 'open',
            isClosed: 0n,
          },
        });

        const firstTicket = await tx.ticket.findUnique({ where: { branchId_localId: { branchId: 1n, localId: 'LOCAL-PERF-1' } } });
        for (let b = 1; b <= 20; b++) {
          await tx.blocker.create({
            data: {
              branchId: 1n,
              ticketId: firstTicket!.id,
              localId: firstTicket!.localId,
              reason: 'power_unavailable',
              reasonLabel: 'Power not available at site',
              responsible: 'customer',
              severity: 'high',
              details: `Blocker #${b}`,
              reportedBy: 'sec.admin.b1',
              reportedAtUtc: now,
              reportedAtUtcSource: now.toISOString(),
              expectedClearOn: todayStr,
              status: 'open',
            },
          });
        }
      });

      const workOrders = Array.from({ length: 250 }, (_, idx) => ({
        record_id: `990${idx + 1}`,
        name: `WO-990${idx + 1}`,
        company: `Perf Customer ${idx + 1}`,
        summary: `FSM job #${idx + 1}`,
        status: 'Open',
        priority: 'Medium',
        created: `${istDateString()}T09:00:00Z`,
      }));
      await publishCacheSnapshot(prisma, {
        branchId: 1n,
        stream: 'today_fsm',
        recordCount: workOrders.length,
        lastSuccessUtc: new Date(),
        payload: {
          fetched_at: new Date().toISOString(),
          work_orders: workOrders,
          technicians: { '9901': 'Ravi Kumar' },
        },
      });

      const secretValue = 'S'.repeat(64);
      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: secretValue,
      });
      const spyTransport = new SpyZeroZohoTransport();
      const zoho = new ZohoFsmClient(
        {
          region: 'com',
          accountsUrl: 'https://accounts.zoho.com',
          baseUrl: 'https://fsm.zoho.com',
          clientId: 'cid',
          clientSecret: 'synth-client-secret-never-log',
          refreshToken: 'synth-refresh-token-never-log',
          workOrderType: 'Service',
          taxId: 'tax-1',
          taxName: 'GST18',
          taxPercentage: 18,
          recordUrlTemplate: '',
          autoPrice: false,
          statusCompleted: 'Completed',
          statusCancelled: 'Cancelled',
          dispatchStatus: 'Dispatched',
          defaultServiceId: '',
          defaultTerritoryId: '',
          dayStart: '09:00',
          dayEnd: '19:00',
          allowOverlap: false,
          bookUnassigned: true,
          timeoutMs: 5000,
        },
        spyTransport,
      );
      const logger = new StructuredLogger('info', line => loggedLines.push(line));
      const app = createApp({ env, prisma, logger, zoho, attachmentsDir: attachDir, distDir: resolve('dist/client') });

      const adminToken = (await request(app).post('/api/auth/login').send({ login: 'sec.admin.b1', password: 'Sec#Admin1' })).body.token;
      const agentToken = (await request(app).post('/api/auth/login').send({ login: 'sec.agent.b1', password: 'Sec#Agent1' })).body.token;
      const adminB1 = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': '1' };
      const agentB1 = { Authorization: `Bearer ${agentToken}`, 'X-Branch-Id': '1' };

      // Security checks
      assert.equal((await request(app).get('/tickets.json')).status, 401);
      assert.equal((await request(app).get('/tickets.json').set('Authorization', 'Bearer tampered.invalid.sig').set('X-Branch-Id', '1')).status, 401);
      const expiredToken = signSessionToken('1', secretValue, -10);
      assert.equal((await request(app).get('/tickets.json').set('Authorization', `Bearer ${expiredToken}`).set('X-Branch-Id', '1')).status, 401);

      // Missing branch & cross-branch denial
      assert.equal((await request(app).get('/tickets.json').set('Authorization', `Bearer ${adminToken}`)).status, 400);
      assert.equal((await request(app).get('/tickets.json').set(adminB1).set('X-Branch-Id', '2')).status, 403);
      assert.equal((await request(app).get('/ticket-detail.json?id=LOCAL-B2-SECRET').set(adminB1)).status, 404);

      // Agent role denied ticket delete & CSV export (least privilege)
      assert.equal((await request(app).post('/ticket-delete').set(agentB1).send({ local_id: 'LOCAL-PERF-1' })).status, 403);
      assert.equal((await request(app).get('/export.csv?type=tickets').set(agentB1)).status, 403);

      // Malicious upload spoofed as .pdf containing HTML/script rejected
      const badUpload = await new Promise<{ status: number }>(resUpload => {
        const srv = app.listen(0, '127.0.0.1', async () => {
          try {
            const port = (srv.address() as { port: number }).port;
            const fd = new FormData();
            fd.append('batch_id', 'sec_batch');
            fd.append('file', new Blob(['<script>alert(1)</script>'], { type: 'application/pdf' }), '../../evil.pdf');
            const r = await fetch(`http://127.0.0.1:${port}/upload`, { method: 'POST', headers: adminB1, body: fd });
            resUpload({ status: r.status });
          } finally {
            srv.close();
          }
        });
      });
      assert.equal(badUpload.status >= 400 && badUpload.status < 500, true, 'Spoofed script upload must be rejected');

      // CSV formula neutralization
      const csvRes = await request(app).get('/export.csv?type=tickets').set(adminB1);
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.text, /'=CMD\|calc!A0/);

      // Settings & logs leak check
      const settingsRes = await request(app).get('/api/settings').set(adminB1);
      const settingsStr = JSON.stringify(settingsRes.body);
      assert.equal(settingsStr.includes(secretValue), false);
      assert.equal(settingsStr.includes('synth-refresh-token'), false);

      // Performance benchmark on populated DB (20 reads of /today.json)
      const samplesMs: number[] = [];
      for (let i = 0; i < 20; i++) {
        const t0 = performance.now();
        const r = await request(app).get('/today.json').set(adminB1);
        const dt = performance.now() - t0;
        assert.equal(r.status, 200);
        assert.equal(r.body.fsm_sync.available, true);
        assert.equal(r.body.fsm_jobs.length, 250);
        samplesMs.push(dt);
      }
      samplesMs.sort((a, b) => a - b);
      const p50 = samplesMs[Math.floor(samplesMs.length * 0.5)]!;
      const p95 = samplesMs[Math.floor(samplesMs.length * 0.95)]!;
      console.log(`POPULATED_TODAY_BENCHMARK count=20 p50_ms=${p50.toFixed(2)} p95_ms=${p95.toFixed(2)} max_ms=${samplesMs[samplesMs.length - 1]!.toFixed(2)} zoho_calls=${spyTransport.calls.length}`);

      assert.equal(spyTransport.calls.length, 0, 'Populated /today.json reads must make 0 Zoho API calls');
      assert.equal(p50 < 200, true, `Expected /today.json p50 < 200ms, got ${p50.toFixed(2)}ms`);

      const logBlob = loggedLines.join('\n');
      assert.equal(logBlob.includes(secretValue), false);
      assert.equal(logBlob.includes('synth-refresh-token'), false);
    } finally {
      await prisma.$disconnect();
      rmSync(attachDir, { recursive: true, force: true });
    }
  },
);
