/**
 * POST /api/v1/mcp : serveur MCP (transport « Streamable HTTP », sans session).
 *
 * Authentification : en-tête `Authorization: Bearer tcv_pat_…` (jeton personnel créé dans
 * « Mon compte »). Pas de cookie, donc pas de protection CSRF : ce routeur est monté avant.
 * Chaque requête crée un serveur MCP lié au compte du jeton, puis le referme.
 */
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { Router } from 'express';
import type { AppContext } from '../context.js';
import { failedAttemptsLimiter } from '../lib/rate-limit.js';
import { userForApiToken } from '../modules/mcp/api-tokens.service.js';
import { buildMcpServer } from '../modules/mcp/mcp.server.js';

export function createMcpRouter(ctx: AppContext): Router {
  const router = Router();
  // Jetons invalides : 20 échecs par quart d'heure et par adresse IP.
  const limiter = failedAttemptsLimiter(20);

  router.post('/', limiter, async (req, res) => {
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1]?.trim();
    const user = token ? await userForApiToken(ctx.db, token) : null;
    if (!user) {
      res
        .status(401)
        .set('WWW-Authenticate', 'Bearer')
        .json({ error: 'unauthorized', message: 'Jeton TrackCVE manquant, invalide ou expiré.' });
      return;
    }
    const server = buildMcpServer(ctx, user);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, // sans état : chaque requête se suffit
      enableJsonResponse: true,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  });

  // Sans session, pas de flux GET ni de fermeture DELETE.
  router.all('/', (_req, res) => {
    res
      .status(405)
      .set('Allow', 'POST')
      .json({ error: 'method_not_allowed', message: 'POST uniquement.' });
  });

  return router;
}
