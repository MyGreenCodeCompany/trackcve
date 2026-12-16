/**
 * Dépendances directes : celles que le projet déclare lui-même.
 *
 * osv-scanner donne la liste complète des paquets d'un lockfile (directs + transitifs)
 * mais pas toujours lesquels sont directs. Or la règle d'alerte en dépend : un mail
 * immédiat n'est envoyé que pour une dépendance directe de production.
 *
 * On lit donc le manifeste correspondant (package.json à côté du package-lock.json…).
 * Ces lectures sont volontairement simples : quelques expressions régulières, aucun
 * code du dépôt n'est exécuté. Quand on ne sait pas, on considère la dépendance
 * comme directe : mieux vaut une alerte de trop qu'une alerte manquée.
 */
import path from 'node:path';

/** Une dépendance déclarée : dev ou non, et sa contrainte de version (ex. « ^4.17.0 »). */
export interface DeclaredDependency {
  dev: boolean;
  spec: string | null;
}

/** Dépendances déclarées, indexées par nom normalisé (cf. `normalizeName`). */
export type DeclaredDependencies = Map<string, DeclaredDependency>;

/** Contenu des fichiers récupérés, indexé par chemin dans le dépôt. */
export type FileContents = Map<string, string>;

/**
 * Normalise un nom de paquet pour comparer manifeste et lockfile :
 * minuscules, et pour Python « Django_REST.framework » = « django-rest-framework ».
 */
export function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[-_.]+/g, '-');
}

/** Ajoute une dépendance ; une dépendance déclarée en prod et en dev reste « prod ». */
function add(target: DeclaredDependencies, name: string, dev: boolean, spec: string | null = null) {
  const key = normalizeName(name);
  const existing = target.get(key);
  if (!existing || (existing.dev && !dev))
    target.set(key, { dev, spec: spec ?? existing?.spec ?? null });
}

/** Fichiers du même dossier que `filePath` ou de ses sous-dossiers (monorepos), portant ce nom. */
function filesNamed(
  files: FileContents,
  dir: string,
  name: string,
  includeSubdirs: boolean,
): string[] {
  const result: string[] = [];
  for (const [filePath, content] of files) {
    if (path.posix.basename(filePath) !== name) continue;
    const fileDir = path.posix.dirname(filePath);
    if (fileDir === dir || (includeSubdirs && (dir === '.' || fileDir.startsWith(`${dir}/`)))) {
      result.push(content);
    }
  }
  return result;
}

function safeJson(content: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(content);
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Ajoute les clés d'un objet JSON { nom: version } comme dépendances. */
function addJsonDeps(
  target: DeclaredDependencies,
  deps: unknown,
  dev: boolean,
  skip?: (name: string) => boolean,
) {
  if (!deps || typeof deps !== 'object') return;
  for (const [name, spec] of Object.entries(deps)) {
    if (!skip?.(name)) add(target, name, dev, typeof spec === 'string' ? spec : null);
  }
}

// --- Lecteurs par écosystème -------------------------------------------------

/** package.json (npm, yarn, pnpm, bun). */
export function parsePackageJson(content: string, target: DeclaredDependencies = new Map()) {
  const json = safeJson(content);
  if (!json) return target;
  addJsonDeps(target, json.dependencies, false);
  addJsonDeps(target, json.optionalDependencies, false);
  addJsonDeps(target, json.peerDependencies, false);
  addJsonDeps(target, json.devDependencies, true);
  return target;
}

/** composer.json (PHP) ; « php » et les extensions « ext-* » ne sont pas des paquets. */
export function parseComposerJson(content: string, target: DeclaredDependencies = new Map()) {
  const json = safeJson(content);
  if (!json) return target;
  const notAPackage = (name: string) =>
    name === 'php' || name.startsWith('ext-') || name.startsWith('lib-');
  addJsonDeps(target, json.require, false, notAPackage);
  addJsonDeps(target, json['require-dev'], true, notAPackage);
  return target;
}

/** go.mod : les lignes marquées « // indirect » sont des dépendances transitives. */
export function parseGoMod(content: string): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  add(target, 'stdlib', false); // la bibliothèque standard de Go est toujours « directe »
  let inBlock = false;
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (/^require\s*\($/.test(line)) {
      inBlock = true;
      continue;
    }
    if (inBlock && line === ')') {
      inBlock = false;
      continue;
    }
    const declaration = inBlock ? line : /^require\s+(.+)$/.exec(line)?.[1];
    if (!declaration || line.includes('// indirect')) continue;
    const [name, version] = declaration.split(/\s+/);
    if (name && version) add(target, name, false, version);
  }
  return target;
}

/** Gemfile.lock : la section DEPENDENCIES liste les gems déclarées dans le Gemfile. */
export function parseGemfileLock(content: string): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  let inDependencies = false;
  for (const line of content.split('\n')) {
    if (/^\S/.test(line)) {
      inDependencies = line.trim() === 'DEPENDENCIES';
      continue;
    }
    const match = inDependencies ? /^ {2}([^\s!(]+)!?\s*(?:\((.+)\))?/.exec(line) : null;
    if (match) add(target, match[1]!, false, match[2] ?? null);
  }
  return target;
}

/** packages.lock.json (NuGet) : chaque paquet indique s'il est « Direct » ou « Transitive ». */
export function parseNugetLock(content: string): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  const frameworks = safeJson(content)?.dependencies;
  if (!frameworks || typeof frameworks !== 'object') return target;
  for (const packages of Object.values(frameworks)) {
    if (!packages || typeof packages !== 'object') continue;
    for (const [name, info] of Object.entries(
      packages as Record<string, { type?: string; requested?: string }>,
    )) {
      if (info?.type === 'Direct') add(target, name, false, info.requested ?? null);
    }
  }
  return target;
}

/** Nom et contrainte d'une ligne de dépendance Python (« Django[argon2]>=4.2 ; python_version>'3' »). */
function parsePythonRequirement(requirement: string): { name: string; spec: string | null } | null {
  const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*(?:\[[^\]]*\])?\s*([^;#]*)/.exec(requirement);
  if (!match) return null;
  return { name: match[1]!, spec: match[2]?.trim() || null };
}

/** requirements*.txt : toutes les lignes sont des dépendances directes. */
export function parseRequirementsTxt(content: string, dev: boolean): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  for (const rawLine of content.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('-')) continue; // options (-r, -e, --hash…)
    const requirement = parsePythonRequirement(line);
    if (requirement) add(target, requirement.name, dev, requirement.spec);
  }
  return target;
}

/** Retire les commentaires d'une ligne TOML (hors chaînes, approximation suffisante ici). */
function stripTomlComment(line: string): string {
  const index = line.search(/#(?=(?:[^"']|"[^"]*"|'[^']*')*$)/);
  return (index >= 0 ? line.slice(0, index) : line).trim();
}

/**
 * Lecteur TOML minimal pour les fichiers Python et Rust : il ne comprend que ce qui sert
 * à lister les dépendances (sections `[x.y]`, lignes `clé = valeur` et tableaux de chaînes).
 *
 * `classify(section, key)` dit si une entrée est une dépendance (« prod » ou « dev »)
 * et sous quelle forme : `table` (la clé est le nom) ou `array` (les chaînes du tableau
 * sont des dépendances).
 */
function parseTomlDependencies(
  content: string,
  classify: (section: string, key: string) => { kind: 'table' | 'array'; dev: boolean } | null,
  parseItem: (item: string) => { name: string; spec: string | null } | null,
): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  let section = '';
  let array: { dev: boolean; buffer: string } | null = null;

  const flushArray = () => {
    for (const match of array!.buffer.matchAll(/"([^"]*)"|'([^']*)'/g)) {
      const item = parseItem(match[1] ?? match[2] ?? '');
      if (item) add(target, item.name, array!.dev, item.spec);
    }
    array = null;
  };

  for (const rawLine of content.split('\n')) {
    const line = stripTomlComment(rawLine);
    if (array) {
      array.buffer += ` ${line}`;
      if (line.includes(']')) flushArray();
      continue;
    }
    const header = /^\[\[?\s*([^\]]+?)\s*\]\]?$/.exec(line);
    if (header) {
      section = header[1]!.replace(/["']/g, '');
      // Forme « [dependencies.serde] » : le nom du paquet est dans l'en-tête.
      const rule = classify(section.split('.').slice(0, -1).join('.'), '');
      if (rule?.kind === 'table') add(target, section.split('.').at(-1)!, rule.dev);
      continue;
    }
    const assignment = /^("?[A-Za-z0-9_.-]+"?)\s*=\s*(.*)$/.exec(line);
    if (!assignment) continue;
    const key = assignment[1]!.replace(/"/g, '').split('.')[0]!; // « serde.workspace = true »
    const value = assignment[2]!;
    const rule = classify(section, key);
    if (!rule) continue;
    if (rule.kind === 'table') {
      const spec =
        /^["']([^"']*)["']/.exec(value)?.[1] ??
        /version\s*=\s*["']([^"']*)["']/.exec(value)?.[1] ??
        null;
      add(target, key, rule.dev, spec);
    } else if (value.startsWith('[')) {
      array = { dev: rule.dev, buffer: value };
      if (value.includes(']')) flushArray();
    }
  }
  return target;
}

/** Cargo.toml (Rust). */
export function parseCargoToml(content: string): DeclaredDependencies {
  return parseTomlDependencies(
    content,
    (section) => {
      // [dependencies], [dev-dependencies], [build-dependencies], [workspace.dependencies],
      // [target.'cfg(unix)'.dependencies]…
      const match = /(?:^|\.)(dev-|build-)?dependencies$/.exec(section);
      return match ? { kind: 'table', dev: match[1] === 'dev-' } : null;
    },
    () => null,
  );
}

/** pyproject.toml (PEP 621, Poetry, PDM, uv) et Pipfile (Pipenv). */
export function parsePythonToml(content: string): DeclaredDependencies {
  return parseTomlDependencies(
    content,
    (section, key) => {
      // Dépendances sous forme de tableau de chaînes.
      if (section === 'project' && key === 'dependencies') return { kind: 'array', dev: false };
      if (section === 'project.optional-dependencies' && key) return { kind: 'array', dev: false };
      if (section === 'dependency-groups' && key) return { kind: 'array', dev: true };
      if (section === 'tool.pdm.dev-dependencies' && key) return { kind: 'array', dev: true };
      if (section === 'tool.uv' && key === 'dev-dependencies') return { kind: 'array', dev: true };
      // Dépendances sous forme de table « nom = version ».
      if (key === 'python') return null;
      if (section === 'tool.poetry.dependencies' || section === 'packages')
        return { kind: 'table', dev: false };
      if (
        section === 'tool.poetry.dev-dependencies' ||
        section === 'dev-packages' ||
        /^tool\.poetry\.group\.[^.]+\.dependencies$/.test(section)
      ) {
        return { kind: 'table', dev: true };
      }
      return null;
    },
    parsePythonRequirement,
  );
}

/** Contenu d'une balise XML simple (<groupId>x</groupId>). */
function xmlTag(block: string, tag: string): string | null {
  return new RegExp(`<${tag}>\\s*([^<]*?)\\s*</${tag}>`).exec(block)?.[1] ?? null;
}

/**
 * pom.xml (Maven) : les <dependency> du projet. On ignore <dependencyManagement>
 * (simples contraintes de version) et <build> (plugins). Le scope « test » = dev.
 */
export function parsePomXml(content: string): DeclaredDependencies {
  const target: DeclaredDependencies = new Map();
  const cleaned = content
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<dependencyManagement>[\s\S]*?<\/dependencyManagement>/g, '')
    .replace(/<build>[\s\S]*?<\/build>/g, '');
  for (const match of cleaned.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g)) {
    const block = match[1]!;
    const groupId = xmlTag(block, 'groupId');
    const artifactId = xmlTag(block, 'artifactId');
    if (groupId && artifactId) {
      add(
        target,
        `${groupId}:${artifactId}`,
        xmlTag(block, 'scope') === 'test',
        xmlTag(block, 'version'),
      );
    }
  }
  return target;
}

// --- Point d'entrée ----------------------------------------------------------

/**
 * Dépendances déclarées pour un fichier analysé par osv-scanner.
 * Renvoie null quand on ne sait pas les déterminer (toutes les dépendances
 * du fichier sont alors considérées comme directes).
 */
export function declaredDependenciesFor(
  sourcePath: string,
  files: FileContents,
): DeclaredDependencies | null {
  const dir = path.posix.dirname(sourcePath);
  const name = path.posix.basename(sourcePath);
  const content = files.get(sourcePath) ?? '';

  /** Fusionne plusieurs manifestes (ex. package.json d'un monorepo). */
  const merge = (
    manifests: string[],
    parse: (content: string, target: DeclaredDependencies) => DeclaredDependencies,
  ) => {
    if (!manifests.length) return null;
    const target: DeclaredDependencies = new Map();
    for (const manifest of manifests) parse(manifest, target);
    return target;
  };
  const mergeMaps = (maps: DeclaredDependencies[]) => {
    if (!maps.length) return null;
    const target: DeclaredDependencies = new Map();
    for (const map of maps) for (const [key, value] of map) add(target, key, value.dev, value.spec);
    return target;
  };

  switch (name) {
    case 'package-lock.json':
    case 'npm-shrinkwrap.json':
    case 'yarn.lock':
    case 'pnpm-lock.yaml':
    case 'bun.lock':
      // Le lockfile d'un monorepo couvre aussi les package.json des sous-dossiers (workspaces).
      return merge(filesNamed(files, dir, 'package.json', true), parsePackageJson);
    case 'composer.lock':
      return merge(filesNamed(files, dir, 'composer.json', false), parseComposerJson);
    case 'go.mod':
      return parseGoMod(content);
    case 'Cargo.lock':
      return mergeMaps(filesNamed(files, dir, 'Cargo.toml', true).map(parseCargoToml));
    case 'Gemfile.lock':
    case 'gems.locked':
      return parseGemfileLock(content);
    case 'packages.lock.json':
      return parseNugetLock(content);
    case 'poetry.lock':
    case 'uv.lock':
    case 'pdm.lock':
    case 'pylock.toml':
      return mergeMaps(filesNamed(files, dir, 'pyproject.toml', false).map(parsePythonToml));
    case 'Pipfile.lock':
      return mergeMaps(filesNamed(files, dir, 'Pipfile', false).map(parsePythonToml));
    case 'pyproject.toml':
    case 'Pipfile':
      return parsePythonToml(content);
    case 'pom.xml':
      return parsePomXml(content);
    default:
      if (name.endsWith('.txt')) return parseRequirementsTxt(content, /dev|test/i.test(sourcePath));
      return null;
  }
}
