/**
 * Routes appelées par les serveurs (sans session, hors protection CSRF) :
 * - GET  /api/v1/agent/install.sh  : script d'installation (voir modules/servers/agent-script)
 * - GET  /api/v1/agent/agent.sh    : script d'envoi de l'inventaire
 * - POST /api/v1/agent/inventory   : inventaire des paquets, avec `Authorization: Bearer <jeton>`
 *
 * Un jeton ne permet que d'envoyer l'inventaire de SON serveur : il ne donne accès à rien
 * d'autre dans TrackCVE.
 */
import express, { Router, type Request } from 'express';
import type { AppContext } from '../context.js';
import { HttpError } from '../lib/http-error.js';
import { failedAttemptsLimiter } from '../lib/rate-limit.js';
import { logger } from '../logger.js';
import { agentScript, installScript } from '../modules/servers/agent-script.js';
import { INVENTORY_LIMITS, InventoryError, parseInventory } from '../modules/servers/inventory.js';
import { saveServerInventory, serverForToken } from '../modules/servers/servers.service.js';

/**
 * Adresse de TrackCVE vue depuis les serveurs : APP_PUBLIC_URL si elle est réglée, sinon
 * l'adresse utilisée par le navigateur. Filtrée : elle est recopiée dans un script shell.
 *
 * Sans APP_PUBLIC_URL, derrière un reverse proxy HTTPS, Express voit souvent la requête en
 * HTTP (TRUST_PROXY non activé). On prend alors, dans l'ordre :
 * 1. l'en-tête Origin envoyé par le navigateur, s'il désigne le même hôte ;
 * 2. HTTPS si le proxy l'annonce (X-Forwarded-Proto) : on ne peut que passer de HTTP à
 *    HTTPS, jamais l'inverse, donc l'en-tête ne permet pas d'affaiblir l'adresse.
 */
export function publicBaseUrl(ctx: AppContext, req: Request): string {
  const url = ctx.config.APP_PUBLIC_URL ?? requestBaseUrl(req);
  const clean = url.replace(/\/+$/, '');
  if (!/^https?:\/\/[A-Za-z0-9.\-:[\]]+(\/[A-Za-z0-9._~\-/]*)?$/.test(clean))
    throw new HttpError(400, 'invalid_public_url', 'Adresse publique de TrackCVE invalide.');
  return clean;
}

function requestBaseUrl(req: Request): string {
  const host = req.get('host') ?? 'localhost';
  const origin = req.get('origin');
  if (origin) {
    try {
      const parsed = new URL(origin);
      if (parsed.host === host && /^https?:$/.test(parsed.protocol)) return parsed.origin;
    } catch {
      // Origin illisible : on l'ignore.
    }
  }
  const forwardedProto = req.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  const protocol = forwardedProto === 'https' ? 'https' : req.protocol;
  return `${protocol}://${host}`;
}

export function createAgentRouter(ctx: AppContext): Router {
  const router = Router();

  // Essais de jeton : 20 échecs par quart d'heure et par adresse IP.
  const limiter = failedAttemptsLimiter(20);

  router.get('/install.sh', (req, res) => {
    res.type('text/x-shellscript').send(installScript(publicBaseUrl(ctx, req)));
  });

  router.get('/agent.sh', (req, res) => {
    res.type('text/x-shellscript').send(agentScript(publicBaseUrl(ctx, req)));
  });

  router.post(
    '/inventory',
    limiter,
    express.text({ type: '*/*', limit: INVENTORY_LIMITS.maxBytes }),
    async (req, res) => {
      const token = /^Bearer\s+(\S+)$/.exec(req.get('authorization') ?? '')?.[1];
      const serverId = token ? await serverForToken(ctx.db, token) : null;
      if (!serverId) {
        res
          .status(401)
          .type('text/plain')
          .send('TrackCVE : jeton refusé (serveur supprimé ou jeton remplacé).\n');
        return;
      }
      try {
        const inventory = parseInventory(typeof req.body === 'string' ? req.body : '');
        await saveServerInventory(ctx.db, serverId, inventory);
        await ctx.jobs.enqueueScan(serverId, { force: true });
        logger.info(
          { serverId, packages: inventory.packages.length },
          'Inventaire de serveur reçu',
        );
        res
          .type('text/plain')
          .send(
            `TrackCVE : inventaire reçu (${inventory.osName}, ${inventory.packages.length} paquets). Analyse en cours.\n`,
          );
      } catch (error) {
        if (!(error instanceof InventoryError)) throw error;
        res.status(400).type('text/plain').send(`TrackCVE : ${error.message}\n`);
      }
    },
  );

  return router;
}
