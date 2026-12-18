import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { chromium } from '@playwright/test';
import request from 'supertest';
import { connect as createPrismaClient } from '../src/migration/mysql.ts';
import { createApp } from '../src/server/app.ts';
import { hashPassword, signSessionToken, verifySessionToken } from '../src/server/auth.ts';
import { loadEnv, loadLocalEnvFile, resolveTestDatabaseUrl } from '../src/server/env.ts';
import { StructuredLogger } from '../src/server/logger.ts';
import { PHASE1_ROLE_PERMISSIONS } from '../src/server/seed/stageBSeed.ts';
import { hashTokenHex } from '../src/server/routes/authRoutes.ts';

loadLocalEnvFile();
process.env.ERPNEXT_MODE = 'simulated';
process.env.ERPNEXT_LIVE_AUTHORIZED = 'false';
process.env.LYSTLOC_MODE = 'simulated';

const testDbUrl = resolveTestDatabaseUrl(process.env);
const distExists = existsSync(resolve('dist/client/index.html'));
const canRun = process.env.HELPDESK_APPROVED_TEST_DB === 'helpdesk_pro_pern_test' && Boolean(testDbUrl) && distExists;

test(
  'Auth Redesign, 6-Role RBAC, Invitations, Password Reset, Session Revocation & Responsive Login UI',
  { skip: !canRun, timeout: 120000 },
  async () => {
    const prisma = createPrismaClient(testDbUrl!, 'helpdesk_pro_pern_test');
    const attachDir = mkdtempSync(join(tmpdir(), 'hd-auth-ui-'));
    const shotDir = resolve('reports/auth-ui/screenshots');
    mkdirSync(shotDir, { recursive: true });
    let server: import('node:http').Server | null = null;

    try {
      await prisma.$transaction(async tx => {
        await tx.$executeRawUnsafe(
          'TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "user_auth_tokens" RESTART IDENTITY CASCADE',
        );
      }, { timeout: 25_000, maxWait: 10_000 });

      const tenant = await prisma.tenant.create({ data: { code: 't-auth' } });
      const branch = await prisma.branch.create({ data: { tenantId: tenant.id, code: 'DHN' } });

      // Provision all 6 Phase 1 roles & permissions
      const permCodes = [...new Set(Object.values(PHASE1_ROLE_PERMISSIONS).flat())];
      const permMap = new Map<string, bigint>();
      for (const code of permCodes) {
        const p = await prisma.permission.create({ data: { code } });
        permMap.set(code, p.id);
      }
      const roleMap = new Map<string, bigint>();
      for (const [roleCode, perms] of Object.entries(PHASE1_ROLE_PERMISSIONS)) {
        const r = await prisma.role.create({ data: { code: roleCode } });
        roleMap.set(roleCode, r.id);
        await prisma.rolePermission.createMany({
          data: perms.map(pc => ({ roleId: r.id, permissionId: permMap.get(pc)! })),
        });
      }

      const adminUser = await prisma.user.create({
        data: {
          login: 'admin.auth@example.com',
          fullName: 'Chief Admin',
          passwordHash: hashPassword('Admin#12345'),
          disabled: false,
          isActive: true,
        },
      });
      await prisma.branchGrant.create({ data: { branchId: branch.id, userId: adminUser.id, roleId: roleMap.get('Admin')! } });

      const sessionSecret = 's'.repeat(64);
      const env = loadEnv({
        ...process.env,
        NODE_ENV: 'test',
        DATABASE_URL: testDbUrl!,
        HELPDESK_SESSION_SECRET: sessionSecret,
        ERPNEXT_MODE: 'simulated',
        LYSTLOC_MODE: 'simulated',
      });
      const app = createApp({
        env,
        prisma,
        logger: new StructuredLogger('error', line => console.error(line)),
        attachmentsDir: attachDir,
        distDir: resolve('dist/client'),
      });

      // 1. Admin login + Remember Me TTL verification
      const badLogin = await request(app).post('/api/auth/login').send({ login: 'admin.auth@example.com', password: 'WrongPassword1' });
      assert.equal(badLogin.status, 401);

      const adminLogin = await request(app).post('/api/auth/login').send({
        login: 'admin.auth@example.com',
        password: 'Admin#12345',
        rememberMe: true,
      });
      assert.equal(adminLogin.status, 200);
      const payload = verifySessionToken(adminLogin.body.token, sessionSecret)!;
      assert.ok(payload.exp - Math.floor(Date.now() / 1000) > 86400 * 6, 'Remember Me should grant ~7d session');
      const adminHdr = { Authorization: `Bearer ${adminLogin.body.token}`, 'x-branch-id': String(branch.id) };

      // 2. Invitation-based creation -> activate -> single-use & expired rejection
      const inviteRes = await request(app).post('/api/admin/users').set(adminHdr).send({
        login: 'coord.invite@example.com',
        fullName: 'Coordinator Invited',
        mode: 'invite',
        roleCode: 'Service Coordinator',
        employeeCode: 'EMP-102',
        designation: 'Dispatch Lead',
      });
      assert.equal(inviteRes.status, 201);
      assert.ok(inviteRes.body.inviteUrl?.startsWith('/activate?token='));
      const rawInviteTok = (inviteRes.body.inviteUrl as string).split('token=')[1]!;

      const infoRes = await request(app).get(`/api/auth/token-info?token=${rawInviteTok}&kind=invite`);
      assert.equal(infoRes.status, 200);
      assert.equal(infoRes.body.login, 'coord.invite@example.com');

      const actRes = await request(app).post('/api/auth/activate').send({
        token: rawInviteTok,
        password: 'Coord#Pass123',
        confirmPassword: 'Coord#Pass123',
      });
      assert.equal(actRes.status, 200);

      const pending = { login: 'pending@example.com', fullName: 'Pending employee', roleCode: 'Engineer', mode: 'invite' };
      assert.equal((await request(app).post('/api/admin/users').set(adminHdr).send({...pending,additionalBranches:['99999']})).status,403);
      const invited = await request(app).post('/api/admin/users').set(adminHdr).send(pending);
      assert.equal(invited.status,201);
      assert.equal((await request(app).post('/api/admin/users').set(adminHdr).send({...pending,login:'PENDING@example.com'})).status,409);
      const invitePath = '/api/admin/users/' + invited.body.user.id;
      const resent = await request(app).post(invitePath + '/invite').set(adminHdr).send({});
      assert.equal(resent.status,200);
      assert.equal((await request(app).post(invitePath + '/revoke-invite').set(adminHdr).send({})).status,200);
      for (const url of [invited.body.inviteUrl,resent.body.inviteUrl]) {
        const token = url.split('token=')[1];
        assert.equal((await request(app).post('/api/auth/activate').send({token,password:'Pending#123',confirmPassword:'Pending#123'})).status,400);
      }

      // Reused invitation rejected
      const reuseRes = await request(app).post('/api/auth/activate').send({
        token: rawInviteTok,
        password: 'Coord#Pass123',
        confirmPassword: 'Coord#Pass123',
      });
      assert.equal(reuseRes.status, 400);

      // Expired invitation rejected
      await prisma.userAuthToken.create({
        data: {
          branchId: branch.id,
          userId: adminUser.id,
          kind: 'invite',
          tokenHash: hashTokenHex('expired-token-123456'),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });
      assert.equal((await request(app).post('/api/auth/activate').send({
        token: 'expired-token-123456', password: 'Valid#Pass123', confirmPassword: 'Valid#Pass123',
      })).status, 400);

      // 3. Temp password creation (mustChangePassword) -> login -> change-password -> session revocation
      const dirRes = await request(app).post('/api/admin/users').set(adminHdr).send({
        login: 'director.ro@example.com',
        fullName: 'Director ReadOnly',
        mode: 'temp_password',
        password: 'Temp#Dir123',
        mustChangePassword: true,
        roleCode: 'Director',
      });
      assert.equal(dirRes.status, 201);

      const dirLogin = await request(app).post('/api/auth/login').send({ login: 'director.ro@example.com', password: 'Temp#Dir123' });
      assert.equal(dirLogin.status, 200);
      assert.equal(dirLogin.body.user.mustChangePassword, true);

      // Director read-only check (cannot create users)
      const dirHdr = { Authorization: `Bearer ${dirLogin.body.token}`, 'x-branch-id': String(branch.id) };
      assert.equal((await request(app).post('/api/admin/users').set(dirHdr).send({ login: 'x@y.com', fullName: 'X', mode: 'invite', roleCode: 'Engineer' })).status, 403);

      // Change password & verify old token revoked
      const chgRes = await request(app).post('/api/auth/change-password').set(dirHdr).send({
        currentPassword: 'Temp#Dir123', newPassword: 'New#DirPass123', confirmPassword: 'New#DirPass123',
      });
      assert.equal(chgRes.status, 200);
      assert.equal((await request(app).get('/api/auth/me').set(dirHdr)).status, 401);

      // 4. Forgot password non-enumerating + admin-initiated reset + session revocation + last-Admin guard
      const forgotOk = await request(app).post('/api/auth/forgot-password').send({ email: 'nonexistent@example.com' });
      assert.equal(forgotOk.status, 200);

      const initReset = await request(app).post(`/api/admin/users/${dirRes.body.user.id}/initiate-reset`).set(adminHdr).send({});
      assert.equal(initReset.status, 200);
      const resetTok = (initReset.body.resetUrl as string).split('token=')[1]!;
      assert.equal((await request(app).post('/api/auth/reset-password').send({
        token: resetTok, password: 'Reset#Dir123', confirmPassword: 'Reset#Dir123',
      })).status, 200);

      assert.equal((await request(app).post('/api/auth/reset-password').send({
        token: resetTok, password:'Unused#123',confirmPassword:'Unused#123',
      })).status,400);
      assert.equal((await request(app).get('/api/auth/me').set({Authorization:'Bearer '+chgRes.body.token})).status,401);

      // Last admin deactivation protection
      assert.equal((await request(app).put(`/api/admin/users/${adminUser.id}`).set(adminHdr).send({ isActive: false })).status, 409);

      // Create remaining roles so all 6 roles are verified
      for (const rc of ['Support Agent', 'Engineer', 'Manager'] as const) {
        const uRes = await request(app).post('/api/admin/users').set(adminHdr).send({
          login: `${rc.toLowerCase().replace(/\s+/g, '.')}@example.com`,
          fullName: `${rc} User`,
          mode: 'temp_password',
          password: 'Role#Pass123',
          roleCode: rc,
        });
        assert.equal(uRes.status, 201);
        const lRes = await request(app).post('/api/auth/login').send({
          login: `${rc.toLowerCase().replace(/\s+/g, '.')}@example.com`,
          password: 'Role#Pass123',
        });
        assert.equal(lRes.status, 200);
        assert.equal(lRes.body.user.grants[0].roleCode, rc);
      }

      const expired = signSessionToken(String(adminUser.id), sessionSecret, -1);
      assert.equal((await request(app).get('/api/auth/me').set({ Authorization: 'Bearer ' + expired })).status, 401);
      assert.equal((await request(app).get('/api/admin/users')).status, 401);
      for (const [role, login, password] of [
        ['Service Coordinator','coord.invite@example.com','Coord#Pass123'],
        ['Director','director.ro@example.com','Reset#Dir123'],
        ['Engineer','engineer@example.com','Role#Pass123'],
        ['Manager','manager@example.com','Role#Pass123'],
        ['Support Agent','support.agent@example.com','Role#Pass123'],
      ] as const) {
        const signed = await request(app).post('/api/auth/login').send({login,password,role:'Admin'});
        assert.equal(signed.body.user.grants[0].roleCode,role);
        const headers = {...adminHdr, Authorization:'Bearer ' + signed.body.token};
        assert.equal((await request(app).get('/api/admin/users').set(headers)).status,403);
        if (signed.body.user.mustChangePassword) {
          assert.equal((await request(app).get('/api/my-jobs').set(headers)).status,403);
          const changed = await request(app).post('/api/auth/change-password').set(headers).send({
            currentPassword:password,newPassword:'Unique#2026',confirmPassword:'Unique#2026',
          });
          assert.equal(changed.status,200);
          headers.Authorization = 'Bearer ' + changed.body.token;
        }
        assert.equal((await request(app).get('/api/admin/users').set(headers)).status,403);
        if (role === 'Engineer') assert.equal((await request(app).get('/api/calls').set(headers)).status,403);
        if (role === 'Director') assert.equal((await request(app).post('/api/calls').set(headers).send({})).status,403);
        if (role === 'Manager') {
          const path = '/api/admin/users/' + signed.body.user.userId;
          assert.equal((await request(app).put(path).set(adminHdr).send({roleCode:'Support Agent'})).status,200);
          assert.equal((await request(app).get('/api/auth/me').set(headers)).status,401);
          assert.equal((await request(app).put(path).set(adminHdr).send({isActive:false})).status,200);
          assert.equal((await request(app).post('/api/auth/login').send({login,password:'Unique#2026'})).status,401);
        } else {
          assert.equal((await request(app).post('/api/auth/logout').set(headers).send({})).status,200);
          assert.equal((await request(app).get('/api/auth/me').set(headers)).status,401);
        }
      }
      // 5. Responsive Login UI + Users & Roles Playwright Verification (360..1920px)
      server = await new Promise<import('node:http').Server>(res => {
        const s = app.listen(0, '127.0.0.1', () => res(s));
      });
      const port = (server.address() as { port: number }).port;
      const baseUrl = `http://127.0.0.1:${port}`;
      const chromePath = ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'].find(p => existsSync(p));
      {
        const browser = await chromium.launch({ executablePath: chromePath, headless: true });
        try {
          const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
          ctx.setDefaultTimeout(10000);
          const page = await ctx.newPage();
          await page.goto(baseUrl, { waitUntil: 'networkidle' });
          await page.waitForSelector('text=Welcome back');
          await page.screenshot({ path: join(shotDir, '01-login-desktop-1440.png') });

          assert.ok(await page.locator('.scene-photo').evaluate(el => (el as HTMLImageElement).naturalWidth > 0));
          for (const [w, h] of [[360,800],[390,844],[768,1024],[1024,768],[1280,720],[1440,900],[1920,1080]] as const) {
            for (const zoom of [1, 1.25, 1.5]) {
              await page.setViewportSize({ width: Math.floor(w / zoom), height: Math.floor(h / zoom) });
              assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Overflow: ' + w + ' at ' + zoom);
            }
            await page.setViewportSize({ width: w, height: h });
            await page.screenshot({ path: join(shotDir, 'login-' + w + '.png'), animations: 'disabled', fullPage: true });
            await page.waitForTimeout(80);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
            assert.equal(overflow, false, `Login overflow at width ${w}`);
            if (w === 390) await page.screenshot({ path: join(shotDir, '02-login-mobile-390.png') });
          }

          await page.setViewportSize({ width: 1440, height: 900 });
          await page.getByText('Forgot password?', {exact:true}).click();
          await page.fill('#forgot-email','coord.invite@example.com');
          await page.getByText('Request password reset',{exact:true}).click();
          await page.getByText(/No email was sent/).waitFor();
          await page.getByText('Back to Sign In').click();
          await page.fill('#login-username', 'admin.auth@example.com');
          await page.fill('#login-password', 'Admin#12345');
          await page.click('button[type="submit"]');
          await page.waitForSelector('[data-nav="admin-users"]');
          await page.click('[data-nav="admin-users"]');
          await page.locator('tr').filter({hasText:'admin.auth@example.com'}).waitFor();
          await page.getByPlaceholder('Full Name', {exact:true}).waitFor();
          await page.screenshot({ path: join(shotDir, '03-users-management-desktop.png') });
          await page.getByPlaceholder('Full Name', {exact:true}).fill('Browser Employee');
          await page.getByPlaceholder('Email Login').fill('browser@example.com');
          await page.getByText('Create & Generate Invite', {exact:true}).click();
          const link = page.locator('.mono.truncate').filter({hasText:'/activate?'});
          const employee = await browser.newPage();
          employee.setDefaultTimeout(10000);
          for (const kind of ['activate', 'reset-password']) {
            if (kind === 'reset-password') {
              await page.locator('tr').filter({hasText:'browser@example.com'}).getByText('Reset Link').click();
            }
            const url = await (kind === 'activate' ? link : page.locator('.mono.truncate').filter({hasText:'/reset-password?'})).innerText();
            await employee.goto(url);
            const pwd = kind === 'activate' ? 'Initial#8090' : 'Replaced#8090';
            await employee.fill('#tok-pwd',pwd);
            await employee.fill('#tok-cpwd',pwd);
            await employee.click('button[type=submit]');
            await employee.getByText('Proceed to Sign In').click();
            await employee.fill('#login-username','browser@example.com');
            await employee.fill('#login-password',pwd);
            await employee.click('button[type=submit]');
            await employee.waitForSelector('#app-sidebar');
            await employee.getByLabel('Account menu').click();
            await employee.getByText('Sign out',{exact:true}).click();
            await employee.waitForSelector('#login-username');
            if (kind === 'activate') {
              await page.reload();
              await page.click('[data-nav="admin-users"]');
            }
          }
          await employee.close();
          const manager = await prisma.user.findUniqueOrThrow({where:{login:'manager@example.com'}});
          assert.equal((await request(app).put('/api/admin/users/' + manager.id).set(adminHdr).send({roleCode:'Manager',isActive:true})).status,200);
          for (const [login, password, landing] of [
            ['manager@example.com','Unique#2026','native-dashboard'],
            ['coord.invite@example.com','Coord#Pass123','planner'],
            ['director.ro@example.com','Reset#Dir123','native-reports'],
            ['engineer@example.com','Unique#2026','my-jobs'],
            ['support.agent@example.com','Unique#2026','native-tickets'],
          ] as const) {
            const rolePage = await browser.newPage();
            rolePage.setDefaultTimeout(10000);
            await rolePage.goto(baseUrl);
            await rolePage.fill('#login-username',login);
            await rolePage.fill('#login-password',password);
            await rolePage.click('button[type=submit]');
            await rolePage.locator('[data-nav="' + landing + '"][aria-current=page]').waitFor();
            assert.equal(await rolePage.locator('[data-nav="admin-users"]').count(),0);
            const direct = await rolePage.request.get(baseUrl + '/admin/users');
            assert.equal(direct.status(),404);
            await rolePage.close();
          }
          await ctx.close();
        } finally {
          await browser.close();
        }
      }
    } finally {
      if (server) await new Promise<void>(res => { server!.close(() => res()); server!.closeAllConnections(); });
      rmSync(attachDir, { recursive: true, force: true });
      await prisma.$disconnect();
    }
  },
);
