/**
 * Serveurs : création (avec jeton d'envoi), réception de l'inventaire, nouveau jeton.
 *
 * Un serveur est un dépôt de type « server » (voir la migration 20261215000000_servers),
 * rattaché à la connexion « Serveurs » de son propriétaire, toujours suivi. Ses paquets
 * sont des dépendances directes de production d'un fichier `system:<écosystème>` :
 * une faille critique part donc en alerte immédiate, comme pour un projet.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { HttpError, notFound } from '../../lib/http-error.js';
import { saveRuntimeUsages } from '../enrichment/runtime-eol.service.js';
import type { RuntimeProduct } from '../enrichment/runtimes.js';
import { buildPurl } from '../scans/purl.js';
import type { ServerInventory } from './inventory.js';

/** Préfixe des jetons d'envoi (repérable dans un fichier ou un dépôt de code). */
const TOKEN_PREFIX = 'tcv_';

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Nouveau jeton : renvoyé une seule fois, seule son empreinte est gardée. */
function newToken(): { token: string; hash: string } {
  const token = TOKEN_PREFIX + randomBytes(24).toString('base64url');
  return { token, hash: hashToken(token) };
}

/** Connexion « Serveurs » de l'utilisateur (créée au premier serveur). */
async function serversConnectionId(db: Knex, userId: number): Promise<number> {
  const existing = await db('git_connections')
    .where({ user_id: userId, provider: 'agent' })
    .first<{ id: number } | undefined>('id');
  if (existing) return existing.id;
  const [row] = await db('git_connections')
    .insert({
      user_id: userId,
      provider: 'agent',
      base_url: '',
      label: 'Serveurs',
      token_encrypted: '',
      status: 'ok',
    })
    .returning<{ id: number }[]>('id');
  return row!.id;
}

/** Crée un serveur ; renvoie son identifiant et son jeton d'envoi (affiché une fois). */
export async function createServer(
  db: Knex,
  userId: number,
  name: string,
): Promise<{ id: number; token: string }> {
  const connectionId = await serversConnectionId(db, userId);
  const duplicate = await db('repositories')
    .where({ connection_id: connectionId, full_name: name })
    .whereNull('archived_at')
    .first('id');
  if (duplicate) throw new HttpError(409, 'name_taken', 'Vous avez déjà un serveur de ce nom.');
  const { token, hash } = newToken();
  const [row] = await db('repositories')
    .insert({
      connection_id: connectionId,
      external_id: randomUUID(),
      full_name: name,
      kind: 'server',
      is_tracked: true,
      agent_token_hash: hash,
      scan_status: 'never',
    })
    .returning<{ id: number }[]>('id');
  return { id: row!.id, token };
}

/** Vérifie qu'un dépôt est bien un serveur (404 sinon). */
export async function requireServer(db: Knex, id: number): Promise<void> {
  const row = await db('repositories').where({ id, kind: 'server' }).first('id');
  if (!row) throw notFound('Serveur introuvable.');
}

/** Remplace le jeton d'un serveur (l'ancien cesse de fonctionner immédiatement). */
export async function regenerateToken(db: Knex, id: number): Promise<string> {
  await requireServer(db, id);
  const { token, hash } = newToken();
  await db('repositories')
    .where({ id })
    .update({ agent_token_hash: hash, updated_at: db.fn.now() });
  return token;
}

export async function deleteServer(db: Knex, id: number): Promise<void> {
  await requireServer(db, id);
  await db('repositories').where({ id }).delete();
}

/** Serveur correspondant à un jeton d'envoi (null si inconnu). */
export async function serverForToken(db: Knex, token: string): Promise<number | null> {
  if (!token.startsWith(TOKEN_PREFIX)) return null;
  const row = await db('repositories as r')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .join('users as u', 'u.id', 'c.user_id')
    .where({ 'r.agent_token_hash': hashToken(token), 'r.kind': 'server' })
    .whereNull('r.archived_at')
    .whereNull('u.blocked_at') // compte bloqué : ses serveurs ne peuvent plus envoyer
    .first<{ id: number } | undefined>('r.id');
  return row?.id ?? null;
}

/**
 * Enregistre l'inventaire reçu : les paquets absents depuis le dernier envoi sont
 * marqués retirés et leurs vulnérabilités ouvertes passent à « corrigée ».
 * La recherche des vulnérabilités est ensuite faite par le job de scan.
 */
export async function saveServerInventory(
  db: Knex,
  serverId: number,
  inventory: ServerInventory,
): Promise<void> {
  const now = new Date();
  const path = `system:${inventory.ecosystem}`;
  await db.transaction(async (trx) => {
    const [manifest] = await trx('manifest_files')
      .insert({
        repository_id: serverId,
        path,
        ecosystem: inventory.ecosystem,
        kind: 'system',
        commit_sha: 'inventaire',
        parsed_at: now,
      })
      .onConflict(['repository_id', 'path'])
      .merge({ parsed_at: now, removed_at: null })
      .returning<{ id: number }[]>('id');

    for (let i = 0; i < inventory.packages.length; i += 500) {
      await trx('dependencies')
        .insert(
          inventory.packages.slice(i, i + 500).map((pkg) => ({
            repository_id: serverId,
            manifest_file_id: manifest!.id,
            ecosystem: inventory.ecosystem,
            name: pkg.name,
            version: pkg.version,
            is_direct: true,
            is_dev: false,
            purl: buildPurl(inventory.ecosystem, pkg.name, pkg.version),
            first_seen_at: now,
            last_seen_at: now,
          })),
        )
        .onConflict(['repository_id', 'manifest_file_id', 'ecosystem', 'name', 'version'])
        .merge({ last_seen_at: now, removed_at: null });
    }

    // Système mis à niveau (ex. Debian 12 → 13) : l'ancien fichier disparaît.
    await trx('manifest_files')
      .where({ repository_id: serverId })
      .whereNull('removed_at')
      .whereNot('path', path)
      .update({ removed_at: now });
    const removed = await trx('dependencies')
      .where({ repository_id: serverId })
      .whereNull('removed_at')
      .andWhere('last_seen_at', '<', now)
      .update({ removed_at: now })
      .returning<{ id: number }[]>('id');
    const removedIds = removed.map((r) => r.id);
    for (let i = 0; i < removedIds.length; i += 1000) {
      await trx('findings')
        .whereIn('dependency_id', removedIds.slice(i, i + 1000))
        .andWhere('status', 'open')
        .update({ status: 'fixed', resolved_at: now });
    }

    await trx('repositories').where({ id: serverId }).update({
      os_name: inventory.osName,
      hostname: inventory.hostname,
      last_report_at: now,
      last_commit_sha: null,
      updated_at: now,
    });
  });

  // Fin de support du système (affichée avec les runtimes, mêmes données endoflife.date).
  await saveRuntimeUsages(
    db,
    serverId,
    inventory.eol
      ? [
          {
            product: inventory.eol.product as RuntimeProduct,
            cycle: inventory.eol.cycle,
            sourcePath: '/etc/os-release',
            declared: inventory.osName,
          },
        ]
      : [],
  );
}
