import test from 'node:test';
import assert from 'node:assert/strict';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { nextSequenceCode, syncSequenceFloor } from '../src/server/utils/sequences.ts';
import { activeBranchFilter, createAuditFields, softDeleteTicket } from '../src/server/utils/softDelete.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRun = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

async function resetStageATestDb(prisma: ReturnType<typeof connectDb>) {
  await prisma.$transaction(async tx => {
    await tx.$executeRawUnsafe(
      'TRUNCATE TABLE "sla_hold_logs", "ticket_assets", "diagnostic_questions", "erpnext_holidays", "business_hours", "amc_contract_categories", "amc_contract_sites", "engineer_skills", "number_sequences", "SyncState", "CacheSnapshot", "Branch", "Tenant", "User", "Role", "Permission" RESTART IDENTITY CASCADE',
    );

    await tx.tenant.createMany({ data: [{ id: 1n, code: 'proto-t1' }, { id: 2n, code: 'proto-t2' }] });
    await tx.branch.createMany({
      data: [
        { id: 1n, tenantId: 1n, code: 'proto-b1' },
        { id: 2n, tenantId: 2n, code: 'proto-b2' },
      ],
    });
    const user = await tx.user.create({
      data: {
        id: 101n,
        login: 'proto-admin@example.com',
        passwordHash: hashPassword('Proto#12345'),
        disabled: false,
        fullName: 'Proto Admin',
        isActive: true,
      },
    });
    const role = await tx.role.create({ data: { code: 'Admin' } });
    await tx.branchGrant.create({ data: { branchId: 1n, userId: user.id, roleId: role.id } });
  }, {timeout: 30000, maxWait: 10000});
}

test('Stage A: PostgreSQL 0002 schema, sequences, IST rollover, concurrency, rollback, FKs, soft-delete, and Q12 schema guard', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async t => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  t.after(async () => {
    await prisma.$disconnect();
  });

  await resetStageATestDb(prisma);

  // 1. Verify all 12 Stage A tables exist and Ticket has parent_ticket_id WITHOUT reopen_count (Revised Q12)
  const stageATables = await prisma.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN (
      'skills', 'engineer_skills', 'amc_contract_sites', 'amc_contract_categories',
      'ticket_categories', 'sla_policies', 'business_hours', 'erpnext_holidays',
      'diagnostic_questions', 'ticket_assets', 'sla_hold_logs', 'number_sequences'
    )
  `;
  assert.equal(stageATables.length, 12);

  const ticketCols = await prisma.$queryRaw<Array<{ column_name: string }>>`
    SELECT column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'Ticket'
  `;
  const colNames = new Set(ticketCols.map(c => c.column_name));
  assert.equal(colNames.has('parent_ticket_id'), true);
  assert.equal(colNames.has('reopen_count'), false, 'Revised Q12 prohibits reopen_count column');

  // 2. Concurrent sequence allocation (20 parallel transactions)
  const decIst = new Date('2026-12-15T10:00:00Z');
  const concurrentResults = await Promise.all(
    Array.from({ length: 20 }, () =>
      prisma.$transaction(tx => nextSequenceCode(tx, 1n, 'ticket', { now: decIst })),
    ),
  );
  const codes = concurrentResults.map(r => r.code).sort();
  assert.equal(new Set(codes).size, 20);
  assert.equal(codes[0], 'TKT-2612-0001');
  assert.equal(codes[19], 'TKT-2612-0020');

  // 3. Asia/Kolkata boundary rollover (18:20 UTC = 23:50 IST Dec 31 vs 18:35 UTC = 00:05 IST Jan 1)
  const beforeMidnightIst = new Date('2026-12-31T18:20:00Z');
  const afterMidnightIst = new Date('2026-12-31T18:35:00Z');
  const tktBefore = await nextSequenceCode(prisma, 1n, 'ticket', { now: beforeMidnightIst });
  const tktAfter = await nextSequenceCode(prisma, 1n, 'ticket', { now: afterMidnightIst });
  assert.equal(tktBefore.code, 'TKT-2612-0021');
  assert.equal(tktAfter.code, 'TKT-2701-0001');

  const amcBefore = await nextSequenceCode(prisma, 1n, 'amc', { now: beforeMidnightIst });
  const amcAfter = await nextSequenceCode(prisma, 1n, 'amc', { now: afterMidnightIst });
  assert.equal(amcBefore.code, 'AMC-2026-001');
  assert.equal(amcAfter.code, 'AMC-2027-001');

  const site1 = await nextSequenceCode(prisma, 1n, 'site');
  const ast1 = await nextSequenceCode(prisma, 1n, 'asset');
  assert.equal(site1.code, 'SITE-0001');
  assert.equal(ast1.code, 'AST-00001');

  // 4. Existing identifier floor sync + overflow behavior + transaction rollback
  await syncSequenceFloor(prisma, 1n, 'SITE', 9999n);
  await assert.rejects(
    () => nextSequenceCode(prisma, 1n, 'site', { strictWidth: true }),
    /Sequence overflow/,
  );
  // Note: strictWidth check happens after increment; verify rollback preserves sequence on aborted tx
  await syncSequenceFloor(prisma, 1n, 'AST', 10n);
  await assert.rejects(async () => {
    await prisma.$transaction(async tx => {
      await nextSequenceCode(tx, 1n, 'asset');
      throw new Error('abort tx');
    });
  });
  const astAfterRollback = await nextSequenceCode(prisma, 1n, 'asset');
  assert.equal(astAfterRollback.code, 'AST-00011');

  // 5. Cross-branch FK rejection & unique constraints across Stage A models
  const skillB1 = await prisma.skill.create({
    data: { branchId: 1n, skillName: 'CCTV NVR', category: 'CCTV', ...createAuditFields(101n) },
  });
  await assert.rejects(() =>
    prisma.skill.create({ data: { branchId: 1n, skillName: 'CCTV NVR', category: 'CCTV' } }),
  );
  const catB1 = await prisma.ticketCategory.create({
    data: { branchId: 1n, name: 'CCTV', defaultPriority: 'P2', skillId: skillB1.id, ...createAuditFields(101n) },
  });
  const custB1 = await prisma.customer.create({
    data: { branchId: 1n, name: 'Proto Customer', erpnextId: 'CUST-001', ...createAuditFields(101n) },
  });
  const siteB1 = await prisma.site.create({
    data: { branchId: 1n, customerId: custB1.id, siteCode: 'SITE-0001', zone: 'Dehradun', ...createAuditFields(101n) },
  });
  const assetB1 = await prisma.asset.create({
    data: {
      branchId: 1n,
      siteId: siteB1.id,
      customerId: custB1.id,
      assetCode: 'AST-00001',
      label: 'NVR 16ch',
      brand: 'Hikvision',
      serialNumber: 'SN-1001',
      category: 'CCTV',
      ...createAuditFields(101n),
    },
  });
  await assert.rejects(() =>
    prisma.asset.create({
      data: { branchId: 1n, siteId: siteB1.id, label: 'Dup SN', brand: 'Hikvision', serialNumber: 'SN-1001' },
    }),
  );

  // Cross-branch Ticket -> Category & TicketAsset rejections
  await assert.rejects(() =>
    prisma.ticket.create({
      data: { branchId: 2n, localId: 'XBR-1', categoryId: catB1.id },
    }),
  );
  const tktB1 = await prisma.ticket.create({
    data: {
      branchId: 1n,
      localId: 'PROTO-1',
      ticketNumber: 'TKT-2612-0001',
      customerId: custB1.id,
      serviceSiteId: siteB1.id,
      categoryId: catB1.id,
      localStatus: 'Closed',
      ...createAuditFields(101n),
    },
  });
  await prisma.ticketAsset.create({
    data: { branchId: 1n, ticketId: tktB1.id, assetId: assetB1.id, createdBy: 101n },
  });
  await assert.rejects(() =>
    prisma.ticketAsset.create({
      data: { branchId: 2n, ticketId: tktB1.id, assetId: assetB1.id },
    }),
  );

  // Repeat-issue link (parentTicketId)
  const repeatTkt = await prisma.ticket.create({
    data: {
      branchId: 1n,
      localId: 'PROTO-2',
      ticketNumber: 'TKT-2612-0002',
      customerId: custB1.id,
      serviceSiteId: siteB1.id,
      categoryId: catB1.id,
      parentTicketId: tktB1.id,
      localStatus: 'New',
      ...createAuditFields(101n),
    },
  });
  assert.equal(repeatTkt.parentTicketId, tktB1.id);

  // 6. Soft-delete & audit attribution
  const delRes = await softDeleteTicket(prisma, {
    branchId: 1n,
    ticketId: repeatTkt.id,
    actor: { userId: 101n, actorRef: 'proto-admin@example.com' },
    reason: 'Duplicate synthetic test',
  });
  assert.equal(delRes.deleted, true);
  const activeCount = await prisma.ticket.count({ where: activeBranchFilter(1n) });
  assert.equal(activeCount, 1);
  const auditRow = await prisma.auditEvent.findFirst({
    where: { branchId: 1n, action: 'ticket.soft_delete', subjectRef: 'TKT-2612-0002' },
  });
  assert.equal(auditRow?.outcome, 'succeeded');
});
