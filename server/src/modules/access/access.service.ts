/**
 * Qui voit quoi.
 *
 * - Chaque utilisateur voit les projets de SES connexions GitLab (son propre jeton) :
 *   il en est le propriétaire.
 * - Un propriétaire peut partager un projet suivi avec un autre utilisateur : l'invité
 *   le consulte (inventaire, vulnérabilités, SBOM…) et peut relancer un scan, mais ne
 *   change rien (suivi, branche, statut des vulnérabilités, tickets, partages).
 * - Un admin voit la même chose qu'un utilisateur : ses projets et ceux partagés avec lui.
 *   Il gère en plus les comptes et le serveur mail.
 */
import { FORGES } from '../connections/connections.service.js';
import type { Knex } from 'knex';
import { HttpError, notFound } from '../../lib/http-error.js';

export type RepositoryAccess = 'owner' | 'viewer';

/** Identifiants des dépôts visibles : les siens, et les projets suivis partagés avec lui. */
export async function visibleRepositoryIds(db: Knex, userId: number): Promise<number[]> {
  const rows = await db('repositories as r')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .whereNull('r.archived_at')
    .where((q) =>
      q
        .where('c.user_id', userId)
        .orWhere((shared) =>
          shared
            .where('r.is_tracked', true)
            .whereExists(
              db('repository_shares as s')
                .whereRaw('s.repository_id = r.id')
                .where('s.user_id', userId),
            ),
        ),
    )
    .pluck<number[]>('r.id');
  return rows;
}

/** Droit de l'utilisateur sur un dépôt ; 404 s'il ne le voit pas (on ne révèle pas son existence). */
export async function repositoryAccess(
  db: Knex,
  userId: number,
  repositoryId: number,
): Promise<RepositoryAccess> {
  const row = await db('repositories as r')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .where('r.id', repositoryId)
    .whereNull('r.archived_at')
    .first<{ owner_id: number; is_tracked: boolean } | undefined>(
      'c.user_id as owner_id',
      'r.is_tracked',
    );
  if (row?.owner_id === userId) return 'owner';
  if (row?.is_tracked) {
    const share = await db('repository_shares')
      .where({ repository_id: repositoryId, user_id: userId })
      .first();
    if (share) return 'viewer';
  }
  throw notFound('Dépôt introuvable.');
}

/** Refuse (403) si l'utilisateur n'est pas le propriétaire du dépôt. */
export async function requireRepositoryOwner(
  db: Knex,
  userId: number,
  repositoryId: number,
): Promise<void> {
  if ((await repositoryAccess(db, userId, repositoryId)) !== 'owner') throw ownerOnly();
}

/**
 * Comme `requireRepositoryOwner`, pour plusieurs dépôts en une seule requête.
 * Le premier dépôt refusé donne la même réponse (404 s'il est invisible, 403 si partagé).
 */
export async function requireRepositoriesOwner(
  db: Knex,
  userId: number,
  repositoryIds: number[],
): Promise<void> {
  const owned = await db('repositories as r')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .whereIn('r.id', repositoryIds)
    .whereNull('r.archived_at')
    .where('c.user_id', userId)
    .pluck<number[]>('r.id');
  const ownedIds = new Set(owned);
  const refused = repositoryIds.find((id) => !ownedIds.has(id));
  if (refused !== undefined) await requireRepositoryOwner(db, userId, refused);
}

/** Dépôt d'une correspondance, pour vérifier les droits avant d'agir dessus. */
export async function repositoryOfFinding(db: Knex, findingId: number): Promise<number> {
  const row = await db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .where('f.id', findingId)
    .first<{ repository_id: number } | undefined>('d.repository_id');
  if (!row) throw notFound('Correspondance introuvable.');
  return row.repository_id;
}

/** Refuse (404) si la connexion GitLab n'appartient pas à l'utilisateur. */
export async function requireConnectionOwner(
  db: Knex,
  userId: number,
  connectionId: number,
): Promise<void> {
  const row = await db('git_connections')
    .where({ id: connectionId, user_id: userId })
    .whereIn('provider', FORGES)
    .first('id');
  if (!row) throw notFound('Connexion introuvable.');
}

export const ownerOnly = () =>
  new HttpError(
    403,
    'owner_required',
    'Projet partagé en consultation : seul son propriétaire peut faire cette action.',
  );
