/**
 * Serveurs : inventaire des paquets système envoyé par un petit script (cron) installé
 * sur chaque serveur, croisé avec les CVE comme un projet.
 *
 * Un serveur est rangé dans `repositories` (kind = 'server') : il profite ainsi de tout
 * l'existant (vulnérabilités, alertes, note, partage, SBOM). Il appartient à une connexion
 * « Serveurs » propre à chaque utilisateur (provider = 'agent', sans jeton GitLab).
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`alter type git_provider add value if not exists 'agent'`);
  await knex.raw(`alter type manifest_kind add value if not exists 'system'`);
  await knex.schema.alterTable('repositories', (t) => {
    t.enu('kind', ['project', 'server'], { useNative: true, enumName: 'repository_kind' })
      .notNullable()
      .defaultTo('project');
    // Empreinte SHA-256 du jeton d'envoi du serveur (le jeton lui-même n'est jamais gardé).
    t.string('agent_token_hash').unique();
    t.string('os_name'); // ex. « Debian GNU/Linux 12 (bookworm) »
    t.string('hostname');
    t.timestamp('last_report_at', { useTz: true });
    t.index(['kind']);
  });
}

export async function down(knex: Knex): Promise<void> {
  // Les valeurs ajoutées aux types énumérés ne peuvent pas être retirées par PostgreSQL :
  // on supprime seulement les serveurs et leurs connexions « Serveurs ».
  await knex('repositories').where('kind', 'server').delete();
  await knex('git_connections').where('provider', 'agent').delete();
  await knex.schema.alterTable('repositories', (t) => {
    t.dropColumn('kind');
    t.dropColumn('agent_token_hash');
    t.dropColumn('os_name');
    t.dropColumn('hostname');
    t.dropColumn('last_report_at');
  });
  await knex.raw('drop type if exists repository_kind');
}
