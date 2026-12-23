/**
 * Lecture des fichiers de dépendances avec osv-scanner (Google, open source).
 *
 * osv-scanner sait lire les lockfiles et manifestes de la plupart des écosystèmes :
 * on lui confie cette partie délicate au lieu d'écrire nos propres lecteurs.
 * Il est lancé sur un dossier temporaire contenant uniquement les fichiers de
 * dépendances récupérés via l'API GitLab : aucun code du dépôt n'est exécuté.
 *
 * On n'utilise que l'inventaire qu'il produit (option --all-packages) ; la recherche
 * des vulnérabilités est faite ensuite par TrackCVE à partir de l'inventaire en base,
 * pour pouvoir re-vérifier chaque jour sans relire les dépôts.
 */
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

/** Un paquet trouvé par osv-scanner. */
export interface ScannedPackage {
  name: string;
  /** Version exacte, ou chaîne vide si seul un intervalle est connu (manifeste). */
  version: string;
  ecosystem: string;
  purl: string | null;
  /** Groupes de dépendances, ex. ["dev"] pour une devDependency npm. */
  groups: string[];
}

/** Paquets trouvés dans un fichier, chemin relatif à la racine du dépôt. */
export interface ScannedFile {
  path: string;
  packages: ScannedPackage[];
}

/** Forme (partielle) de la sortie JSON d'osv-scanner v2. */
interface OsvScannerOutput {
  results?: {
    source: { path: string; type: string };
    packages?: {
      package: { name: string; version?: string; ecosystem: string; purl?: string };
      dependency_groups?: string[];
    }[];
  }[];
}

/**
 * Codes de sortie d'osv-scanner : 0 = aucune vulnérabilité, 1 = vulnérabilités trouvées,
 * 128 = aucun fichier de dépendances reconnu. Tout autre code est une erreur.
 */
const OK_EXIT_CODES = new Set([0, 1, 128]);

/**
 * Transforme la sortie JSON d'osv-scanner en liste de fichiers et paquets,
 * avec des chemins relatifs au dossier analysé.
 */
export function parseOsvScannerOutput(output: OsvScannerOutput, rootDir: string): ScannedFile[] {
  return (output.results ?? []).map((result) => ({
    path: path.relative(rootDir, result.source.path).split(path.sep).join('/'),
    packages: (result.packages ?? []).map(({ package: pkg, dependency_groups }) => ({
      name: pkg.name,
      version: pkg.version ?? '',
      ecosystem: pkg.ecosystem,
      purl: pkg.purl ?? null,
      groups: dependency_groups ?? [],
    })),
  }));
}

/** Lance osv-scanner sur un dossier et renvoie l'inventaire trouvé. */
export async function runOsvScanner(
  binaryPath: string,
  rootDir: string,
  outputFile: string,
): Promise<ScannedFile[]> {
  const args = [
    'scan',
    'source',
    '--recursive',
    '--all-packages', // l'inventaire complet, pas seulement les paquets vulnérables
    '--format=json',
    `--output-file=${outputFile}`,
    '--no-call-analysis=all', // pas d'analyse du code (nous n'avons que les manifestes)
    '--verbosity=error',
    rootDir,
  ];

  await new Promise<void>((resolve, reject) => {
    execFile(
      binaryPath,
      args,
      { timeout: 5 * 60_000, maxBuffer: 10 * 1024 * 1024 },
      (error, _stdout, stderr) => {
        const code = error ? (typeof error.code === 'number' ? error.code : null) : 0;
        if (code !== null && OK_EXIT_CODES.has(code)) resolve();
        else
          reject(
            new Error(
              `osv-scanner a échoué (${error?.code ?? error?.signal}) : ${stderr.trim().slice(-500)}`,
            ),
          );
      },
    );
  });

  const raw = await readFile(outputFile, 'utf8').catch(() => '');
  if (!raw.trim()) return []; // code 128 : aucun fichier reconnu
  return parseOsvScannerOutput(JSON.parse(raw) as OsvScannerOutput, rootDir);
}
