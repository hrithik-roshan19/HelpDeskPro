import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { seedStageBPrototypeDefaults } from '../src/server/seed/stageBSeed.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

test('Phase 2 Service Calls, Dispatch, Calendar, Kanban, Rate Card, Charges, Approval, Billing, RBAC & Notifications', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
  timeout: 60_000,
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  try {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "RoleProfile", "AppSetting", "ChargeRate", "ServiceCall", "AppNotification", "PushSubscription" RESTART IDENTITY CASCADE',
    );
    await prisma.appSetting.upsert({
      where: { key: 'default_tax_rate' },
      create: { key: 'default_tax_rate', value: '18' },
      update: { value: '18' },
    });

    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const customer = await prisma.customer.findFirstOrThrow({ where: { branchId } });
    const site = await prisma.site.findFirstOrThrow({ where: { branchId, customerId: customer.id } });
    const category = await prisma.ticketCategory.findFirstOrThrow({ where: { branchId } });

    const secret = 'phase2-service-calls-secret-minimum-32-chars';
    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: secret,
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error') });

    const adminToken = signSessionToken(seeded.userIds.get('Admin')!.toString(), secret, 600);
    const engUserId = seeded.userIds.get('Engineer')!;
    const engToken = signSessionToken(engUserId.toString(), secret, 600);
    const adminHdr = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': branchId.toString() };
    const engHdr = { Authorization: `Bearer ${engToken}`, 'X-Branch-Id': branchId.toString() };

    // Create a second branch for cross-branch isolation test
    const otherBranch = await prisma.branch.create({
      data: { tenantId: seeded.tenantId, code: 'MUM-P2' },
    });
    const otherBranchHdr = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': otherBranch.id.toString() };

    // 1. Rate card & default GST setting
    const rateRes = await request(app).post('/api/rate-card').set(adminHdr).send({
      name: 'Standard Field Visit',
      lineType: 'Labour',
      rate: 1000,
      unit: 'per visit',
    });
    assert.equal(rateRes.status, 201);
    const gstRes = await request(app).put('/api/rate-card/settings/tax-rate').set(adminHdr).send({ defaultTaxRate: 18 });
    assert.equal(gstRes.status, 200);
    assert.equal(gstRes.body.defaultTaxRate, 18);

    const ratesList = await request(app).get('/api/rate-card').set(adminHdr);
    assert.equal(ratesList.status, 200);
    assert.ok(ratesList.body.items.some((r: { name: string }) => r.name === 'Standard Field Visit'));

    // 2. Complaint requires open ticket; Closed ticket blocked (Q12 preserved)
    const noTicketRes = await request(app).post('/api/calls').set(adminHdr).send({
      callType: 'Complaint',
      customerId: customer.id.toString(),
      siteId: site.id.toString(),
      categoryId: category.id.toString(),
      subject: 'Missing ticket complaint',
      coverage: 'Chargeable',
      chargeType: 'Quoted',
    });
    assert.equal(noTicketRes.status, 400);

    const openTicket = await prisma.ticket.create({
      data: {
        branchId,
        localId: 'LOCAL-P2-OPEN-1',
        customerId: customer.id,
        serviceSiteId: site.id,
        ticketNumber: 'TKT-2612-0901',
        contactName: 'Ramesh Kumar',
        summary: 'CCTV NVR offline',
        description: 'NVR rebooting continuously',
        priority: 'P2',
        localStatus: 'New',
      },
    });
    const closedTicket = await prisma.ticket.create({
      data: {
        branchId,
        localId: 'LOCAL-P2-CLOSED-1',
        customerId: customer.id,
        serviceSiteId: site.id,
        ticketNumber: 'TKT-2612-0902',
        contactName: 'Ramesh Kumar',
        summary: 'Closed historical ticket',
        description: 'Already closed',
        priority: 'P3',
        localStatus: 'Closed',
        isClosed: 1n,
        closedAtUtc: new Date(),
      },
    });

    const closedCallRes = await request(app).post('/api/calls').set(adminHdr).send({
      callType: 'Complaint',
      ticketId: closedTicket.id.toString(),
      customerId: customer.id.toString(),
      siteId: site.id.toString(),
      categoryId: category.id.toString(),
      subject: 'Attempt call on closed ticket',
      coverage: 'Chargeable',
      chargeType: 'Quoted',
    });
    assert.equal(closedCallRes.status, 409);

    // 3. Create Complaint service call -> CALL-YYMM-#### & ticket moves to Visit Required
    const createCallRes = await request(app).post('/api/calls').set(adminHdr).send({
      callType: 'Complaint',
      ticketId: openTicket.id.toString(),
      customerId: customer.id.toString(),
      siteId: site.id.toString(),
      categoryId: category.id.toString(),
      subject: 'Inspect CCTV NVR power supply',
      coverage: 'Chargeable',
      chargeType: 'Quoted',
      priority: 'P2',
    });
    if (createCallRes.status !== 201) {
      console.error('createCallRes failed:', createCallRes.status, createCallRes.body);
    }
    assert.equal(createCallRes.status, 201);
    assert.match(createCallRes.body.call.callNo, /^CALL-\d{4}-\d{4}$/);
    const callId = createCallRes.body.call.id;

    const updatedTicket = await prisma.ticket.findUnique({ where: { id: openTicket.id } });
    assert.equal(updatedTicket?.localStatus, 'Visit Required');

    // 4. Create 2 engineers (1 lead with maxJobsPerDay=1 + userId linked for notifications, 1 non-lead) + 1 inactive
    const leadEng = await prisma.engineer.create({
      data: {
        branchId,
        userId: engUserId,
        displayName: 'Vikram Lead',
        phone: '9811100011',
        status: 'Active',
        canLead: true,
        maxJobsPerDay: 1,
      },
    });
    const helperEng = await prisma.engineer.create({
      data: {
        branchId,
        displayName: 'Suresh Helper',
        phone: '9811100012',
        status: 'Active',
        canLead: false,
        maxJobsPerDay: 3,
      },
    });
    const inactiveEng = await prisma.engineer.create({
      data: {
        branchId,
        displayName: 'Inactive Eng',
        status: 'Inactive',
        canLead: true,
        maxJobsPerDay: 3,
      },
    });

    const futureDate = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);

    // Reject inactive engineer
    const inactiveAssign = await request(app).post(`/api/calls/${callId}/assign`).set(adminHdr).send({
      engineerIds: [inactiveEng.id.toString()],
      scheduledDate: futureDate,
      slotStart: '10:00',
      slotEnd: '12:00',
    });
    assert.equal(inactiveAssign.status, 400);

    // Multi-engineer requires lead with canLead=true
    const badLeadAssign = await request(app).post(`/api/calls/${callId}/assign`).set(adminHdr).send({
      engineerIds: [leadEng.id.toString(), helperEng.id.toString()],
      leadEngineerId: helperEng.id.toString(),
      scheduledDate: futureDate,
      slotStart: '10:00',
      slotEnd: '12:00',
    });
    assert.equal(badLeadAssign.status, 400);

    // Valid multi-engineer assignment
    const okAssign = await request(app).post(`/api/calls/${callId}/assign`).set(adminHdr).send({
      engineerIds: [leadEng.id.toString(), helperEng.id.toString()],
      leadEngineerId: leadEng.id.toString(),
      scheduledDate: futureDate,
      slotStart: '10:00',
      slotEnd: '12:00',
    });
    assert.equal(okAssign.status, 200);
    assert.equal(okAssign.body.call.status, 'Scheduled');

    // Verify Engineer received in-app notification & sees call in /api/my-jobs
    const engNotifs = await request(app).get('/api/app-notifications').set(engHdr);
    assert.equal(engNotifs.status, 200);
    assert.ok(engNotifs.body.unread >= 1);
    const myJobs = await request(app).get('/api/my-jobs').set(engHdr);
    assert.equal(myJobs.status, 200);
    assert.ok(myJobs.body.items.some((r: { id: string }) => r.id === callId));

    const markRead = await request(app).post('/api/app-notifications/read').set(engHdr).send({ all: true });
    assert.equal(markRead.status, 200);

    // 5. Overbooking & slot clash guards on second call
    const pmCallRes = await request(app).post('/api/calls').set(adminHdr).send({
      callType: 'Preventive Maintenance',
      customerId: customer.id.toString(),
      siteId: site.id.toString(),
      categoryId: category.id.toString(),
      subject: 'Quarterly PM Visit',
      coverage: 'AMC',
      chargeType: 'Free (AMC)',
    });
    assert.equal(pmCallRes.status, 201);
    const pmCallId = pmCallRes.body.call.id;

    // Hits maxJobsPerDay=1 overbook guard
    const overbookBlocked = await request(app).post(`/api/calls/${pmCallId}/assign`).set(adminHdr).send({
      engineerIds: [leadEng.id.toString()],
      scheduledDate: futureDate,
      slotStart: '11:00',
      slotEnd: '13:00',
    });
    assert.equal(overbookBlocked.status, 409);

    // With allowOverbook + reason, hits slot clash guard next
    const clashBlocked = await request(app).post(`/api/calls/${pmCallId}/assign`).set(adminHdr).send({
      engineerIds: [leadEng.id.toString()],
      scheduledDate: futureDate,
      slotStart: '11:00',
      slotEnd: '13:00',
      allowOverbook: true,
      overbookReason: 'Urgent PM SLA',
    });
    assert.equal(clashBlocked.status, 409);

    // With confirmSlotClash=true, succeeds
    const overrideOk = await request(app).post(`/api/calls/${pmCallId}/assign`).set(adminHdr).send({
      engineerIds: [leadEng.id.toString()],
      scheduledDate: futureDate,
      slotStart: '11:00',
      slotEnd: '13:00',
      allowOverbook: true,
      overbookReason: 'Urgent PM SLA',
      confirmSlotClash: true,
    });
    assert.equal(overrideOk.status, 200);

    // 6. Boards (Dispatch, Calendar, Kanban)
    const dispatchRes = await request(app).get('/api/calls/board/dispatch').set(adminHdr);
    assert.equal(dispatchRes.status, 200);
    assert.ok(dispatchRes.body.scheduled.length >= 2);

    const calRes = await request(app).get('/api/calls/board/calendar').set(adminHdr);
    assert.equal(calRes.status, 200);
    assert.ok(calRes.body.items.length >= 2);

    const kanbanRes = await request(app).get('/api/calls/board/kanban').set(adminHdr);
    assert.equal(kanbanRes.status, 200);
    assert.ok(kanbanRes.body.columns.Scheduled.length >= 2);

    // 7. Charges, Discount, GST, Approval Gate, Charge Edit Reset, Billing & Duplicate Invoice Block
    const chargesRes = await request(app).put(`/api/calls/${callId}/charges`).set(adminHdr).send({
      taxRate: 18,
      lines: [
        { lineType: 'Labour', description: 'Visit Charge', qty: 1, rate: 1000 },
        { lineType: 'Material', description: 'SMPS 12V', qty: 2, rate: 500 },
        { lineType: 'Discount', description: 'Loyalty Discount', qty: 1, rate: 200 },
      ],
    });
    assert.equal(chargesRes.status, 200);
    // Subtotal: 1000 + 1000 - 200 = 1800; 18% GST = 324; estimatedTotal = 2124
    assert.equal(Number(chargesRes.body.call.estimatedTotal), 2124);

    // Cannot start In Progress on Chargeable call before approval
    const unapprovedStart = await request(app).post(`/api/calls/${callId}/transition`).set(adminHdr).send({
      toStatus: 'In Progress',
    });
    assert.equal(unapprovedStart.status, 409);

    // Approve charges -> start In Progress -> then edit charges resets approvalStatus back to Pending!
    const approve1 = await request(app).post(`/api/calls/${callId}/approve`).set(adminHdr).send({
      decision: 'Approved',
      approvedByName: 'Ramesh Kumar',
      approvalMethod: 'Phone',
      approvalNote: 'Customer confirmed over phone',
    });
    assert.equal(approve1.status, 200);
    assert.equal(approve1.body.call.approvalStatus, 'Approved');

    const startOk = await request(app).post(`/api/calls/${callId}/transition`).set(adminHdr).send({
      toStatus: 'In Progress',
    });
    assert.equal(startOk.status, 200);

    const editAfterApprove = await request(app).put(`/api/calls/${callId}/charges`).set(adminHdr).send({
      taxRate: 18,
      lines: [{ lineType: 'Labour', description: 'Visit Charge', qty: 1, rate: 1000 }],
    });
    assert.equal(editAfterApprove.status, 200);
    assert.equal(editAfterApprove.body.call.approvalStatus, 'Pending');

    // Re-approve and complete
    await request(app).post(`/api/calls/${callId}/approve`).set(adminHdr).send({
      decision: 'Approved',
      approvedByName: 'Ramesh Kumar',
      approvalMethod: 'Email',
    });
    const completeOk = await request(app).post(`/api/calls/${callId}/transition`).set(adminHdr).send({
      toStatus: 'Completed',
      workDone: 'Replaced SMPS and tested NVR',
      actualCharge: 1180,
    });
    assert.equal(completeOk.status, 200);
    assert.equal(completeOk.body.call.status, 'Completed');

    // Terminal Completed cannot transition back
    const reopenCall = await request(app).post(`/api/calls/${callId}/transition`).set(adminHdr).send({
      toStatus: 'In Progress',
    });
    assert.equal(reopenCall.status, 409);

    // Billing: Engineer forbidden; Admin/Accounts allowed; duplicate invoice ref blocked; charges locked once Invoiced
    const engBilling = await request(app).put(`/api/calls/${callId}/billing`).set(engHdr).send({
      invoiceStatus: 'Invoiced',
      invoiceRef: 'INV-P2-001',
      paymentStatus: 'Paid',
    });
    assert.equal(engBilling.status, 403);

    const inv1 = await request(app).put(`/api/calls/${callId}/billing`).set(adminHdr).send({
      invoiceStatus: 'Invoiced',
      invoiceRef: 'INV-P2-001',
      paymentStatus: 'Paid',
    });
    assert.equal(inv1.status, 200);
    assert.equal(inv1.body.call.invoiceStatus, 'Invoiced');

    const dupInv = await request(app).put(`/api/calls/${callId}/billing`).set(adminHdr).send({
      invoiceStatus: 'Invoiced',
      invoiceRef: 'INV-P2-002',
      paymentStatus: 'Paid',
    });
    assert.equal(dupInv.status, 409);

    const lockedChargeEdit = await request(app).put(`/api/calls/${callId}/charges`).set(adminHdr).send({
      lines: [{ lineType: 'Labour', description: 'Attempt edit after invoice', qty: 1, rate: 500 }],
    });
    assert.equal(lockedChargeEdit.status, 409);

    // 8. Cross-branch isolation check
    const crossBranchGet = await request(app).get(`/api/calls/${callId}`).set(otherBranchHdr);
    assert.equal(crossBranchGet.status, 403);

    // 9. Role Permission Manager includes Phase 2 Doctypes ('Service Call', 'Rate Card')
    process.env.DYNAMIC_ROLES_ENABLED = 'false';
    const matrixOff = await request(app).get('/api/admin/doctypes').set(adminHdr);
    assert.equal(matrixOff.status, 200);
    assert.equal(matrixOff.body.dynamicRolesEnabled, false);
    assert.ok(matrixOff.body.doctypes.some((d: { name: string }) => d.name === 'Service Call'));
    assert.ok(matrixOff.body.doctypes.some((d: { name: string }) => d.name === 'Rate Card'));

    process.env.DYNAMIC_ROLES_ENABLED = 'true';
    const matrixOn = await request(app).get('/api/admin/doctypes').set(adminHdr);
    assert.equal(matrixOn.status, 200);
    assert.equal(matrixOn.body.dynamicRolesEnabled, true);
    process.env.DYNAMIC_ROLES_ENABLED = 'false';
  } finally {
    await prisma.$disconnect();
  }
});
