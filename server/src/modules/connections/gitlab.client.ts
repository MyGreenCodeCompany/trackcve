/**
 * Client minimal de l'API REST GitLab v4 (gitlab.com ou instance auto-hébergée).
 *
 * Seules des requêtes en lecture sont faites : un jeton avec le scope `read_api` suffit.
 * Les fichiers sont lus via l'API, sans cloner le dépôt.
 *
 * Particularités gérées ici :
 * - certificat d'autorité interne (instance avec un certificat auto-signé) ;
 * - pagination (en-tête `Link`), en vérifiant que l'URL suivante reste sur la même instance,
 *   pour ne jamais envoyer le jeton ailleurs ;
 * - limites de débit (429) et erreurs temporaires (5xx) : nouvelles tentatives avec attente.
 */
import { fetch, type Agent, type Response } from 'undici';
import { createSafeAgent } from '../../lib/safe-http.js';
import {
  describeNetworkError,
  ForgeError as GitLabError,
  nextLink,
  readLimited,
  sleep,
  type ForgeClient,
  type ForgeProject,
  type ForgeTreeEntry,
  type RegistryImage,
} from './forge.js';

/** Alias historiques : les erreurs sont communes aux forges. */
export { ForgeError as GitLabError } from './forge.js';
export type { ForgeErrorKind as GitLabErrorKind } from './forge.js';

export interface GitLabConnectionOptions {
  /** URL de l'instance, ex. https://gitlab.com */
  baseUrl: string;
  token: string;
  /** Certificat PEM de l'autorité interne, si l'instance n'utilise pas un certificat public. */
  caCertificate?: string | null;
  /** Délai maximal d'une requête, en millisecondes. */
  timeoutMs?: number;
  /** Nombre de nouvelles tentatives sur erreur temporaire (0 pour un simple test). */
  maxRetries?: number;
}

export interface GitLabTokenInfo {
  name: string;
  scopes: string[];
  active: boolean;
  revoked: boolean;
  expiresAt: string | null;
}

export type GitLabProject = ForgeProject;
export type GitLabTreeEntry = ForgeTreeEntry;

/** Normalise l'URL d'une instance : sans « / » final ni chemin /api/v4. */
export function normalizeBaseUrl(url: string): string {
  return url
    .trim()
    .replace(/\/+$/, '')
    .replace(/\/api\/v4$/, '');
}

export class GitLabClient implements ForgeClient {
  private readonly baseUrl: string;
  private readonly apiUrl: string;
  private readonly token: string;
  private readonly dispatcher: Agent;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: GitLabConnectionOptions) {
    this.baseUrl = normalizeBaseUrl(options.baseUrl);
    this.apiUrl = `${this.baseUrl}/api/v4`;
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
    // Autorité interne éventuelle, et refus des adresses interdites (cf. lib/safe-http).
    this.dispatcher = createSafeAgent(options.caCertificate);
  }

  /** Libère les connexions ouvertes (à appeler quand le client n'est plus utilisé). */
  async close(): Promise<void> {
    await this.dispatcher.close();
  }

  /**
   * Requête GET brute vers une URL de l'API, avec nouvelles tentatives
   * sur les erreurs temporaires (429, 502, 503, 504).
   */
  private async get(url: string): Promise<Response> {
    if (!url.startsWith(`${this.apiUrl}/`)) {
      // Sécurité : le jeton n'est jamais envoyé à un autre serveur.
      throw new GitLabError('http', `URL inattendue renvoyée par GitLab : ${url}`);
    }
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: { 'PRIVATE-TOKEN': this.token, Accept: 'application/json' },
          dispatcher: this.dispatcher,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (error) {
        if (attempt < this.maxRetries) {
          await sleep(1000 * 2 ** attempt);
          continue;
        }
        throw describeNetworkError(error, this.baseUrl);
      }

      if ([429, 502, 503, 504].includes(response.status) && attempt < this.maxRetries) {
        // GitLab indique parfois combien de secondes attendre.
        const retryAfter = Number(response.headers.get('retry-after'));
        await response.body?.cancel();
        await sleep(
          Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** attempt,
        );
        continue;
      }

      if (response.ok) return response;
      await response.body?.cancel();
      switch (response.status) {
        case 401:
          throw new GitLabError(
            'unauthorized',
            'Jeton refusé par GitLab (invalide, expiré ou révoqué).',
            401,
          );
        case 403:
          throw new GitLabError(
            'forbidden',
            'Accès refusé : le jeton doit avoir le scope read_api.',
            403,
          );
        case 404:
          throw new GitLabError('not_found', 'Ressource introuvable sur GitLab.', 404);
        default:
          throw new GitLabError('http', `GitLab a répondu ${response.status}.`, response.status);
      }
    }
  }

  /** GET d'un chemin de l'API, réponse JSON. */
  private async getJson<T>(
    path: string,
    query: Record<string, string | number | boolean> = {},
  ): Promise<T> {
    const response = await this.get(this.buildUrl(path, query));
    return (await response.json()) as T;
  }

  /** Parcourt toutes les pages d'une liste (en suivant l'en-tête Link). */
  private async *paginate<T>(path: string, query: Record<string, string | number | boolean>) {
    let url: string | null = this.buildUrl(path, { per_page: 100, ...query });
    while (url) {
      const response = await this.get(url);
      const items = (await response.json()) as T[];
      yield* items;
      url = nextLink(response.headers.get('link'));
    }
  }

  private buildUrl(path: string, query: Record<string, string | number | boolean>): string {
    const url = new URL(`${this.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) url.searchParams.set(key, String(value));
    return url.toString();
  }

  /** Informations sur le jeton utilisé (scopes, date d'expiration). */
  async getTokenInfo(): Promise<GitLabTokenInfo> {
    const token = await this.getJson<{
      name: string;
      scopes: string[];
      active: boolean;
      revoked: boolean;
      expires_at: string | null;
    }>('/personal_access_tokens/self');
    return {
      name: token.name,
      scopes: token.scopes,
      active: token.active,
      revoked: token.revoked,
      expiresAt: token.expires_at,
    };
  }

  /** Compte GitLab associé au jeton. */
  async getCurrentUser(): Promise<{ username: string }> {
    return this.getJson<{ username: string }>('/user');
  }

  /** Tous les projets dont le compte est membre (hors projets archivés). */
  listProjects(): AsyncGenerator<GitLabProject> {
    return this.paginate<GitLabProject>('/projects', {
      membership: true,
      archived: false,
      simple: true,
      order_by: 'id',
      sort: 'asc',
    });
  }

  /**
   * Images du registre de conteneurs d'un projet, avec leurs tags.
   * Renvoie une liste vide si le registre est désactivé pour ce projet.
   */
  async listRegistryImages(projectId: string): Promise<RegistryImage[]> {
    try {
      const images: {
        path: string;
        location: string;
        tags?: { name: string; location: string }[];
      }[] = [];
      for await (const image of this.paginate<(typeof images)[number]>(
        `/projects/${encodeURIComponent(projectId)}/registry/repositories`,
        { tags: true },
      )) {
        images.push(image);
      }
      return images.map((image) => ({ ...image, tags: image.tags ?? [] }));
    } catch (error) {
      if (
        error instanceof GitLabError &&
        (error.kind === 'not_found' || error.kind === 'forbidden')
      )
        return [];
      throw error;
    }
  }

  /** SHA du dernier commit d'une branche. */
  async getBranchHead(projectId: string, branch: string): Promise<string> {
    const result = await this.getJson<{ commit: { id: string } }>(
      `/projects/${encodeURIComponent(projectId)}/repository/branches/${encodeURIComponent(branch)}`,
    );
    return result.commit.id;
  }

  /** Arborescence complète du dépôt à un commit donné. */
  listTree(projectId: string, ref: string): AsyncGenerator<GitLabTreeEntry> {
    return this.paginate<GitLabTreeEntry>(
      `/projects/${encodeURIComponent(projectId)}/repository/tree`,
      {
        ref,
        recursive: true,
        pagination: 'keyset',
      },
    );
  }

  /**
   * Contenu brut d'un fichier. Lève une erreur `too_large` au-delà de `maxBytes`
   * (le contenu des dépôts n'est pas fiable : on borne la taille lue).
   */
  async getRawFile(
    projectId: string,
    filePath: string,
    ref: string,
    maxBytes: number,
  ): Promise<Buffer> {
    const url = this.buildUrl(
      `/projects/${encodeURIComponent(projectId)}/repository/files/${encodeURIComponent(filePath)}/raw`,
      { ref },
    );
    const response = await this.get(url);
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) {
      await response.body?.cancel();
      throw new GitLabError('too_large', `${filePath} dépasse ${maxBytes} octets.`);
    }
    return readLimited(response.body, filePath, maxBytes);
  }

  /**
   * Crée un ticket (issue) dans un projet. Seule action d'écriture de TrackCVE :
   * elle demande un jeton avec le scope `api` (le scope `read_api` ne suffit pas).
   * Pas de nouvelle tentative automatique, pour ne jamais créer deux tickets.
   */
  async createIssue(
    projectId: string,
    issue: { title: string; description: string; labels: string[] },
  ): Promise<{ iid: number; web_url: string }> {
    const url = this.buildUrl(`/projects/${encodeURIComponent(projectId)}/issues`, {});
    let response: Response;
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: {
          'PRIVATE-TOKEN': this.token,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...issue, labels: issue.labels.join(',') }),
        dispatcher: this.dispatcher,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw describeNetworkError(error, this.baseUrl);
    }
    if (response.ok) return (await response.json()) as { iid: number; web_url: string };
    await response.body?.cancel();
    if (response.status === 401) {
      throw new GitLabError(
        'unauthorized',
        'Jeton refusé par GitLab (invalide, expiré ou révoqué).',
        401,
      );
    }
    if (response.status === 403) {
      throw new GitLabError(
        'forbidden',
        'GitLab refuse la création du ticket : le jeton doit avoir le scope api, et le compte au moins le rôle Reporter sur le projet.',
        403,
      );
    }
    if (response.status === 404) {
      throw new GitLabError(
        'not_found',
        'Projet introuvable, ou tickets désactivés sur ce projet.',
        404,
      );
    }
    throw new GitLabError('http', `GitLab a répondu ${response.status}.`, response.status);
  }
}
