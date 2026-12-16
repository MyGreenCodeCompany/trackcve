/**
 * État d'une liste (filtres, page, tri) gardé dans l'URL : on peut recharger la page,
 * la mettre en favori ou partager le lien sans perdre la vue.
 */
import { useCallback } from 'react';
import { useSearchParams } from 'react-router';

export interface ListState {
  page: number; // à partir de 0 (comme TablePagination)
  pageSize: number;
  sort: string;
  order: 'asc' | 'desc';
}

export function useListParams(
  defaults: { pageSize?: number; sort?: string; order?: 'asc' | 'desc' } = {},
) {
  const [params, setParams] = useSearchParams();

  const list: ListState = {
    page: Math.max(Number(params.get('page') ?? 1) - 1, 0),
    pageSize: Number(params.get('pageSize') ?? defaults.pageSize ?? 25),
    sort: params.get('sort') ?? defaults.sort ?? '',
    order: (params.get('order') as 'asc' | 'desc' | null) ?? defaults.order ?? 'asc',
  };

  /** Modifie des paramètres ; tout changement autre que la page revient à la page 1. */
  const update = useCallback(
    (changes: Record<string, string | number | null | undefined>) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          for (const [key, value] of Object.entries(changes)) {
            if (value === null || value === undefined || value === '') next.delete(key);
            else next.set(key, String(value));
          }
          if (!('page' in changes)) next.delete('page');
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  return {
    params,
    list,
    update,
    /** Paramètres à envoyer à l'API (page à partir de 1). */
    apiParams: {
      page: list.page + 1,
      pageSize: list.pageSize,
      sort: list.sort || undefined,
      order: list.sort ? list.order : undefined,
    },
  };
}
