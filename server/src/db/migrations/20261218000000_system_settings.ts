/** Réglages système (une ligne) : langue des notifications (mails, Slack / Teams, tickets). */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('system_settings', (t) => {
    t.increments('id');
    t.string('notification_language', 5).notNullable().defaultTo('fr');
    t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
  await knex('system_settings').insert({ notification_language: 'fr' });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('system_settings');
}
