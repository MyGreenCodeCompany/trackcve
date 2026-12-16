/**
 * Protection CSRF (falsification de requête inter-sites).
 *
 * Deux protections se cumulent :
 * 1. le cookie de session est `SameSite=Strict` : le navigateur ne l'envoie jamais
 *    depuis un autre site ;
 * 2. toute requête qui modifie quelque chose doit porter l'en-tête
 *    `X-Requested-With: TrackCVE`. Un autre site ne peut pas ajouter cet en-tête
 *    sans l'autorisation CORS du serveur, que TrackCVE ne donne jamais.
 */
import type { RequestHandler } from 'express';

export const CSRF_HEADER = 'x-requested-with';
export const CSRF_HEADER_VALUE = 'TrackCVE';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const csrfProtection: RequestHandler = (req, res, next) => {
  if (SAFE_METHODS.has(req.method) || req.get(CSRF_HEADER) === CSRF_HEADER_VALUE) {
    next();
    return;
  }
  res.status(403).json({ error: 'csrf', message: 'En-tête X-Requested-With manquant.' });
};
