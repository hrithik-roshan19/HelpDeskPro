import { createHash, randomBytes } from 'node:crypto';
import express, { type RequestHandler } from 'express';
import { z } from 'zod';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import {
  formatBranchName,
  getAuthContext,
  hashPassword,
  signSessionToken,
  verifyPassword,
} from '../auth.ts';
import { getAuthorizedBranch, recordAuditEvent, requireBranchAccess } from '../authorize.ts';
import { AppError, BadRequestError, UnauthorizedError } from '../errors.ts';
import { validateBody } from '../validate.ts';

const loginSchema = z.object({
  login: z.string().min(1).max(191),
  password: z.string().min(1).max(255),
  rememberMe: z.boolean().optional(),
});

const PASSWORD_RULE = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;
export function assertStrongPassword(password: string) {
  if (!PASSWORD_RULE.test(password)) {
    throw new BadRequestError('Password must be 8-128 characters and include at least one letter and one number.');
  }
}

export function hashTokenHex(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export function generateAuthTokenPair(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString('hex');
  return { rawToken, tokenHash: hashTokenHex(rawToken) };
}

export function linkExpiry(kind: 'invite' | 'password_reset') {
  const invite = kind === 'invite';
  const minutes = Number(invite ? process.env.INVITE_TTL_MINUTES : process.env.RESET_TTL_MINUTES);
  const ttl = Number.isInteger(minutes) && minutes > 0 && minutes <= 10080 ? minutes : invite ? 1440 : 60;
  return new Date(Date.now() + ttl * 60000);
}

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
function checkLoginRateLimit(key: string) {
  const now = Date.now();
  if (loginAttempts.size >= 1000) {
    for (const [k, v] of loginAttempts) if (v.resetAt <= now) loginAttempts.delete(k);
    if (loginAttempts.size >= 10000) throw new AppError(429, 'too_many_requests', 'Please try again later.');
  }
  const entry = loginAttempts.get(key);
  if (!entry || entry.resetAt <= now) {
    loginAttempts.set(key, { count: 1, resetAt: now + 15 * 60_000 });
    return;
  }
  entry.count += 1;
  if (entry.count > 25) {
    throw new AppError(429, 'too_many_requests', 'Too many sign-in attempts. Please wait 15 minutes before retrying.');
  }
}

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
    const { login, password, rememberMe } = (req as unknown as { validatedBody: z.infer<typeof loginSchema> }).validatedBody;
    const rateKey = `${req.ip ?? 'local'}:${login.trim().toLowerCase()}`;
    checkLoginRateLimit(rateKey);

    const user = await prisma.user.findFirst({
      where: { login: { equals: login.trim(), mode: 'insensitive' } },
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

    if (
      !user
      || user.disabled
      || !user.isActive
      || user.isDeleted
      || user.accountStatus !== 'Active'
      || !verifyPassword(password, user.passwordHash)
    ) {
      if (user && user.grants[0]) {
        await recordAuditEvent(prisma, {
          branchId: user.grants[0].branchId,
          actorRef: `user:${user.login}`,
          action: 'auth.login_failed',
          subjectRef: `user:${user.id}`,
          outcome: 'failed',
        }).catch(() => {});
      }
      throw new UnauthorizedError('Invalid login or disabled account');
    }

    loginAttempts.delete(rateKey);
    const now = new Date();
    await prisma.user.update({
      where: { id: user.id },
      data: { lastLoginAt: now },
    });

    if (user.grants[0]) {
      await recordAuditEvent(prisma, {
        branchId: user.grants[0].branchId,
        actorRef: `user:${user.login}`,
        action: 'auth.login_succeeded',
        subjectRef: `user:${user.id}`,
        outcome: 'succeeded',
        metadata: { rememberMe: Boolean(rememberMe) },
      }).catch(() => {});
    }

    const ttlSeconds = rememberMe ? 604800 : 28800; // 7 days vs 8 hours
    const token = signSessionToken(user.id.toString(), sessionSecret, ttlSeconds, user.sessionVersion);
    res.status(200).json({
      success: true,
      token,
      user: {
        userId: user.id.toString(),
        login: user.login,
        fullName: user.fullName,
        mustChangePassword: user.mustChangePassword,
        employeeCode: user.employeeCode,
        designation: user.designation,
        department: user.department,
        lastLoginAt: now.toISOString(),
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
      mustChangePassword: auth.mustChangePassword,
      employeeCode: auth.employeeCode,
      designation: auth.designation,
      department: auth.department,
      lastLoginAt: auth.lastLoginAt,
      grants: auth.grants,
    });
  });

  router.post('/api/auth/change-password', authenticate, async (req, res, next) => {
    try {
      if (!prisma) throw new UnauthorizedError('Authentication store unavailable');
      const auth = getAuthContext(req)!;
      const body = z.object({
        currentPassword: z.string().min(1),
        newPassword: z.string().min(8).max(128),
        confirmPassword: z.string().min(8).max(128),
      }).parse(req.body ?? {});

      if (body.newPassword !== body.confirmPassword) {
        throw new BadRequestError('New password and confirmation do not match.');
      }
      assertStrongPassword(body.newPassword);

      checkLoginRateLimit('change:' + auth.userId);
      const user = await prisma.user.findUniqueOrThrow({ where: { id: BigInt(auth.userId) } });
      if (!verifyPassword(body.currentPassword, user.passwordHash)) {
        throw new BadRequestError('Current password is incorrect.');
      }

      if (body.currentPassword === body.newPassword) throw new BadRequestError('Choose a different password.');
      const nextVersion = user.sessionVersion + 1;
      await prisma.$transaction(async tx => {
        await tx.user.update({
          where: { id: user.id, sessionVersion: auth.sessionVersion },
          data: {
            passwordHash: hashPassword(body.newPassword),
            mustChangePassword: false,
            sessionVersion: nextVersion,
          },
        });
        await tx.userAuthToken.updateMany({ where: { userId: user.id, usedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
      });
      if (auth.grants[0]) {
        await recordAuditEvent(prisma, {
          branchId: BigInt(auth.grants[0].branchId),
          actorRef: `user:${auth.login}`,
          action: 'auth.password_changed',
          subjectRef: `user:${auth.userId}`,
          outcome: 'succeeded',
        });
      }
      loginAttempts.delete('change:' + auth.userId);
      const token = signSessionToken(auth.userId, sessionSecret, 28800, nextVersion);
      res.json({ success: true, token });
    } catch (err) {
      next(err);
    }
  });

  for (const path of ['/api/auth/logout', '/api/auth/revoke-my-sessions']) router.post(path, authenticate, async (req, res, next) => {
    try {
      if (!prisma) throw new UnauthorizedError('Authentication store unavailable');
      const auth = getAuthContext(req)!;
      const user = await prisma.user.update({
        where: { id: BigInt(auth.userId), sessionVersion: auth.sessionVersion },
        data: { sessionVersion: { increment: 1 } },
      });
      if (auth.grants[0]) {
        await recordAuditEvent(prisma, {
          branchId: BigInt(auth.grants[0].branchId),
          actorRef: `user:${auth.login}`,
          action: 'auth.sessions_revoked_self',
          subjectRef: `user:${auth.userId}`,
          outcome: 'succeeded',
          metadata: { sessionVersion: user.sessionVersion },
        });
      }
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/forgot-password', async (req, res, next) => {
    try {
      const { email } = z.object({ email: z.string().trim().min(1).max(191) }).parse(req.body ?? {});
      checkLoginRateLimit('recovery:' + req.ip);
      if (prisma) {
        const user = await prisma.user.findFirst({
          where: { login: { equals: email, mode: 'insensitive' }, isActive: true, disabled: false, isDeleted: false },
          include: { grants: { take: 1 } },
        });
        const grant = user?.grants[0];
        if (user && grant) await recordAuditEvent(prisma, {
          branchId: grant.branchId, actorRef: 'anonymous', action: 'auth.password_reset_requested',
          subjectRef: 'user:' + user.id, outcome: 'succeeded',
        });
      }
      // Generic response prevents account enumeration
      res.json({
        success: true,
        message: 'Contact your administrator for a secure reset link. If an active account matches, the request has been recorded. No email was sent.',
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/auth/token-info', async (req, res, next) => {
    try {
      if (!prisma) throw new UnauthorizedError('Authentication store unavailable');
      const token = typeof req.query.token === 'string' ? req.query.token.trim() : '';
      const kind = req.query.kind === 'password_reset' ? 'password_reset' : 'invite';
      if (!token) throw new BadRequestError('Token is required.');

      const record = await prisma.userAuthToken.findUnique({ where: { tokenHash: hashTokenHex(token) } });
      if (!record || record.kind !== kind || record.usedAt || record.revokedAt || record.expiresAt <= new Date()) {
        throw new BadRequestError('This link is invalid, expired, or has already been used.');
      }
      const user = await prisma.user.findUnique({
        where: { id: record.userId },
        select: { login: true, fullName: true, isDeleted: true },
      });
      if (!user || user.isDeleted) {
        throw new BadRequestError('Account no longer exists.');
      }
      res.json({ valid: true, login: user.login, fullName: user.fullName });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/activate', async (req, res, next) => {
    try {
      if (!prisma) throw new UnauthorizedError('Authentication store unavailable');
      const body = z.object({
        token: z.string().trim().min(10),
        password: z.string().min(8).max(128),
        confirmPassword: z.string().min(8).max(128),
      }).parse(req.body ?? {});
      if (body.password !== body.confirmPassword) {
        throw new BadRequestError('Password and confirmation do not match.');
      }
      assertStrongPassword(body.password);

      const record = await prisma.userAuthToken.findUnique({ where: { tokenHash: hashTokenHex(body.token) } });
      if (!record || record.kind !== 'invite' || record.usedAt || record.revokedAt || record.expiresAt <= new Date()) {
        throw new BadRequestError('Invitation link is invalid, expired, or already used.');
      }

      await prisma.$transaction(async tx => {
        const eligible = record.kind === 'invite' ? { accountStatus: 'Invited' } : { isActive: true, disabled: false };
        const user = await tx.user.updateMany({
          where: { id: record.userId, isDeleted: false, grants: { some: { branchId: record.branchId } }, ...eligible },
          data: {
            passwordHash: hashPassword(body.password),
            disabled: false,
            isActive: true,
            accountStatus: 'Active',
            mustChangePassword: false,
            sessionVersion: { increment: 1 },
          },
        });
        if (!user.count) throw new BadRequestError('Account unavailable.');
        const claimed = await tx.userAuthToken.updateMany({
          where: { id: record.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          data: { usedAt: new Date() },
        });
        if (!claimed.count) throw new BadRequestError('Invalid or expired link.');
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId: record.branchId,
          actorRef: `user_id:${record.userId}`,
          action: 'auth.account_activated',
          subjectRef: `user:${record.userId}`,
          outcome: 'succeeded',
        });
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/auth/reset-password', async (req, res, next) => {
    try {
      if (!prisma) throw new UnauthorizedError('Authentication store unavailable');
      const body = z.object({
        token: z.string().trim().min(10),
        password: z.string().min(8).max(128),
        confirmPassword: z.string().min(8).max(128),
      }).parse(req.body ?? {});
      if (body.password !== body.confirmPassword) {
        throw new BadRequestError('Password and confirmation do not match.');
      }
      assertStrongPassword(body.password);

      const record = await prisma.userAuthToken.findUnique({ where: { tokenHash: hashTokenHex(body.token) } });
      if (!record || record.kind !== 'password_reset' || record.usedAt || record.revokedAt || record.expiresAt <= new Date()) {
        throw new BadRequestError('Password reset link is invalid, expired, or already used.');
      }

      await prisma.$transaction(async tx => {
        const eligible = record.kind === 'invite' ? { accountStatus: 'Invited' } : { isActive: true, disabled: false };
        const user = await tx.user.updateMany({
          where: { id: record.userId, isDeleted: false, grants: { some: { branchId: record.branchId } }, ...eligible },
          data: {
            passwordHash: hashPassword(body.password),
            mustChangePassword: false,
            sessionVersion: { increment: 1 },
          },
        });
        if (!user.count) throw new BadRequestError('Account unavailable.');
        const claimed = await tx.userAuthToken.updateMany({
          where: { id: record.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
          data: { usedAt: new Date() },
        });
        if (!claimed.count) throw new BadRequestError('Invalid or expired link.');
        await recordAuditEvent(tx as unknown as PrismaClient, {
          branchId: record.branchId,
          actorRef: `user_id:${record.userId}`,
          action: 'auth.password_reset_completed',
          subjectRef: `user:${record.userId}`,
          outcome: 'succeeded',
        });
      });
      res.json({ success: true });
    } catch (err) {
      next(err);
    }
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
