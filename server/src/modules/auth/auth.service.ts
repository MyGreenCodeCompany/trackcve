/**
 * Comptes et sessions.
 *
 * Le premier compte est créé depuis l'interface au premier lancement : il est administrateur.
 * Les comptes suivants sont créés par un admin (voir modules/users), avec un mot de passe
 * temporaire que l'utilisateur doit changer à sa première connexion.
 *
 * Une session = un jeton aléatoire envoyé dans un cookie `HttpOnly`. Elle se ferme après une
 * période d'inactivité, et au plus tard après une durée maximale (cf. réglages système).
 * En base, on ne garde que son empreinte SHA-256 : une fuite de la base
 * ne permet pas de reprendre une session.
 */
import { createHash, randomBytes } from 'node:crypto';
import type { Knex } from 'knex';
import { HttpError } from '../../lib/http-error.js';
import { hashPassword, verifyPassword } from '../../lib/password.js';
import { DEFAULT_SYSTEM_SETTINGS, getSystemSettings } from '../settings/system-settings.service.js';

/**
 * Durée des sessions : déconnexion après inactivité et durée maximale, réglables par un admin
 * (réglages système). La dernière activité n'est notée qu'une fois par minute au plus,
 * pour ne pas écrire en base à chaque requête.
 */
const ACTIVITY_WRITE_INTERVAL_MS = 60_000;

export type Role = 'admin' | 'user';

export interface User {
  id: number;
  email: string;
  role: Role;
  /** Mot de passe temporaire : l'utilisateur doit le changer avant d'utiliser l'application. */
  mustChangePassword: boolean;
}

interface UserRow {
  id: number;
  email: string;
  role: Role;
  must_change_password: boolean;
  blocked_at: Date | null;
  password_hash: string;
}

const toUser = (row: Pick<UserRow, 'id' | 'email' | 'role' | 'must_change_password'>): User => ({
  id: row.id,
  email: row.email,
  role: row.role,
  mustChangePassword: row.must_change_password,
});

const USER_COLUMNS = ['u.id', 'u.email', 'u.role', 'u.must_change_password'];

/** Empreinte stockée en base pour un jeton de session. */
function sessionId(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * Premier démarrage : crée le compte administrateur par défaut (comme Grafana ou Portainer).
 * Son mot de passe est temporaire : il doit être changé à la première connexion.
 * Ne fait rien si un compte existe déjà. Renvoie vrai si le compte a été créé.
 */
export async function ensureDefaultAdmin(
  db: Knex,
  email: string,
  password: string,
): Promise<boolean> {
  return db.transaction(async (trx) => {
    // Verrou : deux instances démarrées en même temps ne créent pas deux comptes.
    await trx.raw('lock table users in exclusive mode');
    const existing = await trx('users').count<{ count: string }[]>({ count: '*' }).first();
    if (Number(existing?.count ?? 0) > 0) return false;
    const [row] = await trx('users')
      .insert({
        email: email.toLowerCase(),
        password_hash: await hashPassword(password),
        role: 'admin',
        must_change_password: true,
      })
      .returning<{ id: number; email: string }[]>(['id', 'email']);
    await trx('alert_settings').insert({ user_id: row!.id, recipient_email: row!.email });
    return true;
  });
}

/**
 * Vérifie l'adresse et le mot de passe ; renvoie l'utilisateur ou null.
 * Un compte bloqué est refusé (403), seulement si le mot de passe est juste :
 * on ne révèle rien à qui ne le connaît pas.
 */
export async function authenticate(
  db: Knex,
  email: string,
  password: string,
): Promise<User | null> {
  const row = await db('users').where({ email: email.toLowerCase() }).first<UserRow | undefined>();
  if (!row) {
    // On calcule quand même une empreinte : la durée de réponse ne révèle pas si le compte existe.
    await hashPassword(password);
    return null;
  }
  if (!(await verifyPassword(password, row.password_hash))) return null;
  if (row.blocked_at) {
    throw new HttpError(
      403,
      'account_blocked',
      'Ce compte est bloqué. Contactez un administrateur.',
    );
  }
  return toUser(row);
}

/** Note la date de connexion (affichée aux admins). */
export async function recordLogin(db: Knex, userId: number): Promise<void> {
  await db('users').where({ id: userId }).update({ last_login_at: new Date() });
}

/** Ouvre une session ; renvoie le jeton à placer dans le cookie et la durée de vie du cookie. */
export async function createSession(
  db: Knex,
  userId: number,
): Promise<{ token: string; maxAgeMs: number }> {
  const token = randomBytes(32).toString('base64url');
  const { sessionMaxHours } = await getSystemSettings(db);
  const maxAgeMs = sessionMaxHours * 3_600_000;
  await db('sessions').insert({
    id: sessionId(token),
    user_id: userId,
    expires_at: new Date(Date.now() + maxAgeMs),
  });
  // Nettoyage opportuniste des sessions expirées.
  await db('sessions').where('expires_at', '<', new Date()).delete();
  return { token, maxAgeMs };
}

/**
 * Renvoie l'utilisateur d'une session encore valide (compte non bloqué), ou null.
 * Une session est refusée après la période d'inactivité ou la durée maximale en vigueur :
 * un admin qui raccourcit ces durées ferme aussitôt les sessions trop anciennes.
 */
export async function findSessionUser(db: Knex, token: string): Promise<User | null> {
  // Réglages lus dans la même requête (sous-requêtes sur la ligne unique de system_settings).
  const setting = (column: string, fallback: number) =>
    db.raw(`coalesce((select ${column} from system_settings order by id limit 1), ?)`, [fallback]);
  const row = await db('sessions as s')
    .join('users as u', 'u.id', 's.user_id')
    .where('s.id', sessionId(token))
    .andWhere('s.expires_at', '>', new Date())
    .whereRaw('s.last_seen_at > now() - make_interval(mins => ?)', [
      setting('session_idle_minutes', DEFAULT_SYSTEM_SETTINGS.sessionIdleMinutes),
    ])
    .whereRaw('s.created_at > now() - make_interval(hours => ?)', [
      setting('session_max_hours', DEFAULT_SYSTEM_SETTINGS.sessionMaxHours),
    ])
    .whereNull('u.blocked_at')
    .first<(UserRow & { session_id: string; last_seen_at: Date }) | undefined>([
      ...USER_COLUMNS,
      's.id as session_id',
      's.last_seen_at',
    ]);
  if (!row) return null;
  // Activité notée au plus une fois par minute (une écriture par requête serait inutile).
  if (Date.now() - row.last_seen_at.getTime() > ACTIVITY_WRITE_INTERVAL_MS) {
    await db('sessions').where({ id: row.session_id }).update({ last_seen_at: db.fn.now() });
  }
  return toUser(row);
}

/** Ferme une session (déconnexion). */
export async function deleteSession(db: Knex, token: string): Promise<void> {
  await db('sessions')
    .where({ id: sessionId(token) })
    .delete();
}

/**
 * Change le mot de passe (le mot de passe temporaire n'est plus exigé) et ferme toutes les sessions.
 * À la première connexion d'un administrateur (compte par défaut), l'adresse peut aussi changer.
 */
export async function changePassword(
  db: Knex,
  user: User,
  currentPassword: string,
  newPassword: string,
  newEmail?: string,
): Promise<void> {
  if (!(await authenticate(db, user.email, currentPassword))) {
    throw new HttpError(400, 'invalid_password', 'Mot de passe actuel incorrect.');
  }
  const email = newEmail?.toLowerCase();
  const changeEmail =
    email !== undefined && email !== user.email && user.mustChangePassword && user.role === 'admin';
  if (changeEmail && (await db('users').where({ email }).first())) {
    throw new HttpError(409, 'email_taken', 'Cette adresse est déjà utilisée par un autre compte.');
  }
  await db.transaction(async (trx) => {
    await trx('users')
      .where({ id: user.id })
      .update({
        password_hash: await hashPassword(newPassword),
        must_change_password: false,
        ...(changeEmail ? { email } : {}),
        updated_at: trx.fn.now(),
      });
    // Les alertes suivent la nouvelle adresse si elles partaient vers l'ancienne.
    if (changeEmail)
      await trx('alert_settings')
        .where({ user_id: user.id, recipient_email: user.email })
        .update({ recipient_email: email });
  });
  await db('sessions').where({ user_id: user.id }).delete();
}
