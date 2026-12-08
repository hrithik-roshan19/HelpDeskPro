import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { createFixture } from './fixtures/synthetic.ts';
import { analyzeSource, openFixture, project } from '../src/migration/source.ts';
import { connect as connectMigrationTarget, reconcile } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRunMySql = approvedTestDb === 'helpdesk_pro_test' && Boolean(testDbUrl);

test('MySQL 8.0 integration: schema, collation, isolation, synthetic migration, idempotent rerun, and Express RBAC', {
  skip: canRunMySql ? false : 'Blocked: requires approved isolated helpdesk_pro_test DB and HELPDESK_TEST_DATABASE_URL',
}, async t => {
  const client = connectMigrationTarget(testDbUrl!, 'helpdesk_pro_test');
  t.after(async () => {
    await client.$disconnect();
  });

  // 1. Verify connectivity and MySQL 8.x version
  const info = await client.$queryRaw<Array<{ db: string; version: string }>>`
    SELECT DATABASE() AS db, VERSION() AS version
  `;
  assert.equal(info[0]?.db, 'helpdesk_pro_test');
  assert.match(info[0]?.version ?? '', /^8\./);

  // 2. Verify all 35 tables exist with utf8mb4_bin collation
  const tableRows = await client.$queryRaw<Array<{ TABLE_NAME: string; TABLE_COLLATION: string }>>`
    SELECT TABLE_NAME, TABLE_COLLATION
    FROM information_schema.TABLES
    WHERE TABLE_SCHEMA = 'helpdesk_pro_test' AND TABLE_NAME <> '_prisma_migrations'
  `;
  assert.equal(tableRows.length, 35);
  for (const row of tableRows) {
    assert.equal(row.TABLE_COLLATION, 'utf8mb4_bin', `Expected utf8mb4_bin on ${row.TABLE_NAME}`);
  }

  // 3. Provision synthetic tenants/branches/roles/users in clean test state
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

  // 4. Synthetic SQLite -> MySQL migration + idempotent rerun
  const dir = mkdtempSync(join(tmpdir(), 'helpdesk-mysql-mig-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { path, map } = createFixture(dir);
  const sqlite = openFixture(path);
  try {
    const first = await reconcile(client, map, project(sqlite, map), 5, false);
    assert.equal(first.inserted, 18);
    assert.equal(first.verified, 18);

    const second = await reconcile(client, map, project(sqlite, map), 5, false);
    assert.equal(second.inserted, 0);
    assert.equal(second.verified, 18);

    const verifiedOnly = await reconcile(client, map, project(sqlite, map), 5, true);
    assert.equal(verifiedOnly.inserted, 0);
    assert.equal(verifiedOnly.verified, 18);

    // Verify Unicode and case-sensitive external IDs (Case-ID vs case-id)
    const tickets = await client.ticket.findMany({ orderBy: { id: 'asc' } });
    assert.equal(tickets.length, 2);
    assert.equal(tickets[0].localId, 'Case-ID');
    assert.equal(tickets[1].localId, 'case-id');
    assert.equal(tickets[0].summary, 'परीक्षण 🔧 1');

    // Verify cross-branch composite FK restriction in MySQL
    await assert.rejects(
      () =>
        client.visit.create({
          data: {
            branchId: 2n,
            ticketId: 1n,
            number: 99n,
            outcome: 'partial',
            date: new Date('2026-12-08T00:00:00Z'),
            localId: 'Case-ID',
            loggedAtUtc: new Date(),
          },
        }),
    );

    await assert.rejects(
      () =>
        client.diagnosticResponse.create({
          data: {
            branchId: 2n,
            ticketId: 1n,
            position: 1,
            question: 'Cross-branch test?',
            answer: 'Should fail',
          },
        }),
    );

    // Verify transaction rollback leaves zero rows
    await assert.rejects(async () => {
      await client.$transaction(async tx => {
        await tx.ticketHistory.create({
          data: {
            branchId: 1n,
            ticketId: 1n,
            kind: 'rollback_probe',
            atUtc: new Date(),
          },
        });
        throw new Error('force rollback');
      });
    });
    assert.equal(await client.ticketHistory.count({ where: { kind: 'rollback_probe' } }), 0);

    // Verify dry-run analysis parity
    const analyzed = analyzeSource(sqlite, map);
    assert.equal(analyzed.summary.counts.tickets, 2);
  } finally {
    sqlite.close();
  }

  // 5. Verify Express app against live MySQL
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
  assert.equal(ready.body.database, 'helpdesk_pro_test');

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
