/**
 * Priorisation et santé des dépendances :
 * - EPSS (probabilité d'exploitation, FIRST.org) et catalogue KEV (failles exploitées, CISA) ;
 * - ticket GitLab créé depuis une vulnérabilité ;
 * - paquets dépréciés ou sans nouvelle version depuis longtemps (deps.dev, Packagist) ;
 * - versions de runtimes utilisées par les projets et leur fin de support (endoflife.date).
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  /** Copie locale du catalogue KEV de la CISA (rafraîchie chaque jour). */
  await knex.schema.createTable('kev_entries', (t) => {
    t.string('cve_id').primary();
    t.date('date_added').notNullable();
    t.date('due_date');
    t.boolean('known_ransomware').notNullable().defaultTo(false);
    t.text('name');
  });

  await knex.schema.alterTable('vulnerabilities', (t) => {
    t.decimal('epss_score', 6, 5); // probabilité d'exploitation dans les 30 jours (0 à 1)
    t.decimal('epss_percentile', 6, 5);
    t.timestamp('epss_checked_at', { useTz: true });
    t.date('kev_added_at'); // non nul = présente dans le catalogue KEV
    t.date('kev_due_date');
    t.boolean('kev_ransomware').notNullable().defaultTo(false);
    t.index(['kev_added_at']);
  });

  await knex.schema.alterTable('findings', (t) => {
    t.text('issue_url'); // ticket GitLab créé pour cette vulnérabilité dans ce projet
  });

  /** État d'un paquet sur son registre (une ligne par paquet, partagée par les projets). */
  await knex.schema.createTable('package_health', (t) => {
    t.string('ecosystem').notNullable();
    t.string('name').notNullable();
    t.string('latest_version');
    t.timestamp('latest_published_at', { useTz: true });
    t.boolean('is_deprecated').notNullable().defaultTo(false);
    t.text('deprecated_reason');
    t.timestamp('checked_at', { useTz: true }).notNullable();
    t.primary(['ecosystem', 'name']);
  });

  /** Versions de runtimes (Node.js, Python, PHP…) déclarées dans un dépôt. */
  await knex.schema.createTable('runtime_usages', (t) => {
    t.increments('id').primary();
    t.integer('repository_id').notNullable().references('repositories.id').onDelete('CASCADE');
    t.string('product').notNullable(); // nom du produit sur endoflife.date (nodejs, python…)
    t.string('cycle').notNullable(); // version majeure ou mineure (ex. 18, 3.8)
    t.string('source_path').notNullable(); // fichier où la version a été trouvée
    t.string('declared').notNullable(); // valeur lue telle quelle (ex. ">=18", "node:18-alpine")
    t.index(['repository_id']);
  });

  /** Cycles de vie des runtimes (copie d'endoflife.date). */
  await knex.schema.createTable('runtime_cycles', (t) => {
    t.string('product').notNullable();
    t.string('cycle').notNullable();
    t.boolean('is_eol').notNullable();
    t.date('eol_from');
    t.string('latest');
    t.timestamp('checked_at', { useTz: true }).notNullable();
    t.primary(['product', 'cycle']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTableIfExists('runtime_cycles');
  await knex.schema.dropTableIfExists('runtime_usages');
  await knex.schema.dropTableIfExists('package_health');
  await knex.schema.alterTable('findings', (t) => t.dropColumn('issue_url'));
  await knex.schema.alterTable('vulnerabilities', (t) => {
    t.dropIndex(['kev_added_at']);
    t.dropColumns(
      'epss_score',
      'epss_percentile',
      'epss_checked_at',
      'kev_added_at',
      'kev_due_date',
      'kev_ransomware',
    );
  });
  await knex.schema.dropTableIfExists('kev_entries');
}
