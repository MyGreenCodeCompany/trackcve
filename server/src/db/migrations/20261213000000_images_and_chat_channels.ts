/**
 * Images Docker et canaux d'alerte Slack / Microsoft Teams :
 * - un fichier de dépendances peut désormais être une image (« image:python:3.12-slim ») ;
 * - cache des images analysées (une image commune à plusieurs projets n'est téléchargée
 *   qu'une fois, et pas de nouveau téléchargement tant que son empreinte ne change pas) ;
 * - adresses des webhooks Slack et Teams (secrets : chiffrées comme le mot de passe SMTP).
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.raw(`alter type manifest_kind add value if not exists 'image'`);

  await knex.schema.createTable('image_scans', (t) => {
    t.text('reference').primary(); // ex. docker.io/library/python:3.12-slim
    t.text('digest'); // empreinte du manifeste (sha256:…)
    t.jsonb('packages').notNullable().defaultTo('[]');
    t.timestamp('scanned_at', { useTz: true }).notNullable();
  });

  await knex.schema.alterTable('alert_settings', (t) => {
    t.text('slack_webhook_encrypted');
    t.text('teams_webhook_encrypted');
    // Indice affichable (hôte + 4 derniers caractères), pour ne jamais renvoyer l'adresse.
    t.string('slack_webhook_hint');
    t.string('teams_webhook_hint');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('alert_settings', (t) =>
    t.dropColumns(
      'slack_webhook_encrypted',
      'teams_webhook_encrypted',
      'slack_webhook_hint',
      'teams_webhook_hint',
    ),
  );
  await knex.schema.dropTableIfExists('image_scans');
  // La valeur « image » du type manifest_kind ne peut pas être retirée par PostgreSQL :
  // on supprime seulement les lignes qui l'utilisent.
  await knex('manifest_files').where('kind', 'image').delete();
}
