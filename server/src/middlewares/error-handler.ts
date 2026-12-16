/**
 * Gestionnaire d'erreurs centralisé.
 *
 * Express 5 transmet automatiquement ici les erreurs levées dans les routes
 * asynchrones. Le détail technique est journalisé, mais jamais renvoyé au client.
 */
import type { ErrorRequestHandler } from 'express';
import { ZodError } from 'zod';
import { HttpError } from '../lib/http-error.js';

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'validation_error',
      message: err.issues.map((issue) => `${issue.path.join('.')} : ${issue.message}`).join(' ; '),
      issues: err.issues,
    });
    return;
  }

  // Erreur prévue (404, 409…) : son message est destiné à l'utilisateur.
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message });
    return;
  }

  // Corps JSON illisible envoyé par le client.
  if (err instanceof SyntaxError && 'status' in err && err.status === 400) {
    res.status(400).json({ error: 'invalid_json', message: 'Corps JSON invalide.' });
    return;
  }

  req.log.error({ err }, 'Erreur non gérée');
  res.status(500).json({ error: 'internal_error', message: 'Une erreur interne est survenue.' });
};
