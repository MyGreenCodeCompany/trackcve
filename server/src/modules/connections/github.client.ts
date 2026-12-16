/**
 * Client minimal de l'API REST GitHub (github.com ou GitHub Enterprise Server).
 *
 * Mêmes principes que le client GitLab : lecture seule (sauf la création de tickets),
 * fichiers lus via l'API sans cloner, pagination par en-tête Link sans jamais envoyer
 * le jeton à un autre serveur, nouvelles tentatives sur 429 / 5xx et limite de débit.
 *
 * Les dépôts sont adressés par leur identifiant numérique (`/repositories/:id/...`),
 * qui ne change pas quand un dépôt est renommé ou transféré.
 */
import { fetch, type Agent, type Response } from 'undici';
import { createSafeAgent } from '../../lib/safe-http.js';
import {
  describeNetworkError,
  ForgeError,
  nextLink,
  readLimited,
  sleep,
  type ForgeClient,
  type ForgeProject,
  type ForgeTreeEntry,
  type RegistryImage,
} from './forge.js';

export interface GitHubConnectionOptions {
  /** https://github.com, ou l'URL d'une instance GitHub Enterprise Server. */
  baseUrl: string;
  token: string;
  caCertificate?: string | null;
  timeoutMs?: number;
  maxRetries?: number;
}

/** Ce que GitHub dit du jeton utilisé. */
export interface GitHubTokenInfo {
  login: string;
  /** Scopes d'un jeton « classic » ; null pour un jeton à accès précis (fine-grained). */
  scopes: string[] | null;
  expiresAt: string | null;
}

/** URL de l'API : api.github.com pour github.com, /api/v3 pour GitHub Enterprise Server. */
export function githubApiUrl(baseUrl: string): string {
  const url = new URL(baseUrl);
  return url.host === 'github.com' || url.host === 'www.github.com'
    ? 'https://api.github.com'
    : `${url.origin}/api/v3`;
}

/**
 * Date d'expiration de l'en-tête `github-authentication-token-expiration`,
 * ex. « 2026-03-01 12:00:00 UTC » ou « 2026-03-01 12:00:00 +0100 ».
 */
export function parseGitHubExpiration(value: string | null): string | null {
  if (!value) return null;
  const match = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) (UTC|[+-]\d{4})$/.exec(value.trim());
  if (!match) return null;
  const zone = match[3] === 'UTC' ? 'Z' : `${match[3]!.slice(0, 3)}:${match[3]!.slice(3)}`;
  const date = new Date(`${match[1]}T${match[2]}${zone}`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

interface GitHubRepo {
  id: number;
  full_name: string;
  description: string | null;
  default_branch: string | null;
  html_url: string;
  archived: boolean;
  size: number;
}

export class GitHubClient implements ForgeClient {
  private readonly baseUrl: string;
  private readonly apiUrl: string;
  private readonly token: string;
  private readonly dispatcher: Agent;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;

  constructor(options: GitHubConnectionOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiUrl = githubApiUrl(this.baseUrl);
    this.token = options.token;
    this.timeoutMs = options.timeoutMs ?? 30_000;
    this.maxRetries = options.maxRetries ?? 3;
    // Autorité interne éventuelle, et refus des adresses interdites (cf. lib/safe-http).
    this.dispatcher = createSafeAgent(options.caCertificate);
  }

  async close(): Promise<void> {
    await this.dispatcher.close();
  }

  private headers(accept = 'application/vnd.github+json'): Record<string, string> {
    return {
      Authorization: `Bearer ${this.token}`,
      Accept: accept,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'TrackCVE',
    };
  }

  /** GET avec nouvelles tentatives (429, 5xx, limite de débit atteinte). */
  private async get(url: string, accept?: string): Promise<Response> {
    if (!url.startsWith(`${this.apiUrl}/`)) {
      // Sécurité : le jeton n'est jamais envoyé à un autre serveur.
      throw new ForgeError('http', `URL inattendue renvoyée par GitHub : ${url}`);
    }
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await fetch(url, {
          headers: this.headers(accept),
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

      const rateLimited =
        response.status === 429 ||
        (response.status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
      if ((rateLimited || [502, 503, 504].includes(response.status)) && attempt < this.maxRetries) {
        const wait = retryDelay(response, attempt);
        // Au-delà d'une minute d'attente, on abandonne : le prochain scan réessaiera.
        if (wait <= 60_000) {
          await response.body?.cancel();
          await sleep(wait);
          continue;
        }
      }

      if (response.ok) return response;
      await response.body?.cancel();
      if (rateLimited)
        throw new ForgeError('http', 'Limite de requêtes GitHub atteinte, nouvel essai plus tard.');
      switch (response.status) {
        case 401:
          throw new ForgeError(
            'unauthorized',
            'Jeton refusé par GitHub (invalide, expiré ou révoqué).',
            401,
          );
        case 403:
          throw new ForgeError(
            'forbidden',
            'Accès refusé par GitHub : le jeton doit pouvoir lire le contenu des dépôts.',
            403,
          );
        case 404:
          throw new ForgeError('not_found', 'Ressource introuvable sur GitHub.', 404);
        default:
          throw new ForgeError('http', `GitHub a répondu ${response.status}.`, response.status);
      }
    }
  }

  private async getJson<T>(path: string): Promise<T> {
    return (await (await this.get(`${this.apiUrl}${path}`)).json()) as T;
  }

  /** Infos sur le jeton : compte, scopes (jeton classic), date d'expiration. */
  async getTokenInfo(): Promise<GitHubTokenInfo> {
    const response = await this.get(`${this.apiUrl}/user`);
    const user = (await response.json()) as { login: string };
    const scopes = response.headers.get('x-oauth-scopes');
    return {
      login: user.login,
      scopes:
        scopes === null
          ? null
          : scopes
              .split(',')
              .map((s) => s.trim())
              .filter(Boolean),
      expiresAt: parseGitHubExpiration(
        response.headers.get('github-authentication-token-expiration'),
      ),
    };
  }

  /** Dépôts accessibles au compte (personnels, collaborateur, organisations), hors archivés. */
  async *listProjects(): AsyncGenerator<ForgeProject> {
    let url: string | null =
      `${this.apiUrl}/user/repos?per_page=100&sort=full_name&affiliation=owner,collaborator,organization_member`;
    while (url) {
      const response: Response = await this.get(url);
      for (const repo of (await response.json()) as GitHubRepo[]) {
        if (repo.archived) continue;
        yield {
          id: repo.id,
          path_with_namespace: repo.full_name,
          description: repo.description,
          // Un dépôt vide n'a pas encore de branche.
          default_branch: repo.size === 0 ? null : repo.default_branch,
          web_url: repo.html_url,
        };
      }
      url = nextLink(response.headers.get('link'));
    }
  }

  async getBranchHead(projectId: string, branch: string): Promise<string> {
    const result = await this.getJson<{ commit: { sha: string } }>(
      `/repositories/${encodeURIComponent(projectId)}/branches/${encodeURIComponent(branch)}`,
    );
    return result.commit.sha;
  }

  /** Arborescence complète en une requête (GitHub la tronque au-delà de ~100 000 entrées). */
  async *listTree(projectId: string, ref: string): AsyncGenerator<ForgeTreeEntry> {
    const result = await this.getJson<{
      tree: { path: string; type: string }[];
      truncated: boolean;
    }>(
      `/repositories/${encodeURIComponent(projectId)}/git/trees/${encodeURIComponent(ref)}?recursive=1`,
    );
    for (const entry of result.tree) {
      if (entry.type === 'blob' || entry.type === 'tree' || entry.type === 'commit')
        yield { path: entry.path, type: entry.type };
    }
  }

  async getRawFile(
    projectId: string,
    filePath: string,
    ref: string,
    maxBytes: number,
  ): Promise<Buffer> {
    const encodedPath = filePath.split('/').map(encodeURIComponent).join('/');
    const response = await this.get(
      `${this.apiUrl}/repositories/${encodeURIComponent(projectId)}/contents/${encodedPath}?ref=${encodeURIComponent(ref)}`,
      'application/vnd.github.raw+json',
    );
    const declared = Number(response.headers.get('content-length'));
    if (declared > maxBytes) {
      await response.body?.cancel();
      throw new ForgeError('too_large', `${filePath} dépasse ${maxBytes} octets.`);
    }
    return readLimited(response.body, filePath, maxBytes);
  }

  /** Le registre GitHub (ghcr.io) n'est pas analysé : seules les images publiques citées le sont. */
  async listRegistryImages(): Promise<RegistryImage[]> {
    return [];
  }

  /**
   * Crée un ticket. Jeton classic : scope `repo` (ou `public_repo`) ; jeton à accès précis :
   * permission « Issues » en écriture. Pas de nouvelle tentative, pour ne pas créer deux tickets.
   */
  async createIssue(
    projectId: string,
    issue: { title: string; description: string; labels: string[] },
  ): Promise<{ iid: number; web_url: string }> {
    let response: Response;
    try {
      response = await fetch(
        `${this.apiUrl}/repositories/${encodeURIComponent(projectId)}/issues`,
        {
          method: 'POST',
          headers: { ...this.headers(), 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: issue.title,
            body: issue.description,
            labels: issue.labels,
          }),
          dispatcher: this.dispatcher,
          signal: AbortSignal.timeout(this.timeoutMs),
        },
      );
    } catch (error) {
      throw describeNetworkError(error, this.baseUrl);
    }
    if (response.ok) {
      const created = (await response.json()) as { number: number; html_url: string };
      return { iid: created.number, web_url: created.html_url };
    }
    await response.body?.cancel();
    if (response.status === 401)
      throw new ForgeError(
        'unauthorized',
        'Jeton refusé par GitHub (invalide, expiré ou révoqué).',
        401,
      );
    if (response.status === 403 || response.status === 404)
      throw new ForgeError(
        'forbidden',
        'GitHub refuse la création du ticket : le jeton doit avoir le scope repo (jeton classic) ou la permission Issues en écriture (jeton à accès précis).',
        403,
      );
    if (response.status === 410)
      throw new ForgeError('not_found', 'Les tickets sont désactivés sur ce dépôt.', 404);
    throw new ForgeError('http', `GitHub a répondu ${response.status}.`, response.status);
  }
}

/** Attente avant un nouvel essai : Retry-After, sinon la remise à zéro du quota, sinon exponentielle. */
function retryDelay(response: Response, attempt: number): number {
  const retryAfter = Number(response.headers.get('retry-after'));
  if (Number.isFinite(retryAfter) && retryAfter > 0) return retryAfter * 1000;
  const reset = Number(response.headers.get('x-ratelimit-reset'));
  if (response.headers.get('x-ratelimit-remaining') === '0' && reset > 0)
    return Math.max(reset * 1000 - Date.now(), 1000);
  return 2000 * 2 ** attempt;
}
