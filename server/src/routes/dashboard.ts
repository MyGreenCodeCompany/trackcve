/**
 * GET /api/v1/dashboard : données de la page d'accueil.
 * GET /api/v1/dashboard/history?days=90 : évolution des CVE ouvertes par gravité.
 * GET /api/v1/dashboard/health : runtimes en fin de support et dépendances abandonnées.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { listPackageIssues, listRuntimes } from '../modules/enrichment/health.views.js';
import {
  getDashboardSummary,
  getVulnerabilityHistory,
} from '../modules/dashboard/dashboard.service.js';
import { visibleRepositoryIds } from '../modules/access/access.service.js';

export function createDashboardRouter(ctx: AppContext): Router {
  const router = Router();
  const { db } = ctx;

  // Chaque utilisateur voit le tableau de bord de SES projets (et de ceux partagés avec lui).
  router.get('/', async (req, res) => {
    res.json(await getDashboardSummary(db, await visibleRepositoryIds(db, req.user!.id)));
  });

  router.get('/history', async (req, res) => {
    const { days } = z
      .object({ days: z.coerce.number().int().min(7).max(365).default(90) })
      .parse(req.query);
    res.json(await getVulnerabilityHistory(db, await visibleRepositoryIds(db, req.user!.id), days));
  });

  router.get('/health', async (req, res) => {
    const ids = await visibleRepositoryIds(db, req.user!.id);
    const runtimes = await listRuntimes(db, ids);
    res.json({
      // Seuls les runtimes à traiter (fin de support passée ou proche) sont listés.
      runtimes: runtimes.filter((r) => r.status === 'eol' || r.status === 'soon'),
      packages: await listPackageIssues(db, ctx.config.STALE_PACKAGE_MONTHS, ids),
      staleMonths: ctx.config.STALE_PACKAGE_MONTHS,
    });
  });

  return router;
}
