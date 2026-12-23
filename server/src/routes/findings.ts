/**
 * Vulnérabilités détectées dans les projets :
 * - GET   /api/v1/findings     : liste filtrée (?repositoryId, ?manifestFileId, ?vulnerabilityId, ?status, ?severity, ?search)
 * - PATCH /api/v1/findings/:id : ignorer (avec raison), marquer corrigée, rouvrir
 */
import { Router } from 'express';
import { createIssueForFinding } from '../modules/findings/issue.service.js';
import { z } from 'zod';
import { booleanQuery, idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import { paginationSchema, sortSchema } from '../lib/pagination.js';
import { DEFAULT_THRESHOLDS } from '../modules/alerts/alert-level.js';
import { getAlertSettings, thresholdsOf } from '../modules/alerts/alert-settings.service.js';
import { listFindings, updateFindingStatus } from '../modules/findings/findings.service.js';
import {
  repositoryOfFinding,
  requireRepositoryOwner,
  visibleRepositoryIds,
} from '../modules/access/access.service.js';

const statusSchema = z.enum(['open', 'ignored', 'fixed']);

export function createFindingsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const filters = z
      .object({
        repositoryId: z.coerce.number().int().positive().optional(),
        manifestFileId: z.coerce.number().int().positive().optional(),
        vulnerabilityId: z.string().trim().max(100).optional(),
        status: z.union([statusSchema, z.literal('all')]).optional(),
        severity: z.enum(['critical', 'high', 'medium', 'low', 'unscored']).optional(),
        search: z.string().trim().max(200).optional(),
        exploited: booleanQuery.optional(),
      })
      .parse(req.query);
    const settings = await getAlertSettings(ctx.db, req.user!.id);
    const thresholds = settings ? thresholdsOf(settings) : DEFAULT_THRESHOLDS;
    res.json(
      await listFindings(
        ctx.db,
        req.user!.id,
        await visibleRepositoryIds(ctx.db, req.user!.id),
        filters,
        paginationSchema.parse(req.query),
        thresholds,
        sortSchema.parse(req.query),
      ),
    );
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const body = z
      .object({ status: statusSchema, ignoreReason: z.string().max(1000).nullable().optional() })
      .parse(req.body);
    // Ignorer / marquer corrigée : propriétaire du projet seulement.
    await requireRepositoryOwner(ctx.db, req.user!.id, await repositoryOfFinding(ctx.db, id));
    await updateFindingStatus(ctx.db, id, body.status, body.ignoreReason);
    res.status(204).end();
  });

  /** Crée le ticket GitLab de cette vulnérabilité dans le projet (scope api requis). */
  router.post('/:id/issue', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await requireRepositoryOwner(ctx.db, req.user!.id, await repositoryOfFinding(ctx.db, id));
    const result = await createIssueForFinding(ctx, id);
    res.status(result.created ? 201 : 200).json(result);
  });

  return router;
}
