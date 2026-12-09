import type { Request } from 'express';
import { getAuthContext } from '../auth.ts';
import { BadRequestError } from '../errors.ts';

export function serializeJson<T>(value: T): unknown {
  return JSON.parse(
    JSON.stringify(value, (_key, v) => (typeof v === 'bigint' ? v.toString() : v)),
  );
}

export function parseBigIntId(raw: string | undefined, label = 'id'): bigint {
  if (!raw || !/^[1-9]\d{0,18}$/.test(raw)) {
    throw new BadRequestError(`Invalid ${label}`);
  }
  return BigInt(raw);
}

export function getActor(req: Request): { userId: bigint | null; actorRef: string } {
  const auth = getAuthContext(req);
  if (!auth) return { userId: null, actorRef: 'system' };
  const userId = /^[1-9]\d{0,18}$/.test(auth.userId) ? BigInt(auth.userId) : null;
  return { userId, actorRef: auth.login };
}

export function parsePagination(req: Request): {
  page: number;
  pageSize: number;
  skip: number;
  search: string;
  sortDir: 'asc' | 'desc';
} {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize ?? 25) || 25));
  const search = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  const sortDir = req.query.sortDir === 'asc' ? 'asc' : 'desc';
  return { page, pageSize, skip: (page - 1) * pageSize, search, sortDir };
}
