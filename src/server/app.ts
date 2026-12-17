import express from 'express';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { PrismaClient } from '../generated/prisma/client.ts';
import { createAuthenticateMiddleware, createPrismaUserResolver, type AuthUserResolver } from './auth.ts';
import type { AppEnv } from './env.ts';
import { createErrorHandler, notFoundHandler } from './errors.ts';
import { StructuredLogger } from './logger.ts';
import { createAmcChargesAttachmentsRouter } from './routes/amcChargesAttachments.ts';
import { createAuthRouter } from './routes/authRoutes.ts';
import { createConfigMastersRouter } from './routes/configMasters.ts';
import { createMapsTrackingRouter } from './routes/mapsTracking.ts';
import { createFeedbackRouter } from './routes/feedback.ts';
import type { ErpNextClient } from './integrations/erpnextClient.ts';
import { createHealthRouter } from './routes/health.ts';
import { createRouteInventoryRouter } from './routes/legacyInventory.ts';
import { createMastersRouter } from './routes/masters.ts';
import { createNativeTicketsRouter } from './routes/nativeTickets.ts';
import { createPhase2CallsRouter } from './routes/phase2Calls.ts';
import { createStageDAdminAndReportsRouter } from './routes/stageDAdminAndReports.ts';
import { createUpstreamParityRouter } from './routes/upstreamParityRoutes.ts';
import { createCreateCallRouter } from './routes/createCallRoutes.ts';
import { createFieldServiceReportRouter } from './routes/fieldServiceReportRoutes.ts';
import { createPlannerAndAgentsRouter } from './routes/plannerAndAgents.ts';
import { createTicketsRouter } from './routes/tickets.ts';
import { createTodayAndExportRouter } from './routes/todayAndExport.ts';
import { createVisitsAndBlockersRouter } from './routes/visitsAndBlockers.ts';

export type CreateAppOptions = {
  env: AppEnv;
  prisma: PrismaClient | null;
  logger?: StructuredLogger;
  userResolver?: AuthUserResolver | null;
  attachmentsDir?: string;
  distDir?: string;
  erpnextClient?: ErpNextClient;
};

export function createApp(options: CreateAppOptions) {
  const app = express();
  const logger = options.logger ?? new StructuredLogger(options.env.LOG_LEVEL);
  const attachmentsDir = options.attachmentsDir ?? resolve('runtime/attachments');
  const distDir = options.distDir ?? resolve('dist/client');

  app.set('trust proxy', options.env.TRUST_PROXY);
  app.use((_req, res, next) => {
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (_req.path.startsWith('/api/auth/') || _req.path.startsWith('/api/admin/users')) res.setHeader('Cache-Control', 'no-store');
    next();
  });
  app.use('/api/service-reports/:id/evidence', express.json({ limit: '16mb' }));
  app.use('/api/native/attachments', express.json({ limit: '36mb' }));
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
  app.use(createRouteInventoryRouter());

  const resolver =
    options.userResolver !== undefined
      ? options.userResolver
      : options.prisma
        ? createPrismaUserResolver(options.prisma)
        : null;

  const authenticate = createAuthenticateMiddleware(options.env.sessionSecret, resolver);
  app.use(createAuthRouter({ prisma: options.prisma, sessionSecret: options.env.sessionSecret, authenticate }));

  if (options.prisma) {
    app.use(createTicketsRouter({ prisma: options.prisma, authenticate, attachmentsDir }));
    app.use(createTodayAndExportRouter({ prisma: options.prisma, authenticate }));
    app.use(createVisitsAndBlockersRouter({ prisma: options.prisma, authenticate }));
    app.use(createPlannerAndAgentsRouter({ prisma: options.prisma, authenticate }));
    app.use(createFeedbackRouter({ prisma: options.prisma, authenticate }));
    app.use(createAmcChargesAttachmentsRouter({ prisma: options.prisma, authenticate, attachmentsDir, distDir }));
    app.use(createMastersRouter({ prisma: options.prisma, authenticate, erpnextClient: options.erpnextClient }));
    app.use(createConfigMastersRouter({ prisma: options.prisma, authenticate }));
    app.use(createMapsTrackingRouter({ prisma: options.prisma, authenticate }));
    app.use(createNativeTicketsRouter({ prisma: options.prisma, authenticate, attachmentsDir }));
    app.use(createPhase2CallsRouter({ prisma: options.prisma, authenticate }));
    app.use(createStageDAdminAndReportsRouter({ prisma: options.prisma, authenticate }));
    app.use(createUpstreamParityRouter({ prisma: options.prisma, authenticate }));
    app.use(createCreateCallRouter({ prisma: options.prisma, authenticate }));
    app.use(createFieldServiceReportRouter(options.prisma, authenticate, options.attachmentsDir ?? resolve('runtime/attachments')));
  }

  app.get('/favicon.ico', (_req, res) => {
    res.status(204).end();
  });

  if (existsSync(resolve(distDir, 'assets'))) {
    app.use('/assets', express.static(resolve(distDir, 'assets')));
  }
  const indexHtmlPath = resolve(distDir, 'index.html');
  if (existsSync(indexHtmlPath)) {
    app.use('/images', express.static(resolve(distDir, 'images')));
    for (const path of ['/activate', '/reset-password']) app.get(path, (_req, res) => {
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(readFileSync(indexHtmlPath, 'utf8'));
    });
    for (const spaPath of ['/l/:token', '/t/:token']) {
      app.get(spaPath, (req, res, next) => {
        const token = String(req.params.token ?? '');
        if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) {
          next();
          return;
        }
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.send(readFileSync(indexHtmlPath, 'utf8'));
      });
    }
  }

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
