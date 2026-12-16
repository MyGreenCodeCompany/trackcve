/**
 * Connexions aux forges (GitLab, GitHub) :
 * - GET    /api/v1/connections                    : liste
 * - POST   /api/v1/connections                    : ajout (le jeton est testé d'abord)
 * - PATCH  /api/v1/connections/:id                : libellé, certificat, nouveau jeton
 * - POST   /api/v1/connections/:id/test           : re-test du jeton et de la joignabilité
 * - POST   /api/v1/connections/:id/sync           : nouvelle découverte des dépôts
 * - DELETE /api/v1/connections/:id                : suppression
 *
 * Chaque utilisateur ne voit et ne gère que SES connexions (son propre jeton).
 */
import { Router } from 'express';
import { z } from 'zod';
import { idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import {
  createConnection,
  deleteConnection,
  FORGES,
  listConnections,
  syncRepositories,
  testConnection,
  updateConnection,
} from '../modules/connections/connections.service.js';
import { requireConnectionOwner } from '../modules/access/access.service.js';

/** Certificat PEM : on vérifie seulement sa forme (il sera validé à la connexion). */
const pemSchema = z
  .string()
  .max(100_000)
  .refine((value) => !value.trim() || value.includes('-----BEGIN CERTIFICATE-----'), {
    message: 'certificat PEM attendu (-----BEGIN CERTIFICATE-----)',
  })
  .nullable()
  .optional();

const createSchema = z
  .object({
    provider: z.enum(FORGES).default('gitlab'),
    label: z.string().trim().min(1).max(100),
    baseUrl: z.url({ protocol: /^https?$/ }).optional(),
    token: z.string().trim().min(10).max(500),
    caCertificate: pemSchema,
  })
  // Sans URL : l'instance publique de la forge.
  .transform((input) => ({
    ...input,
    baseUrl:
      input.baseUrl ?? (input.provider === 'github' ? 'https://github.com' : 'https://gitlab.com'),
  }));

const updateSchema = z.object({
  label: z.string().trim().min(1).max(100).optional(),
  token: z.string().trim().min(10).max(500).optional(),
  caCertificate: pemSchema,
});

export function createConnectionsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await listConnections(ctx.db, req.user!.id));
  });

  // Toutes les routes /:id : la connexion doit appartenir à l'utilisateur (404 sinon).
  router.param('id', (req, _res, next, value) => {
    const id = Number(value);
    if (!Number.isInteger(id) || id <= 0) return next(); // refusé ensuite par la validation
    requireConnectionOwner(ctx.db, req.user!.id, id).then(() => next(), next);
  });

  router.post('/', async (req, res) => {
    const input = createSchema.parse(req.body);
    const { id, check } = await createConnection(ctx, req.user!.id, input);
    res.status(201).json({ id, check });
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const check = await updateConnection(ctx, id, updateSchema.parse(req.body));
    res.json({ check });
  });

  router.post('/:id/test', async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json(await testConnection(ctx, id));
  });

  router.post('/:id/sync', async (req, res) => {
    const { id } = idParam.parse(req.params);
    res.json(await syncRepositories(ctx, id));
  });

  router.delete('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await deleteConnection(ctx.db, id);
    res.status(204).end();
  });

  return router;
}
