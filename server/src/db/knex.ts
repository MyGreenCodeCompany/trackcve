/**
 * Connexion PostgreSQL via Knex.
 */
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import knex, { type Knex } from 'knex';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.join(currentDir, 'migrations');

/** Une migration = un fichier exportant `up` et `down`. */
type MigrationModule = Pick<Knex.Migration, 'up' | 'down'>;

/**
 * Source de migrations indépendante de l'extension.
 *
 * En développement on exécute les fichiers `.ts` (via tsx), en production les `.js`
 * compilés. Knex enregistre par défaut le nom *avec* l'extension : une base migrée
 * en dev refuserait alors de démarrer en prod. On enregistre donc le nom sans extension.
 */
const migrationSource: Knex.MigrationSource<string> = {
  async getMigrations() {
    const files = await readdir(MIGRATIONS_DIR);
    return files.filter((file) => /\.(js|ts)$/.test(file) && !file.endsWith('.d.ts')).sort();
  },
  getMigrationName(file) {
    return path.parse(file).name;
  },
  async getMigration(file) {
    const url = pathToFileURL(path.join(MIGRATIONS_DIR, file)).href;
    return (await import(url)) as MigrationModule;
  },
};

/** Crée une instance Knex pour l'URL de base donnée. */
export function createDb(databaseUrl: string): Knex {
  return knex({
    client: 'pg',
    connection: databaseUrl,
    pool: { min: 0, max: 10 },
    migrations: { migrationSource, tableName: 'knex_migrations' },
  });
}
