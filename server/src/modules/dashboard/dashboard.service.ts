/**
 * Données du tableau de bord (cf. cahier des besoins, section 5ter).
 */
import type { Knex } from 'knex';
import {
  compareWorstFirst,
  computeSecurityScore,
  severityBucket,
  type OpenVulnerability,
  type SecurityScore,
} from './security-score.js';

export interface DashboardSummary {
  /** Nombre de CVE ouvertes distinctes, par tranche de gravité. */
  openVulnerabilities: {
    total: number;
    critical: number;
    high: number;
    other: number;
    /** CVE exploitées activement (catalogue KEV de la CISA). */
    exploited: number;
  };
  trackedProjects: number;
  affectedProjects: number;
  /** Serveurs (paquets système) suivis, et ceux qui ont au moins une CVE ouverte. */
  trackedServers: number;
  affectedServers: number;
  /** Note moyenne des projets et serveurs suivis (null s'il n'y en a aucun). */
  averageScore: number | null;
  latestVulnerabilities: LatestVulnerability[];
  worstProjects: ProjectScore[];
  worstServers: ProjectScore[];
}

export interface LatestVulnerability {
  vulnerabilityId: string;
  summary: string | null;
  cvssScore: number | null;
  packageName: string;
  projects: string[];
  servers: string[];
  detectedAt: string;
}

export interface ProjectScore extends SecurityScore {
  repositoryId: number;
  name: string;
  lastScanAt: string | null;
}

/** Ligne brute : une vulnérabilité ouverte sur une dépendance d'un projet suivi. */
interface OpenFindingRow {
  repository_id: number;
  vulnerability_id: string;
  cvss_score: string | null; // decimal renvoyé en texte par pg
  is_direct: boolean;
  is_dev: boolean;
  kev_added_at: Date | null;
}

/** Calcule les données du tableau de bord, sur les projets visibles (`repositoryIds`). */
export async function getDashboardSummary(
  db: Knex,
  repositoryIds: number[],
): Promise<DashboardSummary> {
  const projects = await db('repositories')
    .where({ is_tracked: true })
    .whereIn('id', repositoryIds)
    .select<
      { id: number; full_name: string; kind: 'project' | 'server'; last_scan_at: Date | null }[]
    >('id', 'full_name', 'kind', 'last_scan_at');
  const isServer = new Set(projects.filter((p) => p.kind === 'server').map((p) => p.id));

  const openFindings = await db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .where({ 'f.status': 'open', 'r.is_tracked': true })
    .whereIn('r.id', repositoryIds)
    .select<OpenFindingRow[]>(
      'd.repository_id',
      'f.vulnerability_id',
      'v.cvss_score',
      'd.is_direct',
      'd.is_dev',
      'v.kev_added_at',
    );

  // Regroupement des vulnérabilités ouvertes par projet.
  const byProject = new Map<number, OpenVulnerability[]>();
  const distinctVulns = new Map<string, number | null>();
  const exploited = new Set<string>();
  for (const row of openFindings) {
    const cvssScore = row.cvss_score === null ? null : Number(row.cvss_score);
    const list = byProject.get(row.repository_id) ?? [];
    list.push({
      vulnerabilityId: row.vulnerability_id,
      cvssScore,
      isDirect: row.is_direct,
      isDev: row.is_dev,
      isKev: row.kev_added_at !== null,
    });
    byProject.set(row.repository_id, list);
    distinctVulns.set(row.vulnerability_id, cvssScore);
    if (row.kev_added_at) exploited.add(row.vulnerability_id);
  }

  const scores: (ProjectScore & { kind: string })[] = projects.map((project) => ({
    repositoryId: project.id,
    name: project.full_name,
    kind: project.kind,
    lastScanAt: project.last_scan_at?.toISOString() ?? null,
    ...computeSecurityScore(byProject.get(project.id) ?? []),
  }));

  const buckets = [...distinctVulns.values()].map(severityBucket);
  const critical = buckets.filter((b) => b === 'critical').length;
  const high = buckets.filter((b) => b === 'high').length;

  return {
    openVulnerabilities: {
      total: buckets.length,
      critical,
      high,
      other: buckets.length - critical - high,
      exploited: exploited.size,
    },
    trackedProjects: projects.length - isServer.size,
    affectedProjects: [...byProject.keys()].filter((id) => !isServer.has(id)).length,
    trackedServers: isServer.size,
    affectedServers: [...byProject.keys()].filter((id) => isServer.has(id)).length,
    averageScore: scores.length
      ? Math.round(scores.reduce((sum, s) => sum + s.score, 0) / scores.length)
      : null,
    latestVulnerabilities: await getLatestVulnerabilities(db, repositoryIds, 5),
    worstProjects: worst(scores, 'project'),
    worstServers: worst(scores, 'server'),
  };
}

/** Les 10 moins bien notés d'un type (projets ou serveurs). */
function worst(scores: (ProjectScore & { kind: string })[], kind: string): ProjectScore[] {
  return scores
    .filter((s) => s.kind === kind)
    .sort(compareWorstFirst)
    .slice(0, 10)
    .map(({ kind: _kind, ...score }) => score);
}

/** Les N dernières vulnérabilités détectées, avec la liste des projets touchés. */
async function getLatestVulnerabilities(
  db: Knex,
  repositoryIds: number[],
  limit: number,
): Promise<LatestVulnerability[]> {
  const rows = await db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .where({ 'f.status': 'open', 'r.is_tracked': true })
    .whereIn('r.id', repositoryIds)
    .groupBy('v.id', 'v.summary', 'v.cvss_score')
    .select<
      {
        id: string;
        summary: string | null;
        cvss_score: string | null;
        packages: string[];
        projects: string[] | null;
        servers: string[] | null;
        detected_at: Date;
      }[]
    >(
      'v.id',
      'v.summary',
      'v.cvss_score',
      db.raw('array_agg(distinct d.name order by d.name) as packages'),
      db.raw(
        "array_agg(distinct r.full_name order by r.full_name) filter (where r.kind = 'project') as projects",
      ),
      db.raw(
        "array_agg(distinct r.full_name order by r.full_name) filter (where r.kind = 'server') as servers",
      ),
      db.raw('min(f.first_seen_at) as detected_at'),
    )
    .orderBy('detected_at', 'desc')
    .limit(limit);

  return rows.map((row) => ({
    vulnerabilityId: row.id,
    summary: row.summary,
    cvssScore: row.cvss_score === null ? null : Number(row.cvss_score),
    packageName: row.packages.join(', '),
    projects: row.projects ?? [],
    servers: row.servers ?? [],
    detectedAt: row.detected_at.toISOString(),
  }));
}

export interface HistoryPoint {
  /** Jour (AAAA-MM-JJ). */
  date: string;
  critical: number;
  high: number;
  other: number;
}

/**
 * Évolution du nombre de CVE ouvertes (distinctes) jour par jour, sur `days` jours.
 *
 * Pas besoin de stocker un historique : chaque vulnérabilité trouvée garde sa date
 * de détection (`first_seen_at`) et sa date de résolution (`resolved_at`, corrigée ou
 * ignorée). Une CVE est « ouverte » à la fin d'un jour si elle a été détectée avant
 * et n'était pas encore résolue. Limite : on ne compte que les projets suivis
 * aujourd'hui, et une vulnérabilité rouverte perd sa période de résolution passée.
 */
export async function getVulnerabilityHistory(
  db: Knex,
  repositoryIds: number[],
  days = 90,
): Promise<HistoryPoint[]> {
  const result = await db.raw<{
    rows: { day: string; critical: string; high: string; other: string }[];
  }>(
    `
    with days as (
      select (generate_series(current_date - (?::int - 1), current_date, interval '1 day'))::date as day
    ),
    -- Une ligne par (jour, CVE) ouverte à la fin de ce jour.
    open_per_day as (
      select distinct days.day, v.id, v.cvss_score
      from days
      join findings f on f.first_seen_at < days.day + 1
        and (f.resolved_at is null or f.resolved_at >= days.day + 1)
      join dependencies d on d.id = f.dependency_id
      join repositories r on r.id = d.repository_id and r.is_tracked and r.id = any(?::int[])
      join vulnerabilities v on v.id = f.vulnerability_id
    )
    select to_char(days.day, 'YYYY-MM-DD') as day,
      count(o.id) filter (where o.cvss_score >= 9) as critical,
      count(o.id) filter (where o.cvss_score >= 7 and o.cvss_score < 9) as high,
      count(o.id) filter (where o.cvss_score < 7 or o.cvss_score is null) as other
    from days
    left join open_per_day o on o.day = days.day
    group by days.day
    order by days.day
    `,
    [days, repositoryIds],
  );
  return result.rows.map((row) => ({
    date: row.day,
    critical: Number(row.critical),
    high: Number(row.high),
    other: Number(row.other),
  }));
}
