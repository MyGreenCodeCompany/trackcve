/**
 * Gestion des comptes par les administrateurs (écran « Utilisateurs ») :
 * création, rôle, blocage, réinitialisation du mot de passe.
 *
 * Pas d'inscription libre : un admin crée le compte avec un mot de passe temporaire,
 * affiché une seule fois, qu'il transmet à la personne. Elle doit le changer à sa première
 * connexion. Une réinitialisation fonctionne de la même façon.
 *
 * Garde-fou : il reste toujours au moins un administrateur actif, et un admin ne peut ni
 * se bloquer ni retirer son propre rôle (pas de verrouillage accidentel).
 */
import { randomBytes } from 'node:crypto';
import type { Page, Pagination } from '../../lib/pagination.js';
import type { Knex } from 'knex';
import { HttpError, notFound } from '../../lib/http-error.js';
import { hashPassword } from '../../lib/password.js';
import type { Role } from '../auth/auth.service.js';

export interface UserView {
  id: number;
  email: string;
  role: Role;
  blocked: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  /** Projets suivis dont il est propriétaire (via ses connexions GitLab). */
  ownedProjects: number;
  /** Projets partagés avec lui. */
  sharedProjects: number;
}

/** Mot de passe temporaire lisible (16 caractères, environ 95 bits d'aléa). */
export function temporaryPassword(): string {
  return randomBytes(12).toString('base64url');
}

/** Page de comptes, par adresse. */
export async function listUsers(db: Knex, pagination: Pagination): Promise<Page<UserView>> {
  const [{ count } = { count: '0' }] = await db('users').count<{ count: string }[]>({
    count: '*',
  });
  const rows = await db('users as u')
    .orderBy('u.email')
    .limit(pagination.pageSize)
    .offset((pagination.page - 1) * pagination.pageSize)
    .select<
      {
        id: number;
        email: string;
        role: Role;
        blocked_at: Date | null;
        must_change_password: boolean;
        last_login_at: Date | null;
        created_at: Date;
        owned: string;
        shared: string;
      }[]
    >(
      'u.id',
      'u.email',
      'u.role',
      'u.blocked_at',
      'u.must_change_password',
      'u.last_login_at',
      'u.created_at',
      db.raw(`(select count(*) from repositories r join git_connections c on c.id = r.connection_id
               where c.user_id = u.id and r.is_tracked and r.archived_at is null) as owned`),
      db.raw('(select count(*) from repository_shares s where s.user_id = u.id) as shared'),
    );
  const items = rows.map((row) => ({
    id: row.id,
    email: row.email,
    role: row.role,
    blocked: row.blocked_at !== null,
    mustChangePassword: row.must_change_password,
    lastLoginAt: row.last_login_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    ownedProjects: Number(row.owned),
    sharedProjects: Number(row.shared),
  }));
  return { items, total: Number(count), ...pagination };
}

/** Crée un compte ; renvoie le mot de passe temporaire (affiché une seule fois). */
export async function createUser(
  db: Knex,
  input: { email: string; role: Role },
): Promise<{ id: number; temporaryPassword: string }> {
  const email = input.email.toLowerCase();
  if (await db('users').where({ email }).first('id')) {
    throw new HttpError(409, 'email_taken', 'Un compte existe déjà avec cette adresse.');
  }
  const password = temporaryPassword();
  return db.transaction(async (trx) => {
    const [row] = await trx('users')
      .insert({
        email,
        role: input.role,
        password_hash: await hashPassword(password),
        must_change_password: true,
      })
      .returning<{ id: number }[]>('id');
    // Réglages d'alerte par défaut : les alertes de ses projets partent à son adresse.
    await trx('alert_settings').insert({ user_id: row!.id, recipient_email: email });
    return { id: row!.id, temporaryPassword: password };
  });
}

/** Nombre d'admins actifs (non bloqués), hors `exceptId`. */
async function otherActiveAdmins(db: Knex, exceptId: number): Promise<number> {
  const row = await db('users')
    .where({ role: 'admin' })
    .whereNull('blocked_at')
    .whereNot({ id: exceptId })
    .count<{ count: string }[]>({ count: '*' })
    .first();
  return Number(row?.count ?? 0);
}

/** Change le rôle et/ou bloque / débloque un compte. Bloquer ferme ses sessions. */
export async function updateUser(
  db: Knex,
  actorId: number,
  id: number,
  changes: { role?: Role; blocked?: boolean },
): Promise<void> {
  const user = await db('users').where({ id }).first<{ role: Role } | undefined>('role');
  if (!user) throw notFound('Utilisateur introuvable.');
  if (id === actorId && (changes.blocked || changes.role === 'user')) {
    throw new HttpError(
      400,
      'cannot_change_self',
      'Vous ne pouvez ni bloquer votre propre compte ni retirer votre rôle admin.',
    );
  }
  const losesAdmin = user.role === 'admin' && (changes.role === 'user' || changes.blocked === true);
  if (losesAdmin && (await otherActiveAdmins(db, id)) === 0) {
    throw new HttpError(400, 'last_admin', 'Il doit rester au moins un administrateur actif.');
  }

  const update: Record<string, unknown> = { updated_at: db.fn.now() };
  if (changes.role) update.role = changes.role;
  if (changes.blocked !== undefined) update.blocked_at = changes.blocked ? new Date() : null;
  await db('users').where({ id }).update(update);
  if (changes.blocked) await db('sessions').where({ user_id: id }).delete();
}

/** Nouveau mot de passe temporaire (à changer à la connexion) ; ferme ses sessions. */
export async function resetPassword(db: Knex, id: number): Promise<string> {
  const password = temporaryPassword();
  const updated = await db('users')
    .where({ id })
    .update({
      password_hash: await hashPassword(password),
      must_change_password: true,
      updated_at: db.fn.now(),
    });
  if (!updated) throw notFound('Utilisateur introuvable.');
  await db('sessions').where({ user_id: id }).delete();
  return password;
}
