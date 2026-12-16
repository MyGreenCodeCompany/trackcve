import type { RequestHandler } from 'express';

/** Réponse JSON pour une route d'API inexistante. */
export const notFoundHandler: RequestHandler = (req, res) => {
  res
    .status(404)
    .json({ error: 'not_found', message: `Route inconnue : ${req.method} ${req.originalUrl}` });
};
