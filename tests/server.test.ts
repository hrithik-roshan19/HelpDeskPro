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

test('env validation enforces production secrets, isolated DB targets, and postgresql:// URL scheme', () => {
  assert.throws(() => loadEnv({ NODE_ENV: 'production' }), /DATABASE_URL is required/);
  assert.throws(
    () => loadEnv({ NODE_ENV: 'development', DATABASE_URL: 'sqlite://local.db' }),
    /postgresql:\/\//,
  );
  assert.throws(
    () => loadEnv({ NODE_ENV: 'test', DATABASE_URL: 'postgresql://helpdesk_pern:pass@localhost:5432/helpdesk_pro_dev' }),
    /allowlisted prototype database/,
  );
  assert.throws(
    () => loadEnv({ NODE_ENV: 'test', SHADOW_DATABASE_URL: 'postgresql://helpdesk_pern:pass@localhost:5432/helpdesk_pro_pern' }),
    /helpdesk_pro_pern_shadow/,
  );
  assert.throws(
    () => resolveTestDatabaseUrl({ TEST_DATABASE_URL: 'postgresql://helpdesk_pern:pass@localhost:5432/helpdesk_pro_pern' }),
    /helpdesk_pro_pern_test/,
  );
  assert.throws(
    () =>
      resolveTestDatabaseUrl({
        HELPDESK_TEST_DATABASE_URL: 'postgresql://helpdesk_pern:a@localhost:5432/helpdesk_pro_pern_test',
        TEST_DATABASE_URL: 'postgresql://helpdesk_pern:b@localhost:5432/helpdesk_pro_pern_test',
      }),
    /conflict/,
  );
  const aliasResolved = resolveTestDatabaseUrl({
    TEST_DATABASE_URL: 'postgresql://helpdesk_pern:pass@localhost:5432/helpdesk_pro_pern_test',
  });
  assert.equal(aliasResolved?.endsWith('/helpdesk_pro_pern_test'), true);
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
  assert.equal(inventory.body.implementedCount, 38);
  assert.equal(LEGACY_ROUTE_INVENTORY.length, 38);

  // /api/settings enforces auth and branch isolation even without DB rows
  const noAuth = await request(app).get('/api/settings');
  assert.equal(noAuth.status, 401);

  const noBranch = await request(app).get('/api/settings').set('Authorization', `Bearer ${b1Token}`);
  assert.equal(noBranch.status, 400);

  const crossBranch = await request(app)
    .get('/api/settings')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '2');
  assert.equal(crossBranch.status, 403);

  const authorized = await request(app)
    .get('/api/settings')
    .set('Authorization', `Bearer ${b1Token}`)
    .set('X-Branch-Id', '1');
  assert.equal(authorized.status, 200);
  assert.equal(authorized.body.branchId, '1');

  // /api/auth/me returns explicit grants
  const me = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${b1Token}`);
  assert.equal(me.status, 200);
  assert.equal(me.body.userId, '101');
  assert.equal(me.body.grants[0].branchId, '1');
});

test('runtime smoke test: startServer() mounts all Create Call routes and supports live-readonly env modes', async () => {
  const envWithLystloc = loadEnv({
    NODE_ENV: 'test',
    PORT: '43991',
    LYSTLOC_MODE: 'live-readonly',
    LYSTLOC_LIVE_AUTHORIZED: 'true',
    ERPNEXT_MODE: 'simulated',
    HELPDESK_SESSION_SECRET: 'z'.repeat(64),
  });
  assert.equal(envWithLystloc.LYSTLOC_MODE, 'live-readonly');

  const testDbUrl = resolveTestDatabaseUrl(process.env);
  if (!testDbUrl) return;

  const prevPort = process.env.PORT;
  const prevDb = process.env.DATABASE_URL;
  const prevSecret = process.env.HELPDESK_SESSION_SECRET;
  const prevLystloc = process.env.LYSTLOC_MODE;
  process.env.PORT = '43991';
  process.env.DATABASE_URL = testDbUrl;
  process.env.HELPDESK_SESSION_SECRET = 'z'.repeat(64);
  process.env.LYSTLOC_MODE = 'simulated';

  const { startServer } = await import('../src/server/index.ts');
  const started = await startServer();
  try {
    const endpoints = [
      { method: 'get' as const, path: '/api/create-call/catalog' },
      { method: 'get' as const, path: '/api/create-call/customer-context/1' },
      { method: 'post' as const, path: '/api/create-call/preview-totals' },
      { method: 'get' as const, path: '/api/create-call/draft/LOCAL-SMOKE-1' },
      { method: 'post' as const, path: '/api/create-call' },
    ];
    for (const ep of endpoints) {
      const res = await request(started.app)[ep.method](ep.path);
      assert.notEqual(res.status, 404, `Route ${ep.method.toUpperCase()} ${ep.path} must be registered`);
      assert.equal(res.status, 401, `Route ${ep.method.toUpperCase()} ${ep.path} should require auth when mounted`);
    }
  } finally {
    await started.shutdown('TEST_COMPLETE');
    if (prevPort === undefined) delete process.env.PORT; else process.env.PORT = prevPort;
    if (prevDb === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = prevDb;
    if (prevSecret === undefined) delete process.env.HELPDESK_SESSION_SECRET; else process.env.HELPDESK_SESSION_SECRET = prevSecret;
    if (prevLystloc === undefined) delete process.env.LYSTLOC_MODE; else process.env.LYSTLOC_MODE = prevLystloc;
  }
});
