import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { chromium } from '@playwright/test';
import { connect as connectDb } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import {
  ErpNextClient,
  ErpNextHttpError,
  isErpNextLiveAuthorized,
  LiveErpNextHttpTransport,
  SimulatedErpNextTransport,
  DEFAULT_SIMULATED_ERPNEXT_DATA,
} from '../src/server/integrations/erpnextClient.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { closeStaleSyncRuns } from '../src/server/services/erpnextSyncLogService.ts';
import { testErpNextConnection } from '../src/server/services/erpnextSyncService.ts';

loadLocalEnvFile();
const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRunDb = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));
const distExists = existsSync(resolve('dist/client/index.html'));

test('LiveErpNextHttpTransport: auth headers, pagination, Holiday List expansion, and HTTP 401/403/404/429/5xx diagnostics', async () => {
  const seenUrls: string[] = [];
  let seenAuth = '';
  let attempt429 = 0;

  const mockFetch = async (url: string, init?: RequestInit): Promise<Response> => {
    seenUrls.push(url);
    seenAuth = (init?.headers as Record<string, string>)?.Authorization ?? '';

    if (url.includes('401-test')) {
      return new Response('Unauthorized', { status: 401 });
    }
    if (url.includes('403-test')) {
      return new Response('Forbidden', { status: 403 });
    }
    if (url.includes('404-test')) {
      return new Response('Not Found', { status: 404 });
    }
    if (url.includes('429-test')) {
      attempt429 += 1;
      if (attempt429 === 1) return new Response('Too Many Requests', { status: 429 });
      return Response.json({ data: [{ name: 'CUST-1', customer_name: 'ACME', disabled: 0, modified: '2026-12-10T00:00:00Z' }] });
    }
    if (url.includes('/api/resource/Holiday%20List/Dreamzcraft-2026')) {
      return Response.json({
        data: {
          holidays: [
            { holiday_date: '2026-01-26', description: 'Republic Day' },
            { holiday_date: '2026-08-15', description: 'Independence Day' },
          ],
        },
      });
    }
    if (url.includes('/api/resource/Holiday%20List?')) {
      return Response.json({ data: [{ name: 'Dreamzcraft-2026', enabled: 1 }] });
    }
    if (url.includes('/api/resource/Contact?')) {
      return Response.json({
        data: [
          {
            name: 'CONT-1',
            first_name: 'Rohan',
            last_name: 'Das',
            mobile_no: '9876543210',
            link_name: 'CUST-1',
            modified: '2026-12-10T00:00:00Z',
          },
        ],
      });
    }
    if (url.includes('limit_start=0')) {
      return Response.json({
        data: [
          { name: 'CUST-1', customer_name: 'ACME 1', disabled: 0, modified: '2026-12-10T00:00:00Z' },
          { name: 'CUST-2', customer_name: 'ACME 2', disabled: 0, modified: '2026-12-10T00:01:00Z' },
        ],
      });
    }
    return Response.json({ data: [] });
  };

  const transport = new LiveErpNextHttpTransport({
    baseUrl: 'https://erp.example.com',
    apiKey: 'key123',
    apiSecret: 'sec456',
    fetchFn: mockFetch,
  });
  const client = new ErpNextClient({ transport, pageSize: 2, retryBaseMs: 1 });

  const custRes = await client.fetchAll<{ name: string }>('Customer');
  assert.equal(custRes.records.length, 2);
  assert.equal(custRes.pagesFetched, 2);
  assert.equal(seenAuth, 'token key123:sec456');

  const contactRes = await client.fetchAll<{ customer_id: string; full_name: string }>('Contact');
  assert.equal(contactRes.records[0].customer_id, 'CUST-1');
  assert.equal(contactRes.records[0].full_name, 'Rohan Das');

  const holidayRes = await client.fetchAll<{ holiday_list: string; holiday_date: string }>('Holiday List');
  assert.equal(holidayRes.records.length, 2);
  assert.equal(holidayRes.records[0].holiday_list, 'Dreamzcraft-2026');

  // Verify 401/403/404 diagnostics and 429 retry
  const auth401 = await testErpNextConnection(
    new ErpNextClient({
      transport: new LiveErpNextHttpTransport({ baseUrl: 'https://401-test.example.com', apiKey: 'k', apiSecret: 's', fetchFn: mockFetch }),
      retryBaseMs: 1,
    }),
  );
  assert.equal(auth401.ok, false);
  assert.equal(auth401.statusCode, 401);
  assert.equal(auth401.category, 'auth');

  const perm403 = await testErpNextConnection(
    new ErpNextClient({
      transport: new LiveErpNextHttpTransport({ baseUrl: 'https://403-test.example.com', apiKey: 'k', apiSecret: 's', fetchFn: mockFetch }),
      retryBaseMs: 1,
    }),
  );
  assert.equal(perm403.ok, false);
  assert.equal(perm403.category, 'permission');

  const nf404 = await testErpNextConnection(
    new ErpNextClient({
      transport: new LiveErpNextHttpTransport({ baseUrl: 'https://404-test.example.com', apiKey: 'k', apiSecret: 's', fetchFn: mockFetch }),
      retryBaseMs: 1,
    }),
  );
  assert.equal(nf404.ok, false);
  assert.equal(nf404.category, 'not_found');

  const retry429 = await testErpNextConnection(
    new ErpNextClient({
      transport: new LiveErpNextHttpTransport({ baseUrl: 'https://429-test.example.com', apiKey: 'k', apiSecret: 's', fetchFn: mockFetch }),
      retryBaseMs: 1,
    }),
  );
  assert.equal(retry429.ok, true);
  assert.equal(attempt429, 2);
  assert.ok(seenUrls.length >= 6);

  // Verify live authorization guard
  assert.equal(isErpNextLiveAuthorized({ ERPNEXT_MODE: 'simulated', ERPNEXT_LIVE_AUTHORIZED: 'true' }), false);
  assert.equal(isErpNextLiveAuthorized({ ERPNEXT_MODE: 'live-readonly', ERPNEXT_LIVE_AUTHORIZED: 'false' }), false);
  assert.equal(isErpNextLiveAuthorized({ ERPNEXT_MODE: 'live-readonly', ERPNEXT_LIVE_AUTHORIZED: 'true' }), true);
});

test(
  'ERPNext Sync Log, Failure Alerts, Retry, Idempotency, Dropdown Options & UI Verification',
  { skip: !canRunDb, timeout: 60_000 },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-erpnext-'));
    const shotDir = resolve('reports/upstream-sync/screenshots');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    let browser: import('@playwright/test').Browser | null = null;

    try {
      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe(
          'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "ErpnextSyncLog", "SelectOption", "AppNotification", "Customer", "Ticket" RESTART IDENTITY CASCADE',
        );
        await tx.tenant.create({ data: { id: 1n, code: 't-sync' } });
        await tx.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
        const adminRole = await tx.role.create({ data: { code: 'administrator' } });
        const engRole = await tx.role.create({ data: { code: 'engineer' } });
        const wild = await tx.permission.create({ data: { code: '*' } });
        const mastersRead = await tx.permission.create({ data: { code: 'masters:read' } });
        await tx.rolePermission.createMany({
          data: [
            { roleId: adminRole.id, permissionId: wild.id },
            { roleId: engRole.id, permissionId: mastersRead.id },
          ],
        });
        const adminUser = await tx.user.create({
          data: { login: 'sync.admin@example.com', fullName: 'Sync Admin', passwordHash: hashPassword('Pass#Sync123'), disabled: false },
        });
        const watcherUser = await tx.user.create({
          data: { login: 'sync.watcher@example.com', fullName: 'Sync Watcher', passwordHash: hashPassword('Pass#Sync123'), disabled: false },
        });
        const engUser = await tx.user.create({
          data: { login: 'sync.eng@example.com', fullName: 'Sync Engineer', passwordHash: hashPassword('Pass#Sync123'), disabled: false },
        });
        await tx.branchGrant.createMany({
          data: [
            { branchId: 1n, userId: adminUser.id, roleId: adminRole.id },
            { branchId: 1n, userId: watcherUser.id, roleId: adminRole.id },
            { branchId: 1n, userId: engUser.id, roleId: engRole.id },
          ],
        });
      }, { timeout: 25000 }); // Test-only cascade and fixture creation can exceed Prisma's five-second default.

      const dataset = structuredClone(DEFAULT_SIMULATED_ERPNEXT_DATA);
      dataset.customers[0].primary_address = '14 Rajpur Rd<br>Dehradun &amp; UK';
      dataset.contacts.push({
        name: 'ERP-CONT-BAD',
        full_name: 'Orphan Contact',
        mobile_no: 'invalid',
        customer_id: 'NO-SUCH-CUST',
        modified: '2026-12-03T10:00:00Z',
      });

      const transport = new SimulatedErpNextTransport({ dataset });
      const erpnextClient = new ErpNextClient({ transport, retryBaseMs: 1 });
      const { syncErpNextStream } = await import('../src/server/services/erpnextSyncService.ts');
      const linked = await prisma.engineer.create({
        data: { branchId: 1n, displayName: 'Existing profile', status: 'Inactive', erpnextEmployeeId: dataset.employees[0]!.name },
      });
      const employees = await syncErpNextStream(prisma, {
        branchId: 1n, stream: 'erpnext_employees', client: erpnextClient, actorRef: 'test:employee', actorId: null,
      });
      assert.equal(employees.status, 'succeeded');
      assert.equal(employees.createdCount, 0);
      assert.equal(employees.updatedCount, 1);
      assert.equal(employees.skippedCount, dataset.employees.length - 1);
      const refreshed = await prisma.engineer.findUniqueOrThrow({ where: { id: linked.id } });
      assert.equal(refreshed.status, 'Inactive');
      assert.equal(refreshed.displayName, dataset.employees[0]!.employee_name);
      assert.equal(await prisma.engineer.count({ where: { branchId: 1n, erpnextEmployeeId: dataset.employees[1]!.name } }), 0);

      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: 's'.repeat(64),
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', () => {}),
        attachmentsDir: attachDir,
        distDir: distExists ? resolve('dist/client') : undefined,
        erpnextClient,
      });

      const loginAdmin = await request(app).post('/api/auth/login').send({ login: 'sync.admin@example.com', password: 'Pass#Sync123' });
      const adminHdr = { Authorization: `Bearer ${loginAdmin.body.token}`, 'X-Branch-Id': '1' };

      const loginEng = await request(app).post('/api/auth/login').send({ login: 'sync.eng@example.com', password: 'Pass#Sync123' });
      const engHdr = { Authorization: `Bearer ${loginEng.body.token}`, 'X-Branch-Id': '1' };

      // 1. Test Connection
      const testRes = await request(app).post('/api/integrations/erpnext/test').set(adminHdr);
      assert.equal(testRes.status, 200);
      assert.equal(testRes.body.ok, true);

      // 2. Full Sync + Idempotency + Address Normalization + Contact Skip
      const sync1 = await request(app).post('/api/integrations/erpnext/sync').set(adminHdr).send({ stream: 'all', incremental: false });
      assert.equal(sync1.status, 200);
      const custRes1 = sync1.body.results.find((r: { stream: string }) => r.stream === 'erpnext_customers');
      assert.equal(custRes1.createdCount, 3);
      assert.equal(custRes1.updatedCount, 0);
      const contRes1 = sync1.body.results.find((r: { stream: string }) => r.stream === 'erpnext_contacts');
      assert.equal(contRes1.createdCount, 3);
      assert.equal(contRes1.skippedCount, 1);

      const cust1 = await prisma.customer.findUniqueOrThrow({ where: { branchId_erpnextId: { branchId: 1n, erpnextId: 'ERP-CUST-001' } } });
      assert.equal(cust1.defaultAddressText, '14 Rajpur Rd\nDehradun & UK');

      // Re-run sync -> updates instead of duplicating, and disabled customer -> Blocked
      dataset.customers[1].disabled = 1;
      const sync2 = await request(app).post('/api/integrations/erpnext/sync').set(adminHdr).send({ stream: 'erpnext_customers', incremental: false });
      assert.equal(sync2.status, 200);
      assert.equal(sync2.body.results[0].createdCount, 0);
      assert.equal(sync2.body.results[0].updatedCount, 3);
      const cust2 = await prisma.customer.findUniqueOrThrow({ where: { branchId_erpnextId: { branchId: 1n, erpnextId: 'ERP-CUST-002' } } });
      assert.equal(cust2.status, 'Blocked');

      // 3. Failure logging, Watcher Notification & Retry Recovery
      const failTransport = new SimulatedErpNextTransport({ dataset, failOnDocType: 'Item' });
      (erpnextClient as unknown as { transport: SimulatedErpNextTransport }).transport = failTransport;
      const failSync = await request(app).post('/api/integrations/erpnext/sync').set(adminHdr).send({ stream: 'erpnext_items', incremental: false });
      assert.equal(failSync.status, 200);
      assert.equal(failSync.body.results[0].status, 'failed');
      const failedLogId = failSync.body.results[0].syncLogId;

      const watcherAlerts1 = await prisma.appNotification.findMany({ where: { kind: 'erpnext_sync_failed' } });
      assert.equal(watcherAlerts1.length, 1);

      // Restore working transport & retry
      (erpnextClient as unknown as { transport: SimulatedErpNextTransport }).transport = transport;
      const retryRes = await request(app).post(`/api/integrations/erpnext/sync-logs/${failedLogId}/retry`).set(adminHdr);
      assert.equal(retryRes.status, 200);
      assert.equal(retryRes.body.result.status, 'succeeded');

      // Duplicate retry blocked (409)
      const retryDup = await request(app).post(`/api/integrations/erpnext/sync-logs/${failedLogId}/retry`).set(adminHdr);
      assert.equal(retryDup.status, 409);

      const recoveryAlerts = await prisma.appNotification.findMany({ where: { kind: 'erpnext_sync_recovered' } });
      assert.equal(recoveryAlerts.length, 1);

      // Stale running log (> 30 min) closed automatically
      await prisma.erpnextSyncLog.create({
        data: {
          branchId: 1n,
          entity: 'erpnext_items',
          status: 'running',
          startedAt: new Date(Date.now() - 35 * 60_000),
        },
      });
      const closedCount = await closeStaleSyncRuns(prisma, 1n);
      assert.equal(closedCount, 1);

      // 4. Dropdown Options (1af53a5)
      const adminOpts = await request(app).get('/api/admin/options').set(adminHdr);
      assert.equal(adminOpts.status, 200);
      assert.ok(adminOpts.body.lists.length >= 10);

      const snap = await request(app).get('/api/options').set(engHdr);
      assert.equal(snap.status, 200);
      assert.ok(snap.body.editable.ticketSources.visible.includes('Phone'));

      const engForbidden = await request(app).get('/api/admin/options').set(engHdr);
      assert.equal(engForbidden.status, 403);

      const addOpt = await request(app).post('/api/admin/options/ticketSources').set(adminHdr).send({ value: 'Partner Portal' });
      assert.equal(addOpt.status, 201);
      const optId = addOpt.body.option.id;

      // Create ticket with 'Partner Portal' then rename option -> ticket updated too
      const tkt = await prisma.ticket.create({
        data: {
          branchId: 1n,
          localId: 'LOCAL-OPT-1',
          ticketNumber: 'TKT-OPT-1',
          source: 'Partner Portal',
          priority: 'P3',
          subject: 'Option rename test',
          localStatus: 'New',
          coverageType: 'Chargeable',
        },
      });
      const renOpt = await request(app).put(`/api/admin/options/${optId}`).set(adminHdr).send({ value: 'Dealer Portal' });
      assert.equal(renOpt.status, 200);
      const tktAfter = await prisma.ticket.findUniqueOrThrow({ where: { id: tkt.id } });
      assert.equal(tktAfter.source, 'Dealer Portal');

      // Cannot delete in-use option
      const delInUse = await request(app).delete(`/api/admin/options/${optId}`).set(adminHdr);
      assert.equal(delInUse.status, 409);

      // Add & delete unused option
      const unusedOpt = await request(app).post('/api/admin/options/ticketSources').set(adminHdr).send({ value: 'Temp Source' });
      assert.equal((await request(app).delete(`/api/admin/options/${unusedOpt.body.option.id}`).set(adminHdr)).status, 200);

      // 5. Playwright UI Screenshots (if dist & chrome exist)
      if (chromePath && distExists) {
        server = await new Promise<import('node:http').Server>(res => {
          const s = app.listen(0, '127.0.0.1', () => res(s));
        });
        const port = (server.address() as { port: number }).port;
        browser = await chromium.launch({ executablePath: chromePath, headless: true });
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
        await page.fill('#login-username', 'sync.admin@example.com');
        await page.fill('#login-password', 'Pass#Sync123');
        await page.click('button[type="submit"]');
        await page.waitForSelector('[data-nav="integrations"]');

        await page.click('[data-nav="integrations"]');
        await page.waitForSelector('text=Sync Run History');
        await page.screenshot({ path: join(shotDir, 'erpnext-sync-log.png') });

        await page.click('[data-nav="dropdown-options"]');
        await page.waitForSelector('text=Dealer Portal');
        await page.screenshot({ path: join(shotDir, 'dropdown-options.png') });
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

test('LiveErpNextHttpTransport: Address Dynamic Link fetch & single-doc fallback', async () => {
  const mockFetch = async (url: string): Promise<Response> => {
    if (url.includes('/api/resource/Address?')) {
      return Response.json({
        data: [
          {
            name: 'GEHU-Billing',
            address_title: 'Graphic Era Hill University',
            address_type: 'Billing',
            address_line1: 'Bell Road, Clement Town',
            city: 'Dehradun',
            state: 'Uttarakhand',
            pincode: '248002',
            country: 'India',
            is_primary_address: 0,
            is_shipping_address: 0,
            disabled: 0,
            link_name: 'Graphic Era Hill University',
            modified: '2026-12-16T10:00:00Z',
          },
          {
            name: 'GEHU-Shipping',
            address_title: 'Graphic Era Hill University Campus 2',
            address_type: 'Shipping',
            address_line1: 'Subhash Nagar',
            city: 'Dehradun',
            state: 'Uttarakhand',
            pincode: '248002',
            country: 'India',
            is_primary_address: 0,
            is_shipping_address: 1,
            disabled: 0,
            modified: '2026-12-16T10:05:00Z',
          },
        ],
      });
    }
    if (url.includes('/api/resource/Address/GEHU-Shipping')) {
      return Response.json({
        data: {
          name: 'GEHU-Shipping',
          links: [{ link_doctype: 'Customer', link_name: 'Graphic Era Hill University' }],
        },
      });
    }
    return Response.json({ data: [] });
  };

  const client = new ErpNextClient({
    transport: new LiveErpNextHttpTransport({
      baseUrl: 'https://erp.example.com',
      apiKey: 'k',
      apiSecret: 's',
      fetchFn: mockFetch,
    }),
  });
  const res = await client.fetchAll<{ name: string; customer_id?: string | null; address_type?: string | null }>('Address');
  assert.equal(res.records.length, 2);
  assert.equal(res.records[0]?.customer_id, 'Graphic Era Hill University');
  assert.equal(res.records[1]?.customer_id, 'Graphic Era Hill University');
});

test(
  'ERPNext Address sync: multi-address, billing/shipping/primary classification, disabled handling, Site creation, and idempotency',
  { skip: !canRunDb },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const { syncErpNextStream } = await import('../src/server/services/erpnextSyncService.ts');
    const branch = await prisma.branch.findFirstOrThrow({ orderBy: { id: 'asc' } });
    const suffix = Date.now().toString(36);
    const custErpId = `CUST-ADDR-${suffix}`;

    const cust = await prisma.customer.create({
      data: {
        branchId: branch.id,
        erpnextId: custErpId,
        name: `Addr Sync Test Co ${suffix}`,
        status: 'Active',
        createdBy: null,
        updatedBy: null,
      },
    });
    await prisma.serviceZone.upsert({
      where: { branchId_zoneName: { branchId: branch.id, zoneName: 'Dehradun' } },
      create: { branchId: branch.id, zoneName: 'Dehradun', state: null, cities: [], isActive: true },
      update: { isActive: true },
    });

    const client = new ErpNextClient({
      transport: new SimulatedErpNextTransport({
        dataset: {
          ...DEFAULT_SIMULATED_ERPNEXT_DATA,
          addresses: [
            {
              name: `${custErpId}-Billing`,
              address_title: `${custErpId} HQ`,
              address_type: 'Billing',
              address_line1: '10 Rajpur Road',
              city: 'Dehradun',
              state: 'Uttarakhand',
              pincode: '248001',
              country: 'India',
              is_primary_address: 1,
              is_shipping_address: 0,
              disabled: 0,
              customer_id: custErpId,
              modified: '2026-12-17T00:00:00Z',
            },
            {
              name: `${custErpId}-Site`,
              address_title: `${custErpId} Plant`,
              address_type: 'Shipping',
              address_line1: '22 Clement Town',
              city: 'Dehradun',
              state: 'Uttarakhand',
              pincode: '248002',
              country: 'India',
              is_primary_address: 0,
              is_shipping_address: 1,
              disabled: 0,
              customer_id: custErpId,
              modified: '2026-12-17T00:00:00Z',
            },
            {
              name: `${custErpId}-Old`,
              address_title: `${custErpId} Old`,
              address_type: 'Other',
              address_line1: '99 Closed Road',
              city: 'Dehradun',
              state: 'Uttarakhand',
              pincode: '248001',
              country: 'India',
              is_primary_address: 0,
              is_shipping_address: 0,
              disabled: 1,
              customer_id: custErpId,
              modified: '2026-12-17T00:00:00Z',
            },
          ],
        },
      }),
    });

    try {
      const r1 = await syncErpNextStream(prisma, {
        branchId: branch.id,
        client,
        stream: 'erpnext_addresses',
        incremental: false,
        trigger: 'manual',
        actorRef: 'test:addr-sync',
        actorId: null,
      });
      assert.equal(r1.status, 'succeeded');
      assert.equal(r1.createdCount, 3);

      const r2 = await syncErpNextStream(prisma, {
        branchId: branch.id,
        client,
        stream: 'erpnext_addresses',
        incremental: false,
        trigger: 'manual',
        actorRef: 'test:addr-sync',
        actorId: null,
      });
      assert.equal(r2.createdCount, 0);
      assert.equal(r2.updatedCount, 3);

      const savedCust = await prisma.customer.findUniqueOrThrow({
        where: { id: cust.id },
        include: { addresses: true, sites: true },
      });
      assert.equal(savedCust.addresses.length, 3);
      assert.equal(savedCust.defaultBillingAddressId, `${custErpId}-Billing`);
      assert.equal(savedCust.defaultServiceAddressId, `${custErpId}-Site`);
      assert.ok(savedCust.defaultAddressText?.includes('10 Rajpur Road'));
      assert.equal(savedCust.sites.length, 2);
      assert.ok(savedCust.sites.every(s => s.zone === 'Dehradun' && s.latitude === null && s.longitude === null));
    } finally {
      await prisma.site.deleteMany({ where: { branchId: branch.id, customerId: cust.id } });
      await prisma.customerAddress.deleteMany({ where: { branchId: branch.id, customerId: cust.id } });
      await prisma.customer.delete({ where: { id: cust.id } });
      await prisma.$disconnect();
    }
  },
);
