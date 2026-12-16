/**
 * Erreur HTTP « attendue » (ressource introuvable, action refusée…).
 *
 * Levée dans un service ou une route, elle est convertie en réponse JSON
 * par le gestionnaire d'erreurs central, avec le code et le message donnés.
 */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Raccourci pour une ressource introuvable. */
export function notFound(message = 'Ressource introuvable.'): HttpError {
  return new HttpError(404, 'not_found', message);
}

/** Raccourci pour une requête invalide. */
export function badRequest(message: string, code = 'bad_request'): HttpError {
  return new HttpError(400, code, message);
}

/** Message lisible d'une erreur quelconque (certaines erreurs réseau n'ont qu'un code). */
export function errorMessage(error: unknown): string {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code;
    const parts = [typeof code === 'string' ? code : null, error.message || null].filter(Boolean);
    return parts.join(' : ') || error.name;
  }
  return String(error);
}
