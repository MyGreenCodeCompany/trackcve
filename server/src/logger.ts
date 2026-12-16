/**
 * Logger applicatif (pino), au format JSON structuré.
 *
 * Les chemins listés dans `redact` sont masqués : un jeton ou un mot de passe
 * ne doit jamais apparaître dans les logs.
 */
import { pino } from 'pino';

export const logger = pino({
  // Silencieux pendant les tests pour garder une sortie lisible.
  level: process.env.NODE_ENV === 'test' ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      // Réponse de connexion : le cookie de session ne doit pas finir dans les logs.
      'res.headers["set-cookie"]',
      '*.token',
      '*.password',
      '*.accessToken',
    ],
    censor: '[masqué]',
  },
});
