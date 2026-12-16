/**
 * Serveurs (la liste et le détail passent par /api/v1/repositories?kind=server) :
 * - POST   /api/v1/servers            : ajout ; renvoie le jeton et la commande d'installation
 * - POST   /api/v1/servers/:id/token  : nouveau jeton (l'ancien cesse de fonctionner)
 * - DELETE /api/v1/servers/:id        : suppression (avec son inventaire et ses alertes)
 *
 * Le jeton n'est montré qu'une fois ; seul le propriétaire du serveur agit dessus.
 */
import { Router, type Request } from 'express';
import { z } from 'zod';
import { idParam } from '../lib/validation.js';
import type { AppContext } from '../context.js';
import { requireRepositoryOwner } from '../modules/access/access.service.js';
import {
  createServer,
  deleteServer,
  regenerateToken,
  requireServer,
} from '../modules/servers/servers.service.js';
import { publicBaseUrl } from './agent.js';

export function createServersRouter(ctx: AppContext): Router {
  const router = Router();

  /** Commande à copier-coller sur le serveur (jeton passé en variable, pas dans l'URL). */
  const installCommand = (req: Request, token: string) =>
    `curl -fsSL ${publicBaseUrl(ctx, req)}/api/v1/agent/install.sh | sudo TRACKCVE_TOKEN=${token} sh`;

  router.post('/', async (req, res) => {
    const { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
    const { id, token } = await createServer(ctx.db, req.user!.id, name);
    res.status(201).json({ id, token, installCommand: installCommand(req, token) });
  });

  router.post('/:id/token', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    const token = await regenerateToken(ctx.db, id);
    res.json({ token, installCommand: installCommand(req, token) });
  });

  router.delete('/:id', async (req, res) => {
    const { id } = idParam.parse(req.params);
    await requireRepositoryOwner(ctx.db, req.user!.id, id);
    await requireServer(ctx.db, id);
    await deleteServer(ctx.db, id);
    res.status(204).end();
  });

  return router;
}
