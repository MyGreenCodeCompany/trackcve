/**
 * Point d'entrée des données complémentaires (EPSS, KEV, santé des paquets, runtimes).
 *
 * - Après un scan : on ne complète que ce qui manque (rapide).
 * - Chaque jour (tâche `enrich-daily`) : on rafraîchit tout.
 *
 * Une source indisponible n'empêche jamais un scan d'aboutir : les erreurs sont
 * journalisées et la donnée sera reprise au passage suivant.
 */
import type { Knex } from 'knex';
import type { AppConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { applyKev, refreshEpss, refreshKev } from './exploitation.service.js';
import { refreshPackageHealth } from './package-health.service.js';
import { PRODUCTS, refreshRuntimeCycles } from './runtime-eol.service.js';

async function attempt(label: string, task: () => Promise<unknown>): Promise<void> {
  try {
    await task();
  } catch (error) {
    logger.warn({ err: error }, `${label} : échec, nouvel essai au prochain passage`);
  }
}

/** Complète les données d'un ou plusieurs dépôts qui viennent d'être scannés. */
export async function enrichAfterScan(
  db: Knex,
  config: AppConfig,
  repositoryIds?: number[],
): Promise<void> {
  // Le catalogue KEV n'a jamais été chargé (premier démarrage) : on le charge maintenant.
  const kevLoaded = await db('kev_entries').first('cve_id');
  await attempt('Catalogue KEV', () => (kevLoaded ? applyKev(db) : refreshKev(db, config)));
  await attempt('Scores EPSS', () => refreshEpss(db, config, { onlyMissing: true }));
  await attempt('Santé des paquets', () => refreshPackageHealth(db, config, { repositoryIds }));
  // Cycles de vie pas encore chargés pour un des produits suivis (ex. après une mise à jour
  // qui ajoute les systèmes des serveurs) : on les charge sans attendre la nuit.
  const loaded = new Set(await db('runtime_cycles').distinct().pluck<string[]>('product'));
  if (PRODUCTS.some((product) => !loaded.has(product)))
    await attempt('Fin de support des runtimes', () => refreshRuntimeCycles(db, config));
}

/** Rafraîchissement quotidien de toutes les données complémentaires. */
export async function enrichAll(db: Knex, config: AppConfig): Promise<void> {
  await attempt('Catalogue KEV', () => refreshKev(db, config));
  await attempt('Scores EPSS', () => refreshEpss(db, config));
  await attempt('Santé des paquets', () => refreshPackageHealth(db, config));
  await attempt('Fin de support des runtimes', () => refreshRuntimeCycles(db, config));
  logger.info('Données complémentaires rafraîchies');
}
