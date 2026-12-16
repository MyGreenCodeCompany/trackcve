/**
 * Dépôts :
 * - GET   /api/v1/repositories                     : liste paginée (?search, ?connectionId, ?tracked)
 * - PATCH /api/v1/repositories/:id                 : suivre / ne plus suivre, branche suivie
 * - POST  /api/v1/repositories/track               : suivre plusieurs dépôts d'un coup
 * - POST  /api/v1/repositories/scan                : re-scanner tous les dépôts suivis
 * - GET   /api/v1/repositories/:id                 : détail (journal des scans, fichiers)
 * - GET   /api/v1/repositories/:id/dependencies    : inventaire paginé
 * - POST  /api/v1/repositories/:id/scan            : « Re-scanner maintenant »
 * - GET   /api/v1/repositories/:id/sbom            : export SBOM CycloneDX
 * - GET/POST /api/v1/repositories/:id/shares        : partages du projet (propriétaire)
 * - DELETE /api/v1/repositories/:id/shares/:userId  : retirer un partage
 *
 * Droits (cf. modules/access) : on ne voit que ses projets et ceux partagés avec soi ;
 * un invité consulte et relance un scan, seul le propriétaire modifie.
 */
import { Router } from 'express';
import { listPackageIssues, listRuntimes } from '../modules/enrichment/health.views.js';
import { z } from 'zod';
import { booleanQuery, idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import { paginationSchema, sortSchema } from '../lib/pagination.js';
import {
  getRepository,
  listDependencies,
  listManifestFiles,
  listRepositories,
  listScanRuns,
  updateRepository,
} from '../modules/repositories/repositories.service.js';
import { exportSbom } from '../modules/repositories/sbom.js';
import {
  repositoryAccess,
  requireRepositoriesOwner,
  requireRepositoryOwner,
  visibleRepositoryIds,
} from '../modules/access/access.service.js';
import { addShare, listShares, removeShare } from '../modules/access/shares.service.js';

/** Nom de branche Git raisonnable (pas de caractères de contrôle). */
const branchSchema = z
  .string()
  .trim()
  .max(255)
  .regex(/^[^\s~^:?*[\\]*$/, 'nom de branche invalide')
  .nullable();

export function createRepositoriesRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const filters = z
      .object({
        search: z.string().trim().max(200).optional(),
        connectionId: z.coerce.number().int().positive().optional(),
        tracked: booleanQuery.optional(),
        ownership: z.enum(['mine', 'shared']).optional(),
        kind: z.enum(['project', 'server']).default('project'),
      })
      .parse(req.query);
    res.json(
      await listRepositories(
        ctx.db,
        req.user!.id,
        await visibleRepositoryIds(ctx.db, req.user!.id),
        filters,
        paginationSchema.parse(req.query),
        sortSchema.parse(req.query),
      ),
    );
  });

  /** Santé du projet : runtimes en fin de support, dépendances dépréciées ou abandonnées. */
  router.get('/:id/health', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await repositoryAccess(ctx.db, req.user!.id, id); // 404 si le dépôt n'est pas visible
    res.json({
      runtimes: await listRuntimes(ctx.db, [id]),
      packages: await listPackageIssues(ctx.db, ctx.config.STALE_PACKAGE_MONTHS, [id]),
      staleMonths: ctx.config.STALE_PACKAGE_MONTHS,
    });
  });

  router.post('/track', async (req, res) => {
    const { ids, isTracked } = z
      .object({ ids: z.array(z.number().int().positive()).min(1).max(500), isTracked: z.boolean() })
      .parse(req.body);
    await requireRepositoriesOwner(ctx.db, req.user!.id, ids);
    for (const id of ids) {
      if (await updateRepository(ctx.db, id, { isTracked }))
        await ctx.jobs.enqueueScan(id, { force: true });
    }
    res.status(204).end();
  });

  router.post('/scan', async (req, res) => {
    // Les projets suivis visibles par l'utilisateur (les siens et ceux partagés avec lui).
    const ids = await ctx
      .db('repositories')
      .whereIn('id', await visibleRepositoryIds(ctx.db, req.user!.id))
      .where({ is_tracked: true })
      .pluck<number[]>('id');
    // Sans « force » : seuls les dépôts dont le code a changé sont relus ;
    // les autres sont simplement re-vérifiés sur OSV.dev.
    for (const id of ids) await ctx.jobs.enqueueScan(id);
    res.status(202).json({ queued: ids.length });
  });

  router.get('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await repositoryAccess(ctx.db, req.user!.id, id);
    res.json({
      ...(await getRepository(ctx.db, id, req.user!.id)),
      scans: await listScanRuns(ctx.db, id),
      manifestFiles: await listManifestFiles(ctx.db, id),
    });
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const changes = z
      .object({ isTracked: z.boolean().optional(), trackedBranch: branchSchema.optional() })
      .parse(req.body);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    if (await updateRepository(ctx.db, id, changes))
      await ctx.jobs.enqueueScan(id, { force: true });
    res.json(await getRepository(ctx.db, id, req.user!.id));
  });

  router.get('/:id/dependencies', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await repositoryAccess(ctx.db, req.user!.id, id);
    const filters = z
      .object({
        search: z.string().trim().max(200).optional(),
        vulnerableOnly: booleanQuery.optional(),
      })
      .parse(req.query);
    res.json(
      await listDependencies(
        ctx.db,
        id,
        filters,
        paginationSchema.parse(req.query),
        sortSchema.parse(req.query),
        ctx.config.STALE_PACKAGE_MONTHS,
      ),
    );
  });

  router.post('/:id/scan', async (req, res) => {
    const { id } = idParam.parse(req.params);
    // Propriétaire ou invité : relancer un scan est permis aux deux.
    await repositoryAccess(ctx.db, req.user!.id, id);
    const repo = await getRepository(ctx.db, id, req.user!.id);
    if (!repo.isTracked) {
      res
        .status(409)
        .json({ error: 'not_tracked', message: 'Suivez ce dépôt avant de le scanner.' });
      return;
    }
    await ctx.jobs.enqueueScan(id, { force: true });
    res.status(202).json({ queued: true });
  });

  router.get('/:id/sbom', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await repositoryAccess(ctx.db, req.user!.id, id);
    const { fileName, document } = await exportSbom(ctx.db, id);
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    res.type('application/vnd.cyclonedx+json').send(JSON.stringify(document, null, 2));
  });

  // --- Partage du projet (propriétaire seulement) ---
  router.get('/:id/shares', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    res.json(await listShares(ctx.db, id));
  });

  router.post('/:id/shares', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const { email } = z.object({ email: z.email() }).parse(req.body);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    await addShare(ctx.db, id, req.user!.id, email);
    res.status(201).json(await listShares(ctx.db, id));
  });

  router.delete('/:id/shares/:userId', async (req, res) => {
    const { id, userId } = idParam
      .extend({ userId: z.coerce.number().int().positive() })
      .parse(req.params);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    await removeShare(ctx.db, id, userId);
    res.status(204).end();
  });

  return router;
}
