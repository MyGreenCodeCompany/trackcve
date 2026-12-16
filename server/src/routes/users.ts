/**
 * Gestion des comptes (administrateurs seulement) :
 * - GET   /api/v1/users                     : liste paginée des comptes
 * - POST  /api/v1/users                     : création (renvoie le mot de passe temporaire)
 * - PATCH /api/v1/users/:id                 : rôle, blocage
 * - POST  /api/v1/users/:id/reset-password  : nouveau mot de passe temporaire
 */
import { Router } from 'express';
import { z } from 'zod';
import { idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import { requireAdmin } from '../middlewares/auth.js';
import { paginationSchema } from '../lib/pagination.js';
import {
  createUser,
  listUsers,
  resetPassword,
  updateUser,
} from '../modules/users/users.service.js';

const roleSchema = z.enum(['admin', 'user']);

export function createUsersRouter(ctx: AppContext): Router {
  const router = Router();

  router.use(requireAdmin);

  router.get('/', async (req, res) => {
    res.json(await listUsers(ctx.db, paginationSchema.parse(req.query)));
  });

  router.post('/', async (req, res) => {
    const input = z.object({ email: z.email(), role: roleSchema.default('user') }).parse(req.body);
    const created = await createUser(ctx.db, input);
    req.log.info(
      { audit: 'user_created', actorId: req.user!.id, userId: created.id, role: input.role },
      'Compte créé',
    );
    res.status(201).json(created);
  });

  router.patch('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const changes = z
      .object({ role: roleSchema.optional(), blocked: z.boolean().optional() })
      .parse(req.body);
    await updateUser(ctx.db, req.user!.id, id, changes);
    req.log.info(
      { audit: 'user_updated', actorId: req.user!.id, userId: id, ...changes },
      'Compte modifié',
    );
    res.status(204).end();
  });

  router.post('/:id/reset-password', async (req, res) => {
    const { id } = idParam.parse(req.params);
    const temporaryPassword = await resetPassword(ctx.db, id);
    req.log.info(
      { audit: 'password_reset', actorId: req.user!.id, userId: id },
      'Mot de passe réinitialisé',
    );
    res.json({ temporaryPassword });
  });

  return router;
}
