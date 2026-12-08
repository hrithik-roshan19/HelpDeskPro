import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken, verifyPassword, verifySessionToken, type AuthContext } from '../src/server/auth.ts';
import { loadEnv, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { LEGACY_ROUTE_INVENTORY } from '../src/server/routes/legacyInventory.ts';

const syntheticUsers = new Map<string, AuthContext>([
  [
    '101',
    {
      userId: '101',
      login: 'synth.dispatcher.b1',
      grants: [
        {
          branchId: '1',
          tenantId: '1',
          roleCode: 'dispatcher',
          permissions: ['tickets:read', 'tickets:write', 'planner:read', 'planner:write'],
        },
      ],
    },
  ],
  [
    '102',
    {
      userId: '102',
      login: 'synth.viewer.b2',
      grants: [
        {
          branchId: '2',
          tenantId: '2',
          roleCode: 'support_agent',
          permissions: ['tickets:read'],
        },
      ],
    },
  ],
]);

function makeTestApp() {
  const logs: string[] = [];
  const env = loadEnv({
    NODE_ENV: 'test',
    TZ: 'UTC',
    HELPDESK_SESSION_SECRET: 'synthetic-test-secret-minimum-32-chars!!',
  });
  const logger = new StructuredLogger('debug', line => logs.push(line));
  const app = createApp({
    env,
    prisma: null,
    logger,
    userResolver: async id => syntheticUsers.get(id) ?? null,
  });
  return { app, env, logs };
}

test('env validation enforces production secrets, isolated DB targets, and mysql:// URL scheme', () => {
  assert.throws(() => loadEnv({ NODE_ENV: 'production' }), /DATABASE_URL is required/);
  assert.throws(
    () => loadEnv({ NODE_ENV: 'development', DATABASE_URL: 'sqlite://local.db' }),
    /mysql:\/\//,
  );
  assert.throws(
    () => loadEnv({ NODE_ENV: 'test', SHADOW_DATABASE_URL: 'mysql://helpdesk_dev:pass@localhost:3306/helpdesk_pro_dev' }),
    /helpdesk_pro_shadow/,
  );
  assert.throws(
    () => resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'mysql://helpdesk_dev:pass@localhost:3306/helpdesk_pro_dev' }),
    /helpdesk_pro_test/,
  );
  assert.throws(
    () =>
      resolveTestDatabaseUrl({
        HELPDESK_TEST_DATABASE_URL: 'mysql://helpdesk_dev:a@localhost:3306/helpdesk_pro_test',
        TEST_DATABASE_URL: 'mysql://helpdesk_dev:b@localhost:3306/helpdesk_pro_test',
      }),
    /conflict/,
  );
  const aliasResolved = resolveTestDatabaseUrl({
    TEST_DATABASE_URL: 'mysql://helpdesk_dev:pass@localhost:3306/helpdesk_pro_test',
  });
  assert.equal(aliasResolved?.endsWith('/helpdesk_pro_test'), true);
  const ok = loadEnv({ NODE_ENV: 'test', TZ: 'UTC' });
  assert.equal(ok.TZ, 'UTC');
  assert.equal(ok.PORT, 3001);
});

test('structured logger redacts secrets and connection URLs', () => {
  const lines: string[] = [];
  const logger = new StructuredLogger('info', line => lines.push(line));
  logger.info('auth_check', {
    password: 'do-not-log-password',
    token: 'secret-token',
    databaseUrl: 'mysql://user:pass@127.0.0.1:3306/helpdesk_pro_test',
    nested: { refresh_token: 'zoho-rt', count: 3 },
  });
  assert.equal(lines.length, 1);
  assert.doesNotMatch(lines[0], /do-not-log-password|secret-token|user:pass|zoho-rt/);
  const parsed = JSON.parse(lines[0]);
  assert.equal(parsed.password, '[REDACTED]');
  assert.equal(parsed.token, '[REDACTED]');
  assert.equal(parsed.databaseUrl, '[REDACTED]');
  assert.equal(parsed.nested.refresh_token, '[REDACTED]');
  assert.equal(parsed.nested.count, 3);
});

test('password hashing and signed session tokens verify deterministically', () => {
  const stored = hashPassword('Synthetic-Pass#2026');
  assert.equal(verifyPassword('Synthetic-Pass#2026', stored), true);
  assert.equal(verifyPassword('Wrong-Pass', stored), false);

  const secret = 'synthetic-test-secret-minimum-32-chars!!';
  const token = signSessionToken('101', secret, 60);
  const verified = verifySessionToken(token, secret);
  assert.equal(verified?.sub, '101');
  assert.equal(verifySessionToken(token + 'tampered', secret), null);
});

test('healthz, readyz, 38-route inventory, and branch authorization enforcement', async () => {
  const { app, env } = makeTestApp();
  const b1Token = signSessionToken('101', env.sessionSecret, 60);

  const health = await request(app).get('/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.body.ok, true);

  const ready = await request(app).get('/readyz');
  assert.equal(ready.status, 503);
  assert.equal(ready.body.status, 'not_configured');

  const inventory = await request(app).get('/api/migration/routes');
  assert.equal(inventory.status, 200);
  assert.equal(inventory.body.totalRoutes, 38);
  assert.equal(LEGACY_ROUTE_INVENTORY.length, 38);

  // Unauthenticated access to branch-protected route fails closed with 401
  const noAuth = await request(app).get('/tickets.json');
  assert.equal(noAuth.status, 401);

  // Missing X-Branch-Id fails with 400
  const noBranch = await request(app).get('/tickets.json').set('Authorization', `Bearer ${b1Token}`);
  assert.equal(noBranch.status, 400);

  // Cross-branch request (user 101 only has grant on branch 1, requests branch 2) fails with 403
  const crossBranch = await request(app)
    .get('/tickets.json')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '2');
  assert.equal(crossBranch.status, 403);

  // Missing permission (user 101 lacks tickets:delete) fails with 403
  const missingPerm = await request(app)
    .post('/ticket-delete')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '1')
    .send({ local_id: 'LOCAL-1' });
  assert.equal(missingPerm.status, 403);

  // Authorized branch request reaches endpoint (501 until Phase 3 implementation)
  const authorized = await request(app)
    .get('/tickets.json')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '1');
  assert.equal(authorized.status, 501);

  // Legacy write endpoints must not accept GET mutations
  const getWrite = await request(app)
    .get('/ticket-delete')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '1');
  assert.equal(getWrite.status, 404);

  // /api/auth/me returns explicit grants
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${b1Token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.userId, '101');
  assert.equal(me.body.grants[0].branchId, '1');
});
