/**
 * Jetons d'API personnels (pour le serveur MCP).
 *
 * Un jeton agit avec les droits de son propriétaire : mêmes projets visibles, mêmes actions
 * permises. Il est affiché une seule fois ; seule son empreinte SHA-256 est gardée.
 * Un compte bloqué, ou un jeton expiré ou supprimé, est refusé.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import { notFound } from '../../lib/http-error.js';
import type { Role, User } from '../auth/auth.service.js';

const TOKEN_PREFIX = 'tcv_pat_';
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export interface ApiTokenView {
  id: number;
  name: string;
  tokenHint: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

/** Crée un jeton ; renvoie sa valeur (à montrer une seule fois). */
export async function createApiToken(
  db: Knex,
  userId: number,
  input: { name: string; expiresInDays: number | null },
): Promise<{ id: number; token: string }> {
  const token = TOKEN_PREFIX + randomBytes(24).toString('base64url');
  const [row] = await db('api_tokens')
    .insert({
      user_id: userId,
      name: input.name,
      token_hash: hashToken(token),
      token_hint: `${token.slice(0, TOKEN_PREFIX.length + 4)}…`,
      expires_at: input.expiresInDays
        ? new Date(Date.now() + input.expiresInDays * 86_400_000)
        : null,
    })
    .returning<{ id: number }[]>('id');
  return { id: row!.id, token };
}

export async function listApiTokens(db: Knex, userId: number): Promise<ApiTokenView[]> {
  const rows = await db('api_tokens')
    .where({ user_id: userId })
    .orderBy('created_at', 'desc')
    .select<
      {
        id: number;
        name: string;
        token_hint: string;
        expires_at: Date | null;
        last_used_at: Date | null;
        created_at: Date;
      }[]
    >('id', 'name', 'token_hint', 'expires_at', 'last_used_at', 'created_at');
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    tokenHint: row.token_hint,
    expiresAt: row.expires_at?.toISOString() ?? null,
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
  }));
}

/** Supprime un jeton de l'utilisateur (il cesse aussitôt de fonctionner). */
export async function deleteApiToken(db: Knex, userId: number, id: number): Promise<void> {
  const deleted = await db('api_tokens').where({ id, user_id: userId }).delete();
  if (!deleted) throw notFound('Jeton introuvable.');
}

/**
 * Compte associé à un jeton valide (non expiré, compte non bloqué), ou null.
 * Un compte dont le mot de passe a été réinitialisé par un admin (mot de passe temporaire)
 * voit aussi ses jetons suspendus jusqu'au changement de mot de passe, comme ses sessions :
 * si la réinitialisation suit une compromission, un jeton volé cesse de fonctionner.
 */
export async function userForApiToken(db: Knex, token: string): Promise<User | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const row = await db('api_tokens as t')
    .join('users as u', 'u.id', 't.user_id')
    .where('t.token_hash', hashToken(token))
    .whereNull('u.blocked_at')
    .where('u.must_change_password', false)
    .where((q) => q.whereNull('t.expires_at').orWhere('t.expires_at', '>', new Date()))
    .first<
      | { token_id: number; id: number; email: string; role: Role; must_change_password: boolean }
      | undefined
    >('t.id as token_id', 'u.id', 'u.email', 'u.role', 'u.must_change_password');
  if (!row) return null;
  await db('api_tokens').where({ id: row.token_id }).update({ last_used_at: new Date() });
  return {
    id: row.id,
    email: row.email,
    role: row.role,
    mustChangePassword: row.must_change_password,
  };
}
