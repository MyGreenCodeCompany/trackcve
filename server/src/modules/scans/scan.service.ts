/**
 * Scan d'un dépôt (job `scan-repository`) :
 *
 * 1. récupère le SHA du dernier commit de la branche suivie ; si le code n'a pas changé
 *    depuis le dernier scan, l'inventaire n'est pas relu (scan incrémental) ;
 * 2. liste l'arborescence et télécharge uniquement les fichiers de dépendances, via l'API ;
 * 3. les fait lire par osv-scanner dans un dossier temporaire ;
 * 4. met à jour l'inventaire en base (une dépendance disparue est marquée, pas supprimée) ;
 * 5. cherche les vulnérabilités de ce dépôt sur OSV.dev ;
 * 6. analyse les images Docker du projet (images de base des Dockerfile, registre GitLab) ;
 * 7. relève les versions de runtimes (Dockerfile, .nvmrc…) et complète les données
 *    externes : EPSS, catalogue KEV, paquets dépréciés ou abandonnés.
 *
 * Chaque scan est journalisé dans `scan_runs`, visible dans l'écran Projets.
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Knex } from 'knex';
import type { AppContext } from '../../context.js';
import { errorMessage } from '../../lib/http-error.js';
import { logger } from '../../logger.js';
import { clientFor, getConnectionRow } from '../connections/connections.service.js';
import { ForgeError as GitLabError } from '../connections/forge.js';
import { OsvClient } from '../vulnerabilities/osv.client.js';
import { enrichAfterScan } from '../enrichment/enrichment.service.js';
import { saveRuntimeUsages } from '../enrichment/runtime-eol.service.js';
import { detectRuntimes, isRuntimeFile } from '../enrichment/runtimes.js';
import { matchVulnerabilities } from '../vulnerabilities/matching.service.js';
import { declaredDependenciesFor, normalizeName } from './direct-deps.js';
import { dependencyFileKind, isIgnoredPath, isSafeRelativePath } from './dependency-files.js';
import { runOsvScanner, type ScannedFile } from './osv-scanner.js';
import { scanProjectImages } from '../images/images.service.js';
import { decryptSecret } from '../../lib/crypto.js';
import { buildPurl } from './purl.js';

/** Limites de sécurité : le contenu d'un dépôt n'est pas fiable. */
export const SCAN_LIMITS = {
  maxFiles: 500,
  maxFileBytes: 10 * 1024 * 1024,
  maxTreeEntries: 200_000,
};

export interface ScanResult {
  status: 'ok' | 'skipped' | 'error';
  commitSha?: string;
  inventoryChanged: boolean;
  filesCount?: number;
  packagesCount?: number;
  newFindings?: number;
  error?: string;
}

interface RepositoryRow {
  id: number;
  kind: 'project' | 'server';
  last_report_at: Date | null;
  connection_id: number;
  external_id: string;
  full_name: string;
  default_branch: string | null;
  tracked_branch: string | null;
  is_tracked: boolean;
  last_commit_sha: string | null;
  scan_status: string;
}

/** Une dépendance prête à être enregistrée. */
interface InventoryEntry {
  ecosystem: string;
  name: string;
  version: string | null;
  versionSpec: string | null;
  isDirect: boolean;
  isDev: boolean;
  purl: string;
}

/** Préfixe du « fichier » qui représente une image Docker dans l'inventaire. */
export const IMAGE_PREFIX = 'image:';

/** Une dépendance de dev d'après osv-scanner (ex. devDependencies npm, require-dev composer). */
const isDevGroup = (groups: string[]) => groups.some((group) => /dev|test/i.test(group));

/**
 * Transforme la sortie d'osv-scanner en inventaire, en déterminant pour chaque paquet
 * s'il est direct et s'il ne sert qu'au développement.
 */
export function buildInventory(scanned: ScannedFile, files: Map<string, string>): InventoryEntry[] {
  // Paquets d'une image Docker : toujours transitifs (on met à jour l'image, pas le paquet).
  const isImage = scanned.path.startsWith(IMAGE_PREFIX);
  const declared = isImage ? new Map() : declaredDependenciesFor(scanned.path, files);
  const entries = new Map<string, InventoryEntry>();
  for (const pkg of scanned.packages) {
    const key = `${pkg.ecosystem}\u0000${pkg.name}\u0000${pkg.version}`;
    if (entries.has(key)) continue; // un même paquet peut apparaître plusieurs fois dans un lockfile
    const declaration = declared?.get(normalizeName(pkg.name));
    // Sans manifeste lisible, on considère la dépendance comme directe (prudence).
    const isDirect = declared === null || declaration !== undefined;
    entries.set(key, {
      ecosystem: pkg.ecosystem,
      name: pkg.name,
      version: pkg.version || null,
      versionSpec: pkg.version ? null : (declaration?.spec ?? null),
      isDirect,
      isDev: isDevGroup(pkg.groups) || declaration?.dev === true,
      // On reconstruit le purl nous-mêmes : celui d'osv-scanner ajoute des qualificatifs
      // internes (ex. « ?source=PUBLIC_REGISTRY ») inutiles dans un SBOM.
      purl: buildPurl(pkg.ecosystem, pkg.name, pkg.version || null),
    });
  }
  return [...entries.values()];
}

/**
 * Écosystème principal d'un fichier : le plus représenté. Une image mêle paquets système
 * (Debian:12…) et paquets des langages (PyPI…) : c'est le système qui la décrit le mieux.
 */
export function mainEcosystem(inventory: { ecosystem: string }[]): string | null {
  const counts = new Map<string, number>();
  for (const { ecosystem } of inventory) counts.set(ecosystem, (counts.get(ecosystem) ?? 0) + 1);
  let best: string | null = null;
  for (const [ecosystem, count] of counts)
    if (best === null || count > counts.get(best)!) best = ecosystem;
  return best;
}

/** Télécharge les fichiers de dépendances du dépôt au commit donné. */
async function fetchDependencyFiles(
  ctx: AppContext,
  repo: RepositoryRow,
  commitSha: string,
): Promise<{ files: Map<string, string>; warnings: string[] }> {
  const connection = await getConnectionRow(ctx.db, repo.connection_id);
  const client = clientFor(ctx, connection);
  const warnings: string[] = [];
  try {
    const paths: string[] = [];
    let entries = 0;
    for await (const entry of client.listTree(repo.external_id, commitSha)) {
      if (++entries > SCAN_LIMITS.maxTreeEntries) {
        warnings.push(`Arborescence tronquée à ${SCAN_LIMITS.maxTreeEntries} entrées.`);
        break;
      }
      if (
        entry.type === 'blob' &&
        !isIgnoredPath(entry.path) &&
        (dependencyFileKind(entry.path) || isRuntimeFile(entry.path)) &&
        isSafeRelativePath(entry.path)
      ) {
        paths.push(entry.path);
      }
    }
    if (paths.length > SCAN_LIMITS.maxFiles) {
      warnings.push(
        `${paths.length} fichiers de dépendances : seuls les ${SCAN_LIMITS.maxFiles} premiers sont lus.`,
      );
      paths.length = SCAN_LIMITS.maxFiles;
    }

    const files = new Map<string, string>();
    // Téléchargement par petits groupes pour ménager l'instance GitLab.
    for (let i = 0; i < paths.length; i += 4) {
      await Promise.all(
        paths.slice(i, i + 4).map(async (filePath) => {
          try {
            const content = await client.getRawFile(
              repo.external_id,
              filePath,
              commitSha,
              SCAN_LIMITS.maxFileBytes,
            );
            files.set(filePath, content.toString('utf8'));
          } catch (error) {
            if (error instanceof GitLabError && error.kind === 'too_large')
              warnings.push(error.message);
            else throw error;
          }
        }),
      );
    }
    return { files, warnings };
  } finally {
    await client.close();
  }
}

/** Fait lire les fichiers par osv-scanner, dans un dossier temporaire supprimé ensuite. */
async function scanFiles(binaryPath: string, files: Map<string, string>): Promise<ScannedFile[]> {
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'trackcve-'));
  try {
    const sourceDir = path.join(workDir, 'src');
    for (const [filePath, content] of files) {
      // Dockerfile, .nvmrc… servent seulement à détecter les runtimes.
      if (!dependencyFileKind(filePath)) continue;
      const target = path.join(sourceDir, filePath);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, content);
    }
    await mkdir(sourceDir, { recursive: true });
    return await runOsvScanner(binaryPath, sourceDir, path.join(workDir, 'result.json'));
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}

/** Analyse les images Docker du dépôt (voir images.service.ts). */
async function scanImagesOf(
  ctx: AppContext,
  repo: RepositoryRow,
  branch: string,
  files: Map<string, string>,
) {
  const connection = await getConnectionRow(ctx.db, repo.connection_id);
  const client = clientFor(ctx, connection);
  try {
    return await scanProjectImages(ctx.db, ctx.config, files, {
      projectId: repo.external_id,
      branch,
      gitlabUrl: connection.base_url,
      token: decryptSecret(connection.token_encrypted, ctx.config.APP_ENCRYPTION_KEY),
      username: connection.username,
      // Registre privé : GitLab seulement (ghcr.io n'est pas lu, seules les images publiques).
      tokenScopes: connection.provider === 'gitlab' ? connection.token_scopes : [],
      caCertificate: connection.ca_certificate,
      listRegistryImages: (projectId) => client.listRegistryImages(projectId),
    });
  } finally {
    await client.close();
  }
}

/**
 * Enregistre l'inventaire du dépôt. Les fichiers et dépendances absents de ce scan
 * sont marqués « retirés », et leurs vulnérabilités ouvertes passent à « corrigée ».
 */
async function saveInventory(
  db: Knex,
  repositoryId: number,
  commitSha: string,
  scanned: ScannedFile[],
  files: Map<string, string>,
): Promise<number> {
  const now = new Date();
  let packagesCount = 0;

  await db.transaction(async (trx) => {
    for (const file of scanned) {
      const inventory = buildInventory(file, files);
      packagesCount += inventory.length;
      const [manifest] = await trx('manifest_files')
        .insert({
          repository_id: repositoryId,
          path: file.path,
          ecosystem: mainEcosystem(inventory) ?? file.packages[0]?.ecosystem ?? 'inconnu',
          kind: file.path.startsWith(IMAGE_PREFIX)
            ? 'image'
            : (dependencyFileKind(file.path) ?? 'lockfile'),
          commit_sha: commitSha,
          parsed_at: now,
        })
        .onConflict(['repository_id', 'path'])
        .merge({ commit_sha: commitSha, parsed_at: now, removed_at: null })
        .returning<{ id: number }[]>('id');

      for (let i = 0; i < inventory.length; i += 500) {
        await trx('dependencies')
          .insert(
            inventory.slice(i, i + 500).map((dep) => ({
              repository_id: repositoryId,
              manifest_file_id: manifest!.id,
              ecosystem: dep.ecosystem,
              name: dep.name,
              version: dep.version,
              version_spec: dep.versionSpec,
              is_direct: dep.isDirect,
              is_dev: dep.isDev,
              purl: dep.purl,
              first_seen_at: now,
              last_seen_at: now,
            })),
          )
          .onConflict(['repository_id', 'manifest_file_id', 'ecosystem', 'name', 'version'])
          // Dépendance déjà connue : on la met à jour et on la marque à nouveau présente.
          .merge({
            version_spec: trx.raw('excluded.version_spec'),
            is_direct: trx.raw('excluded.is_direct'),
            is_dev: trx.raw('excluded.is_dev'),
            purl: trx.raw('excluded.purl'),
            last_seen_at: now,
            removed_at: null,
          });
      }
    }

    // Fichiers et dépendances qui ont disparu depuis le scan précédent.
    await trx('manifest_files')
      .where({ repository_id: repositoryId })
      .whereNull('removed_at')
      .whereNot('parsed_at', now)
      .update({ removed_at: now });
    const removed = await trx('dependencies')
      .where({ repository_id: repositoryId })
      .whereNull('removed_at')
      .andWhere('last_seen_at', '<', now)
      .update({ removed_at: now })
      .returning<{ id: number }[]>('id');
    const removedIds = removed.map((row) => row.id);
    for (let i = 0; i < removedIds.length; i += 1000) {
      await trx('findings')
        .whereIn('dependency_id', removedIds.slice(i, i + 1000))
        .andWhere('status', 'open')
        .update({ status: 'fixed', resolved_at: now });
    }
  });
  return packagesCount;
}

/**
 * Scanne un dépôt suivi. Ne lève pas d'erreur pour les problèmes « définitifs »
 * (jeton refusé, branche introuvable) : ils sont enregistrés et affichés.
 * Les erreurs temporaires (réseau) sont relancées pour que la file de jobs réessaie.
 */
export async function scanRepository(
  ctx: AppContext,
  repositoryId: number,
  options: { force?: boolean } = {},
): Promise<ScanResult> {
  const repo = await ctx
    .db('repositories')
    .where({ id: repositoryId })
    .first<RepositoryRow | undefined>();
  if (!repo || !repo.is_tracked) return { status: 'skipped', inventoryChanged: false };

  const [run] = await ctx
    .db('scan_runs')
    .insert({ repository_id: repo.id })
    .returning<{ id: number }[]>('id');
  await ctx
    .db('repositories')
    .where({ id: repo.id })
    .update({ scan_status: 'running', updated_at: ctx.db.fn.now() });
  const log = logger.child({ repository: repo.full_name });

  const finish = async (result: ScanResult) => {
    await ctx
      .db('scan_runs')
      .where({ id: run!.id })
      .update({
        finished_at: new Date(),
        status: result.status,
        commit_sha: result.commitSha ?? null,
        inventory_changed: result.inventoryChanged,
        files_count: result.filesCount ?? null,
        packages_count: result.packagesCount ?? null,
        new_findings_count: result.newFindings ?? null,
        error: result.error ?? null,
      });
    await ctx
      .db('repositories')
      .where({ id: repo.id })
      .update({
        scan_status: result.status === 'error' ? 'error' : 'ok',
        scan_error: result.error ?? null,
        last_scan_at: new Date(),
        ...(result.commitSha && result.status !== 'error'
          ? { last_commit_sha: result.commitSha }
          : {}),
        updated_at: ctx.db.fn.now(),
      });
    return result;
  };

  try {
    // Serveur : l'inventaire arrive du serveur lui-même (voir modules/servers) ;
    // un « scan » re-vérifie seulement cet inventaire sur OSV.dev.
    if (repo.kind === 'server') {
      if (!repo.last_report_at)
        return await finish({
          status: 'error',
          inventoryChanged: false,
          error: 'Aucun inventaire reçu : lancez la commande d’installation sur le serveur.',
        });
      const match = await matchVulnerabilities(ctx.db, new OsvClient(ctx.config.OSV_API_URL), {
        repositoryIds: [repo.id],
      });
      await enrichAfterScan(ctx.db, ctx.config, [repo.id]);
      const packagesCount = await ctx
        .db('dependencies')
        .where({ repository_id: repo.id })
        .whereNull('removed_at')
        .count<{ count: string }[]>({ count: '*' });
      return await finish({
        status: 'ok',
        inventoryChanged: true,
        filesCount: 1,
        packagesCount: Number(packagesCount[0]?.count ?? 0),
        newFindings: match.newFindings,
      });
    }

    const branch = repo.tracked_branch || repo.default_branch;
    if (!branch)
      return await finish({
        status: 'error',
        inventoryChanged: false,
        error: 'Dépôt vide : aucune branche.',
      });

    const connection = await getConnectionRow(ctx.db, repo.connection_id);
    const client = clientFor(ctx, connection);
    let commitSha: string;
    try {
      commitSha = await client.getBranchHead(repo.external_id, branch);
    } finally {
      await client.close();
    }

    // Scan incrémental : le code n'a pas changé, l'inventaire en base est à jour.
    // On ne relit pas les fichiers, mais on re-vérifie l'inventaire sur OSV.dev (rapide).
    if (!options.force && commitSha === repo.last_commit_sha && repo.scan_status !== 'error') {
      const match = await matchVulnerabilities(ctx.db, new OsvClient(ctx.config.OSV_API_URL), {
        repositoryIds: [repo.id],
      });
      await enrichAfterScan(ctx.db, ctx.config, [repo.id]);
      log.info({ newFindings: match.newFindings }, 'Code inchangé, inventaire conservé');
      return await finish({
        status: 'skipped',
        commitSha,
        inventoryChanged: false,
        newFindings: match.newFindings,
      });
    }

    const { files, warnings } = await fetchDependencyFiles(ctx, repo, commitSha);
    const scanned = await scanFiles(ctx.config.OSV_SCANNER_PATH, files);
    if (ctx.config.IMAGE_SCAN) {
      const images = await scanImagesOf(ctx, repo, branch, files);
      scanned.push(...images.scanned);
      warnings.push(...images.warnings);
    }
    const packagesCount = await saveInventory(ctx.db, repo.id, commitSha, scanned, files);
    const match = await matchVulnerabilities(ctx.db, new OsvClient(ctx.config.OSV_API_URL), {
      repositoryIds: [repo.id],
    });
    await saveRuntimeUsages(ctx.db, repo.id, detectRuntimes(files));
    await enrichAfterScan(ctx.db, ctx.config, [repo.id]);

    log.info(
      { files: scanned.length, packagesCount, newFindings: match.newFindings },
      'Scan terminé',
    );
    return await finish({
      status: 'ok',
      commitSha,
      inventoryChanged: true,
      filesCount: scanned.length,
      packagesCount,
      newFindings: match.newFindings,
      error: warnings.length ? warnings.join(' ') : undefined,
    });
  } catch (error) {
    const message = errorMessage(error);
    log.warn({ err: error }, 'Échec du scan');
    await finish({ status: 'error', inventoryChanged: false, error: message });
    const temporary =
      !(error instanceof GitLabError) || error.kind === 'unreachable' || error.kind === 'http';
    if (temporary) throw error;
    return { status: 'error', inventoryChanged: false, error: message };
  }
}
