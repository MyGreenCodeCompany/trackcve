/**
 * Pagination des listes de l'API : `?page=1&pageSize=50`.
 */
import { z } from 'zod';

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export type Pagination = z.infer<typeof paginationSchema>;

/** Réponse paginée renvoyée par l'API. */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Tri des listes de l'API : `?sort=nom&order=asc|desc`. */
export const sortSchema = z.object({
  sort: z.string().trim().max(50).optional(),
  order: z.enum(['asc', 'desc']).default('asc'),
});

export type Sort = z.infer<typeof sortSchema>;

/**
 * Construit la clause ORDER BY d'une liste.
 * `columns` associe chaque nom de tri accepté à une expression SQL **écrite dans le code** :
 * la valeur reçue sert seulement de clé, elle n'est jamais insérée dans la requête.
 * Un tri inconnu donne l'ordre par défaut ; `fallback` départage les égalités.
 */
export function orderByClause(
  sort: Sort,
  columns: Record<string, string>,
  fallback: string,
): string {
  // Object.hasOwn : « toString » ou « __proto__ » ne doivent pas désigner une propriété héritée.
  const column = sort.sort && Object.hasOwn(columns, sort.sort) ? columns[sort.sort] : undefined;
  if (!column) return fallback;
  return `${column} ${sort.order === 'desc' ? 'desc' : 'asc'} nulls last, ${fallback}`;
}
