/**
 * Correspondances entre l'inventaire et les vulnérabilités connues (job `match-vulns`).
 *
 * 1. On rassemble les paquets (écosystème + nom + version) des dépôts suivis ;
 *    un paquet présent dans plusieurs dépôts n'est interrogé qu'une fois.
 * 2. OSV.dev (`querybatch`) renvoie les vulnérabilités de chaque paquet.
 * 3. Les fiches OSV nouvelles ou modifiées sont téléchargées, puis regroupées par
 *    identifiant canonique (une CVE décrite par plusieurs fiches = une seule vulnérabilité).
 * 4. Les correspondances (`findings`) sont créées, mises à jour, ou passées à « corrigée »
 *    quand OSV ne signale plus la dépendance comme vulnérable.
 */
import type { Knex } from 'knex';
import { logger } from '../../logger.js';
import { OsvClient, type OsvRecord } from './osv.client.js';
import { canonicalId, extractCvss, fixedVersionFor, summaryOf } from './vulnerability.js';

/** Dépendance à vérifier, telle que lue en base. */
interface DependencyRow {
  id: number;
  ecosystem: string;
  name: string;
  version: string;
}

export interface MatchResult {
  packages: number;
  vulnerabilities: number;
  newFindings: number;
  fixedFindings: number;
}

/** Nombre de fiches OSV téléchargées en parallèle. */
const DOWNLOAD_CONCURRENCY = 8;

const packageKey = (d: { ecosystem: string; name: string; version: string }) =>
  `${d.ecosystem}\u0000${d.name}\u0000${d.version}`;

/** Exécute `task` sur chaque élément, avec au plus `limit` exécutions simultanées. */
async function mapConcurrent<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await task(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/**
 * Télécharge les fiches OSV absentes du cache ou modifiées depuis, et renvoie
 * toutes les fiches demandées (indexées par identifiant).
 */
async function loadOsvRecords(
  db: Knex,
  osv: OsvClient,
  wanted: Map<string, string>, // identifiant -> date de modification annoncée
): Promise<Map<string, OsvRecord>> {
  const records = new Map<string, OsvRecord>();
  const ids = [...wanted.keys()];
  const cached: { id: string; modified: Date; data: OsvRecord }[] = [];
  for (let i = 0; i < ids.length; i += 1000) {
    cached.push(
      ...(await db('osv_records')
        .whereIn('id', ids.slice(i, i + 1000))
        .select('id', 'modified', 'data')),
    );
  }
  for (const row of cached) {
    if (row.modified.getTime() >= new Date(wanted.get(row.id)!).getTime())
      records.set(row.id, row.data);
  }

  const toDownload = ids.filter((id) => !records.has(id));
  await mapConcurrent(toDownload, DOWNLOAD_CONCURRENCY, async (id) => {
    const record = await osv.getVulnerability(id);
    records.set(id, record);
    await db('osv_records')
      .insert({ id, modified: new Date(record.modified), data: record, fetched_at: new Date() })
      .onConflict('id')
      .merge();
  });
  return records;
}

/**
 * Enregistre les vulnérabilités, une par identifiant canonique, en fusionnant les fiches
 * qui la décrivent. La fiche retenue pour le résumé et le score est celle qui a un score
 * CVSS (de préférence une fiche GitHub, relue manuellement).
 */
async function saveVulnerabilities(db: Knex, records: OsvRecord[]): Promise<void> {
  const groups = new Map<string, OsvRecord[]>();
  for (const record of records) {
    const id = canonicalId(record);
    groups.set(id, [...(groups.get(id) ?? []), record]);
  }

  const rows = [...groups].map(([id, group]) => {
    const ranked = [...group].sort(
      (a, b) =>
        Number(extractCvss(b) !== null) - Number(extractCvss(a) !== null) ||
        Number(b.id.startsWith('GHSA-')) - Number(a.id.startsWith('GHSA-')),
    );
    const best = ranked[0]!;
    const cvss = ranked.map(extractCvss).find((info) => info !== null) ?? null;
    const aliases = new Set(group.flatMap((r) => [r.id, ...(r.aliases ?? [])]));
    aliases.delete(id);
    const references = [
      ...new Map(group.flatMap((r) => r.references ?? []).map((ref) => [ref.url, ref])).values(),
    ];
    const dates = (key: 'published' | 'modified') =>
      group
        .map((r) => r[key])
        .filter((d): d is string => Boolean(d))
        .sort();
    return {
      id,
      aliases: [...aliases].sort(),
      summary: summaryOf(best),
      cvss_score: cvss?.score ?? null,
      cvss_vector: cvss?.vector ?? null,
      cvss_version: cvss?.version ?? null,
      severity: best.database_specific?.severity ?? null,
      published_at: dates('published')[0] ?? null,
      modified_at: dates('modified').at(-1) ?? null,
      references: JSON.stringify(references.slice(0, 30)),
      source: 'osv',
      raw_json: best,
      updated_at: new Date(),
    };
  });

  for (let i = 0; i < rows.length; i += 200) {
    await db('vulnerabilities')
      .insert(rows.slice(i, i + 200))
      .onConflict('id')
      .merge();
  }
}

/**
 * Fiches ignorées pour les paquets système des images (Debian, Ubuntu) :
 * - les failles que la distribution juge « unimportant » (sans impact sur ses paquets) ;
 * - les avis DSA/DLA/USN, qui redoublent les fiches par CVE (DEBIAN-CVE-…, UBUNTU-CVE-…)
 *   sans score CVSS.
 */
export function isNoise(record: OsvRecord, dep: { ecosystem: string; name: string }): boolean {
  if (/^(DSA|DLA|DTSA|USN)-/.test(record.id)) return true;
  return (record.affected ?? []).some(
    (a) =>
      a.package?.name === dep.name &&
      a.package.ecosystem === dep.ecosystem &&
      a.ecosystem_specific?.urgency === 'unimportant',
  );
}

/**
 * Lance la recherche de vulnérabilités sur les dépendances présentes des dépôts suivis.
 * Sans `repositoryIds`, tous les dépôts suivis sont vérifiés (tâche planifiée).
 */
export async function matchVulnerabilities(
  db: Knex,
  osv: OsvClient,
  options: { repositoryIds?: number[] } = {},
): Promise<MatchResult> {
  const dependencies = await db('dependencies as d')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .where('r.is_tracked', true)
    .whereNull('d.removed_at')
    .whereNotNull('d.version')
    .modify((query) => {
      if (options.repositoryIds) query.whereIn('d.repository_id', options.repositoryIds);
    })
    .select<DependencyRow[]>('d.id', 'd.ecosystem', 'd.name', 'd.version');

  // 1. Un paquet commun à plusieurs dépôts n'est interrogé qu'une fois.
  const uniquePackages = new Map<string, DependencyRow>();
  for (const dep of dependencies) uniquePackages.set(packageKey(dep), dep);
  const packages = [...uniquePackages.values()];

  // 2. Interrogation d'OSV.dev.
  const answers = await osv.queryBatch(packages);
  const vulnsByPackage = new Map<string, string[]>();
  const wanted = new Map<string, string>();
  answers.forEach((vulns, index) => {
    vulnsByPackage.set(
      packageKey(packages[index]!),
      vulns.map((v) => v.id),
    );
    for (const vuln of vulns) wanted.set(vuln.id, vuln.modified);
  });

  // 3. Fiches détaillées, fusionnées par CVE. Les fiches retirées (« withdrawn ») sont ignorées.
  const records = await loadOsvRecords(db, osv, wanted);
  const active = [...records.values()].filter((record) => !record.withdrawn);
  await saveVulnerabilities(db, active);
  const activeById = new Map(active.map((record) => [record.id, record]));

  // 4. Correspondances : une par dépendance et par vulnérabilité canonique.
  const now = new Date();
  const matches: {
    dependency_id: number;
    vulnerability_id: string;
    fixed_version: string | null;
  }[] = [];
  for (const dep of dependencies) {
    const byCanonical = new Map<string, string | null>();
    for (const osvId of vulnsByPackage.get(packageKey(dep)) ?? []) {
      const record = activeById.get(osvId);
      if (!record || isNoise(record, dep)) continue;
      const id = canonicalId(record);
      const fixed = fixedVersionFor(record, dep.ecosystem, dep.name, dep.version);
      if (!byCanonical.has(id) || (fixed && !byCanonical.get(id))) byCanonical.set(id, fixed);
    }
    for (const [vulnerabilityId, fixedVersion] of byCanonical) {
      matches.push({
        dependency_id: dep.id,
        vulnerability_id: vulnerabilityId,
        fixed_version: fixedVersion,
      });
    }
  }

  let newFindings = 0;
  let fixedFindings = 0;
  await db.transaction(async (trx) => {
    for (let i = 0; i < matches.length; i += 500) {
      const inserted = await trx('findings')
        .insert(
          matches.slice(i, i + 500).map((m) => ({ ...m, first_seen_at: now, last_seen_at: now })),
        )
        .onConflict(['dependency_id', 'vulnerability_id'])
        .ignore()
        .returning('id');
      newFindings += inserted.length;
    }
    // Correspondances déjà connues : mise à jour, et réouverture si elles avaient été marquées
    // corrigées. Une requête par lot de 500 (et non une par correspondance) : les lignes du
    // lot sont passées en JSON et lues par jsonb_to_recordset.
    for (let i = 0; i < matches.length; i += 500) {
      await trx.raw(
        `update findings f
            set fixed_version = m.fixed_version,
                last_seen_at = ?,
                status = case when f.status = 'fixed' then 'open'::finding_status else f.status end,
                resolved_at = case when f.status = 'fixed' then null else f.resolved_at end
           from jsonb_to_recordset(?::jsonb)
                  as m(dependency_id integer, vulnerability_id text, fixed_version text)
          where f.dependency_id = m.dependency_id and f.vulnerability_id = m.vulnerability_id`,
        [now, JSON.stringify(matches.slice(i, i + 500))],
      );
    }
    // Correspondances qui ne sont plus signalées par OSV : passées à « corrigée ».
    const checkedIds = dependencies.map((d) => d.id);
    for (let i = 0; i < checkedIds.length; i += 1000) {
      fixedFindings += await trx('findings')
        .whereIn('dependency_id', checkedIds.slice(i, i + 1000))
        .andWhere('status', 'open')
        .andWhere('last_seen_at', '<', now)
        .update({ status: 'fixed', resolved_at: now });
    }
  });

  const result = {
    packages: packages.length,
    vulnerabilities: activeById.size,
    newFindings,
    fixedFindings,
  };
  logger.info({ ...result, repositoryIds: options.repositoryIds }, 'Correspondances mises à jour');
  return result;
}
