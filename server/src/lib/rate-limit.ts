/**
 * Limitation des tentatives ratées (mot de passe, jeton) par adresse IP.
 *
 * Seuls les échecs comptent (réponse 4xx ou 5xx) : plusieurs utilisateurs derrière une même
 * adresse IP ne se bloquent pas entre eux en se connectant normalement.
 */
import { rateLimit } from 'express-rate-limit';
import type { RequestHandler } from 'express';

/** Au plus `limit` échecs par quart d'heure et par adresse IP, puis 429. */
export function failedAttemptsLimiter(limit: number): RequestHandler {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    limit,
    skipSuccessfulRequests: true,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    message: { error: 'too_many_requests', message: 'Trop de tentatives, réessayez plus tard.' },
  });
}
