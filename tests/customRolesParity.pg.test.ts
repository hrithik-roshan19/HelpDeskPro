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

test('Custom Roles, Role Profiles, Role Permission Manager (4feae4e) & Security Guards', {
  skip: canRun ? false : 'Blocked: requires approved helpdesk_pro_pern_test DB',
}, async () => {
  const prisma = connectDb(testDbUrl!, 'helpdesk_pro_pern_test');
  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "Tenant", "User", "Role", "Permission", "RoleProfile" RESTART IDENTITY CASCADE');
    const seeded = await seedStageBPrototypeDefaults(prisma);
    const branchId = seeded.branchId;
    const secret = 'custom-roles-parity-secret-minimum-32-chars';
    const env = loadEnv({
      NODE_ENV: 'test',
      TZ: 'UTC',
      DATABASE_URL: testDbUrl,
      HELPDESK_SESSION_SECRET: secret,
      ZOHO_ENABLED: 'false',
    });
    const app = createApp({ env, prisma, logger: new StructuredLogger('error', () => {}) });

    const adminToken = signSessionToken(seeded.userIds.get('Admin')!.toString(), secret, 600);
    const engineerToken = signSessionToken(seeded.userIds.get('Engineer')!.toString(), secret, 600);
    const adminHdr = { Authorization: `Bearer ${adminToken}`, 'X-Branch-Id': branchId.toString() };
    const engHdr = { Authorization: `Bearer ${engineerToken}`, 'X-Branch-Id': branchId.toString() };

    // 1. Non-admin cannot access custom roles / role profiles / permission manager
    assert.equal((await request(app).get('/api/admin/custom-roles').set(engHdr)).status, 403);
    assert.equal((await request(app).post('/api/admin/custom-roles').set(engHdr).send({ code: 'HackRole' })).status, 403);

    // 2. Create custom role, update it, and verify Admin system role cannot be modified
    const cr = await request(app).post('/api/admin/custom-roles').set(adminHdr).send({
      code: 'Senior Field Lead',
      description: 'Leads complex field installations',
      isActive: true,
    });
    assert.equal(cr.status, 201);
    const customRoleId = cr.body.role.id;

    const rolesRes = await request(app).get('/api/admin/custom-roles').set(adminHdr);
    assert.equal(rolesRes.status, 200);
    assert.equal(rolesRes.body.dynamicRolesEnabled, false);
    const adminRole = rolesRes.body.items.find((r: { code: string }) => r.code === 'Admin');
    const directorRole = rolesRes.body.items.find((r: { code: string }) => r.code === 'Director');
    assert.ok(adminRole?.isSystem);
    assert.ok(directorRole);

    // System role Admin cannot be modified in DocPermission
    const modAdmin = await request(app).put('/api/admin/doc-permissions').set(adminHdr).send({
      roleId: adminRole.id,
      doctype: 'Ticket',
      actions: ['read'],
    });
    assert.equal(modAdmin.status, 409);

    // Director read-only restriction cannot be bypassed while DYNAMIC_ROLES_ENABLED=false
    const modDir = await request(app).put('/api/admin/doc-permissions').set(adminHdr).send({
      roleId: directorRole.id,
      doctype: 'Ticket',
      actions: ['read', 'write'],
    });
    assert.equal(modDir.status, 403);

    // 3. Role Permission Manager: save doctype permissions (auto-adds 'read' & rejects 'reopen' per Q12)
    const rejectReopen = await request(app).put('/api/admin/doc-permissions').set(adminHdr).send({
      roleId: customRoleId,
      doctype: 'Ticket',
      actions: ['read', 'reopen'],
    });
    assert.equal(rejectReopen.status, 400);

    const savePerm = await request(app).put('/api/admin/doc-permissions').set(adminHdr).send({
      roleId: customRoleId,
      doctype: 'Ticket',
      actions: ['write', 'status'],
      onlyIfOwner: true,
    });
    assert.equal(savePerm.status, 200);
    assert.deepEqual(savePerm.body.permission.actions, ['read', 'write', 'status']);
    assert.equal(savePerm.body.permission.onlyIfOwner, true);

    // 4. Role Profile CRUD + user association + effective permission computation
    const prof = await request(app).post('/api/admin/role-profiles').set(adminHdr).send({
      name: 'Field Lead Profile',
      description: 'Combines Senior Field Lead',
      roleIds: [customRoleId],
    });
    assert.equal(prof.status, 201);
    const profileId = prof.body.profile.id;

    // Cannot delete custom role while used by a Role Profile
    assert.equal((await request(app).delete(`/api/admin/custom-roles/${customRoleId}`).set(adminHdr)).status, 409);

    // Assign profile to a new user & verify effective permissions
    const newUser = await request(app).post('/api/admin/users').set(adminHdr).send({
      login: 'lead.custom@proto.example',
      fullName: 'Lead Custom',
      password: 'LeadPass#2026',
      roleCode: 'Engineer',
      roleProfileId: profileId,
    });
    assert.equal(newUser.status, 201);

    const eff = await request(app).get(`/api/admin/effective-permissions/${newUser.body.user.id}`).set(adminHdr);
    assert.equal(eff.status, 200);
    assert.equal(eff.body.dynamicEnforcementEnabled, false);
    assert.equal(eff.body.roles.includes('Senior Field Lead'), true);
    assert.equal(eff.body.perms.Ticket.write, 'own');

    // Cannot delete Role Profile while assigned to user
    assert.equal((await request(app).delete(`/api/admin/role-profiles/${profileId}`).set(adminHdr)).status, 409);

    // 5. Audit history recorded custom role, profile, and permission changes
    const audits = await request(app).get('/api/audit-logs').set(adminHdr);
    assert.equal(audits.status, 200);
    assert.equal(audits.body.items.some((a: { action: string }) => a.action === 'doc_permission.save'), true);
  } finally {
    await prisma.$disconnect();
  }
});
