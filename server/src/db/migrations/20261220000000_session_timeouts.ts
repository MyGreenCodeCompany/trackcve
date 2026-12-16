/**
 * Durée des sessions (OWASP ASVS V7) :
 * - déconnexion après une période d'inactivité (30 minutes par défaut) ;
 * - durée maximale d'une session, même active (12 heures par défaut).
 * Les deux durées sont réglables par un admin (écran « Serveur mail », réglages système).
 * `sessions.last_seen_at` note la dernière requête de la session.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('system_settings', (t) => {
    t.integer('session_idle_minutes').notNullable().defaultTo(30);
    t.integer('session_max_hours').notNullable().defaultTo(12);
  });
  await knex.schema.alterTable('sessions', (t) => {
    t.timestamp('last_seen_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('sessions', (t) => t.dropColumn('last_seen_at'));
  await knex.schema.alterTable('system_settings', (t) => {
    t.dropColumn('session_idle_minutes');
    t.dropColumn('session_max_hours');
  });
}
