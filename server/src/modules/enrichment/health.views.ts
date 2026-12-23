/**
 * Lecture des données de santé (dépendances abandonnées, runtimes en fin de support)
 * pour l'écran d'un projet et le tableau de bord.
 */
import type { Knex } from 'knex';
import { PRODUCT_LABELS } from './runtime-eol.service.js';

/** Un runtime est signalé « bientôt en fin de support » dans les 6 derniers mois. */
const EOL_SOON_DAYS = 180;

export type PackageHealthStatus = 'deprecated' | 'stale';
export type RuntimeStatus = 'eol' | 'soon' | 'ok' | 'unknown';

export interface PackageHealthView {
  status: PackageHealthStatus;
  latestVersion: string | null;
  latestPublishedAt: string | null;
  reason: string | null;
}

export interface RuntimeView {
  product: string;
  label: string;
  cycle: string;
  sourcePath: string;
  declared: string;
  status: RuntimeStatus;
  eolFrom: string | null;
  latest: string | null;
}

export interface PackageIssueView extends PackageHealthView {
  ecosystem: string;
  name: string;
  version: string | null;
  projects: { id: number; fullName: string }[];
}

/** Colonnes brutes d'une ligne `package_health`. */
export interface PackageHealthRow {
  is_deprecated: boolean | null;
  deprecated_reason: string | null;
  latest_version: string | null;
  latest_published_at: Date | null;
}

/** État d'un paquet : déprécié, sans nouvelle version depuis `staleMonths` mois, ou sain (null). */
export function packageHealth(
  row: PackageHealthRow,
  staleMonths: number,
  now = new Date(),
): PackageHealthView | null {
  const staleBefore = new Date(now);
  staleBefore.setMonth(staleBefore.getMonth() - staleMonths);
  const stale = row.latest_published_at !== null && row.latest_published_at < staleBefore;
  if (!row.is_deprecated && !stale) return null;
  return {
    status: row.is_deprecated ? 'deprecated' : 'stale',
    latestVersion: row.latest_version,
    latestPublishedAt: row.latest_published_at?.toISOString() ?? null,
    reason: row.deprecated_reason,
  };
}

/** État d'un cycle de runtime d'après sa date de fin de support. */
export function runtimeStatus(
  cycle: { is_eol: boolean | null; eol_from: Date | string | null } | undefined,
  now = new Date(),
): RuntimeStatus {
  if (!cycle || cycle.is_eol === null) return 'unknown';
  if (cycle.is_eol) return 'eol';
  if (
    cycle.eol_from &&
    new Date(cycle.eol_from).getTime() - now.getTime() < EOL_SOON_DAYS * 86_400_000
  )
    return 'soon';
  return 'ok';
}

const toDateString = (value: Date | string | null) =>
  value === null ? null : typeof value === 'string' ? value : value.toISOString().slice(0, 10);

/** Runtimes détectés dans les dépôts donnés (ou dans tous les dépôts suivis). */
export async function listRuntimes(
  db: Knex,
  repositoryIds?: number[],
): Promise<(RuntimeView & { repositoryId: number; repositoryName: string })[]> {
  const rows = await db('runtime_usages as u')
    .join('repositories as r', 'r.id', 'u.repository_id')
    .leftJoin('runtime_cycles as c', function () {
      this.on('c.product', 'u.product').andOn('c.cycle', 'u.cycle');
    })
    .where('r.is_tracked', true)
    .modify((q) => {
      if (repositoryIds) q.whereIn('u.repository_id', repositoryIds);
    })
    .orderBy(['r.full_name', 'u.product', 'u.source_path'])
    .select<
      {
        repository_id: number;
        full_name: string;
        product: string;
        cycle: string;
        source_path: string;
        declared: string;
        is_eol: boolean | null;
        eol_from: Date | null;
        latest: string | null;
      }[]
    >(
      'u.repository_id',
      'r.full_name',
      'u.product',
      'u.cycle',
      'u.source_path',
      'u.declared',
      'c.is_eol',
      'c.eol_from',
      'c.latest',
    );
  return rows.map((row) => ({
    repositoryId: row.repository_id,
    repositoryName: row.full_name,
    product: row.product,
    label: PRODUCT_LABELS[row.product] ?? row.product,
    cycle: row.cycle,
    sourcePath: row.source_path,
    declared: row.declared,
    status: runtimeStatus(row),
    eolFrom: toDateString(row.eol_from),
    latest: row.latest,
  }));
}

/** Dépendances directes dépréciées ou abandonnées, regroupées par paquet. */
export async function listPackageIssues(
  db: Knex,
  staleMonths: number,
  repositoryIds?: number[],
): Promise<PackageIssueView[]> {
  const rows = await db('dependencies as d')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('package_health as h', function () {
      this.on('h.ecosystem', 'd.ecosystem').andOn('h.name', 'd.name');
    })
    .where({ 'r.is_tracked': true, 'd.is_direct': true })
    .whereNull('d.removed_at')
    .modify((q) => {
      if (repositoryIds) q.whereIn('d.repository_id', repositoryIds);
    })
    .select<
      (PackageHealthRow & {
        ecosystem: string;
        name: string;
        version: string | null;
        repository_id: number;
        full_name: string;
      })[]
    >(
      'd.ecosystem',
      'd.name',
      'd.version',
      'r.id as repository_id',
      'r.full_name',
      'h.is_deprecated',
      'h.deprecated_reason',
      'h.latest_version',
      'h.latest_published_at',
    );

  const issues = new Map<string, PackageIssueView>();
  for (const row of rows) {
    const health = packageHealth(row, staleMonths);
    if (!health) continue;
    const key = `${row.ecosystem}|${row.name}`;
    const issue = issues.get(key) ?? {
      ...health,
      ecosystem: row.ecosystem,
      name: row.name,
      version: row.version,
      projects: [],
    };
    if (!issue.projects.some((p) => p.id === row.repository_id)) {
      issue.projects.push({ id: row.repository_id, fullName: row.full_name });
    }
    issues.set(key, issue);
  }
  // Dépréciés d'abord, puis du plus ancien au plus récent.
  return [...issues.values()].sort(
    (a, b) =>
      Number(b.status === 'deprecated') - Number(a.status === 'deprecated') ||
      (a.latestPublishedAt ?? '').localeCompare(b.latestPublishedAt ?? '') ||
      a.name.localeCompare(b.name),
  );
}
