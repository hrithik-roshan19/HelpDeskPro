import type { PrismaClient } from '../../generated/prisma/client.ts';
import { recordAuditEvent } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';

export const ACTION_LABELS = {
  read: 'Read',
  create: 'Create',
  write: 'Write',
  delete: 'Delete',
  status: 'Change status',
  cancel: 'Cancel',
  close: 'Close',
  sync: 'Sync from ERPNext',
  assign: 'Assign & Schedule',
  overbook: 'Overbook Engineer',
  charges: 'Edit Charges',
  approve: 'Approve Charges',
  billing: 'Manage Billing',
  complete: 'Complete Call',
} as const;

export type DocAction = keyof typeof ACTION_LABELS;

// Q12: 'reopen' is intentionally excluded because Closed tickets are permanently immutable.
export const DOCTYPES = {
  Ticket: { actions: ['read', 'create', 'write', 'status', 'cancel', 'close'], owner: true, note: 'Own = logged by or assigned to the user.' },
  Attachment: { actions: ['create', 'delete'], owner: true, note: 'Own = files uploaded by the user.' },
  Customer: { actions: ['read', 'sync'], owner: false, note: 'ERPNext-owned master.' },
  Contact: { actions: ['read', 'create', 'write', 'delete'], owner: false, note: '' },
  Site: { actions: ['read', 'create', 'write', 'delete'], owner: false, note: '' },
  Zone: { actions: ['read', 'create'], owner: false, note: '' },
  Asset: { actions: ['read', 'create', 'write', 'delete'], owner: false, note: '' },
  'AMC Contract': { actions: ['read', 'create', 'write', 'delete'], owner: false, note: 'Write includes renew and link assets.' },
  Engineer: { actions: ['read', 'create', 'write', 'delete'], owner: false, note: '' },
  Skill: { actions: ['read', 'create', 'write'], owner: false, note: '' },
  'Ticket Category': { actions: ['read', 'create', 'write'], owner: false, note: '' },
  'SLA Policy': { actions: ['read', 'create', 'write'], owner: false, note: '' },
  Holiday: { actions: ['read', 'create', 'write', 'delete', 'sync'], owner: false, note: '' },
  User: { actions: ['read', 'create', 'write'], owner: false, note: '' },
  Role: { actions: ['read', 'write'], owner: false, note: 'Admin only.' },
  'Service Call': {
    actions: ['read', 'create', 'write', 'assign', 'overbook', 'charges', 'approve', 'billing', 'complete', 'cancel'],
    owner: true,
    note: 'Own = assigned engineer on the service call.',
  },
  'Rate Card': {
    actions: ['read', 'create', 'write'],
    owner: false,
    note: 'Standard labor, travel, spares & default GST rate.',
  },
} as const satisfies Record<string, { actions: readonly DocAction[]; owner: boolean; note: string }>;

export type DoctypeName = keyof typeof DOCTYPES;
export const DOCTYPE_NAMES = Object.keys(DOCTYPES) as DoctypeName[];
export type PermissionLevel = 'all' | 'own';
export type EffectivePerms = Partial<Record<DoctypeName, Partial<Record<DocAction, PermissionLevel>>>>;

const FIXED_DEFAULT_ROLES = new Set(['Admin', 'administrator', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director']);

export function isDynamicRolesEnabled(): boolean {
  return process.env.DYNAMIC_ROLES_ENABLED === 'true';
}

export function listDoctypeDefinitions() {
  return DOCTYPE_NAMES.map(name => ({
    name,
    actions: DOCTYPES[name].actions.map(a => ({ key: a, label: ACTION_LABELS[a] })),
    owner: DOCTYPES[name].owner,
    note: DOCTYPES[name].note,
  }));
}

export async function listCustomRoles(prisma: PrismaClient, branchId: bigint) {
  const roles = await prisma.role.findMany({
    orderBy: [{ isSystem: 'desc' }, { code: 'asc' }],
    include: {
      _count: { select: { grants: true, roleProfileRoles: true } },
      docPermissions: { where: { branchId } },
    },
  });
  return roles.map(r => ({
    id: r.id,
    code: r.code,
    description: r.description,
    isSystem: r.isSystem || r.code === 'Admin' || r.code === 'administrator',
    isFixedDefault: FIXED_DEFAULT_ROLES.has(r.code),
    isActive: r.isActive,
    usersCount: r._count.grants,
    profilesCount: r._count.roleProfileRoles,
    docPermissionCount: r.docPermissions.length,
  }));
}

export async function saveCustomRole(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    roleId?: bigint;
    code: string;
    description: string;
    isActive: boolean;
    actorRef: string;
  },
) {
  const code = input.code.trim().replace(/\s+/g, ' ');
  if (code.length < 2 || code.length > 60) {
    throw new BadRequestError('Role name must be 2 to 60 characters');
  }

  return prisma.$transaction(async tx => {
    if (input.roleId) {
      const existing = await tx.role.findUnique({ where: { id: input.roleId } });
      if (!existing) throw new NotFoundError('Role not found');
      if (existing.isSystem || existing.code === 'Admin' || existing.code === 'administrator') {
        if (code !== existing.code || !input.isActive) {
          throw new ConflictError(`${existing.code} is a system role and cannot be renamed or deactivated`);
        }
      }
      const dup = await tx.role.findFirst({
        where: { code: { equals: code, mode: 'insensitive' }, id: { not: input.roleId } },
      });
      if (dup) throw new ConflictError(`Role '${code}' already exists`);

      const updated = await tx.role.update({
        where: { id: input.roleId },
        data: { code, description: input.description.trim().slice(0, 300), isActive: input.isActive },
      });
      await recordAuditEvent(tx as unknown as PrismaClient, {
        branchId: input.branchId,
        action: 'role.update',
        actorRef: input.actorRef,
        subjectRef: updated.code,
        outcome: 'succeeded',
      });
      return updated;
    }

    const dup = await tx.role.findFirst({ where: { code: { equals: code, mode: 'insensitive' } } });
    if (dup) throw new ConflictError(`Role '${code}' already exists`);
    const created = await tx.role.create({
      data: { code, description: input.description.trim().slice(0, 300), isSystem: false, isActive: input.isActive },
    });
    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: 'role.create',
      actorRef: input.actorRef,
      subjectRef: created.code,
      outcome: 'succeeded',
    });
    return created;
  });
}

export async function deleteCustomRole(
  prisma: PrismaClient,
  input: { branchId: bigint; roleId: bigint; actorRef: string },
) {
  const existing = await prisma.role.findUnique({
    where: { id: input.roleId },
    include: { _count: { select: { grants: true, roleProfileRoles: true } } },
  });
  if (!existing) throw new NotFoundError('Role not found');
  if (existing.isSystem || FIXED_DEFAULT_ROLES.has(existing.code)) {
    throw new ConflictError(`${existing.code} is a protected role and cannot be deleted`);
  }
  if (existing._count.grants > 0 || existing._count.roleProfileRoles > 0) {
    throw new ConflictError(`Role '${existing.code}' is assigned to users or role profiles; deactivate it instead`);
  }
  await prisma.role.delete({ where: { id: input.roleId } });
  await recordAuditEvent(prisma, {
    branchId: input.branchId,
    action: 'role.delete',
    actorRef: input.actorRef,
    subjectRef: existing.code,
    outcome: 'succeeded',
  });
}

export async function listRoleProfiles(prisma: PrismaClient, branchId: bigint) {
  const profiles = await prisma.roleProfile.findMany({
    where: { branchId },
    include: { roles: { include: { role: { select: { id: true, code: true } } } }, _count: { select: { users: true } } },
    orderBy: { name: 'asc' },
  });
  return profiles.map(p => ({
    id: p.id,
    name: p.name,
    description: p.description,
    isActive: p.isActive,
    roleIds: p.roles.map(r => r.roleId),
    roleNames: p.roles.map(r => r.role.code),
    usersCount: p._count.users,
  }));
}

export async function saveRoleProfile(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    profileId?: bigint;
    name: string;
    description: string;
    roleIds: bigint[];
    actorRef: string;
  },
) {
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 60) throw new BadRequestError('Profile name must be 2 to 60 characters');
  const uniqueRoleIds = [...new Set(input.roleIds.map(String))].map(s => BigInt(s));
  if (uniqueRoleIds.length === 0) throw new BadRequestError('Select at least one role for the profile');

  const validRoles = await prisma.role.findMany({ where: { id: { in: uniqueRoleIds }, isActive: true } });
  if (validRoles.length !== uniqueRoleIds.length) {
    throw new BadRequestError('One or more selected roles do not exist or are inactive');
  }

  return prisma.$transaction(async tx => {
    const dup = await tx.roleProfile.findFirst({
      where: {
        branchId: input.branchId,
        name: { equals: name, mode: 'insensitive' },
        ...(input.profileId ? { id: { not: input.profileId } } : {}),
      },
    });
    if (dup) throw new ConflictError(`Role profile '${name}' already exists`);

    const profile = input.profileId
      ? await tx.roleProfile.update({
          where: { id: input.profileId },
          data: { name, description: input.description.trim().slice(0, 300) },
        })
      : await tx.roleProfile.create({
          data: { branchId: input.branchId, name, description: input.description.trim().slice(0, 300) },
        });

    await tx.roleProfileRole.deleteMany({ where: { profileId: profile.id } });
    await tx.roleProfileRole.createMany({
      data: uniqueRoleIds.map(roleId => ({ profileId: profile.id, roleId })),
    });

    await recordAuditEvent(tx as unknown as PrismaClient, {
      branchId: input.branchId,
      action: input.profileId ? 'role_profile.update' : 'role_profile.create',
      actorRef: input.actorRef,
      subjectRef: profile.name,
      outcome: 'succeeded',
    });
    return { ...profile, roleIds: uniqueRoleIds };
  });
}

export async function deleteRoleProfile(
  prisma: PrismaClient,
  input: { branchId: bigint; profileId: bigint; actorRef: string },
) {
  const existing = await prisma.roleProfile.findFirst({
    where: { id: input.profileId, branchId: input.branchId },
    include: { _count: { select: { users: true } } },
  });
  if (!existing) throw new NotFoundError('Role profile not found');
  if (existing._count.users > 0) {
    throw new ConflictError(`Role profile '${existing.name}' is assigned to ${existing._count.users} user(s); reassign them first`);
  }
  await prisma.roleProfile.delete({ where: { id: input.profileId } });
  await recordAuditEvent(prisma, {
    branchId: input.branchId,
    action: 'role_profile.delete',
    actorRef: input.actorRef,
    subjectRef: existing.name,
    outcome: 'succeeded',
  });
}

export async function saveDocPermission(
  prisma: PrismaClient,
  input: {
    branchId: bigint;
    roleId: bigint;
    doctype: string;
    actions: string[];
    onlyIfOwner: boolean;
    actorId: bigint | null;
    actorRef: string;
  },
) {
  const role = await prisma.role.findUnique({ where: { id: input.roleId } });
  if (!role) throw new NotFoundError('Role not found');
  if (role.isSystem || role.code === 'Admin' || role.code === 'administrator') {
    throw new ConflictError('Admin always has every permission and cannot be modified');
  }
  const def = DOCTYPES[input.doctype as DoctypeName];
  if (!def) throw new BadRequestError(`Unknown doctype '${input.doctype}'`);

  const valid = def.actions as readonly string[];
  for (const a of input.actions) {
    if (!valid.includes(a)) throw new BadRequestError(`${input.doctype} has no action '${a}'`);
  }

  // Company Spec Guard: Director remains read-only unless dynamic roles are explicitly approved & enabled
  if (role.code === 'Director' && !isDynamicRolesEnabled()) {
    const nonRead = input.actions.filter(a => a !== 'read');
    if (nonRead.length > 0) {
      throw new ForbiddenError('Director must remain read-only while DYNAMIC_ROLES_ENABLED=false');
    }
  }

  const actionsSet = new Set(input.actions);
  if (actionsSet.size > 0 && valid.includes('read') && !actionsSet.has('read')) {
    actionsSet.add('read');
  }
  const ordered = valid.filter(a => actionsSet.has(a));

  if (ordered.length === 0) {
    await prisma.docPermission.deleteMany({
      where: { branchId: input.branchId, roleId: input.roleId, doctype: input.doctype },
    });
    await recordAuditEvent(prisma, {
      branchId: input.branchId,
      action: 'doc_permission.clear',
      actorRef: input.actorRef,
      subjectRef: `${role.code}:${input.doctype}`,
      outcome: 'succeeded',
    });
    return { roleId: input.roleId, doctype: input.doctype, actions: [], onlyIfOwner: false };
  }

  const saved = await prisma.docPermission.upsert({
    where: { branchId_roleId_doctype: { branchId: input.branchId, roleId: input.roleId, doctype: input.doctype } },
    create: {
      branchId: input.branchId,
      roleId: input.roleId,
      doctype: input.doctype,
      actions: [...ordered],
      onlyIfOwner: def.owner ? input.onlyIfOwner : false,
      updatedBy: input.actorId,
    },
    update: {
      actions: [...ordered],
      onlyIfOwner: def.owner ? input.onlyIfOwner : false,
      updatedBy: input.actorId,
    },
  });

  await recordAuditEvent(prisma, {
    branchId: input.branchId,
    action: 'doc_permission.save',
    actorRef: input.actorRef,
    subjectRef: `${role.code}:${input.doctype}:${ordered.join(',')}`,
    outcome: 'succeeded',
  });
  return saved;
}

export async function computeEffectivePermissionsForUser(
  prisma: PrismaClient,
  branchId: bigint,
  userId: bigint,
): Promise<{
  roles: string[];
  isAdmin: boolean;
  dynamicEnforcementEnabled: boolean;
  perms: EffectivePerms;
}> {
  const [grants, userRow] = await Promise.all([
    prisma.branchGrant.findMany({
      where: { branchId, userId },
      include: { role: true },
    }),
    prisma.user.findUnique({
      where: { id: userId },
      include: { roleProfile: { include: { roles: { include: { role: true } } } } },
    }),
  ]);

  const roleMap = new Map<bigint, string>();
  for (const g of grants) {
    if (g.role.isActive) roleMap.set(g.role.id, g.role.code);
  }
  if (userRow?.roleProfile?.isActive) {
    for (const rpr of userRow.roleProfile.roles) {
      if (rpr.role.isActive) roleMap.set(rpr.role.id, rpr.role.code);
    }
  }

  const roleNames = [...roleMap.values()].sort();
  const isAdmin = roleNames.includes('Admin') || roleNames.includes('administrator');
  const perms: EffectivePerms = {};

  if (isAdmin) {
    for (const d of DOCTYPE_NAMES) {
      perms[d] = Object.fromEntries(DOCTYPES[d].actions.map(a => [a, 'all' as PermissionLevel]));
    }
    return { roles: roleNames, isAdmin: true, dynamicEnforcementEnabled: isDynamicRolesEnabled(), perms };
  }

  const rows = roleMap.size
    ? await prisma.docPermission.findMany({
        where: { branchId, roleId: { in: [...roleMap.keys()] } },
      })
    : [];

  for (const row of rows) {
    const d = row.doctype as DoctypeName;
    if (!DOCTYPES[d]) continue;
    const valid = DOCTYPES[d].actions as readonly string[];
    const lvl: PermissionLevel = row.onlyIfOwner && DOCTYPES[d].owner ? 'own' : 'all';
    const entry = (perms[d] ??= {});
    for (const a of row.actions) {
      if (!valid.includes(a)) continue;
      if (entry[a as DocAction] !== 'all') entry[a as DocAction] = lvl;
    }
  }

  return { roles: roleNames, isAdmin: false, dynamicEnforcementEnabled: isDynamicRolesEnabled(), perms };
}
