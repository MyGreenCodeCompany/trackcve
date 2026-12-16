/**
 * Plusieurs utilisateurs :
 * - rôle (admin ou utilisateur), blocage, mot de passe temporaire à changer ;
 * - partage d'un projet avec un autre utilisateur (consultation et nouveau scan) ;
 * - chaque envoi d'alerte appartient à un utilisateur (anti-doublon par personne).
 *
 * Les comptes existants deviennent administrateurs : avant cette version, le seul compte
 * était celui créé au premier lancement.
 */
import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('users', (t) => {
    t.enu('role', ['admin', 'user'], { useNative: true, enumName: 'user_role' })
      .notNullable()
      .defaultTo('user');
    t.timestamp('blocked_at', { useTz: true }); // compte bloqué par un admin
    // Mot de passe temporaire (compte créé ou réinitialisé par un admin) : à changer à la connexion.
    t.boolean('must_change_password').notNullable().defaultTo(false);
    t.timestamp('last_login_at', { useTz: true });
  });
  await knex('users').update({ role: 'admin' });

  /** Projet partagé : l'invité le consulte et peut relancer un scan. */
  await knex.schema.createTable('repository_shares', (t) => {
    t.integer('repository_id').notNullable().references('repositories.id').onDelete('CASCADE');
    t.integer('user_id').notNullable().references('users.id').onDelete('CASCADE');
    t.integer('invited_by').references('users.id').onDelete('SET NULL');
    t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    t.primary(['repository_id', 'user_id']);
    t.index(['user_id']);
  });

  await knex.schema.alterTable('notifications', (t) => {
    t.integer('user_id').references('users.id').onDelete('CASCADE');
    t.index(['user_id', 'created_at']);
  });
  // Les envois passés appartiennent au compte existant (le premier).
  const first = await knex('users').orderBy('id').first<{ id: number } | undefined>('id');
  if (first) await knex('notifications').whereNull('user_id').update({ user_id: first.id });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('notifications', (t) => t.dropColumn('user_id'));
  await knex.schema.dropTable('repository_shares');
  await knex.schema.alterTable('users', (t) => {
    t.dropColumn('role');
    t.dropColumn('blocked_at');
    t.dropColumn('must_change_password');
    t.dropColumn('last_login_at');
  });
  await knex.raw('drop type if exists user_role');
}
