/**
 * Partage d'un projet : le propriétaire invite un autre utilisateur de TrackCVE par son
 * adresse mail. L'invité voit le projet (consultation) et peut relancer un scan.
 * L'invité reçoit aussi les alertes de ce projet, selon ses propres réglages.
 */
import type { Knex } from 'knex';
import { HttpError, notFound } from '../../lib/http-error.js';

export interface ShareView {
  userId: number;
  email: string;
  createdAt: string;
}

export async function listShares(db: Knex, repositoryId: number): Promise<ShareView[]> {
  const rows = await db('repository_shares as s')
    .join('users as u', 'u.id', 's.user_id')
    .where('s.repository_id', repositoryId)
    .orderBy('u.email')
    .select<{ user_id: number; email: string; created_at: Date }[]>(
      's.user_id',
      'u.email',
      's.created_at',
    );
  return rows.map((row) => ({
    userId: row.user_id,
    email: row.email,
    createdAt: row.created_at.toISOString(),
  }));
}

/** Partage le projet avec le compte de cette adresse (qui doit déjà exister). */
export async function addShare(
  db: Knex,
  repositoryId: number,
  ownerId: number,
  email: string,
): Promise<void> {
  const repo = await db('repositories')
    .where({ id: repositoryId })
    .first<{ is_tracked: boolean } | undefined>('is_tracked');
  if (!repo) throw notFound('Dépôt introuvable.');
  if (!repo.is_tracked) {
    throw new HttpError(409, 'not_tracked', 'Suivez ce projet avant de le partager.');
  }
  const user = await db('users')
    .where({ email: email.toLowerCase() })
    .first<{ id: number } | undefined>('id');
  if (!user) {
    throw new HttpError(
      404,
      'user_not_found',
      "Aucun compte TrackCVE avec cette adresse. Demandez à un administrateur de le créer d'abord.",
    );
  }
  if (user.id === ownerId) {
    throw new HttpError(400, 'self_share', 'Vous êtes déjà le propriétaire de ce projet.');
  }
  await db('repository_shares')
    .insert({ repository_id: repositoryId, user_id: user.id, invited_by: ownerId })
    .onConflict(['repository_id', 'user_id'])
    .ignore();
}

export async function removeShare(db: Knex, repositoryId: number, userId: number): Promise<void> {
  await db('repository_shares').where({ repository_id: repositoryId, user_id: userId }).delete();
}
