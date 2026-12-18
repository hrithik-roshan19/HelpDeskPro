import type { PrismaClient } from '../../generated/prisma/client.ts';
import { hashPassword } from '../auth.ts';
import { ErpNextClient } from '../integrations/erpnextClient.ts';
import { syncAllErpNextMasters } from '../services/erpnextSyncService.ts';
import { nextSequenceCode } from '../utils/sequences.ts';
import { createAuditFields } from '../utils/softDelete.ts';

export const PROTOTYPE_ZONES = [
  'Dehradun',
  'Rishikesh-Haridwar',
  'Kumaon',
  'Delhi NCR',
  'Mumbai',
  'Gujarat',
  'Other',
] as const;

export const PROTOTYPE_CATEGORIES = [
  { name: 'CCTV', defaultPriority: 'P2', estHours: '4.00' },
  { name: 'Fire Alarm', defaultPriority: 'P1', estHours: '2.00' },
  { name: 'Network', defaultPriority: 'P2', estHours: '4.00' },
  { name: 'Access Control', defaultPriority: 'P2', estHours: '3.00' },
  { name: 'PA', defaultPriority: 'P3', estHours: '4.00' },
  { name: 'AV', defaultPriority: 'P3', estHours: '4.00' },
  { name: 'Server/IT', defaultPriority: 'P2', estHours: '4.00' },
  { name: 'Other', defaultPriority: 'P4', estHours: '6.00' },
] as const;

export const PHASE1_ROLE_PERMISSIONS: Record<string, string[]> = {
  Admin: ['*'],
  'Service Coordinator': [
    'tickets:read',
    'tickets:write',
    'tickets:close',
    'masters:read',
    'masters:write',
    'reports:read',
  ],
  'Support Agent': ['tickets:read', 'tickets:write', 'masters:read', 'reports:read'],
  Engineer: ['tickets:read', 'tickets:write', 'masters:read'],
  Manager: [
    'tickets:read',
    'tickets:write',
    'tickets:close',
    'masters:read',
    'masters:write',
    'admin:write',
    'integrations:sync',
    'reports:read',
  ],
  Director: ['tickets:read', 'masters:read', 'reports:read'],
  'Accounts Team': ['tickets:read', 'masters:read', 'reports:read'],
};

export async function seedRbacRoles(prisma: PrismaClient): Promise<Map<string, bigint>> {
  const allPermCodes = new Set<string>();
  for (const perms of Object.values(PHASE1_ROLE_PERMISSIONS)) {
    for (const p of perms) {
      if (p !== '*') allPermCodes.add(p);
    }
  }
  allPermCodes.add('*');

  const permIds = new Map<string, bigint>();
  for (const code of allPermCodes) {
    const p = await prisma.permission.upsert({
      where: { code },
      create: { code },
      update: {},
    });
    permIds.set(code, p.id);
  }

  const roleIds = new Map<string, bigint>();
  for (const [roleCode, perms] of Object.entries(PHASE1_ROLE_PERMISSIONS)) {
    const role = await prisma.role.upsert({
      where: { code: roleCode },
      create: { code: roleCode },
      update: {},
    });
    roleIds.set(roleCode, role.id);
    for (const permCode of perms) {
      const permissionId = permIds.get(permCode)!;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        create: { roleId: role.id, permissionId },
        update: {},
      });
    }
  }
  return roleIds;
}

export async function seedStageBPrototypeDefaults(
  prisma: PrismaClient,
  options?: { branchId?: bigint; actorId?: bigint | null; actorRef?: string; includeDemoData?: boolean },
) {
  const includeDemoData = options?.includeDemoData ?? (process.env.NODE_ENV === 'test' || Boolean(process.env.HELPDESK_APPROVED_TEST_DB));
  if (includeDemoData) {
    const [identity] = await prisma.$queryRaw<{ db: string }[]>`SELECT current_database() AS db`;
    if (identity?.db !== 'helpdesk_pro_pern_test') throw new Error('Demo fixtures require helpdesk_pro_pern_test');
  }
  const tenant = await prisma.tenant.upsert({
    where: { code: 'dreamzcraft-proto' },
    create: { code: 'dreamzcraft-proto' },
    update: {},
  });
  const branch = await prisma.branch.upsert({
    where: { tenantId_code: { tenantId: tenant.id, code: 'hq-dehradun' } },
    create: { tenantId: tenant.id, code: 'hq-dehradun' },
    update: {},
  });
  const branchId = options?.branchId ?? branch.id;
  const roleIds = await seedRbacRoles(prisma);

  const syntheticUsers = [
    { login: 'admin@proto.example', fullName: 'Proto Admin', role: 'Admin', mobile: '9897000001' },
    { login: 'coordinator@proto.example', fullName: 'Service Coordinator', role: 'Service Coordinator', mobile: '9897000002' },
    { login: 'agent@proto.example', fullName: 'Support Agent', role: 'Support Agent', mobile: '9897000003' },
    { login: 'engineer@proto.example', fullName: 'Field Engineer', role: 'Engineer', mobile: '9897000004' },
    { login: 'manager@proto.example', fullName: 'Service Manager (L1)', role: 'Manager', mobile: '9897000005' },
    { login: 'director@proto.example', fullName: 'Nitin (Director L2)', role: 'Director', mobile: '9897000006' },
  ];

  const userIds = new Map<string, bigint>();
  for (const u of includeDemoData ? syntheticUsers : []) {
    const user = await prisma.user.upsert({
      where: { login: u.login },
      create: {
        login: u.login,
        passwordHash: hashPassword('ProtoPass#2026'),
        disabled: false,
        fullName: u.fullName,
        mobile: u.mobile,
        isActive: true,
        isDeleted: false,
      },
      update: {
        disabled: false,
        fullName: u.fullName,
        mobile: u.mobile,
        isActive: true,
        isDeleted: false,
      },
    });
    userIds.set(u.role, user.id);
    await prisma.branchGrant.upsert({
      where: { branchId_userId_roleId: { branchId, userId: user.id, roleId: roleIds.get(u.role)! } },
      create: { branchId, userId: user.id, roleId: roleIds.get(u.role)! },
      update: {},
    });
  }

  const actorId = options?.actorId ?? userIds.get('Admin') ?? null;
  const actorRef = options?.actorRef ?? 'admin@proto.example';

  // 1. Seed 7 Service Zones
  for (let i = 0; i < PROTOTYPE_ZONES.length; i++) {
    const zoneName = PROTOTYPE_ZONES[i]!;
    await prisma.serviceZone.upsert({
      where: { branchId_zoneName: { branchId, zoneName } },
      create: { branchId, zoneName, sortOrder: i + 1, isActive: true, ...createAuditFields(actorId) },
      update: { isActive: true, isDeleted: false },
    });
  }

  // 2. Seed Skills
  const skillNames = ['CCTV / NVR', 'Fire Alarm', 'Networking', 'Access Control', 'PA / AV Systems'];
  const skillMap = new Map<string, bigint>();
  for (const skillName of skillNames) {
    const sk = await prisma.skill.upsert({
      where: { branchId_skillName: { branchId, skillName } },
      create: { branchId, skillName, category: 'Technical', ...createAuditFields(actorId) },
      update: { isDeleted: false },
    });
    skillMap.set(skillName, sk.id);
  }

  // 3. Seed 8 Ticket Categories
  for (const cat of PROTOTYPE_CATEGORIES) {
    const existing = await prisma.ticketCategory.findFirst({
      where: { branchId, parentId: null, name: cat.name },
    });
    if (!existing) {
      await prisma.ticketCategory.create({
        data: {
          branchId,
          name: cat.name,
          defaultPriority: cat.defaultPriority,
          estHours: cat.estHours,
          skillId: skillMap.get('CCTV / NVR') ?? null,
          isActive: true,
          ...createAuditFields(actorId),
        },
      });
    }
  }

  // 4. Seed P1-P4 SLA Policies
  const l1User = userIds.get('Manager') ?? null;
  const l2User = userIds.get('Director') ?? null;
  const slaRows = [
    { priority: 'P1', responseHrs: '1.00', resolutionHrs: '8.00', businessHoursOnly: false },
    { priority: 'P2', responseHrs: '2.00', resolutionHrs: '24.00', businessHoursOnly: true },
    { priority: 'P3', responseHrs: '4.00', resolutionHrs: '48.00', businessHoursOnly: true },
    { priority: 'P4', responseHrs: '8.00', resolutionHrs: '72.00', businessHoursOnly: true },
  ];
  for (const s of slaRows) {
    await prisma.slaPolicy.upsert({
      where: {
        branchId_policyName_priority: { branchId, policyName: 'Standard Prototype SLA', priority: s.priority },
      },
      create: {
        branchId,
        policyName: 'Standard Prototype SLA',
        priority: s.priority,
        responseHrs: s.responseHrs,
        resolutionHrs: s.resolutionHrs,
        businessHoursOnly: s.businessHoursOnly,
        l1ThresholdPct: 100,
        l2ThresholdPct: 150,
        escalateL1UserId: l1User,
        escalateL2UserId: l2User,
        isDefault: true,
        isActive: true,
        ...createAuditFields(actorId),
      },
      update: {},
    });
  }

  // 5. Seed Mon-Sat 09:30-18:00 IST Business Hours
  for (let day = 0; day <= 6; day++) {
    await prisma.businessHour.upsert({
      where: { branchId_dayOfWeek: { branchId, dayOfWeek: day } },
      create: {
        branchId,
        dayOfWeek: day,
        startTime: '09:30',
        endTime: '18:00',
        isWorking: day >= 1 && day <= 6,
        createdBy: actorId,
        updatedBy: actorId,
      },
      update: {},
    });
  }

  // 6. Seed Universal Diagnostic Questions
  const existingQ = await prisma.diagnosticQuestion.count({ where: { branchId, isDeleted: false } });
  if (existingQ === 0) {
    await prisma.diagnosticQuestion.createMany({
      data: [
        {
          branchId,
          questionText: 'Is the main power supply / UPS ON at the equipment rack?',
          answerType: 'Yes-No',
          isMandatory: true,
          sortOrder: 1,
          isActive: true,
          ...createAuditFields(actorId),
        },
        {
          branchId,
          questionText: 'Is the issue affecting all devices or a single unit?',
          answerType: 'Select',
          options: ['All devices', 'Single unit', 'Intermittent'],
          isMandatory: true,
          sortOrder: 2,
          isActive: true,
          ...createAuditFields(actorId),
        },
      ],
    });
  }

  if (includeDemoData) {
    // The isolated test fixture explicitly opts these two profiles into dispatch.
    await prisma.engineer.createMany({
      data: [
        { branchId, erpnextEmployeeId: 'EMP-001', displayName: 'Amit Rawat', status: 'Active' },
        { branchId, erpnextEmployeeId: 'EMP-002', displayName: 'Suresh Negi', status: 'Active' },
      ],
      skipDuplicates: true,
    });
    // 7. Run Simulated ERPNext Master Sync (test/demo fixtures only)
    await syncAllErpNextMasters(prisma, {
      branchId,
      client: new ErpNextClient(),
      actorRef,
      actorId,
    });

    // 8. Seed a synthetic Site, Asset, and AMC Contract if none exist (test/demo fixtures only)
    const cust1 = await prisma.customer.findFirst({
    where: { branchId, erpnextId: 'ERP-CUST-001', isDeleted: false },
  });
  if (cust1) {
    let site1 = await prisma.site.findFirst({ where: { branchId, customerId: cust1.id, isDeleted: false } });
    if (!site1) {
      const seq = await nextSequenceCode(prisma, branchId, 'site');
      site1 = await prisma.site.create({
        data: {
          branchId,
          customerId: cust1.id,
          siteCode: seq.code,
          siteName: 'Rajpur Road HQ',
          address: '14 Rajpur Road, Dehradun',
          city: 'Dehradun',
          state: 'Uttarakhand',
          zipCode: '248001',
          zone: 'Dehradun',
          latitude: '30.3255640',
          longitude: '78.0436810',
          geofenceM: 200,
          siteContact: 'Rajesh Sharma (9876543210)',
          accessInstructions: 'Report to Ground Floor security desk',
          status: 'Active',
          ...createAuditFields(actorId),
        },
      });
    }

    const existingAssets = await prisma.asset.count({ where: { branchId, siteId: site1.id, isDeleted: false } });
    if (existingAssets === 0) {
      const ast1Seq = await nextSequenceCode(prisma, branchId, 'asset');
      const nvr = await prisma.asset.create({
        data: {
          branchId,
          customerId: cust1.id,
          siteId: site1.id,
          assetCode: ast1Seq.code,
          qrCode: `QR-${ast1Seq.code}`,
          label: '16-Ch 4K NVR Main Rack',
          erpnextItemCode: 'ITEM-NVR-16CH',
          brand: 'Hikvision',
          modelName: 'DS-7716NI-K4',
          category: 'CCTV',
          serialNumber: 'HK-NVR-2026-001',
          installLocation: 'Server Room Rack 1',
          ipAddress: '192.168.10.10',
          installationDate: new Date('2026-01-15T00:00:00Z'),
          warrantyStart: new Date('2026-01-15T00:00:00Z'),
          warrantyEnd: new Date('2027-01-14T00:00:00Z'),
          warrantyStatus: 'In Warranty',
          status: 'Active',
          ...createAuditFields(actorId),
        },
      });
      const ast2Seq = await nextSequenceCode(prisma, branchId, 'asset');
      await prisma.asset.create({
        data: {
          branchId,
          customerId: cust1.id,
          siteId: site1.id,
          parentAssetId: nvr.id,
          assetCode: ast2Seq.code,
          qrCode: `QR-${ast2Seq.code}`,
          label: 'Main Gate Dome Camera',
          erpnextItemCode: 'ITEM-CAM-4MP-DOME',
          brand: 'Hikvision',
          modelName: 'DS-2CD2143G2',
          category: 'CCTV',
          serialNumber: 'HK-CAM-2026-002',
          installLocation: 'Main Gate Entry',
          ipAddress: '192.168.10.21',
          installationDate: new Date('2026-01-15T00:00:00Z'),
          warrantyStart: new Date('2026-01-15T00:00:00Z'),
          warrantyEnd: new Date('2027-01-14T00:00:00Z'),
          warrantyStatus: 'In Warranty',
          status: 'Active',
          ...createAuditFields(actorId),
        },
      });
    }

    const existingAmc = await prisma.contract.count({ where: { branchId, customerId: cust1.id, isDeleted: false } });
    if (existingAmc === 0) {
      const amcSeq = await nextSequenceCode(prisma, branchId, 'amc');
      const defaultSla = await prisma.slaPolicy.findFirst({ where: { branchId, priority: 'P2', isDefault: true } });
      const contract = await prisma.contract.create({
        data: {
          branchId,
          customerId: cust1.id,
          contractCode: amcSeq.code,
          kind: 'Comprehensive',
          title: 'Annual CCTV & Access Control AMC',
          companyName: cust1.name,
          startDate: new Date('2026-04-01T00:00:00Z'),
          endDate: new Date('2027-03-31T00:00:00Z'),
          value: '48000.00',
          pmVisitsPerYear: 4,
          partsCovered: true,
          slaPolicyId: defaultSla?.id ?? null,
          renewalAlertDays: 30,
          status: 'Active',
          createdAtUtc: new Date(),
          ...createAuditFields(actorId),
        },
      });
      await prisma.amcContractSite.create({
        data: { branchId, contractId: contract.id, siteId: site1.id, createdBy: actorId },
      });
      await prisma.amcContractCategory.createMany({
        data: [
          { branchId, contractId: contract.id, category: 'CCTV', createdBy: actorId },
          { branchId, contractId: contract.id, category: 'Access Control', createdBy: actorId },
        ],
      });
    }
  }
  }

  return { branchId, tenantId: tenant.id, userIds };
}
