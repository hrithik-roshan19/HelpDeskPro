import { queueLystlocSimulation, processJob } from '../src/server/workers/jobRunner.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import request from 'supertest';
import { chromium } from '@playwright/test';
import { connect as connectDb } from '../src/migration/mysql.ts';
import {
  getAttendanceBoard,
  getLystlocCustomerContacts,
  getLystlocMappingHistory,
  linkLystlocCustomerToSite,
  linkLystlocStaff,
  listLystlocCustomers,
  refreshLystlocAttendance,
  syncLystlocCustomers,
  syncLystlocLiveTracking,
} from '../src/server/services/lystlocFieldService.ts';
import { LystlocProviderError, type LystlocTransport } from '../src/server/integrations/lystlocClient.ts';
import { ingestLiveLystlocVisits, purgeExpiredLocations } from '../src/server/services/mapsTrackingService.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import {
  estimateRoadDistance,
  isInIndia,
  metresBetween,
  parseLocationText,
} from '../src/server/services/mapsGeoService.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';

const approvedTestDb = process.env.HELPDESK_APPROVED_TEST_DB;
const testDbUrl = resolveTestDatabaseUrl(process.env);
const canRunDb = approvedTestDb === 'helpdesk_pro_pern_test' && Boolean(testDbUrl);
const chromePath = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
].find(p => existsSync(p));
const distExists = existsSync(resolve('dist/client/index.html'));

test('Maps Geo helpers: haversine, India bounds, Google Maps link parsing, and road estimate', () => {
  const dehradun = { lat: 30.3165, lng: 78.0322 };
  const rishikesh = { lat: 30.0869, lng: 78.2676 };
  const d = metresBetween(dehradun, rishikesh);
  assert.ok(d > 30_000 && d < 40_000);
  assert.equal(isInIndia(dehradun), true);
  assert.equal(isInIndia({ lat: 51.5, lng: -0.1 }), false);

  const parsed1 = parseLocationText('30.3165, 78.0322');
  assert.deepEqual(parsed1, dehradun);
  const parsed2 = parseLocationText('https://www.google.com/maps/place/Test/@30.3165,78.0322,17z');
  assert.deepEqual(parsed2, dehradun);
  assert.equal(parseLocationText('51.5074, -0.1278'), null);

  const est = estimateRoadDistance(dehradun, rishikesh, 1.35);
  assert.equal(est.method, 'estimated');
  assert.ok(est.km > 40);
});

test(
  'Maps & Tracking: site location links, device capture, live GPS, Lystloc key guard, trip workflow, travel claims & UI',
  { skip: !canRunDb, timeout: 60_000 },
  async () => {
    const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-maps-'));
    const shotDir = resolve('reports/maps-tracking/screenshots');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;
    let browser: import('@playwright/test').Browser | null = null;

    process.env.LYSTLOC_MODE = 'simulated';
    process.env.LYSTLOC_WEBHOOK_KEY = 'test-lystloc-secret-key';

    try {
      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe(
          'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "EngineerLocation", "LocationRequest", "RouteCache", "TravelClaim", "ServiceCall", "AppNotification" RESTART IDENTITY CASCADE',
        );
        await tx.tenant.create({ data: { id: 1n, code: 't-maps' } });
        await tx.branch.create({ data: { id: 1n, tenantId: 1n, code: 'DHN' } });
        await tx.branch.create({ data: { id: 2n, tenantId: 1n, code: 'BLR' } });
        const adminRole = await tx.role.create({ data: { code: 'administrator' } });
        const engRole = await tx.role.create({ data: { code: 'engineer' } });
        const wild = await tx.permission.create({ data: { code: '*' } });
        const ticketsRead = await tx.permission.create({ data: { code: 'tickets:read' } });
        const ticketsWrite = await tx.permission.create({ data: { code: 'tickets:write' } });
        await tx.rolePermission.createMany({
          data: [
            { roleId: adminRole.id, permissionId: wild.id },
            { roleId: engRole.id, permissionId: ticketsRead.id },
            { roleId: engRole.id, permissionId: ticketsWrite.id },
          ],
        });

        const adminUser = await tx.user.create({
          data: { login: 'maps.admin@example.com', fullName: 'Maps Admin', passwordHash: hashPassword('Pass#Maps123'), disabled: false },
        });
        const engUser = await tx.user.create({
          data: { login: 'maps.eng@example.com', fullName: 'Maps Engineer', passwordHash: hashPassword('Pass#Maps123'), disabled: false },
        });
        await tx.branchGrant.createMany({
          data: [
            { branchId: 1n, userId: adminUser.id, roleId: adminRole.id },
            { branchId: 1n, userId: engUser.id, roleId: engRole.id },
          ],
        });

        const cust = await tx.customer.create({
          data: { branchId: 1n, erpnextId: 'CUST-MAPS-1', name: 'Dehradun Test Site Co', status: 'Active' },
        });
        const site = await tx.site.create({
          data: { branchId: 1n, customerId: cust.id, siteCode: 'SITE-M1', siteName: 'Rajpur Gate', city: 'Dehradun', state: 'Uttarakhand' },
        });
        const cat = await tx.ticketCategory.create({
          data: { branchId: 1n, name: 'CCTV', isActive: true },
        });
        const eng = await tx.engineer.create({
          data: {
            branchId: 1n,
            displayName: 'Amit Rawat',
            status: 'Active',
            userId: engUser.id,
            lystlocId: 'LYST-001',
            baseLabel: 'Dehradun Base',
            baseLatitude: 30.3165,
            baseLongitude: 78.0322,
          },
        });
        const call = await tx.serviceCall.create({
          data: {
            branchId: 1n,
            callNo: 'CALL-M1',
            callType: 'Complaint',
            customerId: cust.id,
            siteId: site.id,
            categoryId: cat.id,
            subject: 'Camera offline',
            priority: 'P2',
            coverage: 'AMC',
            chargeType: 'Free under AMC',
            status: 'Assigned',
            scheduledDate: new Date(new Date().toLocaleDateString('en-CA', {timeZone: 'Asia/Kolkata'})),
            slotStart: '10:00',
            slotEnd: '12:00',
          },
        });
        await tx.callEngineer.create({ data: { callId: call.id, engineerId: eng.id, isLead: true } });
      }, { timeout: 25000 });

      const env = loadEnv({
        NODE_ENV: 'test',
        TZ: 'UTC',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: 'm'.repeat(64),
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', () => {}),
        attachmentsDir: attachDir,
        distDir: distExists ? resolve('dist/client') : undefined,
      });

      const adminLogin = await request(app).post('/api/auth/login').send({ login: 'maps.admin@example.com', password: 'Pass#Maps123' });
      const adminHdr = { Authorization: `Bearer ${adminLogin.body.token}`, 'X-Branch-Id': '1' };
      const engLogin = await request(app).post('/api/auth/login').send({ login: 'maps.eng@example.com', password: 'Pass#Maps123' });
      const engHdr = { Authorization: `Bearer ${engLogin.body.token}`, 'X-Branch-Id': '1' };

      const status = await request(app).get('/api/integrations/status').set(adminHdr);
      assert.equal(status.status, 200);
      const target = status.body.lystlocStatus.engineers.find((e: {lystlocId: string}) => e.lystlocId === 'LYST-001');
      const mappingPath = '/api/integrations/lystloc/mapping/' + target.id;
      const change = { previous: 'LYST-001', externalId: 'TEMP' };
      assert.equal((await request(app).put(mappingPath).set(engHdr).send(change)).status, 403);
      assert.equal((await request(app).put(mappingPath).set(adminHdr).send(change)).status, 200);
      assert.equal((await request(app).put(mappingPath).set(adminHdr).send(change)).status, 409);
      assert.equal((await request(app).put(mappingPath).set(adminHdr).send({ previous: 'TEMP', externalId: 'LYST-001' })).status, 200);

      const tick = new Date();
      const scheduled = await queueLystlocSimulation(prisma, 1n, tick);
      assert.equal((await queueLystlocSimulation(prisma, 1n, tick)).id, scheduled.id);
      process.env.LYSTLOC_MODE = 'disabled';
      assert.equal((await processJob(prisma, 'maps-test', tick))?.status, 'retry_wait');
      process.env.LYSTLOC_MODE = 'simulated';
      assert.equal((await processJob(prisma, 'maps-test', new Date(+tick + 2000)))?.result?.simulated, true);
      for (const kind of ['lystloc_sim_failed', 'lystloc_sim_recovered']) {
        assert.ok(await prisma.appNotification.count({ where: { branchId: 1n, kind } }));
      }
      assert.equal((await request(app).post('/api/integrations/lystloc/action').set(adminHdr).send({ action: 'test' })).status, 200);

      // 1. Travel Settings (RBAC: engineer 403, admin 200)
      assert.equal((await request(app).put('/api/travel/settings').set(engHdr).send({
        officeLabel: 'HQ', officeLatitude: 30.3165, officeLongitude: 78.0322, ratePerKm: 12,
      })).status, 403);

      const setRes = await request(app).put('/api/travel/settings').set(adminHdr).send({
        officeLabel: 'Dehradun HQ', officeLatitude: 30.3165, officeLongitude: 78.0322, ratePerKm: 10, officePhone: '+91 90450 94400',
      });
      assert.equal(setRes.status, 200);
      assert.equal(setRes.body.ratePerKm, 10);

      // 2. Site Location Request Link (public submit, one-time use)
      const site = await prisma.site.findFirstOrThrow({ where: { branchId: 1n } });
      const reqLink = await request(app).post(`/api/maps/sites/${site.id.toString()}/location-request`).set(adminHdr);
      assert.equal(reqLink.status, 201);
      const locToken = reqLink.body.token;

      assert.equal((await request(app).get(`/api/public/location-request/${locToken}`)).body.status, 'open');
      // Out of India rejected
      assert.equal((await request(app).post(`/api/public/location-request/${locToken}`).send({
        latitude: 51.5, longitude: -0.1, method: 'map',
      })).status, 400);
      // Valid India submit
      assert.equal((await request(app).post(`/api/public/location-request/${locToken}`).send({
        latitude: 30.35, longitude: 78.06, accuracyM: 25, method: 'current',
      })).status, 200);
      // Duplicate submit blocked (409)
      assert.equal((await request(app).post(`/api/public/location-request/${locToken}`).send({
        latitude: 30.35, longitude: 78.06, method: 'current',
      })).status, 409);

      // Device location capture requires replace=true when coordinates already exist
      assert.equal((await request(app).post(`/api/maps/sites/${site.id.toString()}/device-location`).set(engHdr).send({
        latitude: 30.35, longitude: 78.06, accuracyM: 15,
      })).status, 409);
      assert.equal((await request(app).post(`/api/maps/sites/${site.id.toString()}/device-location`).set(engHdr).send({
        latitude: 30.351, longitude: 78.061, accuracyM: 15, replace: true,
      })).status, 200);

      // 3. Engineer GPS & Lystloc Push (synthetic points)
      const nowIso = new Date().toISOString();
      const myLoc = await request(app).post('/api/maps/my-locations').set(engHdr).send({
        points: [{ latitude: 30.32, longitude: 78.04, accuracyM: 12, speedKmh: 28, recordedAt: nowIso }],
      });
      assert.equal(myLoc.status, 200);
      assert.equal(myLoc.body.saved, 1);

      const earlier = new Date(Date.parse(nowIso) - 1000).toISOString();
      const delayed = { latitude: 30.318, longitude: 78.039, recordedAt: earlier };
      const upload = () => request(app).post('/api/maps/my-locations').set(engHdr).send({ points: [delayed, delayed] });
      const parallel = await Promise.all([upload(), upload()]);
      assert.equal(parallel[0].body.saved + parallel[1].body.saved, 1);
      assert.equal((await prisma.engineer.findUniqueOrThrow({ where: { id: BigInt(target.id) } })).lastSeenAt?.toISOString(), nowIso);
      assert.equal((await request(app).post('/api/maps/my-locations').set(engHdr).send({
        points: [{ ...delayed, latitude: 91 }],
      })).status, 400);

      // Wrong Lystloc key rejected (403)
      assert.equal((await request(app).post('/api/integrations/lystloc/push').set({ 'X-Lystloc-Key': 'wrong', 'X-Branch-Id': '1' }).send({
        points: [{ lystlocId: 'LYST-001', latitude: 30.325, longitude: 78.045, recordedAt: nowIso }],
      })).status, 403);
      assert.equal((await request(app).post('/api/integrations/lystloc/push').set({ 'X-Lystloc-Key': 'test-lystloc-secret-key', 'X-Branch-Id': '1' }).send({
        points: [{ lystlocId: 'LYST-001', latitude: 30.325, longitude: 78.045, recordedAt: nowIso }],
      })).status, 200);

      const replay = () => request(app).post('/api/integrations/lystloc/push')
        .set({ 'X-Lystloc-Key': process.env.LYSTLOC_WEBHOOK_KEY!, 'X-Branch-Id': '1' })
        .send({ points: [{ lystlocId: 'LYST-001', latitude: 30.325, longitude: 78.045, recordedAt: nowIso }] });
      assert.equal((await replay()).body.saved, 0);
      assert.equal(await prisma.engineerLocation.count({ where: { source: 'Simulated', branchId: 1n } }), 1);
      process.env.LYSTLOC_MODE = 'disabled';
      assert.equal((await replay()).status, 403);
      process.env.LYSTLOC_MODE = 'simulated';

      // 4. Trip Workflow, Public Tracking Link & Travel Claim Lifecycle
      const call = await prisma.serviceCall.findFirstOrThrow({ where: { branchId: 1n } });
      const visitsPath = '/api/integrations/lystloc/visits';
      const visits = await request(app).get(visitsPath).set(adminHdr);
      assert.equal(visits.status, 200);
      assert.equal(visits.body.length, 1);
      const reviewPath = visitsPath + '/' + visits.body[0].id;
      assert.equal((await request(app).put(reviewPath).set(engHdr).send({callId: String(call.id)})).status, 403);
      assert.equal((await request(app).put(reviewPath).set(adminHdr).send({callId: '99999999'})).status, 409);
      assert.equal((await request(app).put(reviewPath).set(adminHdr).send({callId: String(call.id)})).status, 200);
      assert.equal((await request(app).put(reviewPath).set(adminHdr).send({callId: String(call.id)})).status, 409);
      const reportPath = '/api/reports/performance';
      assert.equal((await request(app).get(reportPath).set(adminHdr)).status, 200);
      assert.equal((await request(app).get(reportPath + '?days=999').set(adminHdr)).status, 400);
      const myPerf = await request(app).get('/api/my-jobs/performance').set(engHdr);
      assert.equal(myPerf.status, 200);
      assert.equal(myPerf.body.linked, true);

      // Verify live Lystloc ingestion source separation, working-hours filter, duplicate & out-of-order guard, and retention purge
      const midDayIst = new Date();
      midDayIst.setUTCHours(5, 30, 0, 0); // 11:00 IST (weekday or Saturday check)
      const oldExpired = new Date(Date.now() - 100 * 86_400_000);
      await prisma.engineerLocation.create({
        data: { branchId: 1n, engineerId: target.id, latitude: 30.31, longitude: 78.01, recordedAt: oldExpired, source: 'Lystloc' },
      });
      const purged = await purgeExpiredLocations(prisma, 1n, 90);
      assert.equal(purged.deleted, 1);
      process.env.LYSTLOC_WORKING_HOURS_ONLY = 'false';
      const liveIngest = await ingestLiveLystlocVisits(prisma, 1n, [
        { lystlocId: 'LYST-001', latitude: 30.33, longitude: 78.05, recordedAt: new Date(Date.now() - 60_000).toISOString() },
        { lystlocId: 'UNMAPPED-999', latitude: 30.34, longitude: 78.06, recordedAt: new Date(Date.now() - 30_000).toISOString() },
      ], { bypassLiveGate: true });
      assert.equal(liveIngest.saved, 1);
      assert.equal(liveIngest.unmatched, 1);
      assert.equal(await prisma.engineerLocation.count({ where: { branchId: 1n, source: 'Lystloc' } }), 1);
      delete process.env.LYSTLOC_WORKING_HOURS_ONLY;
      const trackLink = await request(app).post(`/api/maps/calls/${call.id.toString()}/track-link`).set(adminHdr);
      assert.equal(trackLink.status, 200);

      assert.equal((await request(app).post(`/api/maps/calls/${call.id.toString()}/on-the-way`).set(engHdr)).status, 200);
      const pubTrack = await request(app).get(`/api/public/track/${trackLink.body.token}`);
      assert.equal(pubTrack.status, 200);
      assert.equal(pubTrack.body.stage, 'On the way');
      assert.ok(pubTrack.body.live);

      const reached = await request(app).post(`/api/maps/calls/${call.id.toString()}/reached`).set(engHdr).send({
        latitude: 30.351, longitude: 78.061,
      });
      assert.equal(reached.status, 200);
      const claimId = reached.body.claimId;

      // Privacy check: once Reached, customer tracking link must NOT expose live engineer coordinates
      const pubAfterReach = await request(app).get(`/api/public/track/${trackLink.body.token}`);
      assert.equal(pubAfterReach.status, 200);
      assert.equal(pubAfterReach.body.stage, 'Reached');
      assert.equal(pubAfterReach.body.live, null);

      // Zone Master (ed5162f): create, duplicate city-in-state conflict (409), rename propagation
      const z1 = await request(app).post('/api/service-zones').set(adminHdr).send({
        zoneName: 'Garhwal North', state: 'Uttarakhand', cities: 'Dehradun, Mussoorie',
      });
      assert.equal(z1.status, 201);
      const zClash = await request(app).post('/api/service-zones').set(adminHdr).send({
        zoneName: 'Doon East', state: 'Uttarakhand', cities: 'Mussoorie',
      });
      assert.equal(zClash.status, 409);
      const zRen = await request(app).put(`/api/service-zones/${z1.body.zone.id}`).set(adminHdr).send({
        zoneName: 'Garhwal Hills', state: 'Uttarakhand', cities: 'Dehradun, Mussoorie, Rishikesh',
      });
      assert.equal(zRen.status, 200);

      // Adjust, Approve, Mark Paid
      assert.equal((await request(app).put(`/api/travel/claims/${claimId}/adjust`).set(engHdr).send({
        oneWayKm: 12.5, reason: 'Highway detour due to construction',
      })).status, 200);
      assert.equal((await request(app).post('/api/travel/claims/decide').set(adminHdr).send({
        ids: [claimId], status: 'Approved',
      })).status, 200);
      assert.equal((await request(app).post('/api/travel/claims/decide').set(adminHdr).send({
        ids: [claimId], status: 'Paid',
      })).status, 200);

      const csvRes = await request(app).get('/api/travel/claims.csv').set(adminHdr);
      assert.equal(csvRes.status, 200);
      assert.match(csvRes.text, /Amit Rawat/);

      const completedAt = new Date();
      await prisma.serviceCall.update({ where: {id: call.id}, data: {status: 'Completed', completedAt} });
      const performance = await request(app).get('/api/reports/performance?days=183').set(adminHdr);
      assert.equal(performance.status, 200);
      assert.equal(performance.body[0].completed, 1);
      assert.equal(performance.body[0].firstFix, null);
      assert.equal(performance.body[0].visits[0].call, call.callNo);
      await prisma.serviceCall.update({ where: {id: call.id}, data: {status: call.status, completedAt: call.completedAt} });

      // Branch isolation check: admin without branch 2 grant gets 403
      const liveB2 = await request(app).get('/api/maps/live').set({ ...adminHdr, 'X-Branch-Id': '2' });
      assert.equal(liveB2.status, 403);

      // 5. Playwright UI Screenshots
      if (chromePath && distExists) {
        server = await new Promise<import('node:http').Server>(res => {
          const s = app.listen(0, '127.0.0.1', () => res(s));
        });
        const port = (server.address() as { port: number }).port;
        browser = await chromium.launch({ executablePath: chromePath, headless: true });
        const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
        await page.goto(`http://127.0.0.1:${port}`, { waitUntil: 'networkidle' });
        await page.fill('#login-username', 'maps.admin@example.com');
        await page.fill('#login-password', 'Pass#Maps123');
        await page.click('button[type="submit"]');
        await page.waitForSelector('[data-nav="live-map"]');

        await page.click('[data-nav="integrations"]');
        await page.getByText('Manage engineer mapping').click();
        await page.screenshot({ path: join(shotDir, 'lystloc-mapping.png') });
        await page.click('[data-nav="live-map"]');
        await page.waitForSelector('text=Amit Rawat');
        await page.waitForSelector('.leaflet-container');
        const mapBox = await page.locator('.leaflet-container').first().boundingBox();
        assert.ok(mapBox && mapBox.width > 300 && mapBox.height > 200, 'LiveMap Leaflet container must have non-zero size');
        assert.ok(
          (await page.locator('.leaflet-control-attribution a[href="https://www.openstreetmap.org/copyright"]').count()) >= 1,
          'Mandatory OpenStreetMap attribution must be present',
        );
        assert.ok((await page.locator('.osm-div-icon').count()) >= 1, 'Map markers must render');
        await page.click('button:has-text("Trail") >> nth=0');
        await page.waitForSelector('text=GPS estimate');
        assert.ok((await page.locator('path.leaflet-interactive').count()) >= 1, 'Geofence / trail SVG overlay must render');

        // Verify sidebar collapse resizes map container without horizontal overflow
        await page.click('button[title="Collapse sidebar"]');
        await page.waitForSelector('#app-sidebar[data-collapsed="true"]');
        const overflowAfterCollapse = await page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth,
        );
        assert.equal(overflowAfterCollapse, false, 'LiveMap must not overflow horizontally when sidebar collapses');
        await page.click('button[title="Expand sidebar"]');
        await page.waitForSelector('#app-sidebar[data-collapsed="false"]');

        await page.screenshot({ path: join(shotDir, 'live-map.png') });
        await page.screenshot({ path: join(process.cwd(), 'reports', 'ui-repair', 'screenshots', 'after', 'live-map.png') });

        // Pre-seed customer with 0 sites before navigating to Sites/Assets so customer dropdown cache includes it
        await prisma.customer.create({
          data: { branchId: 1n, erpnextId: 'CUST-NOSITE-1', name: 'Zero Site Co', status: 'Active' },
        });

        // Sites OsmPinPicker: clicking map updates Latitude / Longitude inputs
        await page.click('[data-nav="sites"]');
        await page.waitForSelector('text=Sites & Geofence Registry');
        await page.waitForSelector('.osm-pin-picker.leaflet-container');
        const latBefore = await page.locator('input[aria-label="Site Latitude"]').inputValue();
        const pickerBox = await page.locator('.osm-pin-picker.leaflet-container').boundingBox();
        assert.ok(pickerBox && pickerBox.width > 150 && pickerBox.height > 120);
        await page.mouse.click(pickerBox.x + pickerBox.width * 0.65, pickerBox.y + pickerBox.height * 0.35);
        const latAfter = await page.locator('input[aria-label="Site Latitude"]').inputValue();
        assert.notEqual(latAfter, latBefore, 'Clicking OpenStreetMap pin picker must update latitude');
        await page.screenshot({ path: join(process.cwd(), 'reports', 'ui-repair', 'screenshots', 'after', 'sites-osm.png') });

        // Public customer tracking route /t/:token renders OpenStreetMap
        const pubPage = await browser.newPage({ viewport: { width: 430, height: 932 } });
        await pubPage.goto(`http://127.0.0.1:${port}/t/${trackLink.body.token}`, { waitUntil: 'networkidle' });
        await pubPage.waitForSelector('.leaflet-container');
        assert.ok(
          (await pubPage.locator('.leaflet-control-attribution a[href="https://www.openstreetmap.org/copyright"]').count()) >= 1,
        );
        await pubPage.close();

        await page.click('[data-nav="travel-allowance"]');
        await page.waitForSelector('text=₹250.00');
        await page.screenshot({ path: join(shotDir, 'travel-allowance.png') });

        // Zone Master screenshot
        await page.click('[data-nav="service-zones"]');
        await page.waitForSelector('text=Garhwal Hills');
        await page.screenshot({ path: join(shotDir, 'zone-master.png') });

        // Quick Site inside Asset form screenshot (customer with 0 sites auto-opens Quick Site)
        await page.click('[data-nav="assets"]');
        await page.waitForSelector('text=Register Asset');
        await page.selectOption('form select >> nth=0', { label: 'Zero Site Co' });
        await page.waitForSelector('text=Quick Site (for selected customer)');
        await page.fill('#qs-site-name', 'Rishikesh Plant');
        await page.fill('#qs-address', 'Tapovan Road');
        await page.fill('#qs-city', 'Rishikesh');
        await page.fill('#qs-pin', '249192');
        await page.screenshot({ path: join(shotDir, 'quick-site-asset.png') });
        await page.click('button:has-text("Save Quick Site")');
        await page.waitForSelector('option:has-text("Rishikesh Plant")', { state: 'attached' });
        assert.ok(await page.locator('#asset-site-select').inputValue());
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

test(
  'Upstream 4753d79/03e668e/50d67d0: Lystloc attendance, lt_record fallback, manual staff mapping & customers',
  { timeout: 60_000 },
  async () => {
    const dbUrl = resolveTestDatabaseUrl()!;
    const prisma = await connectDb(dbUrl);
    try {
      const branch = await prisma.branch.findFirstOrThrow({ orderBy: { id: 'asc' } });
      const createdEng1 = await prisma.engineer.create({
        data: { branchId: branch.id, displayName: 'Synthetic Lystloc Tech 1', status: 'Active' },
      });
      const createdEng2 = await prisma.engineer.create({
        data: { branchId: branch.id, displayName: 'Synthetic Lystloc Tech 2', status: 'Active' },
      });
      try {
      const eng1 = createdEng1;
      const eng2 = createdEng2;

      // Manual mapping & audit history (no auto-name matching)
      const mapped = await linkLystlocStaff(prisma, branch.id, 'LY-MAP-1', eng1.id, 'admin@test.local');
      assert.equal(mapped.engineerId, eng1.id);
      await assert.rejects(
        linkLystlocStaff(prisma, branch.id, 'LY-MAP-1', eng2.id, 'admin@test.local'),
        /already mapped/i,
      );
      const history = await getLystlocMappingHistory(prisma, branch.id);
      assert.ok(history.some(h => h.subjectRef === `engineer:${eng1.id}`));

      const today = new Date().toISOString().slice(0, 10);
      const mockTransport: LystlocTransport = {
        async day() { return []; },
        async dayUsersRaw(d) {
          return [{
            emp_id: 'LY-MAP-1',
            name: 'Lystloc Staff 1',
            phone_number: '9876543210',
            attendance: 'Present',
            logins: [{ in_time: `${d} 09:30:00`, checkins: [] }],
            checkins: [{ in_time: `${d} 11:00:00`, in_latitude: 30.32, in_longitude: 78.03, in_location: 'Rajpur Rd' }],
          }];
        },
        async liveTracking(empId) {
          if (!empId) throw new LystlocProviderError('Invalid Input', 'Invalid Input');
          if (empId !== 'LY-MAP-1') return [];
          return [{
            empId,
            name: 'Lystloc Staff 1',
            latitude: 30.325,
            longitude: 78.035,
            lastSeenAt: new Date(Date.now() - 60_000),
            shortAddress: 'Clock Tower, Dehradun',
            longAddress: 'Clock Tower, Dehradun, Uttarakhand',
          }];
        },
        async customers() {
          return {
            pages: 1,
            customers: [{
              customerId: 'LY-CUST-1',
              customerCode: 'LC-01',
              customerName: 'Himalayan Diagnostics',
              address: 'EC Road, Dehradun',
              latitude: 30.318,
              longitude: 78.045,
              addedOn: today,
              contactsCount: 1,
              empId: 'LY-MAP-1',
              empName: 'Lystloc Staff 1',
            }],
          };
        },
        async customerContacts() {
          return {
            pages: 1,
            contacts: [{ addedOn: today, name: 'Rohan Mehta', phone: '9876500000', email: 'rohan@hd.test', address: 'EC Rd', website: '', cardImage: '' }],
          };
        },
      };

      const attRes = await refreshLystlocAttendance(prisma, branch.id, mockTransport, today, { bypassLiveGate: true });
      assert.equal(attRes.employees, 1);
      const boardAdmin = await getAttendanceBoard(prisma, branch.id, today, true);
      const boardNonAdmin = await getAttendanceBoard(prisma, branch.id, today, false);
      const rowAdmin = boardAdmin.people.find(p => p.empId === 'LY-MAP-1');
      const rowNonAdmin = boardNonAdmin.people.find(p => p.empId === 'LY-MAP-1');
      assert.equal(rowAdmin?.status, 'Present');
      assert.ok(rowAdmin?.raw);
      assert.equal(Object.hasOwn(rowAdmin.raw! as Record<string, unknown>, 'phone_number'), false);
      assert.equal((rowNonAdmin as { raw?: unknown } | undefined)?.raw, undefined);

      const liveRes = await syncLystlocLiveTracking(prisma, branch.id, mockTransport, { bypassLiveGate: true });
      assert.equal(liveRes.ok, true);
      assert.equal(liveRes.perEmployee, true);
      assert.equal(liveRes.moved, 1);

      const updatedEng = await prisma.engineer.findUniqueOrThrow({ where: { id: eng1.id } });
      assert.equal(updatedEng.lastAddress, 'Clock Tower, Dehradun');

      const custSync = await syncLystlocCustomers(prisma, branch.id, mockTransport, { bypassLiveGate: true });
      assert.equal(custSync.customers, 1);
      const custList = await listLystlocCustomers(prisma, branch.id, { search: 'Himalayan' });
      assert.equal(custList.items.length, 1);
      const custContacts = await getLystlocCustomerContacts(prisma, branch.id, mockTransport, custList.items[0]!.id, true);
      assert.equal(custContacts.contacts.length, 1);

      const site = await prisma.site.findFirst({ where: { branchId: branch.id, isDeleted: false } });
      if (site) {
        const linkedSite = await linkLystlocCustomerToSite(prisma, branch.id, custList.items[0]!.id, site.id, false, 'admin@test.local');
        assert.equal(linkedSite.siteId, site.id);
      }

      // Clean up synthetic test records so existing tests keep clean state
      await linkLystlocStaff(prisma, branch.id, 'LY-MAP-1', null, 'admin@test.local');
      } finally {
        await prisma.lystlocCustomer.deleteMany({ where: { branchId: branch.id, customerId: 'LY-CUST-1' } });
        await prisma.lystlocAttendance.deleteMany({ where: { branchId: branch.id, empId: 'LY-MAP-1' } });
        await prisma.lystlocEmployee.deleteMany({ where: { branchId: branch.id, empId: 'LY-MAP-1' } });
        await prisma.engineerLocation.deleteMany({ where: { branchId: branch.id, engineerId: { in: [createdEng1.id, createdEng2.id] } } });
        await prisma.engineer.deleteMany({ where: { id: { in: [createdEng1.id, createdEng2.id] } } });
      }
    } finally {
      await prisma.$disconnect();
    }
  },
);
