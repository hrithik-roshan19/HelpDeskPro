import type { RequestHandler } from 'express';
import { z } from 'zod';
import { BadRequestError } from './errors.ts';

export function validateBody<T extends z.ZodType>(schema: T, targetKey = 'validatedBody'): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(new BadRequestError('Request body validation failed', parsed.error.issues.map(i => ({
        path: i.path.join('.'),
        message: i.message,
      }))));
      return;
    }
    (req as unknown as Record<string, unknown>)[targetKey] = parsed.data;
    next();
  };
}

export function validateQuery<T extends z.ZodType>(schema: T, targetKey = 'validatedQuery'): RequestHandler {
  return (req, _res, next) => {
    const parsed = schema.safeParse(req.query);
    if (!parsed.success) {
      next(new BadRequestError('Query parameter validation failed', parsed.error.issues.map(i => ({
        path: i.path.join('.'),
        message: i.message,
      }))));
      return;
    }
    (req as unknown as Record<string, unknown>)[targetKey] = parsed.data;
    next();
  };
}
