import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashOpaqueToken, hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { ZohoFsmClient, type ZohoHttpRequest, type ZohoHttpResponse, type ZohoTransport } from '../src/server/integrations/zohoClient.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { rolloverPlannerForBranch } from '../src/server/services/syncService.ts';
import { runWorkerTick } from '../src/server/worker.ts';
import { enqueueJob, ensureScheduledBranchJobs, processJob } from '../src/server/workers/jobRunner.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRunMySql = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

class SyntheticZohoTransport implements ZohoTransport {
  calls: ZohoHttpRequest[] = [];
  failNextWorkOrders = false;
  failStatusUpdate = false;
  unauthorizedOnce = true;
  woCounter = 90000;

  async request(req: ZohoHttpRequest): Promise<ZohoHttpResponse> {
    this.calls.push(req);
    if (req.url.includes('/oauth/v2/token')) {
      return {
        httpCode: 200,
        body: { access_token: 'synth-access-token-' + this.calls.length, expires_in: 3600 },
        raw: '{}',
        error: null,
      };
    }
    if (this.unauthorizedOnce && req.headers.Authorization?.startsWith('Zoho-oauthtoken synth-access-token-1')) {
      this.unauthorizedOnce = false;
      return { httpCode: 401, body: { code: 'INVALID_TOKEN' }, raw: '{}', error: null };
    }
    if (req.method === 'POST' && req.url.endsWith('/fsm/v1/Work_Orders')) {
      this.woCounter += 1;
      const id = String(this.woCounter);
      return {
        httpCode: 201,
        body: { status: 'success', data: [{ id, Name: `WO-${id}` }] },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'PUT' && req.url.includes('/fsm/v1/Work_Orders/')) {
      if (this.failStatusUpdate) {
        return { httpCode: 400, body: { message: 'FSM refused status change' }, raw: '{}', error: null };
      }
      return { httpCode: 200, body: { status: 'success', data: [{ id: '90001' }] }, raw: '{}', error: null };
    }
    if (req.method === 'DELETE' && req.url.includes('/fsm/v1/Work_Orders/')) {
      return { httpCode: 200, body: { status: 'success' }, raw: '{}', error: null };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Work_Orders/')) {
      return {
        httpCode: 200,
        body: {
          data: {
            Work_Orders: [{
              id: '90001',
              Name: 'WO-90001',
              Status: 'In Progress',
              Billing_Status: 'Not Yet Invoiced',
              Sub_Total: 1000,
              Tax_Amount: 180,
              Grand_Total: 1180,
              Service_Line_Items: [{ id: 'li-1', Service: { id: 'svc-1', name: 'Repair' }, Quantity: 1, Unit: 'Each', List_Price: 1000, Discount: 0, Amount: 1000, Tax: { Tax_Id: 'tax-1', Tax_Name: 'GST18', Tax_Percentage: 18 } }],
            }],
          },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Work_Orders?')) {
      if (this.failNextWorkOrders) {
        this.failNextWorkOrders = false;
        return { httpCode: 200, body: { data: { Work_Orders: [] }, info: { more_records: 'true' } }, raw: '{}', error: null };
      }
      return {
        httpCode: 200,
        body: {
          data: {
            Work_Orders: [{
              id: '90001',
              Name: 'WO-90001',
              Summary: 'Synced summary',
              Status: 'Completed',
              Priority: 'High',
              Created_Time: new Date().toISOString(),
              Company: { id: 'comp-1', name: 'Synthetic Co' },
              Contact: { id: 'cont-1', name: 'Asha' },
              Owner: { name: 'Ravi' },
            }],
          },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Service_Appointments')) {
      return {
        httpCode: 200,
        body: {
          data: {
            Service_Appointments: [{
              id: 'ap-1',
              Name: 'AP-001',
              Work_Order: { id: '90001' },
              $Service_Resources: [{ id: 'res-1', name: 'Ravi Kumar' }],
            }],
          },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Service_Reports')) {
      return {
        httpCode: 200,
        body: {
          data: {
            Service_Reports: [{
              id: 'rep-100',
              Appointment: { id: 'ap-1', name: 'AP-001' },
              $customer_feedback: { Customer_Rating: 5, Customer_Feedback: 'Good onsite work' },
            }],
          },
          info: { more_records: false },
        },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Companies')) {
      return {
        httpCode: 200,
        body: { data: { Companies: [{ id: 'comp-1', Company_Name: 'Synthetic Co', Service_Address: { id: 'addr-1', Street_1: '10 MG Road', City: 'Bengaluru' } }] }, info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Contacts')) {
      return {
        httpCode: 200,
        body: { data: { Contacts: [{ id: 'cont-1', Full_Name: 'Asha', First_Name: 'Asha', Last_Name: '', Company: { id: 'comp-1' }, Mobile: '9999900000' }] }, info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Service_And_Parts')) {
      return {
        httpCode: 200,
        body: { data: { Service_And_Parts: [{ id: 'svc-1', Name: 'Repair', Type: 'Service', Unit_Price: 500, Unit: 'Each' }] }, info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Territories')) {
      return {
        httpCode: 200,
        body: { data: { Territories: [{ id: 'terr-1', Name: 'South' }] }, info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'GET' && req.url.includes('/fsm/v1/Users')) {
      return {
        httpCode: 200,
        body: { users: [{ id: 'u-1', full_name: 'Ravi Kumar', email: 'ravi@example.invalid', profile: { name: 'Field Agent' }, status: 'active' }], info: { more_records: false } },
        raw: '{}',
        error: null,
      };
    }
    if (req.method === 'PUT' && req.url.includes('/fsm/v1/Service_And_Parts/')) {
      return { httpCode: 200, body: { status: 'success' }, raw: '{}', error: null };
    }
    return { httpCode: 404, body: { message: 'Unmocked' }, raw: '{}', error: null };
  }
}

test('Phase 3 & 5 end-to-end: all 38 Express routes + Zoho FSM + background workers against MySQL 8.0.46', {
  skip: canRunMySql ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async t => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  const attachDir = mkdtempSync(join(tmpdir(), 'helpdesk-attach-'));
  t.after(async () => {
    await prisma.$disconnect();
    rmSync(attachDir, { recursive: true, force: true });
  });

  // Reset and seed synthetic tenants, branches, roles, permissions, and users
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

    await tx.tenant.createMany({ data: [{ id: 1n, code: 't1' }, { id: 2n, code: 't2' }] });
    await tx.branch.createMany({ data: [{ id: 1n, tenantId: 1n, code: 'b1' }, { id: 2n, tenantId: 2n, code: 'b2' }] });
    const adminRole = await tx.role.create({ data: { code: 'administrator' } });
    const wildcard = await tx.permission.create({ data: { code: '*' } });
    await tx.rolePermission.create({ data: { roleId: adminRole.id, permissionId: wildcard.id } });
    const u1 = await tx.user.create({
      data: { id: 101n, login: 'admin.b1', passwordHash: hashPassword('Pass#12345'), disabled: false },
    });
    await tx.branchGrant.create({ data: { branchId: 1n, userId: u1.id, roleId: adminRole.id } });
  });

  const transport = new SyntheticZohoTransport();
  const zoho = new ZohoFsmClient({
    region: 'in',
    accountsUrl: 'https://accounts.example.invalid',
    baseUrl: 'https://fsm.example.invalid',
    clientId: 'cid',
    clientSecret: 'csec',
    refreshToken: 'rtok',
    workOrderType: 'Service',
    taxId: 'tax-1',
    taxName: 'GST18',
    taxPercentage: 18,
    recordUrlTemplate: 'https://fsm.example.invalid/wo/{id}',
    autoPrice: false,
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    dispatchStatus: 'Dispatched',
    defaultServiceId: 'svc-1',
    defaultTerritoryId: 'terr-1',
    dayStart: '09:00',
    dayEnd: '18:00',
    allowOverlap: true,
    bookUnassigned: true,
    timeoutMs: 5000,
  }, transport);

  const env = loadEnv({
    NODE_ENV: 'test',
    TZ: 'UTC',
    DATABASE_URL: testDbUrl,
    HELPDESK_SESSION_SECRET: 'synthetic-test-secret-minimum-32-chars!!',
  });
  const app = createApp({
    env,
    prisma,
    logger: new StructuredLogger('error', () => {}),
    zoho,
    attachmentsDir: attachDir,
  });

  // 1. Auth login & RBAC
  const loginRes = await request(app).post('/api/auth/login').send({ login: 'admin.b1', password: 'Pass#12345' });
  assert.equal(loginRes.status, 200);
  const jwt = String(loginRes.body.token);
  const b1 = { Authorization: `Bearer ${jwt}`, 'X-Branch-Id': '1' };
  const b2 = { Authorization: `Bearer ${jwt}`, 'X-Branch-Id': '2' };

  assert.equal((await request(app).get('/').set(b1)).status, 200);
  assert.equal((await request(app).get('/index.php').set(b1)).status, 200);
  assert.equal((await request(app).get('/feedback')).status, 200);
  assert.equal((await request(app).get('/tickets.json').set(b2)).status, 403);

  // 2. Ordinary reads do NOT call Zoho; explicit refresh=1 populates master cache
  const zohoCallsBeforeRead = transport.calls.length;
  const cachedEmpty = await request(app).get('/fsm-data.json').set(b1);
  assert.equal(cachedEmpty.status, 200);
  assert.equal(transport.calls.length, zohoCallsBeforeRead, 'Ordinary read must not trigger Zoho');

  const todayBeforeSync = await request(app).get('/today.json').set(b1);
  assert.equal(todayBeforeSync.status, 200);
  assert.equal(todayBeforeSync.body.fsm_sync.available, false);
  assert.equal(transport.calls.length, zohoCallsBeforeRead, 'Today read must not trigger Zoho');

  const refreshedMaster = await request(app).get('/fsm-data.json?refresh=1').set(b1);
  assert.equal(refreshedMaster.status, 200);
  assert.equal(refreshedMaster.body.companies.length, 1);

  // 3. Agents CRUD, empty-overwrite 409, ignore/restore, and FSM import
  assert.equal((await request(app).post('/import-agents.json').set(b1)).body.added, 1);
  assert.equal((await request(app).get('/agents.json').set(b1)).body.length, 1);
  assert.equal((await request(app).post('/agents.json').set(b1).send([])).status, 409);
  assert.equal((await request(app).post('/agent-ignore').set(b1).send({ name: 'Ravi Kumar' })).body.success, true);
  assert.equal(Object.keys((await request(app).get('/agent-ignore').set(b1)).body.ignored).length, 1);
  assert.equal((await request(app).post('/agent-ignore').set(b1).send({ restore: 'Ravi Kumar' })).body.success, true);

  // 4. Attachments upload (magic-byte verified), download, and pre-ticket delete
  const pdfBytes = Buffer.from('%PDF-1.4\n%synthetic\n');
  const up1 = await new Promise<{ status: number; body: Record<string, unknown> }>((resolveUpload, rejectUpload) => {
    // Use native fetch against ephemeral HTTP server for multipart FormData test
    const srv = app.listen(0, '127.0.0.1', async () => {
      try {
        const addr = srv.address() as { port: number };
        const fd = new FormData();
        fd.append('batch_id', 'batch_alpha_1');
        fd.append('file', new Blob([pdfBytes], { type: 'application/pdf' }), 'quote.pdf');
        const r = await fetch(`http://127.0.0.1:${addr.port}/upload`, {
          method: 'POST',
          headers: b1,
          body: fd,
        });
        const json = (await r.json()) as Record<string, unknown>;
        resolveUpload({ status: r.status, body: json });
      } catch (e) {
        rejectUpload(e);
      } finally {
        srv.close();
      }
    });
  });
  assert.equal(up1.status, 200);
  assert.equal(up1.body.success, true);
  const fileId = (up1.body.file as { id: number }).id;

  const dlOk = await request(app).get(`/attachment?id=${fileId}`).set(b1);
  assert.equal(dlOk.status, 200);
  assert.equal(dlOk.headers['x-content-type-options'], 'nosniff');
  assert.equal((await request(app).get(`/attachment?id=${fileId}`).set(b2)).status, 403);

  // 5. AMC contract create, list, company filter, report, and invalid date rejection
  const amcBad = await request(app).post('/amc.json').set(b1).send({ company_name: 'Synthetic Co', start_date: '2026-12-10', end_date: '2026-12-01' });
  assert.equal(amcBad.status, 400);
  const amcOk = await request(app).post('/amc.json').set(b1).send({ company_name: 'Synthetic Co', company_id: 'comp-1', start_date: '2026-01-01', end_date: '2026-12-31', covered_products: 'CCTV NVR' });
  assert.equal(amcOk.status, 200);
  const amcId = String(amcOk.body.id);
  assert.equal((await request(app).get('/amc.json?company_id=comp-1').set(b1)).body.amc.length, 1);

  // 6. Ticket draft registration -> AMC/address validation -> draft completion without duplication
  const draftRes = await request(app).post('/submit_ticket.php').set(b1).send({
    is_draft: true,
    company_id: 'comp-1',
    company_name: 'Synthetic Co',
    summary: '=Printer नहीं चल रहा',
    batch_id: 'batch_alpha_1',
    diagnostics: JSON.stringify([{ n: 1, q: 'Power?', a: 'Nahi', equipment_type: 'Printer' }]),
  });
  assert.equal(draftRes.status, 200);
  assert.equal(draftRes.body.draft, true);
  const localId = String(draftRes.body.local_id);

  // Linked attachment cannot be deleted once bound to ticket
  assert.equal((await request(app).post('/attachment-delete').set(b1).send({ id: fileId, batch_id: 'batch_alpha_1' })).body.success, false);

  // Finalizing AMC service without amc_id fails
  const needAmc = await request(app).post('/submit_ticket.php').set(b1).send({
    existing_local_id: localId,
    company_id: 'comp-1',
    contact_id: 'cont-1',
    service_id: 'svc-1',
    service_name: 'AMC Visit',
    service_address_id: 'addr-1',
    summary: '=Printer नहीं चल रहा',
  });
  assert.equal(needAmc.status, 400);
  assert.equal(needAmc.body.needs_amc, true);

  // Finalizing draft updates same ticket & creates Work Order in Zoho
  const finalRes = await request(app).post('/submit_ticket.php').set(b1).send({
    existing_local_id: localId,
    company_id: 'comp-1',
    company_name: 'Synthetic Co',
    contact_id: 'cont-1',
    contact_name: 'Asha',
    service_id: 'svc-1',
    service_name: 'AMC Visit',
    service_address_id: 'addr-1',
    amc_id: amcId,
    summary: '=Printer नहीं चल रहा',
  });
  assert.equal(finalRes.status, 200);
  assert.equal(finalRes.body.local_id, localId);
  assert.equal(finalRes.body.zoho.synced, true);
  assert.equal(await prisma.ticket.count({ where: { branchId: 1n } }), 1);

  assert.equal((await request(app).get(`/amc.json?report=${amcId}`).set(b1)).body.summary.total, 1);
  assert.equal((await request(app).get('/tickets.json?view=table').set(b1)).body.length, 1);
  assert.equal((await request(app).get(`/ticket-detail.json?id=${encodeURIComponent(localId)}`).set(b1)).body.ticket.attachments.length, 1);
  assert.equal((await request(app).get('/duplicate-check.json?company_id=comp-1&summary=Printer').set(b1)).body.open.length, 1);

  // 7. Charges read/save/rate update
  assert.equal((await request(app).get(`/charges.json?id=${encodeURIComponent(localId)}`).set(b1)).body.totals.grand_total, 1180);
  assert.equal((await request(app).post('/charges.json').set(b1).send({ local_id: localId, lines: [{ service_id: 'svc-1', quantity: 2, list_price: 500 }] })).body.success, true);
  assert.equal((await request(app).post('/charges.json').set(b1).send({ update_rates: true, rates: [{ service_id: 'svc-1', service: 'Repair', price: 600 }] })).body.success, true);

  // 8. Planner add, load, assign-engineer, schedule, pending-calls, plan-to-call
  assert.equal((await request(app).post('/planner.json').set(b1).send({ plan_date: '2026-12-08', summary: 'Planned check', engineers: ['Ravi Kumar'], time_from: '14:00', time_to: '10:00' })).status, 400);
  const planAdd = await request(app).post('/planner.json').set(b1).send({ plan_date: '2026-12-08', summary: 'Planned check', engineers: ['Ravi Kumar'], time_from: '10:00', time_to: '12:00', company_id: 'comp-1', contact_id: 'cont-1', address_id: 'addr-1' });
  assert.equal(planAdd.status, 200);
  const planId = planAdd.body.id;
  assert.equal((await request(app).get('/planner.json?date=2026-12-08').set(b1)).body.rows.length, 1);
  assert.equal((await request(app).post('/assign-engineer').set(b1).send({ local_id: localId, engineers: ['Ravi Kumar'], push_fsm: true, date: '2026-12-08', time_from: '10:00', time_to: '12:00' })).body.fsm_pushed, true);
  assert.equal((await request(app).get('/engineer-schedule.json?names=Ravi%20Kumar&date=2026-12-08').set(b1)).body.suggested.from, '12:00');
  assert.equal((await request(app).get('/pending-calls.json').set(b1)).body.success, true);
  const p2c = await request(app).post('/plan-to-call').set(b1).send({ plan_id: planId, service_id: 'svc-1' });
  assert.equal(p2c.body.created_locally, true);

  // 9. Visits, Blockers, and Status close gate
  const badOutcome = await request(app).post('/visit-outcome').set(b1).send({ local_id: localId, outcome: 'partial', reason_code: 'power_unavailable', notes: 'hi' });
  assert.equal(badOutcome.status, 400);
  assert.equal(badOutcome.body.needs_note, true);

  const partialOutcome = await request(app).post('/visit-outcome').set(b1).send({ local_id: localId, outcome: 'partial', reason_code: 'power_unavailable', notes: 'Site power was off during visit', engineer: 'Ravi Kumar' });
  assert.equal(partialOutcome.status, 200);
  const blockerId = partialOutcome.body.blocker.id;
  assert.equal((await request(app).get('/blockers.json').set(b1)).body.open.length, 1);
  assert.equal((await request(app).post('/blocker-resolve').set(b1).send({ id: blockerId, note: 'UPS restored' })).body.success, true);

  const completeOutcome = await request(app).post('/visit-outcome').set(b1).send({ local_id: localId, outcome: 'completed', notes: 'Done', engineer: 'Ravi Kumar' });
  assert.equal(completeOutcome.body.needs_feedback, true);
  assert.equal((await request(app).get('/visits.json').set(b1)).body.kpis.total_visits, 2);

  // Close without feedback rejected unless >= 10 char note
  const closeNoFb = await request(app).post('/ticket-status').set(b1).send({ local_id: localId, status: 'closed', note: 'short' });
  assert.equal(closeNoFb.status, 400);
  assert.equal(closeNoFb.body.needs_feedback, true);

  // 10. Feedback token lifecycle + phone feedback + FSM feedback comparison
  const fbReq = await request(app).post('/feedback.json').set(b1).send({ local_id: localId });
  assert.equal(fbReq.status, 200);
  const fbToken = String(fbReq.body.token);
  assert.equal((await request(app).get(`/feedback-data.json?t=${encodeURIComponent(fbToken)}`)).body.success, true);
  assert.equal((await request(app).post('/feedback-submit').send({ t: fbToken, overall: 2, engineer: 3, resolved: 'partly', comments: 'Slow' })).body.success, true);
  // Single-use token rejects replay
  assert.equal((await request(app).get(`/feedback-data.json?t=${encodeURIComponent(fbToken)}`)).body.already, true);
  assert.equal((await request(app).post('/feedback-record').set(b1).send({ local_id: localId, overall: 5 })).body.success, false);
  assert.equal((await request(app).get('/feedback.json').set(b1)).body.stats.responses, 1);

  assert.equal((await request(app).post('/fsm-feedback.json').set(b1)).body.stored, 1);
  const cmp = await request(app).get('/fsm-feedback.json').set(b1);
  assert.equal(cmp.body.comparison[0].mismatch, true);

  // Now ticket can be closed with feedback present
  assert.equal((await request(app).post('/ticket-status').set(b1).send({ local_id: localId, status: 'closed' })).status, 200);
  assert.equal((await request(app).get('/ticket-status').set(b1)).body.counts.closed, 1);

  // 11. CSV export (UTF-8 BOM + Excel formula escaping)
  const csvRes = await request(app).get('/export.csv?type=tickets').set(b1);
  assert.equal(csvRes.status, 200);
  assert.match(csvRes.text, /^\uFEFF/);
  assert.match(csvRes.text, /'=Printer/);

  // 12. Phase 5 Sync, Snapshot Preservation on Failure, Background Jobs, and IST Rollover
  assert.equal((await request(app).post('/sync-status.json').set(b1)).body.snapshot_refreshed, true);
  assert.equal((await request(app).get('/sync-status-state.json').set(b1)).body.state.snapshot_refreshed, true);
  assert.equal((await request(app).get('/today.json').set(b1)).body.fsm_sync.available, true);

  // Pagination failure must NOT overwrite last valid Today snapshot
  transport.failNextWorkOrders = true;
  await enqueueJob(prisma, {
    branchId: 1n,
    kind: 'sync_status',
    idempotencyKey: 'sync_status:forced-failure-check',
    scheduledAtUtc: new Date('2026-12-08T09:59:00Z'),
  });
  const jobRes = await processJob(prisma, zoho, 'worker-test-1', new Date('2026-12-08T10:00:00Z'));
  assert.equal(jobRes?.status, 'retry_wait');
  assert.equal((await request(app).get('/today.json').set(b1)).body.fsm_sync.available, true);

  // Midnight IST rollover preserves CallPlan.id and skips completed/closed tickets
  const rolloverPlan = await prisma.callPlan.create({
    data: {
      branchId: 1n,
      planDate: new Date('2026-12-07T00:00:00Z'),
      planDateSource: '2026-12-07',
      summary: 'Overdue unlinked visit',
      createdAtUtc: new Date(),
    },
  });
  const rolled = await rolloverPlannerForBranch(prisma, 1n, zoho, { now: new Date('2026-12-08T00:05:00+05:30'), forceRetry: true });
  assert.equal(rolled.success, true);
  const refreshedPlan = await prisma.callPlan.findUnique({ where: { id: rolloverPlan.id } });
  assert.equal(refreshedPlan?.planDate.toISOString().slice(0, 10), '2026-12-08');

  // 13. Import FSM & Create-in-FSM & Ticket Delete archive
  assert.equal((await request(app).post('/import-fsm.json').set(b1).send({ pages: 1 })).body.success, true);
  assert.equal((await request(app).post('/import-fsm.json').set(b1).send({ remove: true })).body.success, true);
  const draft2 = await request(app).post('/submit_ticket.php').set(b1).send({ is_draft: true, company_id: 'comp-1', summary: 'Create in FSM later' });
  const local2 = String(draft2.body.local_id);
  const createFsm = await request(app).post('/create-in-fsm').set(b1).send({ local_id: local2, contact_id: 'cont-1', service_id: 'svc-1' });
  assert.equal(createFsm.status, 200);
  const delRes = await request(app).post('/ticket-delete').set(b1).send({ local_id: localId, also_fsm: false });
  assert.equal(delRes.body.success, true);
  assert.equal(await prisma.deletedTicket.count({ where: { branchId: 1n, localId } }), 1);

  // Verify expired feedback token is rejected cleanly
  const expiredToken = 'expired-synth-token';
  const remainingTicket = await prisma.ticket.findFirst({ where: { branchId: 1n } });
  await prisma.feedback.create({
    data: {
      branchId: 1n,
      ticketId: remainingTicket!.id,
      localId: remainingTicket!.localId,
      tokenHash: hashOpaqueToken(expiredToken),
      createdAtUtc: new Date(Date.now() - 10 * 86400_000),
      expiresAtUtc: new Date(Date.now() - 1000),
    },
  });
  const expCheck = await request(app).get(`/feedback-data.json?t=${expiredToken}`);
  assert.equal(expCheck.body.success, false);
  assert.match(expCheck.body.error, /expired/i);

  // Worker tick visits both branches, schedules idempotent jobs, and drains due queue
  const tickRes = await runWorkerTick({
    prisma,
    zoho,
    logger: new StructuredLogger('error', () => {}),
    leaseOwner: 'worker-cli-test',
    now: new Date('2026-12-08T11:30:00Z'),
  });
  assert.equal(tickRes.branchesVisited, 2);
  assert.equal(tickRes.processed.length >= 2, true);
});
