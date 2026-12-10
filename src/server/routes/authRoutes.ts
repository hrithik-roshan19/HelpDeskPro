import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { formatBranchName, getAuthContext, signSessionToken, verifyPassword } from '../auth.ts';
import { getAuthorizedBranch, requireBranchAccess } from '../authorize.ts';
import { UnauthorizedError } from '../errors.ts';
import { validateBody } from '../validate.ts';

const loginSchema = z.object({
  login: z.string().min(1).max(191),
  password: z.string().min(1).max(255),
});

export function createAuthRouter(options: {
  prisma: PrismaClient | null;
  sessionSecret: string;
  authenticate: RequestHandler;
}) {
  const router = express.Router();
  const { prisma, sessionSecret, authenticate } = options;

  router.post('/api/auth/login', validateBody(loginSchema), async (req, res) => {
    if (!prisma) {
      throw new UnauthorizedError('Authentication store unavailable');
    }
    const { login, password } = (req as unknown as { validatedBody: z.infer<typeof loginSchema> }).validatedBody;

    const user = await prisma.user.findUnique({
      where: { login: login.trim() },
      include: {
        grants: {
          include: {
            branch: true,
            role: {
              include: {
                permissions: { include: { permission: true } },
              },
            },
          },
        },
      },
    });

    if (!user || user.disabled || !user.isActive || user.isDeleted || !verifyPassword(password, user.passwordHash)) {
      throw new UnauthorizedError('Invalid login or disabled account');
    }

    const token = signSessionToken(user.id.toString(), sessionSecret, 28800);
    res.status(200).json({
      success: true,
      token,
      user: {
        userId: user.id.toString(),
        login: user.login,
        fullName: user.fullName,
        grants: user.grants.map(g => ({
          branchId: g.branchId.toString(),
          tenantId: g.branch.tenantId.toString(),
          branchCode: g.branch.code,
          branchName: formatBranchName(g.branch.code, g.branchId.toString()),
          roleCode: g.role.code,
          permissions: g.role.permissions.map(rp => rp.permission.code),
        })),
      },
    });
  });

  router.get('/api/auth/me', authenticate, (req, res) => {
    const auth = getAuthContext(req)!;
    res.status(200).json({
      success: true,
      userId: auth.userId,
      login: auth.login,
      fullName: auth.fullName,
      grants: auth.grants,
    });
  });

  router.get('/api/settings', authenticate, requireBranchAccess('tickets:read'), async (req, res) => {
    const branch = getAuthorizedBranch(req)!;
    const settings = prisma
      ? await prisma.branchSetting.findMany({ where: { branchId: BigInt(branch.branchId) } })
      : [];
    res.status(200).json({
      success: true,
      branchId: branch.branchId,
      message: 'Server configuration is managed via environment settings and branch policies.',
      settings: settings.map(s => ({ name: s.name, value: s.value })),
    });
  });

  return router;
}
