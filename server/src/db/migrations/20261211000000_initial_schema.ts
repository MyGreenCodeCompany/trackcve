/**
 * Schéma initial (cf. cahier des besoins, section 9).
 *
 * Toutes les dates sont en `timestamptz` (UTC) ; les secrets sont stockés chiffrés
 * (voir src/lib/crypto.ts), jamais en clair.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('users', (t) => {
    t.increments('id').primary();
    t.string('email').notNullable().unique();
    t.string('password_hash').notNullable();
    t.timestamps(true, true);
  });

  /** Une connexion = un compte GitLab (gitlab.com ou instance auto-hébergée). */
  await knex.schema.createTable('git_connections', (t) => {
    t.increments('id').primary();
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.enu('provider', ['gitlab'], { useNative: true, enumName: 'git_provider' }).notNullable();
    t.string('base_url').notNullable(); // ex. https://gitlab.com ou https://gitlab.mondomaine.fr
    t.string('label').notNullable();
    t.text('token_encrypted').notNullable();
    t.string('token_hint'); // version masquée, pour l'affichage
    t.timestamp('token_expires_at', { useTz: true });
    t.string('status').notNullable().defaultTo('unknown'); // ok | invalid | expired | unreachable
    t.timestamp('last_check_at', { useTz: true });
    t.timestamps(true, true);
  });

  await knex.schema.createTable('repositories', (t) => {
    t.increments('id').primary();
    t.integer('connection_id').notNullable().references('git_connections.id').onDelete('CASCADE');
    t.string('external_id').notNullable(); // id du projet côté GitLab
    t.string('full_name').notNullable(); // ex. groupe/projet
    t.string('web_url');
    t.string('default_branch');
    t.string('tracked_branch');
    t.boolean('is_tracked').notNullable().defaultTo(false);
    t.string('last_commit_sha');
    t.timestamp('last_scan_at', { useTz: true });
    t.string('scan_status').notNullable().defaultTo('never'); // never | queued | running | ok | error
    t.text('scan_error');
    t.timestamps(true, true);
    t.unique(['connection_id', 'external_id']);
  });

  await knex.schema.createTable('manifest_files', (t) => {
    t.increments('id').primary();
    t.integer('repository_id').notNullable().references('repositories.id').onDelete('CASCADE');
    t.string('path').notNullable();
    t.string('ecosystem').notNullable(); // nom d'écosystème OSV : npm, PyPI, Maven…
    t.enu('kind', ['lockfile', 'manifest'], {
      useNative: true,
      enumName: 'manifest_kind',
    }).notNullable();
    t.string('commit_sha').notNullable();
    t.timestamp('parsed_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.unique(['repository_id', 'path']);
  });

  await knex.schema.createTable('dependencies', (t) => {
    t.increments('id').primary();
    t.integer('repository_id').notNullable().references('repositories.id').onDelete('CASCADE');
    t.integer('manifest_file_id').references('manifest_files.id').onDelete('CASCADE');
    t.string('ecosystem').notNullable();
    t.string('name').notNullable();
    t.string('version'); // version exacte si connue (lockfile)
    t.string('version_spec'); // plage déclarée si seul le manifeste est connu
    t.boolean('is_direct').notNullable().defaultTo(true);
    t.boolean('is_dev').notNullable().defaultTo(false);
    t.string('purl'); // Package URL, identifiant compatible CycloneDX
    // Index pour n'interroger OSV qu'une fois par paquet commun à plusieurs dépôts.
    t.index(['ecosystem', 'name', 'version']);
  });

  await knex.schema.createTable('vulnerabilities', (t) => {
    t.string('id').primary(); // ex. GHSA-xxxx-xxxx-xxxx ou CVE-2026-12345
    t.specificType('aliases', 'text[]').notNullable().defaultTo('{}');
    t.text('summary');
    t.decimal('cvss_score', 3, 1);
    t.string('cvss_vector');
    t.string('severity');
    t.timestamp('published_at', { useTz: true });
    t.timestamp('modified_at', { useTz: true });
    t.jsonb('references').notNullable().defaultTo('[]');
    t.string('source').notNullable().defaultTo('osv');
    t.jsonb('raw_json');
    t.timestamps(true, true);
  });

  /** Correspondance « telle dépendance est touchée par telle vulnérabilité ». */
  await knex.schema.createTable('findings', (t) => {
    t.increments('id').primary();
    t.integer('dependency_id').notNullable().references('dependencies.id').onDelete('CASCADE');
    t.string('vulnerability_id').notNullable().references('vulnerabilities.id');
    t.string('fixed_version');
    t.enu('status', ['open', 'ignored', 'fixed'], { useNative: true, enumName: 'finding_status' })
      .notNullable()
      .defaultTo('open');
    t.text('ignore_reason');
    t.timestamp('first_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.timestamp('resolved_at', { useTz: true });
    t.unique(['dependency_id', 'vulnerability_id']); // évite les doublons d'alerte
  });

  await knex.schema.createTable('alert_settings', (t) => {
    t.integer('user_id').primary().references('users.id').onDelete('CASCADE');
    t.string('recipient_email').notNullable();
    t.string('timezone').notNullable().defaultTo('Europe/Paris');
    t.decimal('critical_min_score', 3, 1).notNullable().defaultTo(9.0);
    t.decimal('high_min_score', 3, 1).notNullable().defaultTo(7.0);
    t.string('high_digest_time').notNullable().defaultTo('08:00'); // récap quotidien
    t.integer('monthly_digest_day').notNullable().defaultTo(1);
    t.boolean('immediate_direct_only').notNullable().defaultTo(true);
    t.timestamps(true, true);
  });

  /** Réglages SMTP saisis dans l'interface (mot de passe chiffré). Une seule ligne. */
  await knex.schema.createTable('smtp_settings', (t) => {
    t.increments('id').primary();
    t.string('host').notNullable();
    t.integer('port').notNullable();
    t.enu('secure', ['none', 'starttls', 'tls'], { useNative: true, enumName: 'smtp_secure' })
      .notNullable()
      .defaultTo('starttls');
    t.string('username');
    t.text('password_encrypted');
    t.string('from_address').notNullable();
    t.string('from_name').notNullable().defaultTo('TrackCVE');
    t.timestamp('last_test_at', { useTz: true });
    t.string('last_test_status');
    t.timestamps(true, true);
  });

  await knex.schema.createTable('notifications', (t) => {
    t.increments('id').primary();
    t.enu('level', ['critical', 'high', 'low'], {
      useNative: true,
      enumName: 'alert_level',
    }).notNullable();
    t.string('channel').notNullable().defaultTo('email');
    t.timestamp('sent_at', { useTz: true });
    t.string('status').notNullable().defaultTo('pending'); // pending | sent | error
    t.text('error');
    t.timestamps(true, true);
  });

  /** Lien notification ↔ findings : un mail peut regrouper plusieurs correspondances. */
  await knex.schema.createTable('notification_items', (t) => {
    t.integer('notification_id').notNullable().references('notifications.id').onDelete('CASCADE');
    t.integer('finding_id').notNullable().references('findings.id').onDelete('CASCADE');
    t.enu('level_at_send', null, {
      useNative: true,
      existingType: true,
      enumName: 'alert_level',
    }).notNullable();
    t.decimal('score_at_send', 3, 1);
    t.primary(['notification_id', 'finding_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  for (const table of [
    'notification_items',
    'notifications',
    'smtp_settings',
    'alert_settings',
    'findings',
    'vulnerabilities',
    'dependencies',
    'manifest_files',
    'repositories',
    'git_connections',
    'users',
  ]) {
    await knex.schema.dropTableIfExists(table);
  }
  for (const type of [
    'alert_level',
    'smtp_secure',
    'finding_status',
    'manifest_kind',
    'git_provider',
  ]) {
    await knex.raw(`drop type if exists ${type}`);
  }
}
