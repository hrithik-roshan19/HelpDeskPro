import express from 'express';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createAuthenticateMiddleware, createPrismaUserResolver, type AuthUserResolver } from './auth.ts';
import type { AppEnv } from './env.ts';
import { createErrorHandler, notFoundHandler } from './errors.ts';
import { StructuredLogger } from './logger.ts';
import { createHealthRouter } from './routes/health.ts';
import { createApiRouter } from './routes/legacyInventory.ts';

export type CreateAppOptions = {
  env: AppEnv;
  prisma: PrismaClient | null;
  logger?: StructuredLogger;
  userResolver?: AuthUserResolver | null;
};

export function createApp(options: CreateAppOptions) {
  const app = express();
  const logger = options.logger ?? new StructuredLogger(options.env.LOG_LEVEL);

  app.set('trust proxy', options.env.TRUST_PROXY);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  app.use((req, res, next) => {
    const start = Date.now();
    res.on('finish', () => {
      logger.info('http_request', {
        method: req.method,
        path: req.path,
        statusCode: res.statusCode,
        durationMs: Date.now() - start,
      });
    });
    next();
  });

  app.use(createHealthRouter(options.prisma));

  const resolver = options.userResolver !== undefined
    ? options.userResolver
    : options.prisma
      ? createPrismaUserResolver(options.prisma)
      : null;

  const authenticate = createAuthenticateMiddleware(options.env.sessionSecret, resolver);
  app.use(createApiRouter({ prisma: options.prisma, authenticate }));

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
