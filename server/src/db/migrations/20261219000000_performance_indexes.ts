/**
 * Index manquants sur des clés étrangères très utilisées.
 *
 * PostgreSQL n'indexe pas automatiquement les clés étrangères : sans ces index, chaque
 * liste de vulnérabilités, chaque inventaire et chaque suppression en cascade parcourent
 * toute la table.
 * (dependencies.repository_id est déjà couvert par l'index unique dependencies_natural_key.)
 * - dependencies.manifest_file_id : filtre « fichier » et retrait d'un fichier ;
 * - notification_items.finding_id : date du dernier envoi affichée sur chaque vulnérabilité
 *   (la clé primaire commence par notification_id, elle ne sert pas ici) ;
 * - sessions.user_id et git_connections.user_id : fermeture des sessions, projets d'un compte.
 */
import type { Knex } from 'knex';

const INDEXES: [table: string, column: string][] = [
  ['dependencies', 'manifest_file_id'],
  ['notification_items', 'finding_id'],
  ['sessions', 'user_id'],
  ['git_connections', 'user_id'],
];

export async function up(knex: Knex): Promise<void> {
  for (const [table, column] of INDEXES) {
    await knex.schema.alterTable(table, (t) => t.index([column]));
  }
}

export async function down(knex: Knex): Promise<void> {
  for (const [table, column] of INDEXES) {
    await knex.schema.alterTable(table, (t) => t.dropIndex([column]));
  }
}
