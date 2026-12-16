/**
 * Compléments du schéma pour le MVP :
 * - sessions de connexion ;
 * - certificat d'autorité et informations du jeton sur les connexions GitLab ;
 * - historique des dépendances (une dépendance disparue est marquée, pas supprimée,
 *   pour garder l'historique des correspondances et ne jamais renvoyer une alerte) ;
 * - journal des scans ;
 * - dates des derniers récapitulatifs envoyés.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  /** Session ouverte après connexion. On ne stocke que l'empreinte SHA-256 du jeton. */
  await knex.schema.createTable('sessions', (t) => {
    t.string('id', 64).primary(); // sha256 hex du jeton envoyé dans le cookie
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.timestamp('expires_at', { useTz: true }).notNullable();
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.index(['expires_at']);
  });

  await knex.schema.alterTable('git_connections', (t) => {
    t.text('ca_certificate'); // certificat PEM de l'autorité interne (public, non chiffré)
    t.specificType('token_scopes', 'text[]').notNullable().defaultTo('{}');
    t.string('username'); // compte GitLab associé au jeton
    t.text('status_message'); // explication lisible du dernier test
    t.timestamp('expiry_warning_sent_at', { useTz: true }); // dernier mail « jeton expiré »
  });

  await knex.schema.alterTable('repositories', (t) => {
    t.text('description');
    t.timestamp('archived_at', { useTz: true }); // projet disparu de GitLab
    t.index(['is_tracked']);
  });

  await knex.schema.alterTable('manifest_files', (t) => {
    t.timestamp('removed_at', { useTz: true });
  });

  await knex.schema.alterTable('dependencies', (t) => {
    t.timestamp('first_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('removed_at', { useTz: true }); // absente du dernier scan
  });
  // Une dépendance = un paquet + une version dans un fichier donné.
  // NULLS NOT DISTINCT : deux versions inconnues (null) du même paquet sont un doublon.
  await knex.raw(`
    create unique index dependencies_natural_key
      on dependencies (repository_id, manifest_file_id, ecosystem, name, version)
      nulls not distinct
  `);

  await knex.schema.alterTable('vulnerabilities', (t) => {
    t.string('cvss_version'); // 3.1, 3.0, 4.0 ou 2.0
  });

  /**
   * Cache des fiches OSV.dev (une fiche par identifiant GHSA-…, PYSEC-…, GO-…).
   * Une fiche n'est re-téléchargée que si sa date de modification change.
   * Plusieurs fiches décrivant la même CVE sont fusionnées dans `vulnerabilities`.
   */
  await knex.schema.createTable('osv_records', (t) => {
    t.string('id').primary();
    t.timestamp('modified', { useTz: true }).notNullable();
    t.jsonb('data').notNullable();
    t.timestamp('fetched_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.schema.alterTable('findings', (t) => {
    t.index(['status']);
    t.index(['vulnerability_id']);
  });

  await knex.schema.alterTable('alert_settings', (t) => {
    t.timestamp('last_daily_digest_at', { useTz: true });
    t.timestamp('last_monthly_digest_at', { useTz: true });
  });

  await knex.schema.alterTable('notifications', (t) => {
    t.string('subject');
    t.string('recipient');
  });

  /** Journal des scans, affiché dans l'écran Projets (observabilité). */
  await knex.schema.createTable('scan_runs', (t) => {
    t.increments('id').primary();
    t.integer('repository_id').notNullable().references('repositories.id').onDelete('CASCADE');
    t.timestamp('started_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('finished_at', { useTz: true });
    t.string('status').notNullable().defaultTo('running'); // running | ok | skipped | error
    t.string('commit_sha');
    t.boolean('inventory_changed').notNullable().defaultTo(false);
    t.integer('files_count');
    t.integer('packages_count');
    t.integer('new_findings_count');
    t.text('error');
    t.index(['repository_id', 'started_at']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('scan_runs');
  await knex.schema.alterTable('notifications', (t) => {
    t.dropColumns('subject', 'recipient');
  });
  await knex.schema.alterTable('alert_settings', (t) => {
    t.dropColumns('last_daily_digest_at', 'last_monthly_digest_at');
  });
  await knex.schema.alterTable('findings', (t) => {
    t.dropIndex(['status']);
    t.dropIndex(['vulnerability_id']);
  });
  await knex.schema.dropTableIfExists('osv_records');
  await knex.schema.alterTable('vulnerabilities', (t) => {
    t.dropColumn('cvss_version');
  });
  await knex.raw('drop index if exists dependencies_natural_key');
  await knex.schema.alterTable('dependencies', (t) => {
    t.dropColumns('first_seen_at', 'last_seen_at', 'removed_at');
  });
  await knex.schema.alterTable('manifest_files', (t) => {
    t.dropColumn('removed_at');
  });
  await knex.schema.alterTable('repositories', (t) => {
    t.dropIndex(['is_tracked']);
    t.dropColumns('description', 'archived_at');
  });
  await knex.schema.alterTable('git_connections', (t) => {
    t.dropColumns(
      'ca_certificate',
      'token_scopes',
      'username',
      'status_message',
      'expiry_warning_sent_at',
    );
  });
  await knex.schema.dropTableIfExists('sessions');
}
