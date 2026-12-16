/**
 * Schémas de validation communs aux routes de l'API.
 */
import { z } from 'zod';

/** Paramètre d'URL `:id` : entier positif. */
export const idParam = z.object({ id: z.coerce.number().int().positive() });

/** Paramètre de requête booléen (`?vulnerableOnly=true`). */
export const booleanQuery = z.enum(['true', 'false']).transform((value) => value === 'true');
