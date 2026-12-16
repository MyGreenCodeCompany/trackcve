/**
 * Lecture JSON des API publiques (EPSS, KEV, deps.dev, Packagist, endoflife.date),
 * avec délai maximal et nouvelles tentatives sur erreur temporaire.
 */
import { fetch } from 'undici';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Réponse HTTP en erreur définitive (pas de nouvel essai). */
class HttpStatusError extends Error {}

/** Renvoie le JSON de l'URL, ou null si la ressource n'existe pas (404). */
export async function getJson<T>(url: string, timeoutMs = 30_000): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    const lastAttempt = attempt >= 2;
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'TrackCVE' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (response.status === 404) {
        await response.body?.cancel();
        return null;
      }
      if (response.ok) return (await response.json()) as T;
      await response.body?.cancel();
      if ((response.status === 429 || response.status >= 500) && !lastAttempt) {
        await sleep(2000 * 2 ** attempt);
        continue;
      }
      throw new HttpStatusError(`${new URL(url).host} a répondu ${response.status}.`);
    } catch (error) {
      if (lastAttempt || error instanceof HttpStatusError) throw error;
      await sleep(2000 * 2 ** attempt);
    }
  }
}

/** Exécute `task` sur chaque élément, `concurrency` à la fois. */
export async function mapLimit<T>(
  items: T[],
  concurrency: number,
  task: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) await task(items[next++]!);
  });
  await Promise.all(workers);
}
