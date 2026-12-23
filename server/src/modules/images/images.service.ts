/**
 * Analyse des images Docker d'un projet, pendant un scan complet :
 *
 * - images de base des Dockerfile (FROM python:3.12-slim…), sur Docker Hub ou un autre
 *   registre public, sans identifiants ;
 * - images publiées dans le registre GitLab du projet (tag « latest », sinon celui de la
 *   branche suivie), avec le jeton de la connexion (scope read_registry ou api).
 *
 * Chaque image est téléchargée sans Docker (registry.client.ts), puis osv-scanner relève
 * les paquets qu'elle contient : paquets système (Debian, Alpine, Ubuntu…) et paquets des
 * langages installés (pip, npm…). Ces paquets rejoignent l'inventaire du projet comme
 * dépendances transitives d'un « fichier » nommé « image:<référence> ». La recherche des
 * vulnérabilités, les alertes et la note fonctionnent ensuite comme pour le reste.
 *
 * Une image déjà analysée n'est pas re-téléchargée tant que son empreinte ne change pas
 * (table image_scans) : utile pour une image de base commune à plusieurs projets, et pour
 * rester sous la limite de téléchargements anonymes de Docker Hub.
 */
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Knex } from 'knex';
import { errorMessage } from '../../lib/http-error.js';
import { logger } from '../../logger.js';
import { isDockerfile } from '../enrichment/runtimes.js';
import type { ScannedPackage } from '../scans/osv-scanner.js';
import {
  parseImageReference,
  RegistryClient,
  type ImageReference,
  type RegistryCredentials,
} from './registry.client.js';

/** Image à analyser et d'où elle vient (affiché dans les avertissements). */
export interface ImageTarget {
  image: ImageReference;
  source: string; // ex. « Dockerfile » ou « registre GitLab »
}

/** Une analyse d'image en cache reste valable 30 jours si l'empreinte n'a pas changé. */
const CACHE_DAYS = 30;

/**
 * Images de base des Dockerfile. Les variables déclarées par ARG avant le premier FROM
 * sont remplacées par leur valeur par défaut ; les étapes intermédiaires
 * (« FROM build AS final ») sont ignorées.
 */
export function baseImagesFromDockerfiles(files: Map<string, string>): ImageTarget[] {
  const targets = new Map<string, ImageTarget>();
  for (const [filePath, content] of files) {
    if (!isDockerfile(path.posix.basename(filePath))) continue;
    const args = new Map<string, string>();
    const stages = new Set<string>();
    for (const line of content.split(/\r?\n/)) {
      const arg = /^\s*ARG\s+(\w+)=["']?([^"'\s]+)["']?/i.exec(line);
      if (arg) args.set(arg[1]!, arg[2]!);
      const from = /^\s*FROM\s+(?:--\S+\s+)*(\S+)(?:\s+AS\s+(\S+))?/i.exec(line);
      if (!from) continue;
      const raw = from[1]!.replace(
        /\$\{?(\w+)\}?/g,
        (whole, name: string) => args.get(name) ?? whole,
      );
      if (from[2]) stages.add(from[2].toLowerCase());
      if (stages.has(raw.toLowerCase()) && raw.toLowerCase() !== from[2]?.toLowerCase()) continue;
      const image = parseImageReference(raw);
      if (image && !targets.has(image.canonical))
        targets.set(image.canonical, { image, source: filePath });
    }
  }
  return [...targets.values()];
}

/** Choisit le tag à analyser pour une image du registre : latest, sinon la branche suivie. */
export function pickRegistryTag(
  tags: { name: string; location: string }[],
  branch: string,
): { name: string; location: string } | null {
  const slug = branch.toLowerCase().replace(/[^a-z0-9._-]/g, '-');
  return (
    tags.find((t) => t.name === 'latest') ??
    tags.find((t) => t.name === branch || t.name === slug) ??
    [...tags].sort((a, b) => a.name.localeCompare(b.name)).at(-1) ??
    null
  );
}

/** Forme (partielle) de la sortie JSON d'osv-scanner en mode image. */
export interface ImageScanOutput {
  results?: {
    packages?: { package: { name: string; version?: string; ecosystem: string; purl?: string } }[];
  }[];
}

/** Lance osv-scanner sur une archive d'image et renvoie les paquets trouvés. */
async function runImageScan(binaryPath: string, archive: string, outputFile: string) {
  await new Promise<void>((resolve, reject) => {
    execFile(
      binaryPath,
      [
        'scan',
        'image',
        '--archive',
        '--all-packages',
        '--format=json',
        `--output-file=${outputFile}`,
        '--verbosity=error',
        archive,
      ],
      { timeout: 10 * 60_000, maxBuffer: 10 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
        // 0 = rien trouvé, 1 = vulnérabilités trouvées, 128 = aucun paquet reconnu.
        if (code === 0 || code === 1 || code === 128) resolve();
        else reject(new Error(`osv-scanner (image) a échoué : ${stderr.trim().slice(-300)}`));
      },
    );
  });
  const raw = await readFile(outputFile, 'utf8').catch(() => '');
  if (!raw.trim()) return [];
  return imagePackages(JSON.parse(raw) as ImageScanOutput);
}

/** Version Debian sans epoch : « 1:2.38.1-5 » → « 2.38.1-5 ». */
const withoutEpoch = (version: string) => version.replace(/^\d+:/, '');

/**
 * Paquets distincts d'une image d'après la sortie d'osv-scanner.
 *
 * Les paquets système sont nommés par paquet source (ex. util-linux), mais leur version
 * vient du paquet binaire : deux binaires d'une même source peuvent annoncer la même
 * version avec et sans epoch (« 2.38.1-5+deb12u1 » et « 1:2.38.1-5+deb12u1 »).
 * On n'en garde qu'un, la forme sans epoch, qui est celle des fiches OSV de la source ;
 * sinon chaque vulnérabilité de ce paquet serait comptée deux fois.
 */
export function imagePackages(output: ImageScanOutput): ScannedPackage[] {
  return dedupeImagePackages(
    (output.results ?? []).flatMap((result) =>
      (result.packages ?? []).map(({ package: pkg }) => ({
        name: pkg.name,
        version: pkg.version ?? '',
        ecosystem: pkg.ecosystem,
        purl: pkg.purl ?? null,
        groups: [],
      })),
    ),
  );
}

/** Retire les paquets sans version et les doublons (voir imagePackages). */
export function dedupeImagePackages(list: ScannedPackage[]): ScannedPackage[] {
  const packages = new Map<string, ScannedPackage>();
  for (const pkg of list) {
    if (!pkg.version) continue;
    const isOsPackage = /^(Debian|Ubuntu)(:|$)/.test(pkg.ecosystem);
    const version = isOsPackage ? withoutEpoch(pkg.version) : pkg.version;
    const key = `${pkg.ecosystem}\u0000${pkg.name}\u0000${version}`;
    // La forme sans epoch l'emporte, quel que soit l'ordre d'apparition.
    if (packages.has(key) && version !== pkg.version) continue;
    packages.set(key, pkg);
  }
  return [...packages.values()];
}

export interface ImageScanOptions {
  binaryPath: string;
  maxBytes: number;
  credentials?: RegistryCredentials;
  caCertificate?: string | null;
}

/**
 * Paquets contenus dans une image : depuis le cache si l'empreinte n'a pas changé,
 * sinon téléchargement puis analyse (dossier temporaire supprimé ensuite).
 */
export async function scanImage(
  db: Knex,
  image: ImageReference,
  options: ImageScanOptions,
): Promise<ScannedPackage[]> {
  const cached = await db('image_scans')
    .where({ reference: image.canonical })
    .first<{ digest: string | null; packages: ScannedPackage[]; scanned_at: Date } | undefined>();
  const fresh = (date: Date) => Date.now() - date.getTime() < CACHE_DAYS * 86_400_000;

  const client = new RegistryClient(image, {
    credentials: options.credentials,
    caCertificate: options.caCertificate,
  });
  const workDir = await mkdtemp(path.join(os.tmpdir(), 'trackcve-image-'));
  try {
    // Requête HEAD : ne compte pas dans la limite de téléchargements de Docker Hub.
    let digest: string | null;
    try {
      digest = await client.headDigest();
    } catch (error) {
      // Registre indisponible : on garde l'analyse en cache.
      if (cached && fresh(cached.scanned_at)) return dedupeImagePackages(cached.packages);
      throw error;
    }
    if (cached && digest && cached.digest === digest && fresh(cached.scanned_at))
      return dedupeImagePackages(cached.packages); // analyses antérieures à la déduplication

    const { manifest } = await client.getManifest();
    const archive = await client.saveArchive(manifest, workDir, options.maxBytes);
    const packages = await runImageScan(
      options.binaryPath,
      archive,
      path.join(workDir, 'result.json'),
    );
    await db('image_scans')
      .insert({
        reference: image.canonical,
        digest,
        packages: JSON.stringify(packages),
        scanned_at: new Date(),
      })
      .onConflict('reference')
      .merge();
    logger.info({ image: image.canonical, packages: packages.length }, 'Image analysée');
    return packages;
  } finally {
    await client.close();
    await rm(workDir, { recursive: true, force: true });
  }
}

/** Message d'avertissement lisible pour une image qui n'a pas pu être analysée. */
export const imageWarning = (target: ImageTarget, error: unknown) =>
  `Image ${target.image.canonical} (${target.source}) non analysée : ${errorMessage(error)}`;

/**
 * Le registre appartient-il à l'instance GitLab de la connexion ? Le jeton n'est envoyé
 * qu'à ce registre-là (même hôte, ou « registry. » + hôte, ou hôte annoncé par l'API).
 */
export function isGitLabRegistry(registry: string, gitlabUrl: string, known: Set<string>): boolean {
  const host = new URL(gitlabUrl).host.toLowerCase();
  const target = registry.toLowerCase();
  return target === host || target === `registry.${host}` || known.has(target);
}

/** Projet à analyser, avec sa connexion GitLab. */
export interface ProjectImagesInput {
  projectId: string;
  branch: string;
  gitlabUrl: string;
  token: string;
  username: string | null;
  tokenScopes: string[];
  caCertificate: string | null;
  listRegistryImages: (
    projectId: string,
  ) => Promise<{ path: string; location: string; tags: { name: string; location: string }[] }[]>;
}

/**
 * Analyse les images d'un projet : images de base des Dockerfile, puis images de son
 * registre GitLab. Renvoie un « fichier » par image, et les avertissements à afficher.
 * Une image en échec n'interrompt jamais le scan.
 */
export async function scanProjectImages(
  db: Knex,
  config: { OSV_SCANNER_PATH: string; IMAGE_MAX_MB: number; IMAGES_PER_REPOSITORY: number },
  files: Map<string, string>,
  project: ProjectImagesInput,
): Promise<{ scanned: { path: string; packages: ScannedPackage[] }[]; warnings: string[] }> {
  const warnings: string[] = [];
  const targets = baseImagesFromDockerfiles(files);

  // Images du registre GitLab du projet (scope read_registry ou api pour les télécharger).
  const canPull = project.tokenScopes.some((s) => s === 'read_registry' || s === 'api');
  const knownRegistries = new Set<string>();
  const registryImages = await project.listRegistryImages(project.projectId).catch((error) => {
    warnings.push(`Registre GitLab non consulté : ${errorMessage(error)}`);
    return [];
  });
  let skipped = 0;
  for (const repo of registryImages) {
    const tag = pickRegistryTag(repo.tags, project.branch);
    const image = tag ? parseImageReference(tag.location) : null;
    if (!image) continue;
    knownRegistries.add(image.registry.toLowerCase());
    if (!canPull) {
      skipped++;
      continue;
    }
    if (!targets.some((t) => t.image.canonical === image.canonical))
      targets.push({ image, source: 'registre GitLab' });
  }

  if (skipped)
    warnings.push(
      `${skipped} image(s) du registre GitLab non analysée(s) : ajoutez le scope read_registry au jeton de la connexion.`,
    );

  if (targets.length > config.IMAGES_PER_REPOSITORY) {
    warnings.push(
      `${targets.length} images trouvées : seules les ${config.IMAGES_PER_REPOSITORY} premières sont analysées.`,
    );
    targets.length = config.IMAGES_PER_REPOSITORY;
  }

  const scanned: { path: string; packages: ScannedPackage[] }[] = [];
  for (const target of targets) {
    const ownRegistry = isGitLabRegistry(target.image.registry, project.gitlabUrl, knownRegistries);
    try {
      const packages = await scanImage(db, target.image, {
        binaryPath: config.OSV_SCANNER_PATH,
        maxBytes: config.IMAGE_MAX_MB * 1024 * 1024,
        // Identifiants et autorité interne seulement pour le registre de l'instance GitLab.
        credentials: ownRegistry
          ? { username: project.username ?? 'trackcve', password: project.token }
          : undefined,
        caCertificate: ownRegistry ? project.caCertificate : null,
      });
      scanned.push({ path: `image:${target.image.canonical}`, packages });
    } catch (error) {
      warnings.push(imageWarning(target, error));
    }
  }
  return { scanned, warnings };
}
