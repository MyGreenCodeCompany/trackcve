/**
 * Routes de santé, utilisées par le HEALTHCHECK Docker et la supervision.
 *
 * - GET /api/v1/health       : l'application répond (liveness).
 * - GET /api/v1/health/ready : l'application et la base répondent (readiness).
 */
import { Router } from 'express';
import type { Knex } from 'knex';

export function createHealthRouter(db?: Knex): Router {
  const router = Router();

  router.get('/', (_req, res) => {
    res.json({ status: 'ok' });
  });

  router.get('/ready', async (_req, res) => {
    if (!db) {
      res.status(503).json({ status: 'unavailable', database: 'not_configured' });
      return;
    }
    try {
      await db.raw('select 1');
      res.json({ status: 'ok', database: 'ok' });
    } catch {
      res.status(503).json({ status: 'unavailable', database: 'error' });
    }
  });

  return router;
}
