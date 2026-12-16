/**
 * Client de l'API OSV.dev (https://google.github.io/osv.dev/api/).
 *
 * - `POST /v1/querybatch` : pour une liste de paquets + versions, renvoie les identifiants
 *   des vulnérabilités qui les touchent (OSV fait la comparaison de versions pour nous).
 * - `GET /v1/vulns/{id}` : la fiche complète d'une vulnérabilité.
 */
import { fetch } from 'undici';

/** Paquet à vérifier. */
export interface PackageQuery {
  ecosystem: string;
  name: string;
  version: string;
}

/** Fiche OSV (seuls les champs utilisés par TrackCVE sont typés). */
export interface OsvRecord {
  id: string;
  modified: string;
  published?: string;
  withdrawn?: string;
  aliases?: string[];
  summary?: string;
  details?: string;
  severity?: { type: string; score: string }[];
  affected?: {
    package?: { ecosystem: string; name: string };
    /** Ex. Debian : { urgency: "unimportant" } pour une faille jugée sans impact. */
    ecosystem_specific?: { urgency?: string };
    severity?: { type: string; score: string }[];
    ranges?: {
      type: string;
      events: { introduced?: string; fixed?: string; last_affected?: string }[];
    }[];
  }[];
  references?: { type: string; url: string }[];
  database_specific?: { severity?: string };
}

/** Taille maximale d'un lot accepté par l'API querybatch. */
const BATCH_SIZE = 1000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export class OsvClient {
  constructor(private readonly baseUrl: string = 'https://api.osv.dev') {}

  /** POST/GET avec nouvelles tentatives sur erreur réseau, 429 ou 5xx. */
  private async request<T>(path: string, body?: unknown): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      const lastAttempt = attempt >= 3;
      let response;
      try {
        response = await fetch(`${this.baseUrl}${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: body ? JSON.stringify(body) : undefined,
          signal: AbortSignal.timeout(60_000),
        });
      } catch (error) {
        if (lastAttempt)
          throw new Error(`OSV.dev injoignable : ${(error as Error).message}`, { cause: error });
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (response.ok) return (await response.json()) as T;
      await response.body?.cancel();
      const temporary = response.status === 429 || response.status >= 500;
      if (!temporary || lastAttempt)
        throw new Error(`OSV.dev a répondu ${response.status} sur ${path}`);
      await sleep(1000 * 2 ** attempt);
    }
  }

  /**
   * Renvoie, pour chaque paquet (dans le même ordre), les identifiants des
   * vulnérabilités qui le touchent. Gère le découpage en lots et la pagination.
   */
  async queryBatch(packages: PackageQuery[]): Promise<{ id: string; modified: string }[][]> {
    const results: { id: string; modified: string }[][] = [];
    for (let start = 0; start < packages.length; start += BATCH_SIZE) {
      const chunk = packages.slice(start, start + BATCH_SIZE);
      let pending = chunk.map((pkg, index) => ({
        index,
        pkg,
        pageToken: undefined as string | undefined,
      }));
      const chunkResults = chunk.map(() => [] as { id: string; modified: string }[]);

      // Un paquet très touché peut avoir plusieurs pages : on redemande tant qu'un jeton est renvoyé.
      while (pending.length) {
        const response = await this.request<{
          results: { vulns?: { id: string; modified: string }[]; next_page_token?: string }[];
        }>('/v1/querybatch', {
          queries: pending.map(({ pkg, pageToken }) => ({
            package: { ecosystem: pkg.ecosystem, name: pkg.name },
            version: pkg.version,
            ...(pageToken ? { page_token: pageToken } : {}),
          })),
        });
        const next: typeof pending = [];
        response.results.forEach((result, i) => {
          const item = pending[i]!;
          chunkResults[item.index]!.push(...(result.vulns ?? []));
          if (result.next_page_token) next.push({ ...item, pageToken: result.next_page_token });
        });
        pending = next;
      }
      results.push(...chunkResults);
    }
    return results;
  }

  /** Fiche complète d'une vulnérabilité. */
  getVulnerability(id: string): Promise<OsvRecord> {
    return this.request<OsvRecord>(`/v1/vulns/${encodeURIComponent(id)}`);
  }
}
