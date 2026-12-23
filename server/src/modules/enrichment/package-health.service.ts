/**
 * Santé des dépendances directes : paquet déprécié (ou abandonné) par ses auteurs,
 * ou sans aucune nouvelle version depuis longtemps.
 *
 * Sources :
 * - deps.dev (Google), pour npm, PyPI, Go, Maven, Cargo, NuGet et RubyGems ;
 * - Packagist, pour PHP (deps.dev ne couvre pas Composer).
 *
 * Seules les dépendances directes sont vérifiées : ce sont celles que le projet peut
 * remplacer lui-même. Le résultat est partagé entre projets et revérifié chaque semaine.
 */
import type { Knex } from 'knex';
import type { AppConfig } from '../../config.js';
import { logger } from '../../logger.js';
import { getJson, mapLimit } from './http.js';

/** Écosystème OSV → système deps.dev. */
const DEPS_DEV_SYSTEMS: Record<string, string> = {
  npm: 'npm',
  PyPI: 'pypi',
  Go: 'go',
  Maven: 'maven',
  'crates.io': 'cargo',
  NuGet: 'nuget',
  RubyGems: 'rubygems',
};

/** Écosystèmes pris en charge (pour l'interface et la documentation). */
export const HEALTH_ECOSYSTEMS = [...Object.keys(DEPS_DEV_SYSTEMS), 'Packagist'];

/** Une vérification de plus de 7 jours est refaite. */
const MAX_AGE_DAYS = 7;

export interface PackageHealth {
  latestVersion: string | null;
  /** Date de la publication la plus récente (toutes versions confondues). */
  latestPublishedAt: string | null;
  isDeprecated: boolean;
  deprecatedReason: string | null;
}

interface DepsDevPackage {
  versions: {
    versionKey: { version: string };
    publishedAt?: string;
    isDefault?: boolean;
    isDeprecated?: boolean;
    deprecatedReason?: string;
  }[];
}

interface PackagistPackage {
  packages: Record<string, { version: string; time?: string; abandoned?: boolean | string }[]>;
}

/** Résume la réponse de deps.dev : version par défaut (la « dernière ») et activité. */
export function summarizeDepsDev(data: DepsDevPackage): PackageHealth {
  const latest = data.versions.find((v) => v.isDefault) ?? data.versions.at(-1);
  const dates = data.versions.map((v) => v.publishedAt).filter((d): d is string => !!d);
  return {
    latestVersion: latest?.versionKey.version ?? null,
    latestPublishedAt: dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null,
    isDeprecated: latest?.isDeprecated === true,
    deprecatedReason: latest?.deprecatedReason || null,
  };
}

/** Résume la réponse de Packagist (versions de la plus récente à la plus ancienne). */
export function summarizePackagist(data: PackagistPackage, name: string): PackageHealth | null {
  const versions = data.packages[name.toLowerCase()];
  if (!versions?.length) return null;
  const stable = versions.find((v) => !/dev|alpha|beta|rc/i.test(v.version)) ?? versions[0]!;
  const dates = versions.map((v) => v.time).filter((d): d is string => !!d);
  const abandoned = versions[0]!.abandoned;
  return {
    latestVersion: stable.version.replace(/^v/, ''),
    latestPublishedAt: dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null,
    isDeprecated: abandoned !== undefined && abandoned !== false,
    deprecatedReason:
      typeof abandoned === 'string' && abandoned
        ? `Paquet abandonné, remplacé par ${abandoned}.`
        : abandoned
          ? 'Paquet abandonné par ses auteurs.'
          : null,
  };
}

/** Interroge le registre d'un paquet. Renvoie null si le paquet est inconnu. */
async function fetchHealth(
  config: AppConfig,
  ecosystem: string,
  name: string,
): Promise<PackageHealth | null> {
  if (ecosystem === 'Packagist') {
    if (!/^[\w.-]+\/[\w.-]+$/.test(name)) return null;
    const data = await getJson<PackagistPackage>(
      `${config.PACKAGIST_URL}/p2/${name.toLowerCase()}.json`,
    );
    return data ? summarizePackagist(data, name) : null;
  }
  const system = DEPS_DEV_SYSTEMS[ecosystem];
  if (!system) return null;
  // deps.dev attend le nom normalisé des paquets Python (PEP 503 : minuscules et tirets).
  const key = system === 'pypi' ? name.toLowerCase().replace(/[-_.]+/g, '-') : name;
  const data = await getJson<DepsDevPackage>(
    `${config.DEPS_DEV_API_URL}/systems/${system}/packages/${encodeURIComponent(key)}`,
  );
  return data?.versions?.length ? summarizeDepsDev(data) : null;
}

/**
 * Vérifie les dépendances directes (des dépôts donnés, ou de tous les dépôts suivis)
 * dont l'état est inconnu ou date de plus d'une semaine.
 */
export async function refreshPackageHealth(
  db: Knex,
  config: AppConfig,
  options: { repositoryIds?: number[] } = {},
): Promise<number> {
  const packages = await db('dependencies as d')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .leftJoin('package_health as h', function () {
      this.on('h.ecosystem', 'd.ecosystem').andOn('h.name', 'd.name');
    })
    .where({ 'r.is_tracked': true, 'd.is_direct': true })
    .whereNull('d.removed_at')
    .whereIn('d.ecosystem', HEALTH_ECOSYSTEMS)
    .whereNotIn('d.name', ['stdlib', 'toolchain']) // pseudo-paquets Go
    .modify((q) => {
      if (options.repositoryIds) q.whereIn('d.repository_id', options.repositoryIds);
    })
    .where((w) =>
      w
        .whereNull('h.checked_at')
        .orWhere('h.checked_at', '<', new Date(Date.now() - MAX_AGE_DAYS * 86_400_000)),
    )
    .distinct<{ ecosystem: string; name: string }[]>('d.ecosystem', 'd.name');

  let checked = 0;
  await mapLimit(packages, 4, async ({ ecosystem, name }) => {
    try {
      const health = await fetchHealth(config, ecosystem, name);
      await db('package_health')
        .insert({
          ecosystem,
          name,
          latest_version: health?.latestVersion ?? null,
          latest_published_at: health?.latestPublishedAt ?? null,
          is_deprecated: health?.isDeprecated ?? false,
          deprecated_reason: health?.deprecatedReason ?? null,
          checked_at: new Date(),
        })
        .onConflict(['ecosystem', 'name'])
        .merge();
      checked += 1;
    } catch (error) {
      // Un registre indisponible n'empêche pas de vérifier les autres paquets.
      logger.warn({ err: error, ecosystem, name }, 'Santé du paquet non vérifiée');
    }
  });
  return checked;
}
