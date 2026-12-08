import express from 'express';
import type { PrismaClient } from '../../generated/prisma/client.ts';
import { checkDatabaseReady } from '../db.ts';

export function createHealthRouter(prisma: PrismaClient | null) {
  const router = express.Router();

  router.get('/healthz', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'helpdesk-pro-sern',
      timestampUtc: new Date().toISOString(),
    });
  });

  router.get('/readyz', async (_req, res) => {
    if (!prisma) {
      res.status(503).json({
        ok: false,
        status: 'not_configured',
        error: 'Database client is not configured',
      });
      return;
    }

    const db = await checkDatabaseReady(prisma);
    if (!db.ok) {
      res.status(503).json({
        ok: false,
        status: 'unavailable',
        error: db.error ?? 'Database readiness failed',
      });
      return;
    }

    res.status(200).json({
      ok: true,
      status: 'ready',
      database: db.database,
      mysqlVersion: db.version,
    });
  });

  return router;
}
