/**
 * Protection des routes : seules les requêtes portant un cookie de session valide passent.
 */
import type { Request, RequestHandler, Response } from 'express';
import type { Knex } from 'knex';
import { parseCookies } from '../lib/cookies.js';
import { findSessionUser, type User } from '../modules/auth/auth.service.js';

export const SESSION_COOKIE = 'trackcve_session';

// Ajoute `req.user` au type Request d'Express.
declare module 'express-serve-static-core' {
  interface Request {
    user?: User;
  }
}

/** Lit le jeton de session dans le cookie de la requête. */
export function readSessionToken(req: Request): string | undefined {
  return parseCookies(req.headers.cookie)[SESSION_COOKIE];
}

/**
 * Pose le cookie de session.
 * - HttpOnly : inaccessible au JavaScript de la page (protège contre le vol par XSS) ;
 * - SameSite=Strict : jamais envoyé depuis un autre site (protège contre le CSRF) ;
 * - Secure : seulement en HTTPS (détecté automatiquement, cf. TRUST_PROXY).
 */
export function setSessionCookie(
  req: Request,
  res: Response,
  { token, maxAgeMs }: { token: string; maxAgeMs: number },
): void {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: req.secure,
    path: '/',
    maxAge: maxAgeMs, // durée maximale de la session (réglages système)
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie(SESSION_COOKIE, { path: '/' });
}

/**
 * Refuse (401) toute requête sans session valide ; sinon renseigne `req.user`.
 * Avec un mot de passe temporaire, seul le changement de mot de passe est permis (403),
 * sauf `allowPasswordChange` (route de changement de mot de passe).
 */
export function requireAuth(db: Knex, { allowPasswordChange = false } = {}): RequestHandler {
  return async (req, res, next) => {
    const token = readSessionToken(req);
    const user = token ? await findSessionUser(db, token) : null;
    if (!user) {
      res.status(401).json({ error: 'unauthorized', message: 'Connexion requise.' });
      return;
    }
    if (user.mustChangePassword && !allowPasswordChange) {
      res.status(403).json({
        error: 'password_change_required',
        message: 'Choisissez un nouveau mot de passe pour continuer.',
      });
      return;
    }
    req.user = user;
    next();
  };
}

/** Réservé aux administrateurs (403 sinon). À placer après `requireAuth`. */
export const requireAdmin: RequestHandler = (req, res, next) => {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ error: 'admin_required', message: 'Réservé aux administrateurs.' });
    return;
  }
  next();
};
