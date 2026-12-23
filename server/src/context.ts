/**
 * Dépendances partagées par les routes et les tâches de fond.
 *
 * Elles sont créées une fois au démarrage (src/index.ts) puis transmises
 * explicitement, ce qui évite les variables globales et facilite les tests.
 */
import type { Knex } from 'knex';
import type { AppConfig } from './config.js';

/** File de tâches de fond (implémentée avec pg-boss dans modules/jobs). */
export interface JobQueue {
  /** Demande le scan d'un dépôt ; `force` relit les fichiers même si le code n'a pas changé. */
  enqueueScan(repositoryId: number, options?: { force?: boolean }): Promise<void>;
}

export interface AppContext {
  db: Knex;
  config: AppConfig;
  jobs: JobQueue;
}
