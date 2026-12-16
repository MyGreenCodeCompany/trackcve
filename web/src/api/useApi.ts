/**
 * Hook de chargement de données : `const { data, error, loading, reload } = useApi<T>('chemin')`.
 * Recharge automatiquement quand le chemin change (ex. filtres dans l'URL).
 * Les données précédentes restent affichées pendant le chargement suivant.
 */
import { useCallback, useEffect, useState } from 'react';
import { api } from './client';
import { locale } from '../i18n';

export function useApi<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  // Requête terminée la plus récente : « chargement » tant qu'elle diffère de la requête demandée.
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const key = `${path}#${version}`;

  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    api
      .get<T>(path)
      .then((result) => {
        if (!cancelled) {
          setData(result);
          setError(null);
          setLoadedKey(`${path}#${version}`);
        }
      })
      .catch((err: Error) => {
        if (!cancelled) {
          setError(err.message);
          setLoadedKey(`${path}#${version}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, version]);

  /** Relance la requête (après une modification). */
  const reload = useCallback(() => setVersion((v) => v + 1), []);
  return { data, error, loading: path !== null && loadedKey !== key, reload };
}

/** Formats de date utilisés dans toute l'interface. */
export const dateTimeFormat = new Intl.DateTimeFormat(locale, {
  dateStyle: 'short',
  timeStyle: 'short',
});
export const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'short' });

export function formatDateTime(value: string | null, fallback = '–'): string {
  return value ? dateTimeFormat.format(new Date(value)) : fallback;
}
