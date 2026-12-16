/**
 * Correspondances (écran « Vulnérabilités ») : liste filtrée et paginée,
 * et actions « ignorer » (avec une raison), « marquer corrigée », « rouvrir ».
 */
import type { Knex } from 'knex';
import { HttpError, notFound } from '../../lib/http-error.js';
import { orderByClause, type Page, type Pagination, type Sort } from '../../lib/pagination.js';
import { classifyFinding, type AlertLevel, type AlertThresholds } from '../alerts/alert-level.js';
import type { SeverityBucket } from '../dashboard/security-score.js';

export type FindingStatus = 'open' | 'ignored' | 'fixed';

export interface FindingFilters {
  repositoryId?: number;
  /** Fichier de dépendances ou image d'un projet (manifest_files.id). */
  manifestFileId?: number;
  vulnerabilityId?: string;
  status?: FindingStatus | 'all';
  severity?: SeverityBucket;
  search?: string;
  /** Seulement les vulnérabilités exploitées activement (catalogue KEV). */
  exploited?: boolean;
}

export interface FindingView {
  id: number;
  status: FindingStatus;
  ignoreReason: string | null;
  firstSeenAt: string;
  resolvedAt: string | null;
  fixedVersion: string | null;
  /** Envoi correspondant aux règles actuelles : immédiat, récap quotidien ou bilan mensuel. */
  alertLevel: AlertLevel;
  /** Date du dernier mail envoyé pour cette correspondance. */
  notifiedAt: string | null;
  /** Ticket GitLab créé pour cette vulnérabilité dans ce projet. */
  issueUrl: string | null;
  vulnerability: {
    id: string;
    aliases: string[];
    summary: string | null;
    cvssScore: number | null;
    cvssVector: string | null;
    cvssVersion: string | null;
    severity: string | null;
    publishedAt: string | null;
    references: { type: string; url: string }[];
    /** Probabilité d'exploitation dans les 30 jours (0 à 1), d'après FIRST.org. */
    epssScore: number | null;
    epssPercentile: number | null;
    /** Exploitation active connue (catalogue KEV de la CISA). */
    kev: { addedAt: string; dueDate: string | null; ransomware: boolean } | null;
  };
  dependency: {
    ecosystem: string;
    name: string;
    version: string | null;
    versionSpec: string | null;
    isDirect: boolean;
    isDev: boolean;
    manifestPath: string | null;
  };
  /** canEdit : l'utilisateur est propriétaire du projet (sinon invité en consultation). */
  repository: {
    id: number;
    fullName: string;
    webUrl: string | null;
    canEdit: boolean;
    kind: 'project' | 'server';
    provider: string;
  };
}

/** Ligne brute renvoyée par la requête de liste. */
interface FindingRow {
  owner_id: number;
  repository_kind: 'project' | 'server';
  provider: string;
  id: number;
  status: FindingStatus;
  ignore_reason: string | null;
  first_seen_at: Date;
  resolved_at: Date | null;
  fixed_version: string | null;
  vulnerability_id: string;
  aliases: string[];
  summary: string | null;
  cvss_score: string | null;
  cvss_vector: string | null;
  cvss_version: string | null;
  severity: string | null;
  published_at: Date | null;
  references: { type: string; url: string }[];
  epss_score: string | null;
  epss_percentile: string | null;
  kev_added_at: Date | null;
  kev_due_date: Date | null;
  kev_ransomware: boolean;
  issue_url: string | null;
  ecosystem: string;
  name: string;
  version: string | null;
  version_spec: string | null;
  is_direct: boolean;
  is_dev: boolean;
  manifest_path: string | null;
  repository_id: number;
  full_name: string;
  web_url: string | null;
  notified_at: Date | null;
}

/** Date seule (AAAA-MM-JJ) d'une colonne `date` renvoyée par pg. */
const toDate = (value: Date | null) => (value ? value.toISOString().slice(0, 10) : null);

/** Conditions SQL correspondant à chaque tranche de gravité (cf. note de sécurité). */
function applySeverity(query: Knex.QueryBuilder, severity: SeverityBucket): void {
  switch (severity) {
    case 'critical':
      query.where('v.cvss_score', '>=', 9);
      break;
    case 'high':
      query.where('v.cvss_score', '>=', 7).andWhere('v.cvss_score', '<', 9);
      break;
    case 'medium':
      query.where('v.cvss_score', '>=', 4).andWhere('v.cvss_score', '<', 7);
      break;
    case 'low':
      query.where('v.cvss_score', '<', 4);
      break;
    case 'unscored':
      query.whereNull('v.cvss_score');
      break;
  }
}

/** Colonnes triables de la liste des vulnérabilités. */
const FINDING_SORTS = {
  cvssScore: 'v.cvss_score',
  epss: 'v.epss_score',
  exploited: 'v.kev_added_at',
  vulnerabilityId: 'v.id',
  packageName: 'd.name',
  repository: 'r.full_name',
  firstSeenAt: 'f.first_seen_at',
  publishedAt: 'v.published_at',
  status: 'f.status',
};

/** Vulnérabilités des projets visibles par l'utilisateur (`visibleIds`, cf. modules/access). */
export async function listFindings(
  db: Knex,
  userId: number,
  visibleIds: number[],
  filters: FindingFilters,
  pagination: Pagination,
  thresholds: AlertThresholds,
  sort: Sort = { order: 'asc' },
): Promise<Page<FindingView>> {
  const query = db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .join('git_connections as c', 'c.id', 'r.connection_id')
    .leftJoin('manifest_files as m', 'm.id', 'd.manifest_file_id')
    .where('r.is_tracked', true)
    .whereIn('r.id', visibleIds)
    .modify((q) => {
      const status = filters.status ?? 'open';
      if (status !== 'all') q.where('f.status', status);
      if (filters.repositoryId) q.where('r.id', filters.repositoryId);
      if (filters.manifestFileId) q.where('d.manifest_file_id', filters.manifestFileId);
      if (filters.vulnerabilityId) q.where('v.id', filters.vulnerabilityId);
      if (filters.severity) applySeverity(q, filters.severity);
      if (filters.exploited) q.whereNotNull('v.kev_added_at');
      if (filters.search) {
        const like = `%${filters.search}%`;
        q.where((w) =>
          w
            .whereILike('v.id', like)
            .orWhereILike('d.name', like)
            .orWhereILike('v.summary', like)
            .orWhereRaw("array_to_string(v.aliases, ' ') ilike ?", [like]),
        );
      }
    });

  const [{ count } = { count: '0' }] = await query
    .clone()
    .count<{ count: string }[]>({ count: 'f.id' });
  const rows = await query
    .select<FindingRow[]>(
      'f.id',
      'f.status',
      'f.ignore_reason',
      'f.first_seen_at',
      'f.resolved_at',
      'f.fixed_version',
      'v.id as vulnerability_id',
      'v.aliases',
      'v.summary',
      'v.cvss_score',
      'v.cvss_vector',
      'v.cvss_version',
      'v.severity',
      'v.published_at',
      'v.references',
      'v.epss_score',
      'v.epss_percentile',
      'v.kev_added_at',
      'v.kev_due_date',
      'v.kev_ransomware',
      'f.issue_url',
      'd.ecosystem',
      'd.name',
      'd.version',
      'd.version_spec',
      'd.is_direct',
      'd.is_dev',
      'm.path as manifest_path',
      'r.id as repository_id',
      'r.full_name',
      'r.web_url',
      'c.user_id as owner_id',
      'r.kind as repository_kind',
      'c.provider',
      // Dernière alerte envoyée à CET utilisateur pour cette correspondance.
      db.raw(
        `(select max(n.sent_at) from notification_items ni join notifications n on n.id = ni.notification_id
          where ni.finding_id = f.id and n.status = 'sent' and n.user_id = ?) as notified_at`,
        [userId],
      ),
    )
    .orderByRaw(
      orderByClause(
        sort,
        FINDING_SORTS,
        // Par défaut : les failles exploitées activement d'abord, puis par score (une faille
        // non notée est rangée avec les « élevées », comme pour les alertes), puis par EPSS.
        '(v.kev_added_at is not null) desc, coalesce(v.cvss_score, 7.0) desc, v.epss_score desc nulls last, f.first_seen_at desc, f.id',
      ),
    )
    .limit(pagination.pageSize)
    .offset((pagination.page - 1) * pagination.pageSize);

  return {
    items: rows.map((row) => {
      const cvssScore = row.cvss_score === null ? null : Number(row.cvss_score);
      return {
        id: row.id,
        status: row.status,
        ignoreReason: row.ignore_reason,
        firstSeenAt: row.first_seen_at.toISOString(),
        resolvedAt: row.resolved_at?.toISOString() ?? null,
        fixedVersion: row.fixed_version,
        alertLevel: classifyFinding(
          {
            cvssScore,
            isDirect: row.is_direct,
            isDev: row.is_dev,
            isKev: row.kev_added_at !== null,
          },
          thresholds,
        ),
        notifiedAt: row.notified_at?.toISOString() ?? null,
        issueUrl: row.issue_url,
        vulnerability: {
          id: row.vulnerability_id,
          aliases: row.aliases,
          summary: row.summary,
          cvssScore,
          cvssVector: row.cvss_vector,
          cvssVersion: row.cvss_version,
          severity: row.severity,
          publishedAt: row.published_at?.toISOString() ?? null,
          // Liens venus d'OSV (donnée externe) : seulement http(s), jamais « javascript: ».
          references: (row.references ?? []).filter((ref) => /^https?:\/\//i.test(ref.url)),
          epssScore: row.epss_score === null ? null : Number(row.epss_score),
          epssPercentile: row.epss_percentile === null ? null : Number(row.epss_percentile),
          kev: row.kev_added_at
            ? {
                addedAt: toDate(row.kev_added_at)!,
                dueDate: toDate(row.kev_due_date),
                ransomware: row.kev_ransomware,
              }
            : null,
        },
        dependency: {
          ecosystem: row.ecosystem,
          name: row.name,
          version: row.version,
          versionSpec: row.version_spec,
          isDirect: row.is_direct,
          isDev: row.is_dev,
          manifestPath: row.manifest_path,
        },
        repository: {
          id: row.repository_id,
          fullName: row.full_name,
          webUrl: row.web_url,
          canEdit: row.owner_id === userId,
          kind: row.repository_kind,
          provider: row.provider,
        },
      } satisfies FindingView;
    }),
    total: Number(count),
    ...pagination,
  };
}

/**
 * Change le statut d'une correspondance.
 * « Ignorée » demande une raison ; une correspondance ignorée ne compte plus dans la note
 * et ne déclenche plus d'alerte. « Corrigée » à la main est rouverte au prochain scan
 * si la dépendance est toujours vulnérable.
 */
export async function updateFindingStatus(
  db: Knex,
  id: number,
  status: FindingStatus,
  ignoreReason?: string | null,
): Promise<void> {
  if (status === 'ignored' && !ignoreReason?.trim()) {
    throw new HttpError(
      400,
      'reason_required',
      'Indiquez pourquoi cette vulnérabilité est ignorée.',
    );
  }
  const updated = await db('findings')
    .where({ id })
    .update({
      status,
      ignore_reason: status === 'ignored' ? ignoreReason!.trim() : null,
      resolved_at: status === 'open' ? null : new Date(),
    });
  if (!updated) throw notFound('Correspondance introuvable.');
}
