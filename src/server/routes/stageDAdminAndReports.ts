import { engineerPerformance, getPerformanceSettings, updatePerformanceSettings } from '../services/engineerPerformance.ts';
import { randomBytes } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import { Prisma, type PrismaClient } from '../../generated/prisma/client.ts';
import { getAuthContext, hashPassword } from '../auth.ts';
import { generateAuthTokenPair, assertStrongPassword, linkExpiry } from './authRoutes.ts';
import { ticketScope, getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { PHASE1_ROLE_PERMISSIONS } from '../seed/stageBSeed.ts';
import {
  computeEffectivePermissionsForUser,
  deleteCustomRole,
  deleteRoleProfile,
  isDynamicRolesEnabled,
  listCustomRoles,
  listDoctypeDefinitions,
  listRoleProfiles,
  saveCustomRole,
  saveDocPermission,
  saveRoleProfile,
} from '../services/rolePermissionService.ts';
import { getActor, parseBigIntId, serializeJson } from '../utils/httpHelpers.ts';

function sanitizeCsvCell(raw: unknown): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export function createStageDAdminAndReportsRouter(deps: {
  prisma: PrismaClient;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, authenticate } = deps;

  // ── Global Search (Branch-Scoped & Permission-Aware) ──────────────────────
  router.get('/api/search', authenticate, requireBranchAccess(), async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      const branchId = BigInt(authBranch.branchId);
      const perms = authBranch.permissions;
      const canTickets = perms.includes('*') || perms.includes('tickets:read');
      const canMasters = perms.includes('*') || perms.includes('masters:read');

      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      if (q.length < 1) {
        res.json({ query: q, results: { tickets: [], customers: [], contacts: [], sites: [], assets: [], contracts: [], engineers: [] } });
        return;
      }

      const [tickets, customers, contacts, sites, assets, contracts, engineers] = await Promise.all([
        canTickets
          ? prisma.ticket.findMany({
              where: {
                ...ticketScope(req),
                branchId,
                isDeleted: false,
                OR: [
                  { ticketNumber: { contains: q, mode: 'insensitive' } },
                  { subject: { contains: q, mode: 'insensitive' } },
                  { companyName: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, ticketNumber: true, localId: true, subject: true, localStatus: true, priority: true },
              take: 6,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.customer.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { erpnextId: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, erpnextId: true, name: true, status: true },
              take: 5,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.contact.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { phone: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, name: true, phone: true, customerId: true },
              take: 5,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.site.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { siteCode: { contains: q, mode: 'insensitive' } },
                  { siteName: { contains: q, mode: 'insensitive' } },
                  { city: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, siteCode: true, siteName: true, zone: true },
              take: 5,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.asset.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { assetCode: { contains: q, mode: 'insensitive' } },
                  { label: { contains: q, mode: 'insensitive' } },
                  { serialNumber: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, assetCode: true, label: true, serialNumber: true },
              take: 5,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.contract.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { contractCode: { contains: q, mode: 'insensitive' } },
                  { title: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, contractCode: true, title: true, kind: true },
              take: 5,
            })
          : Promise.resolve([]),
        canMasters
          ? prisma.engineer.findMany({
              where: {
                branchId,
                isDeleted: false,
                OR: [
                  { displayName: { contains: q, mode: 'insensitive' } },
                  { erpnextEmployeeId: { contains: q, mode: 'insensitive' } },
                ],
              },
              select: { id: true, displayName: true, baseZone: true },
              take: 5,
            })
          : Promise.resolve([]),
      ]);

      res.json(serializeJson({
        query: q,
        results: { tickets, customers, contacts, sites, assets, contracts, engineers },
      }));
    } catch (err) {
      next(err);
    }
  });

  // ── Users & 6-Role Administration ─────────────────────────────────────────
  router.get('/api/admin/roles', authenticate, requireBranchAccess('masters:read'), async (_req, res) => {
    const roles = Object.entries(PHASE1_ROLE_PERMISSIONS).map(([role, permissions]) => ({
      role,
      permissions,
      readOnly: role === 'Director',
    }));
    res.json({ roles, dynamicRolesEnabled: isDynamicRolesEnabled() });
  });

  // ── Custom Roles, Role Profiles & Role Permission Manager (4feae4e) ────────
  router.get('/api/admin/custom-roles', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await listCustomRoles(prisma, branchId);
      res.json(serializeJson({ items, dynamicRolesEnabled: isDynamicRolesEnabled() }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/custom-roles', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        code: z.string().trim().min(2).max(60),
        description: z.string().trim().max(300).default(''),
        isActive: z.boolean().default(true),
      }).parse(req.body);
      const role = await saveCustomRole(prisma, { branchId, ...body, actorRef: actor.actorRef });
      res.status(201).json(serializeJson({ role }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/admin/custom-roles/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const roleId = parseBigIntId(req.params.id, 'roleId');
      const actor = getActor(req);
      const body = z.object({
        code: z.string().trim().min(2).max(60),
        description: z.string().trim().max(300).default(''),
        isActive: z.boolean().default(true),
      }).parse(req.body);
      const role = await saveCustomRole(prisma, { branchId, roleId, ...body, actorRef: actor.actorRef });
      res.json(serializeJson({ role }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/admin/custom-roles/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const roleId = parseBigIntId(req.params.id, 'roleId');
      const actor = getActor(req);
      await deleteCustomRole(prisma, { branchId, roleId, actorRef: actor.actorRef });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/role-profiles', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const items = await listRoleProfiles(prisma, branchId);
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/role-profiles', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        name: z.string().trim().min(2).max(60),
        description: z.string().trim().max(300).default(''),
        roleIds: z.array(z.coerce.bigint()).min(1),
      }).parse(req.body);
      const profile = await saveRoleProfile(prisma, { branchId, ...body, actorRef: actor.actorRef });
      res.status(201).json(serializeJson({ profile }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/admin/role-profiles/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const profileId = parseBigIntId(req.params.id, 'profileId');
      const actor = getActor(req);
      const body = z.object({
        name: z.string().trim().min(2).max(60),
        description: z.string().trim().max(300).default(''),
        roleIds: z.array(z.coerce.bigint()).min(1),
      }).parse(req.body);
      const profile = await saveRoleProfile(prisma, { branchId, profileId, ...body, actorRef: actor.actorRef });
      res.json(serializeJson({ profile }));
    } catch (err) {
      next(err);
    }
  });

  router.delete('/api/admin/role-profiles/:id', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const profileId = parseBigIntId(req.params.id, 'profileId');
      const actor = getActor(req);
      await deleteRoleProfile(prisma, { branchId, profileId, actorRef: actor.actorRef });
      res.json({ deleted: true });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/doctypes', authenticate, requireBranchAccess('admin:write'), async (_req, res) => {
    res.json({ doctypes: listDoctypeDefinitions(), dynamicRolesEnabled: isDynamicRolesEnabled() });
  });

  router.get('/api/admin/doc-permissions', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const roleId = typeof req.query.roleId === 'string' && /^\d+$/.test(req.query.roleId) ? BigInt(req.query.roleId) : undefined;
      const doctype = typeof req.query.doctype === 'string' && req.query.doctype.trim() ? req.query.doctype.trim() : undefined;
      const items = await prisma.docPermission.findMany({
        where: { branchId, ...(roleId ? { roleId } : {}), ...(doctype ? { doctype } : {}) },
        include: { role: { select: { id: true, code: true } } },
        orderBy: [{ roleId: 'asc' }, { doctype: 'asc' }],
      });
      res.json(serializeJson({ items, dynamicRolesEnabled: isDynamicRolesEnabled() }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/admin/doc-permissions', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const body = z.object({
        roleId: z.coerce.bigint(),
        doctype: z.string().trim().min(1).max(64),
        actions: z.array(z.string()).max(20).default([]),
        onlyIfOwner: z.boolean().default(false),
      }).parse(req.body);
      const permission = await saveDocPermission(prisma, {
        branchId,
        ...body,
        actorId: actor.userId,
        actorRef: actor.actorRef,
      });
      res.json(serializeJson({ permission }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/admin/effective-permissions/:userId', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const userId = parseBigIntId(req.params.userId, 'userId');
      const effective = await computeEffectivePermissionsForUser(prisma, branchId, userId);
      res.json(serializeJson(effective));
    } catch (err) {
      next(err);
    }
  });

  // Passwords and account status are global. A branch-only admin must not take over a shared account.
  const manageAccount: RequestHandler = async (req, _res, next) => {
    const managed = getAuthContext(req)!.grants.filter(g => g.permissions.includes('*')).map(g => BigInt(g.branchId));
    const foreign = await prisma.branchGrant.findFirst({
      where: { userId: parseBigIntId(req.params.id, 'userId'), branchId: { notIn: managed } },
    });
    if (foreign) throw new ForbiddenError('Administrative access to every assigned branch is required.');
    next();
  };
  router.get('/api/admin/users', authenticate, requireBranchAccess('*'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';
      const roleCode = typeof req.query.roleCode === 'string' ? req.query.roleCode.trim() : '';
      const accountStatus = typeof req.query.accountStatus === 'string' ? req.query.accountStatus.trim() : '';
      const users = await prisma.user.findMany({
        where: {
          isDeleted: false,
          grants: {
            some: {
              branchId,
              ...(roleCode ? { role: { code: roleCode } } : {}),
            },
          },
          ...(accountStatus ? { accountStatus } : {}),
          ...(q
            ? {
                OR: [
                  { login: { contains: q, mode: 'insensitive' } },
                  { fullName: { contains: q, mode: 'insensitive' } },
                  { employeeCode: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        select: {
          id: true,
          login: true,
          fullName: true,
          mobile: true,
          employeeCode: true,
          erpnextEmployeeId: true,
          designation: true,
          department: true,
          accountStatus: true,
          lastLoginAt: true,
          mustChangePassword: true,
          telegramChatId: true,
          engineerId: true,
          roleProfileId: true,
          isActive: true,
          disabled: true,
          createdAt: true,
          grants: {
            where: { branchId },
            include: { role: { select: { id: true, code: true } }, branch: { select: { id: true, code: true } } },
          },
        },
        orderBy: { id: 'asc' },
      });

      const [pendingInvites, branchEngineers] = await Promise.all([
        prisma.userAuthToken.findMany({
          where: {
            branchId,
            kind: 'invite',
            usedAt: null,
            revokedAt: null,
            expiresAt: { gt: new Date() },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.engineer.findMany({
          where: { branchId, isDeleted: false, status: 'Active' },
          select: { id: true, userId: true, displayName: true, erpnextEmployeeId: true, phone: true, status: true },
          orderBy: { displayName: 'asc' },
        }),
      ]);
      const inviteMap = new Map(pendingInvites.map(inv => [inv.userId.toString(), inv.expiresAt]));
      const engByUserMap = new Map(
        branchEngineers.filter(e => e.userId !== null).map(e => [e.userId!.toString(), e]),
      );
      const unlinkedEngineers = branchEngineers.filter(e => e.userId === null);

      res.json(serializeJson({
        users: users.map(u => ({
          ...u,
          hasPendingInvite: inviteMap.has(u.id.toString()),
          inviteExpiresAt: inviteMap.get(u.id.toString()) ?? null,
          linkedEngineer: engByUserMap.get(u.id.toString()) ?? null,
        })),
        unlinkedEngineers,
      }));
    } catch (err) {
      next(err);
    }
  });

  const createUserSchema = z.object({
    login: z.string().trim().email().max(191),
    fullName: z.string().trim().min(1).max(191),
    password: z.string().min(8).max(255).optional(),
    additionalBranches: z.array(z.coerce.bigint().positive()).max(100).default([]),
    mode: z.enum(['invite', 'temp_password']).optional(),
    mustChangePassword: z.boolean().optional(),
    roleCode: z.enum(['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director']),
    mobile: z.string().trim().regex(/^[6-9]\d{9}$/).nullable().optional(),
    employeeCode: z.string().trim().max(64).nullable().optional(),
    erpnextEmployeeId: z.string().trim().max(191).nullable().optional(),
    designation: z.string().trim().max(128).nullable().optional(),
    department: z.string().trim().max(128).nullable().optional(),
    telegramChatId: z.string().trim().max(64).nullable().optional(),
    engineerId: z.coerce.bigint().nullable().optional(),
    createEngineerProfile: z.boolean().optional(),
    engineerDisplayName: z.string().trim().max(160).nullable().optional(),
    roleProfileId: z.coerce.bigint().nullable().optional(),
    isActive: z.boolean().default(true),
  });

  router.post('/api/admin/users', authenticate, requireBranchAccess('*'), async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      const branchId = BigInt(authBranch.branchId);
      const actor = getActor(req);
      const body = createUserSchema.parse(req.body);
      const mode = body.mode ?? (body.password ? 'temp_password' : 'invite');
      if (mode === 'temp_password' && !body.password) {
        throw new BadRequestError('Password is required when creating an account with a temporary password.');
      }

      const branchIds = [...new Set([branchId, ...body.additionalBranches])];
      const managed = getAuthContext(req)!.grants.filter(g => g.tenantId === authBranch.tenantId && g.permissions.includes('*'));
      if (branchIds.some(id => !managed.some(g => g.branchId === String(id)))) throw new ForbiddenError('Not a branch administrator.');

      if (body.roleProfileId != null && !await prisma.roleProfile.findFirst({ where: { id: body.roleProfileId, branchId, isActive: true } }))
        throw new BadRequestError('Invalid branch role profile.');
      const role = await prisma.role.findUnique({ where: { code: body.roleCode } });
      if (!role) throw new BadRequestError(`Role '${body.roleCode}' is not provisioned`);

      if (mode === 'temp_password') assertStrongPassword(body.password!);
      const existing = await prisma.user.findFirst({ where: { login: { equals: body.login, mode: 'insensitive' } } });
      if (existing) throw new ConflictError('A user with this login already exists');

      const invitePair = mode === 'invite' ? generateAuthTokenPair() : null;
      const inviteExpiresAt = mode === 'invite' ? linkExpiry('invite') : null;
      const rawPwd = mode === 'invite' ? randomBytes(24).toString('hex') : body.password!;
      const activeFlag = mode === 'invite' ? false : body.isActive;

      const created = await prisma.$transaction(async tx => {
        const user = await tx.user.create({
          data: {
            login: body.login.toLowerCase(),
            passwordHash: hashPassword(rawPwd),
            fullName: body.fullName,
            mobile: body.mobile ?? null,
            employeeCode: body.employeeCode ?? null,
            erpnextEmployeeId: body.erpnextEmployeeId ?? null,
            designation: body.designation ?? null,
            department: body.department ?? null,
            accountStatus: mode === 'invite' ? 'Invited' : activeFlag ? 'Active' : 'Deactivated',
            mustChangePassword: mode === 'temp_password',
            telegramChatId: body.telegramChatId ?? null,
            engineerId: body.engineerId ?? null,
            roleProfileId: body.roleProfileId ?? null,
            isActive: activeFlag,
            disabled: !activeFlag,
            isDeleted: false,
            createdBy: actor.userId,
            updatedBy: actor.userId,
          },
          select: {
            id: true, login: true, fullName: true, mobile: true, employeeCode: true,
            erpnextEmployeeId: true, designation: true, department: true, accountStatus: true,
            mustChangePassword: true, isActive: true, disabled: true,
          },
        });
        await tx.branchGrant.createMany({ data: branchIds.map(branchId => ({ branchId, userId: user.id, roleId: role.id })) });
        if (body.engineerId != null || body.erpnextEmployeeId != null) {
          const engineer = await tx.engineer.findFirst({
            where: { branchId, id: body.engineerId ?? undefined, erpnextEmployeeId: body.erpnextEmployeeId ?? undefined,
              userId: null, isDeleted: false, status: 'Active' },
          });
          if (!engineer) throw new BadRequestError('Select an available engineer or matching ERPNext employee in this branch.');
          const bound = await tx.engineer.updateMany({ where: { id: engineer.id, userId: null }, data: { userId: user.id } });
          if (!bound.count) throw new ConflictError('Engineer already linked.');
          await tx.user.update({ where: { id: user.id }, data: { engineerId: engineer.id, erpnextEmployeeId: engineer.erpnextEmployeeId } });
        } else if (body.roleCode === 'Engineer' && body.createEngineerProfile !== false) {
          const createdEng = await tx.engineer.create({
            data: {
              branchId,
              userId: user.id,
              displayName: (body.engineerDisplayName || body.fullName).trim(),
              phone: body.mobile ?? '',
              status: 'Active',
              canLead: true,
              createdBy: actor.userId,
            },
          });
          await tx.user.update({ where: { id: user.id }, data: { engineerId: createdEng.id } });
        }
        if (invitePair && inviteExpiresAt) {
          await tx.userAuthToken.create({
            data: {
              branchId,
              userId: user.id,
              kind: 'invite',
              tokenHash: invitePair.tokenHash,
              expiresAt: inviteExpiresAt,
              createdBy: actor.userId,
            },
          });
        }
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'admin.user_create',
          actorRef: actor.actorRef,
          subjectRef: body.login,
          outcome: 'succeeded',
          metadata: { roleCode: body.roleCode, branches: branchIds.map(String), mode, isActive: activeFlag },
        });
        return user;
      });
      res.status(201).json(serializeJson({
        user: created,
        ...(invitePair ? { inviteUrl: `/activate?token=${invitePair.rawToken}`, inviteExpiresAt } : {}),
      }));
    } catch (err) {
      next(err);
    }
  });

  router.put('/api/admin/users/:id', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const authBranch = getAuthorizedBranch(req)!;
      const branchId = BigInt(authBranch.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      const patch = z.object({
        fullName: z.string().trim().min(1).max(191).optional(),
        mobile: z.string().trim().regex(/^[6-9]\d{9}$/).nullable().optional(),
        employeeCode: z.string().trim().max(64).nullable().optional(),
        erpnextEmployeeId: z.string().trim().max(191).nullable().optional(),
        designation: z.string().trim().max(128).nullable().optional(),
        department: z.string().trim().max(128).nullable().optional(),
        engineerId: z.coerce.bigint().nullable().optional(),
        createEngineerProfile: z.boolean().optional(),
        telegramChatId: z.string().trim().max(64).nullable().optional(),
        isActive: z.boolean().optional(),
        roleCode: z.enum(['Admin', 'Service Coordinator', 'Support Agent', 'Engineer', 'Manager', 'Director']).optional(),
      }).parse(req.body);

      const target = await prisma.user.findFirst({
        where: { id, isDeleted: false, grants: { some: { branchId } } },
        include: { grants: { where: { branchId }, include: { role: true } } },
      });
      if (!target) throw new NotFoundError('User not found in branch');

      if (patch.roleCode && id === actor.userId) throw new ForbiddenError('Cannot change your own role.');
      if (patch.isActive && target.accountStatus === 'Invited') throw new ConflictError('Complete invitation first.');
      const revokeSessions = patch.isActive === false || Boolean(patch.roleCode) || patch.engineerId !== undefined || patch.erpnextEmployeeId !== undefined || patch.createEngineerProfile === true;
      const updated = await prisma.$transaction(async tx => {
        const adminCodes = ['Admin', 'administrator'];
        const grants = await tx.branchGrant.findMany({ where: { userId: id }, include: { role: true } });
        if (!grants.some(g => g.branchId === branchId)) throw new ForbiddenError();
        for (const grant of grants) {
          const losingRole = grant.branchId === branchId && patch.roleCode && patch.roleCode !== 'Admin';
          if (adminCodes.includes(grant.role.code) && (patch.isActive === false || losingRole)) {
            const other = await tx.branchGrant.findFirst({
              where: { branchId: grant.branchId, userId: { not: id }, role: { code: { in: adminCodes } },
                user: { isActive: true, disabled: false, isDeleted: false } },
            });
            if (!other) throw new ConflictError('Cannot deactivate or demote the last active Admin');
          }
        }
        if (revokeSessions) await tx.userAuthToken.updateMany({ where: { userId: id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
        if (patch.createEngineerProfile === true) {
          const existingEng = await tx.engineer.findFirst({ where: { branchId, userId: id, isDeleted: false } });
          if (existingEng) {
            patch.engineerId = existingEng.id;
          } else {
            const createdEng = await tx.engineer.create({
              data: {
                branchId,
                userId: id,
                displayName: (patch.fullName ?? target.fullName ?? target.login).trim(),
                phone: patch.mobile ?? target.mobile ?? '',
                status: 'Active',
                canLead: true,
                createdBy: actor.userId,
              },
            });
            patch.engineerId = createdEng.id;
          }
        } else if (patch.engineerId !== undefined || patch.erpnextEmployeeId !== undefined) {
          await tx.engineer.updateMany({ where: { branchId, userId: id }, data: { userId: null } });
          if (patch.engineerId != null || patch.erpnextEmployeeId != null) {
            const eng = await tx.engineer.findFirst({ where: { branchId, isDeleted: false, status: 'Active', userId: null,
              id: patch.engineerId ?? undefined, erpnextEmployeeId: patch.erpnextEmployeeId ?? undefined } });
            if (!eng) throw new BadRequestError('Invalid or unavailable engineer.');
            await tx.engineer.update({ where: { id: eng.id, userId: null }, data: { userId: id } });
            patch.engineerId = eng.id;
            patch.erpnextEmployeeId = eng.erpnextEmployeeId;
          } else {
            patch.engineerId = null;
            patch.erpnextEmployeeId = null;
          }
        }
        const u = await tx.user.update({
          where: { id },
          data: {
            ...(patch.fullName !== undefined ? { fullName: patch.fullName } : {}),
            ...(patch.mobile !== undefined ? { mobile: patch.mobile } : {}),
            ...(patch.employeeCode !== undefined ? { employeeCode: patch.employeeCode } : {}),
            ...(patch.erpnextEmployeeId !== undefined ? { erpnextEmployeeId: patch.erpnextEmployeeId } : {}),
            ...(patch.designation !== undefined ? { designation: patch.designation } : {}),
            ...(patch.department !== undefined ? { department: patch.department } : {}),
            ...(patch.engineerId !== undefined ? { engineerId: patch.engineerId } : {}),
            ...(patch.telegramChatId !== undefined ? { telegramChatId: patch.telegramChatId } : {}),
            ...(patch.isActive !== undefined
              ? { isActive: patch.isActive, disabled: !patch.isActive, accountStatus: patch.isActive ? 'Active' : 'Deactivated' }
              : {}),
            ...(revokeSessions ? { sessionVersion: { increment: 1 } } : {}),
            updatedBy: actor.userId,
          },
          select: { id: true, login: true, fullName: true, mobile: true, accountStatus: true, isActive: true, disabled: true },
        });
        if (patch.roleCode) {
          const newRole = await tx.role.findUniqueOrThrow({ where: { code: patch.roleCode } });
          await tx.branchGrant.deleteMany({ where: { branchId, userId: id } });
          await tx.branchGrant.create({ data: { branchId, userId: id, roleId: newRole.id } });
        }
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'admin.user_update',
          actorRef: actor.actorRef,
          subjectRef: target.login,
          outcome: 'succeeded',
          metadata: (() => {
            const { engineerId: engIdVal, ...rest } = patch;
            return { ...rest, ...(engIdVal !== undefined ? { engineerId: engIdVal ? engIdVal.toString() : null } : {}) };
          })(),
        });
        return u;
      }, { isolationLevel: 'Serializable' });
      res.json(serializeJson({ user: updated }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users/:id/invite', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      const target = await prisma.user.findFirst({ where: { id, isDeleted: false, grants: { some: { branchId } } } });
      if (!target) throw new NotFoundError('User not found in branch');

      const { rawToken, tokenHash } = generateAuthTokenPair();
      if (target.accountStatus !== 'Invited') throw new ConflictError('Only pending accounts can be invited.');
      const expiresAt = linkExpiry('invite');
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
        await tx.userAuthToken.updateMany({
          where: { userId: id, kind: 'invite', usedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.userAuthToken.create({
          data: { branchId, userId: id, kind: 'invite', tokenHash, expiresAt, createdBy: actor.userId },
        });
        await tx.user.update({ where: { id, accountStatus: 'Invited', isDeleted: false }, data: { updatedBy: actor.userId } });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'admin.user_invite_sent',
          actorRef: actor.actorRef,
          subjectRef: target.login,
          outcome: 'succeeded',
        });
      });
      res.json({ inviteUrl: `/activate?token=${rawToken}`, expiresAt });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users/:id/revoke-invite', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      await prisma.userAuthToken.updateMany({
        where: { userId: id, branchId, kind: 'invite', usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'admin.user_invite_revoked',
        actorRef: actor.actorRef,
        subjectRef: `user:${id}`,
        outcome: 'succeeded',
      });
      res.json({ revoked: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users/:id/revoke-sessions', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      const target = await prisma.user.findFirst({ where: { id, isDeleted: false, grants: { some: { branchId } } } });
      if (!target) throw new NotFoundError('User not found in branch');
      await prisma.user.update({ where: { id }, data: { sessionVersion: { increment: 1 }, updatedBy: actor.userId } });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'admin.user_sessions_revoked',
        actorRef: actor.actorRef,
        subjectRef: target.login,
        outcome: 'succeeded',
      });
      res.json({ revoked: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users/:id/initiate-reset', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      const target = await prisma.user.findFirst({ where: { id, isDeleted: false, grants: { some: { branchId } } } });
      if (!target) throw new NotFoundError('User not found in branch');

      const { rawToken, tokenHash } = generateAuthTokenPair();
      if (!target.isActive || target.disabled) throw new ConflictError('Account is not active.');
      const expiresAt = linkExpiry('password_reset');
      await prisma.$transaction(async tx => {
        await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${id} FOR UPDATE`;
        await tx.userAuthToken.updateMany({
          where: { userId: id, kind: 'password_reset', usedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.userAuthToken.create({
          data: { branchId, userId: id, kind: 'password_reset', tokenHash, expiresAt, createdBy: actor.userId },
        });
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId,
          action: 'admin.user_reset_initiated',
          actorRef: actor.actorRef,
          subjectRef: target.login,
          outcome: 'succeeded',
        });
      });
      res.json({ resetUrl: `/reset-password?token=${rawToken}`, expiresAt });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/admin/users/:id/reset-password', authenticate, requireBranchAccess('*'), manageAccount, async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'userId');
      const actor = getActor(req);
      const { password } = z.object({
        password: z.string().min(8).max(255),
        mustChangePassword: z.boolean().optional(),
      }).parse(req.body);
      const target = await prisma.user.findFirst({ where: { id, isDeleted: false, grants: { some: { branchId } } } });
      if (!target) throw new NotFoundError('User not found in branch');

      assertStrongPassword(password);
      if (!target.isActive || target.disabled) throw new ConflictError('Account is not active.');
      await prisma.$transaction(async tx => {
        await tx.user.update({
          where: { id },
          data: {
            passwordHash: hashPassword(password),
            mustChangePassword: true,
            sessionVersion: { increment: 1 },
            updatedBy: actor.userId,
          },
        });
        await tx.userAuthToken.updateMany({ where: { userId: id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      });
      await recordAuditEvent(prisma, {
        branchId,
        action: 'admin.password_reset',
        actorRef: actor.actorRef,
        subjectRef: target.login,
        outcome: 'succeeded',
      });
      res.json({ updated: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Parameterized Reports & CSV Export ────────────────────────────────────
  async function queryReportTickets(branchId: bigint, query: Record<string, unknown>) {
    const dateFrom = typeof query.dateFrom === 'string' && query.dateFrom ? new Date(`${query.dateFrom}T00:00:00.000Z`) : undefined;
    const dateTo = typeof query.dateTo === 'string' && query.dateTo ? new Date(`${query.dateTo}T23:59:59.999Z`) : undefined;
    const status = typeof query.status === 'string' && query.status ? query.status : undefined;
    const priority = typeof query.priority === 'string' && query.priority ? query.priority : undefined;
    const customerId = typeof query.customerId === 'string' && query.customerId ? parseBigIntId(query.customerId, 'customerId') : undefined;

    return prisma.ticket.findMany({
      where: {
        branchId,
        isDeleted: false,
        ...(status ? { localStatus: status } : {}),
        ...(priority ? { priority } : {}),
        ...(customerId ? { customerId } : {}),
        ...(dateFrom || dateTo ? { createdAt: { ...(dateFrom ? { gte: dateFrom } : {}), ...(dateTo ? { lte: dateTo } : {}) } } : {}),
      },
      include: {
        customer: { select: { name: true } },
        serviceSite: { select: { siteCode: true, siteName: true } },
        feedback: { select: { overall: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  router.get('/api/reports/performance', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      const days = z.coerce.number().int().min(1).max(183).default(30).parse(req.query.days);
      res.json(await engineerPerformance(prisma, BigInt(getAuthorizedBranch(req)!.branchId), days));
    } catch (err) { next(err); }
  });

  router.get('/api/reports/performance/settings', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      res.json(await getPerformanceSettings(prisma, BigInt(getAuthorizedBranch(req)!.branchId)));
    } catch (err) { next(err); }
  });

  router.put('/api/reports/performance/settings', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const parsed = z.object({
        minSample: z.coerce.number().int().min(1).max(50).optional(),
        defaultDays: z.coerce.number().int().refine((n): n is 7 | 30 | 90 | 183 => [7, 30, 90, 183].includes(n), 'Invalid defaultDays').optional(),
      }).parse(req.body ?? {});
      const updated = await updatePerformanceSettings(prisma, branchId, parsed);
      await recordAuditEvent(prisma, {
        branchId,
        actorRef: getActor(req).actorRef,
        action: 'performance.settings.updated',
        subjectRef: `branch:${branchId}`,
        outcome: 'succeeded',
        metadata: updated,
      });
      res.json(updated);
    } catch (err) { next(err); }
  });

  router.get('/api/my-jobs/performance', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const days = z.coerce.number().int().min(1).max(183).default(30).parse(req.query.days);
      const eng = actor.userId
        ? await prisma.engineer.findFirst({
            where: { branchId, userId: actor.userId, isDeleted: false },
            select: { id: true, displayName: true },
          })
        : null;
      if (!eng) {
        res.json({ linked: false, items: [] });
        return;
      }
      const all = await engineerPerformance(prisma, branchId, days);
      res.json({
        linked: true,
        engineerName: eng.displayName,
        items: all.filter(r => r.engineer === eng.displayName),
      });
    } catch (err) { next(err); }
  });

  router.get('/api/reports/summary', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const tickets = await queryReportTickets(branchId, req.query as Record<string, unknown>);
      const contracts = await prisma.contract.findMany({
        where: { branchId, isDeleted: false },
        select: { id: true, contractCode: true, status: true, endDate: true, companyName: true },
        orderBy: { endDate: 'asc' },
      });

      const byStatus: Record<string, number> = {};
      const byPriority: Record<string, number> = {};
      const byCustomer: Record<string, number> = {};
      let slaMet = 0;
      let slaBreached = 0;
      let chargeableTotal = new Prisma.Decimal(0);
      let respSumMin = 0;
      let respCount = 0;
      let fbSum = 0;
      let fbCount = 0;

      for (const t of tickets) {
        const st = t.localStatus ?? 'New';
        byStatus[st] = (byStatus[st] ?? 0) + 1;
        const pr = t.priority ?? 'P3';
        byPriority[pr] = (byPriority[pr] ?? 0) + 1;
        const cname = t.customer?.name ?? t.companyName ?? 'Unknown';
        byCustomer[cname] = (byCustomer[cname] ?? 0) + 1;

        if (t.slaStatus === 'Met' || t.slaStatus === 'On track') slaMet += 1;
        if (t.slaStatus === 'Breached') slaBreached += 1;
        if (t.coverageType === 'Chargeable' && t.serviceCharge) {
          chargeableTotal = chargeableTotal.plus(t.serviceCharge);
        }
        if (t.firstRespondedAt && t.createdAtUtc) {
          respSumMin += Math.max(0, (t.firstRespondedAt.getTime() - t.createdAtUtc.getTime()) / 60_000);
          respCount += 1;
        }
        for (const f of t.feedback) {
          if (f.overall) {
            fbSum += Number(f.overall);
            fbCount += 1;
          }
        }
      }

      res.json(serializeJson({
        totalTickets: tickets.length,
        byStatus,
        byPriority,
        byCustomer,
        slaCompliance: { metOrOnTrack: slaMet, breached: slaBreached },
        avgFirstResponseMinutes: respCount ? Math.round(respSumMin / respCount) : null,
        chargeableTotalInr: chargeableTotal.toFixed(2),
        avgFeedbackRating: fbCount ? Number((fbSum / fbCount).toFixed(2)) : null,
        amcRenewals: contracts.slice(0, 10),
        tickets: tickets.slice(0, 50),
      }));
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/reports/export.csv', authenticate, requireBranchAccess('reports:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const tickets = await queryReportTickets(branchId, req.query as Record<string, unknown>);
      const header = ['TicketNumber', 'Status', 'Priority', 'SLAStatus', 'Customer', 'Site', 'Subject', 'Coverage', 'ServiceChargeINR'];
      const rows = tickets.map(t => [
        sanitizeCsvCell(t.ticketNumber ?? t.localId),
        sanitizeCsvCell(t.localStatus),
        sanitizeCsvCell(t.priority),
        sanitizeCsvCell(t.slaStatus),
        sanitizeCsvCell(t.customer?.name ?? t.companyName),
        sanitizeCsvCell(t.serviceSite?.siteCode),
        sanitizeCsvCell(t.subject ?? t.summary),
        sanitizeCsvCell(t.coverageType),
        sanitizeCsvCell(t.serviceCharge?.toString() ?? '0.00'),
      ].join(','));
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="helpdesk-report.csv"');
      res.send([header.join(','), ...rows].join('\r\n'));
    } catch (err) {
      next(err);
    }
  });

  // ── Notification Center (Simulated SLA Alerts) ────────────────────────────
  router.get('/api/notifications', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const actor = getActor(req);
      const userKey = actor.userId?.toString() ?? actor.actorRef;
      const items = await prisma.ticketHistory.findMany({
        where: { branchId, kind: 'sla_escalation' },
        include: { ticket: { select: { id: true, ticketNumber: true, localId: true, subject: true } } },
        orderBy: { atUtc: 'desc' },
        take: 30,
      });
      const notifications = items.map(item => {
        const meta = (item.metadata ?? {}) as Record<string, unknown>;
        const readBy = Array.isArray(meta.readBy) ? meta.readBy.map(String) : [];
        return {
          id: item.id.toString(),
          ticketId: item.ticketId.toString(),
          ticketNumber: item.ticket.ticketNumber ?? item.ticket.localId,
          subject: item.ticket.subject,
          level: meta.level ?? 'alert',
          note: item.note,
          atUtc: item.atUtc,
          read: readBy.includes(userKey),
        };
      });
      res.json(serializeJson({ notifications, unreadCount: notifications.filter(n => !n.read).length }));
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/notifications/:id/read', authenticate, requireBranchAccess('tickets:read'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const id = parseBigIntId(req.params.id, 'notificationId');
      const actor = getActor(req);
      const userKey = actor.userId?.toString() ?? actor.actorRef;
      const item = await prisma.ticketHistory.findFirst({ where: { id, branchId, kind: 'sla_escalation' } });
      if (!item) throw new NotFoundError('Notification not found');

      const meta = (item.metadata ?? {}) as Record<string, unknown>;
      const readBy = new Set(Array.isArray(meta.readBy) ? meta.readBy.map(String) : []);
      readBy.add(userKey);
      await prisma.ticketHistory.update({
        where: { id },
        data: { metadata: { ...meta, readBy: [...readBy] } as Prisma.InputJsonValue },
      });
      res.json({ read: true });
    } catch (err) {
      next(err);
    }
  });

  // ── Audit History ─────────────────────────────────────────────────────────
  router.get('/api/audit-logs', authenticate, requireBranchAccess('admin:write'), async (req, res, next) => {
    try {
      const branchId = BigInt(getAuthorizedBranch(req)!.branchId);
      const action = typeof req.query.action === 'string' && req.query.action ? req.query.action.trim() : undefined;
      const actorRef = typeof req.query.actorRef === 'string' && req.query.actorRef ? req.query.actorRef.trim() : undefined;
      const subjectRef = typeof req.query.subjectRef === 'string' && req.query.subjectRef ? req.query.subjectRef.trim() : undefined;

      const items = await prisma.auditEvent.findMany({
        where: {
          branchId,
          ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
          ...(actorRef ? { actorRef: { contains: actorRef, mode: 'insensitive' } } : {}),
          ...(subjectRef ? { subjectRef: { contains: subjectRef, mode: 'insensitive' } } : {}),
        },
        orderBy: { occurredAt: 'desc' },
        take: 100,
      });
      res.json(serializeJson({ items }));
    } catch (err) {
      next(err);
    }
  });

  return router;
}
