/**
 * Authentification :
 * - GET  /api/v1/auth/status   : utilisateur connecté ?
 * - POST /api/v1/auth/login    : connexion
 * - POST /api/v1/auth/logout   : déconnexion
 * - PUT  /api/v1/auth/password : changement de mot de passe
 */
import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';
import { failedAttemptsLimiter } from '../lib/rate-limit.js';
import {
  clearSessionCookie,
  readSessionToken,
  requireAuth,
  setSessionCookie,
} from '../middlewares/auth.js';
import {
  authenticate,
  changePassword,
  createSession,
  deleteSession,
  findSessionUser,
  recordLogin,
} from '../modules/auth/auth.service.js';

const credentialsSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
});

/** Mot de passe d'au moins 12 caractères (recommandation ANSSI / OWASP). */
const newPasswordSchema = z.string().min(12, 'au moins 12 caractères').max(200);

export function createAuthRouter(db: Knex): Router {
  const router = Router();

  // Connexion et changement de mot de passe : 10 échecs par quart d'heure et par adresse IP
  // (un même compteur : deviner un mot de passe par l'une ou l'autre route revient au même).
  const passwordLimiter = failedAttemptsLimiter(10);

  router.get('/status', async (req, res) => {
    const token = readSessionToken(req);
    const user = token ? await findSessionUser(db, token) : null;
    res.json({ user });
  });

  router.post('/login', passwordLimiter, async (req, res) => {
    const { email, password } = credentialsSchema.parse(req.body);
    const user = await authenticate(db, email, password);
    if (!user) {
      // Journal de sécurité : les échecs répétés signalent une tentative d'intrusion.
      req.log.warn({ audit: 'login_failed', email }, 'Échec de connexion');
      res.status(401).json({ error: 'invalid_credentials', message: 'Identifiants incorrects.' });
      return;
    }
    await recordLogin(db, user.id);
    req.log.info({ audit: 'login', userId: user.id }, 'Connexion');
    setSessionCookie(req, res, await createSession(db, user.id));
    res.json({ user });
  });

  router.post('/logout', async (req, res) => {
    const token = readSessionToken(req);
    if (token) await deleteSession(db, token);
    clearSessionCookie(res);
    res.status(204).end();
  });

  router.put(
    '/password',
    passwordLimiter,
    requireAuth(db, { allowPasswordChange: true }),
    async (req, res) => {
      const body = z
        .object({
          currentPassword: z.string().min(1),
          newPassword: newPasswordSchema,
          email: z.email().optional(), // première connexion du compte administrateur par défaut
        })
        .parse(req.body);
      await changePassword(db, req.user!, body.currentPassword, body.newPassword, body.email);
      req.log.info({ audit: 'password_changed', userId: req.user!.id }, 'Mot de passe changé');
      // Toutes les sessions ont été fermées : on en rouvre une pour l'utilisateur courant.
      setSessionCookie(req, res, await createSession(db, req.user!.id));
      res.status(204).end();
    },
  );

  return router;
}
