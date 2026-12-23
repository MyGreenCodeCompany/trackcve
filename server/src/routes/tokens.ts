/**
 * Jetons d'API personnels de l'utilisateur connecté (pour le serveur MCP) :
 * - GET    /api/v1/tokens     : liste (jamais la valeur du jeton)
 * - POST   /api/v1/tokens     : création ; la valeur est renvoyée une seule fois
 * - DELETE /api/v1/tokens/:id : suppression (le jeton cesse aussitôt de fonctionner)
 */
import { Router } from 'express';
import { z } from 'zod';
import { idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import {
  createApiToken,
  deleteApiToken,
  listApiTokens,
} from '../modules/mcp/api-tokens.service.js';

export function createTokensRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    res.json(await listApiTokens(ctx.db, req.user!.id));
  });

  router.post('/', async (req, res) => {
    const input = z
      .object({
        name: z.string().trim().min(1).max(100),
        // Durée de validité en jours ; null = sans expiration (déconseillé).
        expiresInDays: z.number().int().min(1).max(365).nullable().default(90),
      })
      .parse(req.body);
    const created = await createApiToken(ctx.db, req.user!.id, input);
    req.log.info(
      { audit: 'api_token_created', userId: req.user!.id, tokenId: created.id },
      'Jeton d’API créé',
    );
    res.status(201).json(created);
  });

  router.delete('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await deleteApiToken(ctx.db, req.user!.id, id);
    req.log.info(
      { audit: 'api_token_deleted', userId: req.user!.id, tokenId: id },
      'Jeton d’API supprimé',
    );
    res.status(204).end();
  });

  return router;
}
