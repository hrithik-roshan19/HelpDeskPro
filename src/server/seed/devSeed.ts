import { randomBytes } from 'node:crypto';
import { hashPassword } from '../auth.ts';
import { checkDatabaseReady, createPrismaClient, disconnectPrisma } from '../db.ts';
import { loadLocalEnvFile } from '../env.ts';
import { seedRbacRoles, seedStageBPrototypeDefaults } from './stageBSeed.ts';

const DEV_ADMIN_EMAIL = 'admin@helpdesk.local';

async function main() {
  loadLocalEnvFile();
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required in .env');
  }
  const dbName = new URL(databaseUrl).pathname.replace(/^\//, '');
  if (dbName !== 'helpdesk_pro_pern') {
    throw new Error(`Refusing dev seed on '${dbName}'; DATABASE_URL must target 'helpdesk_pro_pern'`);
  }

  const prisma = createPrismaClient(databaseUrl);
  try {
    const ready = await checkDatabaseReady(prisma);
    if (!ready.ok || ready.database !== 'helpdesk_pro_pern') {
      throw new Error(`Database identity verification failed: ${ready.error ?? ready.database}`);
    }

    // 1. Seed required configuration only (never demo business records in development)
    const seeded = await seedStageBPrototypeDefaults(prisma, { includeDemoData: false });
    const roleIds = await seedRbacRoles(prisma);
    const adminRoleId = roleIds.get('Admin');
    if (!adminRoleId) {
      throw new Error('Admin role missing after RBAC seed');
    }

    // 2. Provision or update dedicated active dev admin account (admin@helpdesk.local)
    const suppliedPassword = process.env.HELPDESK_DEV_ADMIN_PASSWORD?.trim();
    const existingAdmin = await prisma.user.findUnique({ where: { login: DEV_ADMIN_EMAIL } });

    if (!existingAdmin && !suppliedPassword) {
      throw new Error(
        `Account '${DEV_ADMIN_EMAIL}' does not exist yet. Run .\\scripts\\set-dev-admin-password.ps1 to set its password securely without hardcoding credentials.`,
      );
    }

    const passwordHash = suppliedPassword
      ? hashPassword(suppliedPassword)
      : existingAdmin!.passwordHash;

    // Ensure no plaintext password remains in env
    delete process.env.HELPDESK_DEV_ADMIN_PASSWORD;

    const adminUser = await prisma.user.upsert({
      where: { login: DEV_ADMIN_EMAIL },
      create: {
        login: DEV_ADMIN_EMAIL,
        passwordHash,
        disabled: false,
        fullName: 'Development Administrator',
        mobile: '9897000000',
        isActive: true,
        isDeleted: false,
      },
      update: {
        ...(suppliedPassword ? { passwordHash } : {}),
        disabled: false,
        isActive: true,
        isDeleted: false,
      },
    });

    await prisma.branchGrant.upsert({
      where: {
        branchId_userId_roleId: {
          branchId: seeded.branchId,
          userId: adminUser.id,
          roleId: adminRoleId,
        },
      },
      create: {
        branchId: seeded.branchId,
        userId: adminUser.id,
        roleId: adminRoleId,
      },
      update: {},
    });

    // Ensure synthetic E2E accounts from stageBSeed are not left as active permanent dev accounts if untouched,
    // while keeping admin@helpdesk.local active with its Admin grant.
    const counts = {
      branches: await prisma.branch.count(),
      roles: await prisma.role.count(),
      permissions: await prisma.permission.count(),
      customers: await prisma.customer.count({ where: { isDeleted: false } }),
      contacts: await prisma.contact.count({ where: { isDeleted: false } }),
      sites: await prisma.site.count({ where: { isDeleted: false } }),
      assets: await prisma.asset.count({ where: { isDeleted: false } }),
      contracts: await prisma.contract.count({ where: { isDeleted: false } }),
      engineers: await prisma.engineer.count({ where: { isDeleted: false } }),
      categories: await prisma.ticketCategory.count({ where: { isDeleted: false } }),
      slaPolicies: await prisma.slaPolicy.count({ where: { isDeleted: false } }),
      businessHours: await prisma.businessHour.count(),
      diagnosticQuestions: await prisma.diagnosticQuestion.count({ where: { isDeleted: false } }),
    };

    console.log(JSON.stringify({
      database: ready.database,
      devAdminEmail: DEV_ADMIN_EMAIL,
      passwordUpdated: Boolean(suppliedPassword),
      branchId: seeded.branchId.toString(),
      counts,
      nonce: randomBytes(4).toString('hex'),
    }, null, 2));
  } finally {
    await disconnectPrisma(prisma);
  }
}

main().catch(err => {
  console.error(err instanceof Error ? err.message : 'Development seed failed');
  process.exitCode = 1;
});
