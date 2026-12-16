/**
 * Connexions aux forges (GitLab, GitHub) : ajout, test, rotation du jeton, suppression,
 * et découverte des dépôts accessibles.
 *
 * Le jeton est chiffré (AES-256-GCM) avant d'être stocké et n'est jamais renvoyé
 * au navigateur : l'interface n'en voit qu'une version masquée (ex. « glpat-…abcd »).
 */
import type { Knex } from 'knex';
import type { AppContext } from '../../context.js';
import { decryptSecret, encryptSecret, maskSecret } from '../../lib/crypto.js';
import { HttpError, notFound } from '../../lib/http-error.js';
import { ForgeError } from './forge.js';
import { GitHubClient } from './github.client.js';
import { GitLabClient, normalizeBaseUrl } from './gitlab.client.js';

/** Forges gérées (la connexion « agent » des serveurs n'en est pas une). */
export const FORGES = ['gitlab', 'github'] as const;
export type Forge = (typeof FORGES)[number];

/** Résultat d'un test de jeton. */
export type ConnectionStatus =
  | 'ok'
  | 'invalid' // jeton refusé
  | 'expired'
  | 'insufficient_scope'
  | 'unreachable'; // réseau, DNS, certificat…

/** Une connexion telle qu'envoyée au frontend (sans le jeton). */
export interface ConnectionView {
  id: number;
  provider: Forge;
  label: string;
  baseUrl: string;
  tokenHint: string | null;
  tokenScopes: string[];
  tokenExpiresAt: string | null;
  username: string | null;
  hasCaCertificate: boolean;
  status: string;
  statusMessage: string | null;
  lastCheckAt: string | null;
  repositoriesCount: number;
  trackedCount: number;
}

/** Ligne de la table git_connections. */
export interface ConnectionRow {
  id: number;
  provider: Forge;
  user_id: number;
  label: string;
  base_url: string;
  token_encrypted: string;
  token_hint: string | null;
  token_scopes: string[];
  token_expires_at: Date | null;
  username: string | null;
  ca_certificate: string | null;
  status: string;
  status_message: string | null;
  last_check_at: Date | null;
  expiry_warning_sent_at: Date | null;
}

/** Nombre de jours avant expiration à partir duquel on prévient l'utilisateur. */
export const EXPIRY_WARNING_DAYS = 14;

export interface TokenCheck {
  status: ConnectionStatus;
  message: string;
  scopes: string[];
  expiresAt: Date | null;
  username: string | null;
}

interface ClientOptions {
  baseUrl: string;
  token: string;
  caCertificate?: string | null;
  maxRetries?: number;
}

/** Client de la bonne forge. */
function newClient(provider: Forge, options: ClientOptions): GitLabClient | GitHubClient {
  return provider === 'github' ? new GitHubClient(options) : new GitLabClient(options);
}

/** Crée un client pour une connexion enregistrée (déchiffre le jeton). */
export function clientFor(
  ctx: AppContext,
  row: ConnectionRow,
  options: { maxRetries?: number } = {},
): GitLabClient | GitHubClient {
  return newClient(row.provider, {
    baseUrl: row.base_url,
    token: decryptSecret(row.token_encrypted, ctx.config.APP_ENCRYPTION_KEY),
    caCertificate: row.ca_certificate,
    ...options,
  });
}

/**
 * Teste un jeton : instance joignable, jeton valide, droits suffisants, date d'expiration.
 * Ne lève jamais d'erreur : le résultat décrit le problème rencontré.
 */
export async function checkToken(client: GitLabClient | GitHubClient): Promise<TokenCheck> {
  try {
    return client instanceof GitHubClient
      ? await checkGitHubToken(client)
      : await checkGitLabToken(client);
  } catch (error) {
    if (!(error instanceof ForgeError)) throw error;
    const status: ConnectionStatus =
      error.kind === 'unauthorized'
        ? 'invalid'
        : error.kind === 'forbidden'
          ? 'insufficient_scope'
          : 'unreachable';
    return { status, message: error.message, scopes: [], expiresAt: null, username: null };
  }
}

/** Remarque sur l'expiration du jeton (aucune, proche), ou null. */
function expiryNote(expiresAt: Date | null): string | null {
  if (!expiresAt) return 'Le jeton n’a pas de date d’expiration.';
  const days = Math.ceil((expiresAt.getTime() - Date.now()) / 86_400_000);
  return days <= EXPIRY_WARNING_DAYS ? `Le jeton expire dans ${days} jour(s).` : null;
}

/** GitHub : compte, scopes (jeton classic) ou accès précis, expiration. */
async function checkGitHubToken(client: GitHubClient): Promise<TokenCheck> {
  const info = await client.getTokenInfo();
  const expiresAt = info.expiresAt ? new Date(info.expiresAt) : null;
  const notes: string[] = [];
  if (info.scopes === null) {
    notes.push(
      'Jeton à accès précis : il doit avoir Contents et Metadata en lecture (et Issues en écriture pour créer des tickets).',
    );
  } else if (info.scopes.includes('repo')) {
    notes.push(
      'Scope « repo » : il donne aussi l’écriture sur vos dépôts. Un jeton à accès précis en lecture seule est plus sûr.',
    );
  } else {
    notes.push('Sans le scope « repo », seuls les dépôts publics sont lus.');
  }
  const expiry = expiryNote(expiresAt);
  if (expiry) notes.push(expiry);
  return {
    status: 'ok',
    message: [`Connecté en tant que ${info.login}.`, ...notes].join(' '),
    scopes: info.scopes ?? [],
    expiresAt,
    username: info.login,
  };
}

async function checkGitLabToken(client: GitLabClient): Promise<TokenCheck> {
  {
    const token = await client.getTokenInfo();
    const expiresAt = token.expiresAt ? new Date(token.expiresAt) : null;
    const base = { scopes: token.scopes, expiresAt, username: null };

    if (token.revoked || !token.active) {
      const expired = expiresAt !== null && expiresAt.getTime() < Date.now();
      return expired
        ? { ...base, status: 'expired', message: 'Le jeton a expiré.' }
        : { ...base, status: 'invalid', message: 'Le jeton a été révoqué.' };
    }
    if (!token.scopes.includes('read_api') && !token.scopes.includes('api')) {
      return {
        ...base,
        status: 'insufficient_scope',
        message: `Scope read_api manquant (scopes du jeton : ${token.scopes.join(', ') || 'aucun'}).`,
      };
    }

    const user = await client.getCurrentUser();
    const notes: string[] = [];
    if (token.scopes.includes('api')) {
      notes.push(
        'Scope « api » : la création de tickets est possible, mais le jeton a aussi tous les droits d’écriture. Sans besoin de tickets, préférez read_api.',
      );
    }
    const expiry = expiryNote(expiresAt);
    if (expiry) notes.push(expiry);
    return {
      ...base,
      username: user.username,
      status: 'ok',
      message: [`Connecté en tant que ${user.username}.`, ...notes].join(' '),
    };
  }
}

/** Champs de la table mis à jour après un test de jeton. */
function checkColumns(check: TokenCheck) {
  return {
    status: check.status,
    status_message: check.message,
    token_scopes: check.scopes,
    token_expires_at: check.expiresAt,
    username: check.username,
    last_check_at: new Date(),
  };
}

/** Connexions de l'utilisateur, avec le nombre de dépôts découverts et suivis. */
export async function listConnections(db: Knex, userId: number): Promise<ConnectionView[]> {
  const rows = await db('git_connections as c')
    .where('c.user_id', userId)
    .whereIn('c.provider', FORGES) // la connexion « Serveurs » n'est pas une forge
    .leftJoin('repositories as r', function () {
      this.on('r.connection_id', 'c.id').andOnNull('r.archived_at');
    })
    .groupBy('c.id')
    .orderBy('c.id')
    .select<(ConnectionRow & { repositories_count: string; tracked_count: string })[]>(
      'c.*',
      db.raw('count(r.id) as repositories_count'),
      db.raw('count(r.id) filter (where r.is_tracked) as tracked_count'),
    );
  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    label: row.label,
    baseUrl: row.base_url,
    tokenHint: row.token_hint,
    tokenScopes: row.token_scopes,
    tokenExpiresAt: row.token_expires_at?.toISOString() ?? null,
    username: row.username,
    hasCaCertificate: Boolean(row.ca_certificate),
    status: row.status,
    statusMessage: row.status_message,
    lastCheckAt: row.last_check_at?.toISOString() ?? null,
    repositoriesCount: Number(row.repositories_count),
    trackedCount: Number(row.tracked_count),
  }));
}

export async function getConnectionRow(db: Knex, id: number): Promise<ConnectionRow> {
  const row = await db('git_connections').where({ id }).first<ConnectionRow | undefined>();
  if (!row) throw notFound('Connexion introuvable.');
  return row;
}

export interface ConnectionInput {
  provider: Forge;
  label: string;
  baseUrl: string;
  token: string;
  caCertificate?: string | null;
}

/**
 * Ajoute une connexion. Le jeton est testé d'abord : une connexion inutilisable
 * est refusée avec l'explication du problème. Les dépôts sont ensuite découverts.
 */
export async function createConnection(
  ctx: AppContext,
  userId: number,
  input: ConnectionInput,
): Promise<{ id: number; check: TokenCheck }> {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const client = newClient(input.provider, {
    baseUrl,
    token: input.token,
    caCertificate: input.caCertificate,
    maxRetries: 0,
  });
  try {
    const check = await checkToken(client);
    if (check.status !== 'ok')
      throw new HttpError(422, `connection_${check.status}`, check.message);

    const [row] = await ctx
      .db('git_connections')
      .insert({
        user_id: userId,
        provider: input.provider,
        label: input.label,
        base_url: baseUrl,
        token_encrypted: encryptSecret(input.token, ctx.config.APP_ENCRYPTION_KEY),
        token_hint: maskSecret(input.token),
        ca_certificate: input.caCertificate?.trim() || null,
        ...checkColumns(check),
      })
      .returning<{ id: number }[]>('id');
    await syncRepositories(ctx, row!.id);
    return { id: row!.id, check };
  } finally {
    await client.close();
  }
}

/** Re-teste une connexion enregistrée et met à jour son statut. */
export async function testConnection(ctx: AppContext, id: number): Promise<TokenCheck> {
  const row = await getConnectionRow(ctx.db, id);
  const client = clientFor(ctx, row, { maxRetries: 0 });
  try {
    const check = await checkToken(client);
    await ctx
      .db('git_connections')
      .where({ id })
      .update({ ...checkColumns(check), updated_at: ctx.db.fn.now() });
    return check;
  } finally {
    await client.close();
  }
}

/**
 * Modifie une connexion : libellé, certificat, ou rotation du jeton.
 * Les dépôts suivis sont conservés. L'URL de l'instance ne change pas
 * (les identifiants de projets en dépendent).
 */
export async function updateConnection(
  ctx: AppContext,
  id: number,
  input: { label?: string; token?: string; caCertificate?: string | null },
): Promise<TokenCheck | null> {
  const row = await getConnectionRow(ctx.db, id);
  const changes: Record<string, unknown> = { updated_at: ctx.db.fn.now() };
  if (input.label !== undefined) changes.label = input.label;
  if (input.caCertificate !== undefined)
    changes.ca_certificate = input.caCertificate?.trim() || null;

  let check: TokenCheck | null = null;
  if (input.token || input.caCertificate !== undefined) {
    const token = input.token ?? decryptSecret(row.token_encrypted, ctx.config.APP_ENCRYPTION_KEY);
    const caCertificate =
      input.caCertificate !== undefined ? input.caCertificate : row.ca_certificate;
    const client = newClient(row.provider, {
      baseUrl: row.base_url,
      token,
      caCertificate,
      maxRetries: 0,
    });
    try {
      check = await checkToken(client);
    } finally {
      await client.close();
    }
    if (input.token) {
      if (check.status !== 'ok')
        throw new HttpError(422, `connection_${check.status}`, check.message);
      changes.token_encrypted = encryptSecret(input.token, ctx.config.APP_ENCRYPTION_KEY);
      changes.token_hint = maskSecret(input.token);
      changes.expiry_warning_sent_at = null; // nouveau jeton : nouvel avertissement possible
    }
    Object.assign(changes, checkColumns(check));
  }
  await ctx.db('git_connections').where({ id }).update(changes);
  return check;
}

/** Supprime une connexion et tout ce qui en dépend (dépôts, inventaires, correspondances). */
export async function deleteConnection(db: Knex, id: number): Promise<void> {
  const deleted = await db('git_connections').where({ id }).delete();
  if (!deleted) throw notFound('Connexion introuvable.');
}

/**
 * Découvre les dépôts accessibles avec le jeton et met à jour la table `repositories`.
 * Les nouveaux dépôts ne sont pas suivis par défaut : l'utilisateur choisit lesquels suivre.
 * Un dépôt qui n'est plus accessible est marqué archivé (son historique est conservé).
 */
export async function syncRepositories(
  ctx: AppContext,
  connectionId: number,
): Promise<{ total: number; added: number }> {
  const row = await getConnectionRow(ctx.db, connectionId);
  const client = clientFor(ctx, row);
  const known = new Set(
    await ctx
      .db('repositories')
      .where({ connection_id: connectionId })
      .pluck<string[]>('external_id'),
  );
  const seen: string[] = [];
  let added = 0;
  try {
    for await (const project of client.listProjects()) {
      const externalId = String(project.id);
      seen.push(externalId);
      if (!known.has(externalId)) added++;
      await ctx
        .db('repositories')
        .insert({
          connection_id: connectionId,
          external_id: externalId,
          full_name: project.path_with_namespace,
          description: project.description,
          web_url: project.web_url,
          default_branch: project.default_branch,
        })
        .onConflict(['connection_id', 'external_id'])
        .merge({
          full_name: project.path_with_namespace,
          description: project.description,
          web_url: project.web_url,
          default_branch: project.default_branch,
          archived_at: null,
          updated_at: ctx.db.fn.now(),
        });
    }
  } finally {
    await client.close();
  }

  await ctx
    .db('repositories')
    .where({ connection_id: connectionId })
    .whereNull('archived_at')
    .modify((query) => {
      if (seen.length) query.whereNotIn('external_id', seen);
    })
    .update({ archived_at: ctx.db.fn.now(), is_tracked: false });

  return { total: seen.length, added };
}
