/**
 * Dépôts (écran « Projets ») : liste paginée, choix des dépôts suivis et de la branche,
 * détail d'un dépôt (journal des scans, fichiers, dépendances).
 */
import type { Knex } from 'knex';
import { notFound } from '../../lib/http-error.js';
import {
  packageHealth,
  type PackageHealthRow,
  type PackageHealthView,
} from '../enrichment/health.views.js';
import { orderByClause, type Page, type Pagination, type Sort } from '../../lib/pagination.js';
import {
  computeSecurityScore,
  severityBucket,
  type OpenVulnerability,
  type SecurityScore,
  type SeverityBucket,
} from '../dashboard/security-score.js';
import { compareVersions } from '../vulnerabilities/vulnerability.js';

export interface RepositoryView {
  id: number;
  /** Projet GitLab / GitHub, ou serveur (inventaire envoyé par le serveur, voir modules/servers). */
  kind: 'project' | 'server';
  /** Serveurs : système, nom d'hôte et date du dernier inventaire reçu. */
  osName: string | null;
  hostname: string | null;
  lastReportAt: string | null;
  connectionId: number;
  connectionLabel: string;
  /** Forge du projet (gitlab, github) ; « agent » pour un serveur. */
  provider: 'gitlab' | 'github' | 'agent';
  fullName: string;
  description: string | null;
  webUrl: string | null;
  defaultBranch: string | null;
  trackedBranch: string | null;
  isTracked: boolean;
  lastCommitSha: string | null;
  lastScanAt: string | null;
  scanStatus: string;
  scanError: string | null;
  /** Note de sécurité (uniquement pour les dépôts suivis). */
  security: SecurityScore | null;
  /** Droit de l'utilisateur courant : propriétaire, ou invité en consultation. */
  access: 'owner' | 'viewer';
  /** Adresse du propriétaire (affichée sur les projets partagés). */
  ownerEmail: string;
}

interface RepositoryRow {
  id: number;
  kind: 'project' | 'server';
  os_name: string | null;
  hostname: string | null;
  last_report_at: Date | null;
  connection_id: number;
  connection_label: string;
  provider: 'gitlab' | 'github' | 'agent';
  full_name: string;
  description: string | null;
  web_url: string | null;
  default_branch: string | null;
  tracked_branch: string | null;
  is_tracked: boolean;
  last_commit_sha: string | null;
  last_scan_at: Date | null;
  scan_status: string;
  scan_error: string | null;
  owner_id: number;
  owner_email: string;
}

/** Vulnérabilités ouvertes des dépôts donnés, regroupées par dépôt (pour la note). */
export async function openVulnerabilitiesByRepository(
  db: Knex,
  repositoryIds: number[],
): Promise<Map<number, OpenVulnerability[]>> {
  const rows = repositoryIds.length
    ? await db('findings as f')
        .join('dependencies as d', 'd.id', 'f.dependency_id')
        .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
        .where('f.status', 'open')
        .whereIn('d.repository_id', repositoryIds)
        .select<
          {
            repository_id: number;
            vulnerability_id: string;
            cvss_score: string | null;
            is_direct: boolean;
            is_dev: boolean;
            kev_added_at: Date | null;
          }[]
        >(
          'd.repository_id',
          'f.vulnerability_id',
          'v.cvss_score',
          'd.is_direct',
          'd.is_dev',
          'v.kev_added_at',
        )
    : [];
  const result = new Map<number, OpenVulnerability[]>();
  for (const row of rows) {
    const list = result.get(row.repository_id) ?? [];
    list.push({
      vulnerabilityId: row.vulnerability_id,
      cvssScore: row.cvss_score === null ? null : Number(row.cvss_score),
      isDirect: row.is_direct,
      isDev: row.is_dev,
      isKev: row.kev_added_at !== null,
    });
    result.set(row.repository_id, list);
  }
  return result;
}

function toView(
  row: RepositoryRow,
  open: Map<number, OpenVulnerability[]>,
  userId: number,
): RepositoryView {
  return {
    id: row.id,
    kind: row.kind,
    osName: row.os_name,
    hostname: row.hostname,
    lastReportAt: row.last_report_at?.toISOString() ?? null,
    connectionId: row.connection_id,
    connectionLabel: row.connection_label,
    provider: row.provider,
    fullName: row.full_name,
    description: row.description,
    webUrl: row.web_url,
    defaultBranch: row.default_branch,
    trackedBranch: row.tracked_branch,
    isTracked: row.is_tracked,
    lastCommitSha: row.last_commit_sha,
    lastScanAt: row.last_scan_at?.toISOString() ?? null,
    scanStatus: row.scan_status,
    scanError: row.scan_error,
    security: row.is_tracked ? computeSecurityScore(open.get(row.id) ?? []) : null,
    access: row.owner_id === userId ? 'owner' : 'viewer',
    ownerEmail: row.owner_email,
  };
}

const baseQuery = (db: Knex) =>
  db('repositories as r')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .join('users as o', 'o.id', 'c.user_id')
    .whereNull('r.archived_at');

const SELECTED_COLUMNS = [
  'r.*',
  'c.label as connection_label',
  'c.provider',
  'c.user_id as owner_id',
  'o.email as owner_email',
];

export interface RepositoryFilters {
  /** Projets GitLab (écran Projets) ou serveurs (écran Serveurs). */
  kind?: 'project' | 'server';
  search?: string;
  connectionId?: number;
  tracked?: boolean;
  /** « mine » : mes projets ; « shared » : ceux partagés avec moi. */
  ownership?: 'mine' | 'shared';
}

/** Colonnes triables de la liste des dépôts (nom de tri → expression SQL). */
const REPOSITORY_SORTS = {
  fullName: 'r.full_name',
  isTracked: 'r.is_tracked',
  lastScanAt: 'r.last_scan_at',
  lastReportAt: 'r.last_report_at',
  scanStatus: 'r.scan_status',
  openFindings: `(select count(*) from findings f join dependencies d on d.id = f.dependency_id
                  where d.repository_id = r.id and f.status = 'open')`,
};

/**
 * Liste paginée des dépôts visibles par l'utilisateur (`visibleIds`, cf. modules/access) :
 * par défaut, les dépôts suivis d'abord, puis par nom.
 */
export async function listRepositories(
  db: Knex,
  userId: number,
  visibleIds: number[],
  filters: RepositoryFilters,
  pagination: Pagination,
  sort: Sort = { order: 'asc' },
): Promise<Page<RepositoryView>> {
  const query = baseQuery(db).modify((q) => {
    q.whereIn('r.id', visibleIds);
    if (filters.kind) q.where('r.kind', filters.kind);
    if (filters.ownership === 'mine') q.where('c.user_id', userId);
    if (filters.ownership === 'shared') q.whereNot('c.user_id', userId);
    if (filters.search) q.whereILike('r.full_name', `%${filters.search}%`);
    if (filters.connectionId) q.where('r.connection_id', filters.connectionId);
    if (filters.tracked !== undefined) q.where('r.is_tracked', filters.tracked);
  });
  const [{ count } = { count: '0' }] = await query
    .clone()
    .count<{ count: string }[]>({ count: 'r.id' });
  const rows = await query
    .select<RepositoryRow[]>(SELECTED_COLUMNS)
    .orderByRaw(orderByClause(sort, REPOSITORY_SORTS, 'r.is_tracked desc, r.full_name, r.id'))
    .limit(pagination.pageSize)
    .offset((pagination.page - 1) * pagination.pageSize);
  const open = await openVulnerabilitiesByRepository(
    db,
    rows.filter((r) => r.is_tracked).map((r) => r.id),
  );
  return {
    items: rows.map((row) => toView(row, open, userId)),
    total: Number(count),
    ...pagination,
  };
}

/** Détail d'un dépôt (les droits sont vérifiés avant, cf. repositoryAccess). */
export async function getRepository(db: Knex, id: number, userId: number): Promise<RepositoryView> {
  const row = await baseQuery(db)
    .where('r.id', id)
    .first<RepositoryRow | undefined>(SELECTED_COLUMNS);
  if (!row) throw notFound('Dépôt introuvable.');
  return toView(row, await openVulnerabilitiesByRepository(db, [id]), userId);
}

/**
 * Suit (ou ne suit plus) un dépôt, et/ou change sa branche suivie.
 * Renvoie vrai si un nouveau scan est nécessaire.
 */
export async function updateRepository(
  db: Knex,
  id: number,
  changes: { isTracked?: boolean; trackedBranch?: string | null },
): Promise<boolean> {
  const current = await db('repositories')
    .where({ id })
    .whereNull('archived_at')
    .first<{ is_tracked: boolean; tracked_branch: string | null } | undefined>();
  if (!current) throw notFound('Dépôt introuvable.');
  const update: Record<string, unknown> = { updated_at: db.fn.now() };
  if (changes.isTracked !== undefined) update.is_tracked = changes.isTracked;
  if (changes.trackedBranch !== undefined) update.tracked_branch = changes.trackedBranch || null;
  await db('repositories').where({ id }).update(update);

  const nowTracked = changes.isTracked ?? current.is_tracked;
  const branchChanged =
    changes.trackedBranch !== undefined &&
    (changes.trackedBranch || null) !== current.tracked_branch;
  if (branchChanged) await db('repositories').where({ id }).update({ last_commit_sha: null });
  return nowTracked && ((changes.isTracked === true && !current.is_tracked) || branchChanged);
}

/** Derniers scans d'un dépôt (journal affiché dans l'interface). */
export async function listScanRuns(db: Knex, repositoryId: number, limit = 20) {
  const rows = await db('scan_runs')
    .where({ repository_id: repositoryId })
    .orderBy('started_at', 'desc')
    .limit(limit);
  return rows.map((row) => ({
    id: row.id as number,
    startedAt: (row.started_at as Date).toISOString(),
    finishedAt: (row.finished_at as Date | null)?.toISOString() ?? null,
    status: row.status as string,
    commitSha: row.commit_sha as string | null,
    inventoryChanged: row.inventory_changed as boolean,
    filesCount: row.files_count as number | null,
    packagesCount: row.packages_count as number | null,
    newFindingsCount: row.new_findings_count as number | null,
    error: row.error as string | null,
  }));
}

/** Fichiers de dépendances lus lors du dernier scan. */
export async function listManifestFiles(db: Knex, repositoryId: number) {
  const rows = await db('manifest_files as m')
    .leftJoin('dependencies as d', function () {
      this.on('d.manifest_file_id', 'm.id').andOnNull('d.removed_at');
    })
    .where('m.repository_id', repositoryId)
    .whereNull('m.removed_at')
    .groupBy('m.id')
    .orderBy('m.path')
    .select<{ id: number; path: string; ecosystem: string; kind: string; dependencies: string }[]>(
      'm.id',
      'm.path',
      'm.ecosystem',
      'm.kind',
      db.raw('count(d.id) as dependencies'),
    );
  return rows.map((row) => ({ ...row, dependencies: Number(row.dependencies) }));
}

export interface DependencyView {
  id: number;
  ecosystem: string;
  name: string;
  version: string | null;
  versionSpec: string | null;
  isDirect: boolean;
  isDev: boolean;
  purl: string | null;
  manifestPath: string | null;
  openFindings: number;
  /** Découpage des vulnérabilités ouvertes (null s'il n'y en a aucune). */
  findingsSummary: FindingsSummary | null;
  /** Paquet déprécié ou sans nouvelle version depuis longtemps (dépendances directes). */
  health: PackageHealthView | null;
}

/** Découpage des vulnérabilités ouvertes d'une dépendance, pour l'infobulle de l'inventaire. */
export interface FindingsSummary {
  counts: Record<SeverityBucket, number>;
  exploited: number;
  /** Plus petite version qui corrige toutes les failles connues (null si l'une n'a pas de correctif). */
  fixAllVersion: string | null;
  /** Nombre de failles sans version corrigée publiée. */
  withoutFix: number;
}

/** Calcule le découpage par dépendance pour une page de l'inventaire (une seule requête). */
async function summarizeFindings(
  db: Knex,
  dependencyIds: number[],
): Promise<Map<number, FindingsSummary>> {
  const rows = await db('findings as f')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .whereIn('f.dependency_id', dependencyIds)
    .andWhere('f.status', 'open')
    .select<
      {
        dependency_id: number;
        cvss_score: string | null;
        kev_added_at: Date | null;
        fixed_version: string | null;
      }[]
    >('f.dependency_id', 'v.cvss_score', 'v.kev_added_at', 'f.fixed_version');

  const summaries = new Map<number, FindingsSummary & { fixes: string[] }>();
  for (const row of rows) {
    let summary = summaries.get(row.dependency_id);
    if (!summary) {
      summary = {
        counts: { critical: 0, high: 0, medium: 0, low: 0, unscored: 0 },
        exploited: 0,
        fixAllVersion: null,
        withoutFix: 0,
        fixes: [],
      };
      summaries.set(row.dependency_id, summary);
    }
    summary.counts[severityBucket(row.cvss_score === null ? null : Number(row.cvss_score))]++;
    if (row.kev_added_at) summary.exploited++;
    if (row.fixed_version) summary.fixes.push(row.fixed_version);
    else summary.withoutFix++;
  }
  // La version qui corrige tout est la plus haute des versions corrigées.
  const result = new Map<number, FindingsSummary>();
  for (const [id, { fixes, ...summary }] of summaries) {
    const highest = fixes.sort(compareVersions).at(-1) ?? null;
    result.set(id, { ...summary, fixAllVersion: summary.withoutFix === 0 ? highest : null });
  }
  return result;
}

/** Colonnes triables de l'inventaire. */
const DEPENDENCY_SORTS = {
  name: 'd.name',
  version: 'd.version',
  ecosystem: 'd.ecosystem',
  manifestPath: 'm.path',
  isDirect: 'd.is_direct',
  openFindings: 'open_findings',
};

/** Inventaire actuel d'un dépôt (dépendances présentes), paginé. */
export async function listDependencies(
  db: Knex,
  repositoryId: number,
  filters: { search?: string; vulnerableOnly?: boolean },
  pagination: Pagination,
  sort: Sort = { order: 'asc' },
  staleMonths = 24,
): Promise<Page<DependencyView>> {
  const query = db('dependencies as d')
    .leftJoin('manifest_files as m', 'm.id', 'd.manifest_file_id')
    .leftJoin('package_health as h', function () {
      this.on('h.ecosystem', 'd.ecosystem').andOn('h.name', 'd.name');
    })
    .where('d.repository_id', repositoryId)
    .whereNull('d.removed_at')
    .modify((q) => {
      if (filters.search) q.whereILike('d.name', `%${filters.search}%`);
      if (filters.vulnerableOnly) {
        q.whereExists(
          db('findings as f').whereRaw('f.dependency_id = d.id').andWhere('f.status', 'open'),
        );
      }
    });
  const [{ count } = { count: '0' }] = await query
    .clone()
    .count<{ count: string }[]>({ count: 'd.id' });
  const rows = await query
    .select<
      ({
        id: number;
        ecosystem: string;
        name: string;
        version: string | null;
        version_spec: string | null;
        is_direct: boolean;
        is_dev: boolean;
        purl: string | null;
        manifest_path: string | null;
        open_findings: string;
      } & PackageHealthRow)[]
    >(
      'd.*',
      'm.path as manifest_path',
      'h.is_deprecated',
      'h.deprecated_reason',
      'h.latest_version',
      'h.latest_published_at',
      db.raw(
        `(select count(*) from findings f where f.dependency_id = d.id and f.status = 'open') as open_findings`,
      ),
    )
    .orderByRaw(
      orderByClause(
        sort,
        DEPENDENCY_SORTS,
        'open_findings desc, d.is_direct desc, d.name, d.version, d.id',
      ),
    )
    .limit(pagination.pageSize)
    .offset((pagination.page - 1) * pagination.pageSize);
  const summaries = await summarizeFindings(
    db,
    rows.filter((row) => Number(row.open_findings) > 0).map((row) => row.id),
  );
  return {
    items: rows.map((row) => ({
      id: row.id,
      ecosystem: row.ecosystem,
      name: row.name,
      version: row.version,
      versionSpec: row.version_spec,
      isDirect: row.is_direct,
      isDev: row.is_dev,
      purl: row.purl,
      manifestPath: row.manifest_path,
      openFindings: Number(row.open_findings),
      findingsSummary: summaries.get(row.id) ?? null,
      health: row.is_direct ? packageHealth(row, staleMonths) : null,
    })),
    total: Number(count),
    ...pagination,
  };
}
