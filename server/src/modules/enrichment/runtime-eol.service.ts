/**
 * Fin de support des runtimes (source : endoflife.date) et enregistrement
 * des versions détectées dans chaque dépôt.
 */
import type { Knex } from 'knex';
import type { AppConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { getJson } from './http.js';
import type { RuntimeProduct, RuntimeUsage } from './runtimes.js';

export const PRODUCTS: RuntimeProduct[] = [
  'nodejs',
  'python',
  'php',
  'go',
  'ruby',
  // Systèmes des serveurs (fin de support de l'OS).
  'debian',
  'ubuntu',
  'alpine-linux',
  'rhel',
  'rocky-linux',
  'almalinux',
];

/** Libellés affichés dans l'interface et les mails. */
export const PRODUCT_LABELS: Record<string, string> = {
  nodejs: 'Node.js',
  python: 'Python',
  php: 'PHP',
  go: 'Go',
  ruby: 'Ruby',
  debian: 'Debian',
  ubuntu: 'Ubuntu',
  'alpine-linux': 'Alpine Linux',
  rhel: 'Red Hat Enterprise Linux',
  'rocky-linux': 'Rocky Linux',
  almalinux: 'AlmaLinux',
};

interface EndOfLifeProduct {
  result: {
    releases: {
      name: string;
      isEol: boolean;
      eolFrom: string | null;
      latest?: { name: string } | null;
    }[];
  };
}

/** Remplace les versions de runtimes détectées dans un dépôt (après un scan complet). */
export async function saveRuntimeUsages(
  db: Knex,
  repositoryId: number,
  usages: RuntimeUsage[],
): Promise<void> {
  await db.transaction(async (trx) => {
    await trx('runtime_usages').where({ repository_id: repositoryId }).del();
    if (usages.length) {
      await trx('runtime_usages').insert(
        usages.map((u) => ({
          repository_id: repositoryId,
          product: u.product,
          cycle: u.cycle,
          source_path: u.sourcePath,
          declared: u.declared,
        })),
      );
    }
  });
}

/** Télécharge les cycles de vie des runtimes et systèmes suivis (une requête chacun, une fois par jour). */
export async function refreshRuntimeCycles(db: Knex, config: AppConfig): Promise<void> {
  for (const product of PRODUCTS) {
    try {
      const data = await getJson<EndOfLifeProduct>(
        `${config.ENDOFLIFE_API_URL}/products/${product}/`,
      );
      const releases = data?.result?.releases ?? [];
      if (!releases.length) continue;
      const now = new Date();
      await db('runtime_cycles')
        .insert(
          releases.map((r) => ({
            product,
            cycle: r.name,
            is_eol: r.isEol,
            eol_from: r.eolFrom,
            latest: r.latest?.name ?? null,
            checked_at: now,
          })),
        )
        .onConflict(['product', 'cycle'])
        .merge();
    } catch (error) {
      logger.warn({ err: error, product }, 'Cycles de vie non récupérés');
    }
  }
}
