/**
 * Fichiers de dépendances à récupérer dans un dépôt (cf. cahier des besoins, section 7).
 *
 * Les fichiers « lockfile » donnent les versions exactes (et les dépendances transitives) ;
 * les « manifestes » donnent les dépendances déclarées. On récupère les deux :
 * osv-scanner lit en priorité les lockfiles, et les manifestes servent à savoir
 * quelles dépendances sont directes (déclarées par le projet) ou de développement.
 */
import path from 'node:path';

export type DependencyFileKind = 'lockfile' | 'manifest';

/** Noms exacts des fichiers reconnus, par type. */
const LOCKFILES = new Set([
  // npm / JavaScript
  'package-lock.json',
  'npm-shrinkwrap.json',
  'yarn.lock',
  'pnpm-lock.yaml',
  'bun.lock',
  // Python
  'poetry.lock',
  'Pipfile.lock',
  'pdm.lock',
  'uv.lock',
  'pylock.toml',
  // PHP
  'composer.lock',
  // Go (go.mod contient les versions exactes)
  'go.mod',
  // Rust
  'Cargo.lock',
  // Ruby
  'Gemfile.lock',
  'gems.locked',
  // .NET
  'packages.lock.json',
  // Java / Gradle
  'gradle.lockfile',
  'buildscript-gradle.lockfile',
  // Autres écosystèmes pris en charge par osv-scanner
  'pubspec.lock', // Dart
  'mix.lock', // Elixir
  'renv.lock', // R
  'Package.resolved', // Swift
  'conan.lock', // C/C++
  'cabal.project.freeze', // Haskell
  'stack.yaml.lock', // Haskell
]);

const MANIFESTS = new Set([
  'package.json',
  'pyproject.toml',
  'Pipfile',
  'pom.xml',
  'composer.json',
  'Cargo.toml',
  'Gemfile',
  'gems.rb',
  'packages.config',
]);

/** Dossiers jamais parcourus : dépendances installées, environnements virtuels, fixtures… */
const EXCLUDED_DIRECTORIES = new Set([
  'node_modules',
  'bower_components',
  'vendor',
  '.venv',
  'venv',
  '.tox',
  '.git',
  '__pycache__',
  // Jeux de données de test : faux projets, souvent volontairement vulnérables, qui ne
  // sont jamais déployés (ex. e2e/fixtures/projet/package-lock.json, Go testdata/).
  'fixtures',
  '__fixtures__',
  'test-fixtures',
  'test_fixtures',
  'testdata',
]);

/**
 * Indique si un fichier est dans un dossier à ne jamais analyser (dépendances installées,
 * environnements virtuels, fixtures de test). Vaut pour les fichiers de dépendances
 * comme pour les Dockerfile et fichiers de version (.nvmrc…).
 */
export function isIgnoredPath(filePath: string): boolean {
  return filePath
    .split('/')
    .slice(0, -1)
    .some((dir) => EXCLUDED_DIRECTORIES.has(dir.toLowerCase()));
}

/**
 * Indique si un chemin du dépôt est un fichier de dépendances à récupérer,
 * et de quel type. Renvoie null sinon.
 */
export function dependencyFileKind(filePath: string): DependencyFileKind | null {
  if (isIgnoredPath(filePath)) return null;
  const segments = filePath.split('/');
  const name = segments.at(-1) ?? '';
  if (LOCKFILES.has(name)) return 'lockfile';
  if (MANIFESTS.has(name)) return 'manifest';
  // requirements.txt, requirements-dev.txt, requirements/prod.txt…
  if (
    /^requirements.*\.txt$/i.test(name) ||
    (segments.at(-2) === 'requirements' && name.endsWith('.txt'))
  ) {
    return 'manifest';
  }
  if (name.endsWith('.csproj')) return 'manifest';
  return null;
}

/**
 * Vérifie qu'un chemin venant du dépôt peut être écrit sans risque dans un dossier
 * temporaire : relatif, sans « .. » (le contenu d'un dépôt n'est pas fiable).
 */
export function isSafeRelativePath(filePath: string): boolean {
  if (!filePath || filePath.includes('\0') || path.isAbsolute(filePath)) return false;
  const normalized = path.posix.normalize(filePath);
  return normalized === filePath && !normalized.startsWith('../') && normalized !== '..';
}
