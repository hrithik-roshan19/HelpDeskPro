import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { ForbiddenError, UnauthorizedError } from './errors.ts';

export type BranchGrantContext = {
  branchId: string;
  tenantId: string;
  branchCode?: string;
  branchName?: string;
  roleCode: string;
  permissions: string[];
};

export function formatBranchName(code: string | null | undefined, branchId: string): string {
  const c = (code ?? '').trim();
  if (!c) return `Branch ${branchId}`;
  if (c.length <= 4 && c === c.toUpperCase()) return c;
  return c
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map(part => (part.length <= 2 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1)))
    .join(' ');
}

export type AuthContext = {
  userId: string;
  login: string;
  fullName?: string | null;
  mustChangePassword?: boolean;
  employeeCode?: string | null;
  designation?: string | null;
  department?: string | null;
  lastLoginAt?: string | null;
  sessionVersion?: number;
  grants: BranchGrantContext[];
};

export type SessionTokenPayload = {
  sub: string;
  exp: number;
  sv?: number;
};

export type AuthUserResolver = (userId: string) => Promise<AuthContext | null>;

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return timingSafeEqual(derived, expected);
}

export function hashOpaqueToken(token: string): Uint8Array<ArrayBuffer> {
  const digest = createHash('sha256').update(token, 'utf8').digest();
  const out = new Uint8Array(new ArrayBuffer(digest.length));
  out.set(digest);
  return out;
}

export function signSessionToken(userId: string, secret: string, ttlSeconds = 28800, sessionVersion = 1): string {
  const payload: SessionTokenPayload = {
    sub: userId,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
    sv: sessionVersion,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', secret).update(body, 'utf8').digest('base64url');
  return `${body}.${sig}`;
}

export function verifySessionToken(token: string, secret: string): SessionTokenPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!body || !sig) return null;

  const expectedSig = createHmac('sha256', secret).update(body, 'utf8').digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length || !timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionTokenPayload;
    if (!parsed.sub || typeof parsed.exp !== 'number' || parsed.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.get('authorization');
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export function createPrismaUserResolver(prisma: PrismaClient): AuthUserResolver {
  return async (userId: string): Promise<AuthContext | null> => {
    if (!/^[1-9]\d{0,18}$/.test(userId)) return null;
    const user = await prisma.user.findUnique({
      where: { id: BigInt(userId) },
      include: {
        grants: {
          include: {
            branch: true,
            role: {
              include: {
                permissions: {
                  include: {
                    permission: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!user || user.disabled || !user.isActive || user.isDeleted || user.accountStatus !== 'Active') return null;

    return {
      userId: user.id.toString(),
      login: user.login,
      fullName: user.fullName,
      mustChangePassword: user.mustChangePassword,
      employeeCode: user.employeeCode,
      designation: user.designation,
      department: user.department,
      lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
      sessionVersion: user.sessionVersion,
      grants: user.grants.map(g => ({
        branchId: g.branchId.toString(),
        tenantId: g.branch.tenantId.toString(),
        branchCode: g.branch.code,
        branchName: formatBranchName(g.branch.code, g.branchId.toString()),
        roleCode: g.role.code,
        permissions: g.role.permissions.map(rp => rp.permission.code),
      })),
    };
  };
}

export function getAuthContext(req: Request): AuthContext | undefined {
  return (req as unknown as { auth?: AuthContext }).auth;
}

export function createAuthenticateMiddleware(
  secret: string,
  resolveUser: AuthUserResolver | null,
): RequestHandler {
  return async (req, _res, next) => {
    const token = extractBearerToken(req);
    if (!token) {
      next(new UnauthorizedError('Missing bearer token'));
      return;
    }
    const payload = verifySessionToken(token, secret);
    if (!payload) {
      next(new UnauthorizedError('Invalid or expired session token'));
      return;
    }
    if (!resolveUser) {
      next(new UnauthorizedError('Authentication store unavailable'));
      return;
    }
    const auth = await resolveUser(payload.sub);
    if (!auth) {
      next(new UnauthorizedError('Account is disabled or does not exist'));
      return;
    }
    if (typeof auth.sessionVersion === 'number' && (payload.sv ?? 1) !== auth.sessionVersion) {
      next(new UnauthorizedError('Session has been revoked'));
      return;
    }
    if (auth.mustChangePassword && !['/api/auth/me', '/api/auth/change-password', '/api/auth/logout', '/api/auth/revoke-my-sessions'].includes(req.path)) {
      next(new ForbiddenError('Change your temporary password first.'));
      return;
    }
    (req as unknown as { auth: AuthContext }).auth = auth;
    next();
  };
}
