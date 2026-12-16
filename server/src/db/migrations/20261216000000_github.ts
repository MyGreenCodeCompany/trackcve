/**
 * Connexions GitHub (github.com ou GitHub Enterprise Server), à côté de GitLab.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`alter type git_provider add value if not exists 'github'`);
}

export async function down(knex: Knex): Promise<void> {
  // Une valeur d'enum ne se retire pas simplement : on supprime seulement les connexions GitHub.
  await knex('git_connections').where('provider', 'github').delete();
}
