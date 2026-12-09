import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createFixture } from './fixtures/synthetic.ts';
import { analyzeSource, openFixture, project } from '../src/migration/source.ts';
import { connect as connectMigrationTarget, reconcile, recordQuarantined } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRunPg = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);

async function resetSyntheticTestDb(client: ReturnType<typeof connectMigrationTarget>) {
  await client.$transaction(async tx => {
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

    await tx.tenant.createMany({ data: [{ id: 1n, code: 'synth-t1' }, { id: 2n, code: 'synth-t2' }] });
    await tx.branch.createMany({
      data: [
        { id: 1n, tenantId: 1n, code: 'synth-b1' },
        { id: 2n, tenantId: 2n, code: 'synth-b2' },
      ],
    });
    const role = await tx.role.create({ data: { code: 'dispatcher' } });
    const perm = await tx.permission.create({ data: { code: 'tickets:read' } });
    await tx.rolePermission.create({ data: { roleId: role.id, permissionId: perm.id } });
    const user = await tx.user.create({
      data: { id: 1001n, login: 'synth-user-b1', passwordHash: hashPassword('Synth#12345'), disabled: false },
    });
    await tx.branchGrant.create({ data: { branchId: 1n, userId: user.id, roleId: role.id } });
  });
}

test('PostgreSQL 18 integration: schema, FKs, isolation, Unicode, dates, synthetic migration, and Express RBAC', {
  skip: canRunPg ? false : 'Blocked: requires approved isolated helpdesk_pro_pern_test DB and HELPDESK_TEST_DATABASE_URL',
}, async t => {
  const client = connectMigrationTarget(testDbUrl!, 'helpdesk_pro_pern_test');
  t.after(async () => {
    await client.$disconnect();
  });

  // 1. Verify connectivity and PostgreSQL 18.x version
  const info = await client.$queryRaw<Array<{ db: string; version: string }>>`
    SELECT current_database() AS db, version() AS version
  `;
  assert.equal(info[0]?.db, 'helpdesk_pro_pern_test');
  assert.match(info[0]?.version ?? '', /PostgreSQL 18\./);

  // 2. Verify all 35 tables, FKs, and composite branch-scoped foreign keys
  const tableRows = await client.$queryRaw<Array<{ table_name: string }>>`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> '_prisma_migrations'
  `;
  assert.equal(tableRows.length, 35);

  const fkRows = await client.$queryRaw<Array<{ cnt: bigint }>>`
    SELECT COUNT(*) AS cnt
    FROM information_schema.table_constraints
    WHERE table_schema = 'public' AND constraint_type = 'FOREIGN KEY'
  `;
  assert.ok(Number(fkRows[0]?.cnt ?? 0) >= 50, 'Expected full set of branch and composite foreign keys');

  const compositeFkRows = await client.$queryRaw<Array<{ cnt: bigint }>>`
    SELECT COUNT(*) AS cnt FROM (
      SELECT tc.constraint_name
      FROM information_schema.table_constraints tc
      JOIN information_schema.key_column_usage kcu
        ON tc.constraint_schema = kcu.constraint_schema AND tc.constraint_name = kcu.constraint_name
      WHERE tc.table_schema = 'public' AND tc.constraint_type = 'FOREIGN KEY'
      GROUP BY tc.table_name, tc.constraint_name
      HAVING COUNT(*) >= 2
    ) AS c
  `;
  assert.ok(Number(compositeFkRows[0]?.cnt ?? 0) >= 24, 'Expected composite branch-scoped foreign keys');

  await resetSyntheticTestDb(client);

  // 3. Synthetic SQLite -> MySQL CLI twice-run migration & source byte-identity
  const dir = mkdtempSync(join(tmpdir(), 'helpdesk-mysql-cli-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { path, map, manifestPath } = createFixture(dir);
  const sourceBefore = readFileSync(path);

  const dryOut = JSON.parse(execFileSync(process.execPath, [
    'src/migration/cli.ts', '--source', path, '--ownership', manifestPath, '--mode', 'dry-run',
  ], { encoding: 'utf8' }));
  assert.equal(dryOut.mode, 'dry-run');
  assert.equal(dryOut.counts.tickets, 2);

  const apply1 = JSON.parse(execFileSync(process.execPath, [
    'src/migration/cli.ts', '--source', path, '--ownership', manifestPath, '--mode', 'apply', '--batch-size', '5',
  ], { encoding: 'utf8' }));
  assert.equal(apply1.inserted, 18);
  assert.equal(apply1.verified, 18);

  const apply2 = JSON.parse(execFileSync(process.execPath, [
    'src/migration/cli.ts', '--source', path, '--ownership', manifestPath, '--mode', 'apply', '--batch-size', '5',
  ], { encoding: 'utf8' }));
  assert.equal(apply2.inserted, 0);
  assert.equal(apply2.verified, 18);

  const verifyOut = JSON.parse(execFileSync(process.execPath, [
    'src/migration/cli.ts', '--source', path, '--ownership', manifestPath, '--mode', 'verify', '--batch-size', '5',
  ], { encoding: 'utf8' }));
  assert.equal(verifyOut.inserted, 0);
  assert.equal(verifyOut.verified, 18);
  assert.deepEqual(sourceBefore, readFileSync(path));

  // 4. Verify Unicode, case-sensitive external IDs, UTC instants, and IST calendar dates
  const tickets = await client.ticket.findMany({ orderBy: { id: 'asc' } });
  assert.equal(tickets.length, 2);
  assert.equal(tickets[0].localId, 'Case-ID');
  assert.equal(tickets[1].localId, 'case-id');
  assert.equal(tickets[0].summary, 'परीक्षण 🔧 1');
  assert.equal(tickets[0].createdAtUtc?.toISOString(), '2026-12-07T18:35:00.000Z');

  const callPlan1 = await client.callPlan.findUnique({ where: { id: 1n } });
  assert.equal(callPlan1?.planDate.toISOString().slice(0, 10), '2026-12-08');
  assert.equal(callPlan1?.planDateSource, '2026-12-08');

  // Case-sensitive ExternalMapping within same branch ('Case-ID' vs 'case-id')
  await client.externalMapping.createMany({
    data: [
      { branchId: 1n, provider: 'zoho_fsm', moduleName: 'Work_Orders', externalId: 'Ext-Wo-1', ticketId: 1n },
      { branchId: 1n, provider: 'zoho_fsm', moduleName: 'Work_Orders', externalId: 'ext-wo-1', ticketId: 1n },
    ],
  });
  assert.equal(await client.externalMapping.count({ where: { branchId: 1n } }), 2);

  // 5. Verify cross-branch composite FK restrictions across audited tables
  await assert.rejects(() => client.visit.create({
    data: { branchId: 2n, ticketId: 1n, number: 99n, outcome: 'partial', date: new Date('2026-12-08T00:00:00Z'), localId: 'Case-ID', loggedAtUtc: new Date() },
  }));
  await assert.rejects(() => client.ticketHistory.create({
    data: { branchId: 2n, ticketId: 1n, kind: 'cross_branch', atUtc: new Date() },
  }));
  await assert.rejects(() => client.diagnosticResponse.create({
    data: { branchId: 2n, ticketId: 1n, position: 1, question: 'Cross-branch?', answer: 'No' },
  }));
  await client.customer.create({ data: { id: 10n, branchId: 1n, name: 'Synth Customer 1' } });
  await client.site.create({ data: { id: 20n, branchId: 1n, customerId: 10n, address: 'Site 1' } });
  await assert.rejects(() => client.asset.create({
    data: { branchId: 2n, siteId: 20n, label: 'Cross-branch asset' },
  }));
  await client.engineer.create({ data: { id: 30n, branchId: 2n, displayName: 'Synth Eng B2' } });
  await assert.rejects(() => client.planAssignment.create({
    data: { branchId: 1n, planId: 1n, engineerId: 30n, position: 0 },
  }));
  await assert.rejects(() => client.externalMapping.create({
    data: { branchId: 2n, provider: 'zoho_fsm', moduleName: 'Work_Orders', externalId: 'Cross-1', ticketId: 1n },
  }));

  // 6. Verify transaction rollback
  await assert.rejects(async () => {
    await client.$transaction(async tx => {
      await tx.ticketHistory.create({
        data: { branchId: 1n, ticketId: 1n, kind: 'rollback_probe', atUtc: new Date() },
      });
      throw new Error('force rollback');
    });
  });
  assert.equal(await client.ticketHistory.count({ where: { kind: 'rollback_probe' } }), 0);

  // 7. Verify interrupted migration recovery + quarantine ledger on clean reset
  await resetSyntheticTestDb(client);
  const sqlite = openFixture(path);
  try {
    const partialRows = [...project(sqlite, map)].slice(0, 4);
    const interrupted = await reconcile(client, map, partialRows, 2, false).catch(() => null);
    assert.equal(interrupted, null, 'Partial projection should fail final total count check after committing early batches');
    assert.equal(await client.importRecord.count({ where: { source: map.source } }), 4, 'Committed batches remain in ledger');

    // Resume full migration; previously committed 4 rows are verified and remaining 14 are inserted
    const resumed = await reconcile(client, map, project(sqlite, map), 2, false);
    assert.equal(resumed.inserted, 14);
    assert.equal(resumed.verified, 18);

    const modMap = structuredClone(map);
    delete modMap.rows.blockers['2'];
    const analyzed = analyzeSource(sqlite, modMap, { allowQuarantine: true });
    const qCount = await recordQuarantined(client, 'quarantine-test-v1', analyzed.summary.quarantined);
    assert.equal(qCount, 2);
    assert.equal(await client.importRecord.count({ where: { source: 'quarantine-test-v1', status: 'quarantined' } }), 2);
  } finally {
    sqlite.close();
  }

  // 8. Verify Express app against live PostgreSQL
  const env = loadEnv({
    NODE_ENV: 'test',
    TZ: 'UTC',
    DATABASE_URL: testDbUrl,
    HELPDESK_SESSION_SECRET: 'synthetic-test-secret-minimum-32-chars!!',
  });
  const app = createApp({ env, prisma: client, logger: new StructuredLogger('error', () => {}) });
  const token = signSessionToken('1001', env.sessionSecret, 60);

  const ready = await request(app).get('/readyz');
  assert.equal(ready.status, 200);
  assert.equal(ready.body.database, 'helpdesk_pro_pern_test');

  const statusB1 = await request(app)
    .get('/ticket-status')
    .set('Authorization', `Bearer ${token}`)
    .set('X-Branch-Id', '1');
  assert.equal(statusB1.status, 200);
  assert.equal(statusB1.body.counts.open, 1);

  const statusB2 = await request(app)
    .get('/ticket-status')
    .set('Authorization', `Bearer ${token}`)
    .set('X-Branch-Id', '2');
  assert.equal(statusB2.status, 403);
});
