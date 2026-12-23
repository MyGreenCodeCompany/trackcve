/**
 * Export de l'inventaire d'un dépôt au format SBOM CycloneDX 1.6 (standard OWASP),
 * pour l'échanger avec d'autres outils (Dependency-Track…).
 * Spécification : https://cyclonedx.org/docs/1.6/json/
 */
import { randomUUID } from 'node:crypto';
import type { Knex } from 'knex';
import { notFound } from '../../lib/http-error.js';

interface SbomDependency {
  ecosystem: string;
  name: string;
  version: string | null;
  version_spec: string | null;
  purl: string | null;
  is_direct: boolean;
  is_dev: boolean;
  manifest_path: string | null;
}

interface SbomVulnerability {
  id: string;
  summary: string | null;
  cvss_score: string | null;
  cvss_vector: string | null;
  cvss_version: string | null;
  purl: string | null;
  status: string;
  ignore_reason: string | null;
}

/** Construit le document CycloneDX (fonction pure, testée séparément). */
export function buildCycloneDx(
  repository: { fullName: string; commitSha: string | null; webUrl: string | null },
  dependencies: SbomDependency[],
  vulnerabilities: SbomVulnerability[],
  now = new Date(),
) {
  // Un même purl peut apparaître dans plusieurs fichiers : un seul composant par purl.
  const components = new Map<string, Record<string, unknown>>();
  for (const dep of dependencies) {
    const ref = dep.purl ?? `${dep.ecosystem}:${dep.name}@${dep.version ?? dep.version_spec ?? ''}`;
    if (components.has(ref)) continue;
    components.set(ref, {
      type: 'library',
      'bom-ref': ref,
      name: dep.name,
      ...(dep.version ? { version: dep.version } : {}),
      ...(dep.purl ? { purl: dep.purl } : {}),
      // « optional » : dépendance de développement, absente de l'application livrée.
      scope: dep.is_dev ? 'optional' : 'required',
      properties: [
        { name: 'trackcve:ecosystem', value: dep.ecosystem },
        { name: 'trackcve:direct', value: String(dep.is_direct) },
        ...(dep.manifest_path ? [{ name: 'trackcve:manifest', value: dep.manifest_path }] : []),
        ...(dep.version ? [] : [{ name: 'trackcve:version-spec', value: dep.version_spec ?? '' }]),
      ],
    });
  }

  // Une vulnérabilité = une entrée, avec la liste des composants touchés.
  const vulns = new Map<string, { entry: Record<string, unknown>; affects: Set<string> }>();
  for (const v of vulnerabilities) {
    const existing = vulns.get(v.id);
    if (existing) {
      if (v.purl) existing.affects.add(v.purl);
      continue;
    }
    vulns.set(v.id, {
      affects: new Set(v.purl ? [v.purl] : []),
      entry: {
        id: v.id,
        source: { name: 'OSV', url: `https://osv.dev/vulnerability/${v.id}` },
        ...(v.summary ? { description: v.summary } : {}),
        ...(v.cvss_score !== null
          ? {
              ratings: [
                {
                  score: Number(v.cvss_score),
                  method:
                    v.cvss_version === '4.0'
                      ? 'CVSSv4'
                      : v.cvss_version === '2.0'
                        ? 'CVSSv2'
                        : v.cvss_version === '3.0'
                          ? 'CVSSv3'
                          : 'CVSSv31',
                  ...(v.cvss_vector ? { vector: v.cvss_vector } : {}),
                },
              ],
            }
          : {}),
        analysis:
          v.status === 'ignored'
            ? { state: 'not_affected', detail: v.ignore_reason ?? '' }
            : { state: v.status === 'fixed' ? 'resolved' : 'in_triage' },
      },
    });
  }

  return {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    serialNumber: `urn:uuid:${randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: now.toISOString(),
      tools: { components: [{ type: 'application', name: 'TrackCVE' }] },
      component: {
        type: 'application',
        'bom-ref': repository.fullName,
        name: repository.fullName,
        ...(repository.commitSha ? { version: repository.commitSha } : {}),
        ...(repository.webUrl
          ? { externalReferences: [{ type: 'vcs', url: repository.webUrl }] }
          : {}),
      },
    },
    components: [...components.values()],
    vulnerabilities: [...vulns.values()].map(({ entry, affects }) => ({
      ...entry,
      affects: [...affects].map((ref) => ({ ref })),
    })),
  };
}

/** SBOM CycloneDX de l'inventaire actuel d'un dépôt. */
export async function exportSbom(db: Knex, repositoryId: number) {
  const repo = await db('repositories')
    .where({ id: repositoryId })
    .first<
      { full_name: string; last_commit_sha: string | null; web_url: string | null } | undefined
    >();
  if (!repo) throw notFound('Dépôt introuvable.');
  const dependencies = await db('dependencies as d')
    .leftJoin('manifest_files as m', 'm.id', 'd.manifest_file_id')
    .where('d.repository_id', repositoryId)
    .whereNull('d.removed_at')
    .orderBy('d.name')
    .select<SbomDependency[]>(
      'd.ecosystem',
      'd.name',
      'd.version',
      'd.version_spec',
      'd.purl',
      'd.is_direct',
      'd.is_dev',
      'm.path as manifest_path',
    );
  const vulnerabilities = await db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .where('d.repository_id', repositoryId)
    .whereNull('d.removed_at')
    .whereIn('f.status', ['open', 'ignored'])
    .select<SbomVulnerability[]>(
      'v.id',
      'v.summary',
      'v.cvss_score',
      'v.cvss_vector',
      'v.cvss_version',
      'd.purl',
      'f.status',
      'f.ignore_reason',
    );
  return {
    fileName: `${repo.full_name.replace(/[^A-Za-z0-9._-]+/g, '_')}.cdx.json`,
    document: buildCycloneDx(
      { fullName: repo.full_name, commitSha: repo.last_commit_sha, webUrl: repo.web_url },
      dependencies,
      vulnerabilities,
    ),
  };
}
