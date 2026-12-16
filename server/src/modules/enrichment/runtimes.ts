/**
 * Détection des versions de runtimes utilisées par un dépôt (Node.js, Python, PHP, Go, Ruby),
 * pour signaler celles qui ne reçoivent plus de correctifs de sécurité.
 *
 * Sources lues : Dockerfile (FROM node:18…), fichiers de version (.nvmrc, .python-version,
 * .ruby-version, .tool-versions, runtime.txt) et champs des manifestes (engines.node,
 * requires-python, require.php, directive go, ruby du Gemfile).
 *
 * Pour une contrainte comme « >=18 » ou « ^7.4|^8.0 », on retient la version la plus
 * ancienne acceptée : c'est elle qui pose problème si elle n'est plus maintenue.
 */
/** Produits suivis, avec leur nom sur endoflife.date (runtimes, et systèmes des serveurs). */
export type RuntimeProduct =
  | 'nodejs'
  | 'python'
  | 'php'
  | 'go'
  | 'ruby'
  | 'debian'
  | 'ubuntu'
  | 'alpine-linux'
  | 'rhel'
  | 'rocky-linux'
  | 'almalinux';

export interface RuntimeUsage {
  product: RuntimeProduct;
  /** Cycle au sens d'endoflife.date : majeure pour Node.js (18), majeure.mineure sinon (3.8). */
  cycle: string;
  sourcePath: string;
  declared: string;
}

/** Noms de fichiers lus uniquement pour la détection des runtimes. */
const VERSION_FILES: Record<string, RuntimeProduct | 'any'> = {
  '.nvmrc': 'nodejs',
  '.node-version': 'nodejs',
  '.python-version': 'python',
  'runtime.txt': 'python',
  '.ruby-version': 'ruby',
  '.tool-versions': 'any',
};

/** Images Docker officielles → produit. */
const DOCKER_IMAGES: Record<string, RuntimeProduct> = {
  node: 'nodejs',
  python: 'python',
  php: 'php',
  golang: 'go',
  ruby: 'ruby',
};

/** Noms utilisés dans .tool-versions (asdf, mise). */
const TOOL_NAMES: Record<string, RuntimeProduct> = {
  nodejs: 'nodejs',
  node: 'nodejs',
  python: 'python',
  php: 'php',
  golang: 'go',
  go: 'go',
  ruby: 'ruby',
};

/** Vrai pour un fichier à télécharger uniquement pour la détection des runtimes. */
export function isRuntimeFile(filePath: string): boolean {
  const name = filePath.split('/').at(-1) ?? '';
  return name in VERSION_FILES || isDockerfile(name);
}

export function isDockerfile(name: string): boolean {
  return /^(Dockerfile|Containerfile)(\..+)?$/.test(name) || name.endsWith('.Dockerfile');
}

/** Cycle d'un produit pour une version « 18.17.0 », « 3.8 », « v20 »… (null si illisible). */
export function cycleOf(product: RuntimeProduct, version: string): string | null {
  const match = /^v?(\d+)(?:\.(\d+))?/.exec(version.trim());
  if (!match) return null;
  const [, major, minor] = match;
  if (product === 'nodejs') return major!;
  return minor === undefined ? null : `${major}.${minor}`;
}

/**
 * Version la plus ancienne acceptée par une contrainte (« >=3.8,<4 » → « 3.8 »).
 * Les bornes supérieures (<, <=) et les exclusions (!=) sont ignorées.
 */
export function lowestAccepted(spec: string): string | null {
  let lowest: number[] | null = null;
  let lowestText: string | null = null;
  for (const match of spec.matchAll(/(<=?|!=)?\s*v?(\d+(?:\.\d+)*)/g)) {
    if (match[1]) continue;
    const parts = match[2]!.split('.').map(Number);
    if (!lowest || compareParts(parts, lowest) < 0) {
      lowest = parts;
      lowestText = match[2]!;
    }
  }
  return lowestText;
}

function compareParts(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff) return diff;
  }
  return 0;
}

/**
 * Contrainte de version Python d'un pyproject.toml : `requires-python` (PEP 621),
 * sinon `python = "…"` dans la section [tool.poetry.dependencies].
 */
export function pythonRequirement(content: string): string | null {
  const pep621 = /^\s*requires-python\s*=\s*["']([^"']+)["']/m.exec(content);
  if (pep621) return pep621[1]!;
  const poetry = /^\[tool\.poetry\.dependencies\]([\s\S]*?)(?=^\[|(?![\s\S]))/m.exec(content);
  return poetry ? (/^\s*python\s*=\s*["']([^"']+)["']/m.exec(poetry[1]!)?.[1] ?? null) : null;
}

/** Détecte les runtimes déclarés dans l'ensemble des fichiers récupérés d'un dépôt. */
export function detectRuntimes(files: Map<string, string>): RuntimeUsage[] {
  const found = new Map<string, RuntimeUsage>();
  const add = (
    product: RuntimeProduct,
    version: string | null,
    sourcePath: string,
    declared: string,
  ) => {
    if (!version) return;
    const cycle = cycleOf(product, version);
    if (!cycle) return;
    const usage = { product, cycle, sourcePath, declared: declared.trim().slice(0, 200) };
    found.set(`${product}|${cycle}|${sourcePath}`, usage);
  };

  for (const [filePath, content] of files) {
    const name = filePath.split('/').at(-1) ?? '';
    try {
      if (isDockerfile(name)) {
        // FROM [--platform=…] image:tag [AS étape]
        for (const match of content.matchAll(/^\s*FROM\s+(?:--\S+\s+)*(\S+)/gim)) {
          const image = match[1]!;
          const [repo, tag] = image.split('@')[0]!.split(':');
          const base = repo?.replace(/^(docker\.io\/)?(library\/)?/, '');
          const product = base ? DOCKER_IMAGES[base] : undefined;
          if (product && tag && /^\d/.test(tag)) add(product, tag, filePath, image);
        }
      } else if (VERSION_FILES[name] === 'any') {
        for (const line of content.split('\n')) {
          const [tool, version] = line.trim().split(/\s+/);
          const product = tool ? TOOL_NAMES[tool] : undefined;
          if (product && version) add(product, version, filePath, line);
        }
      } else if (name === 'runtime.txt') {
        const match = /python-(\d+\.\d+)/.exec(content);
        if (match) add('python', match[1]!, filePath, content);
      } else if (name in VERSION_FILES) {
        const version = content.trim().split('\n')[0] ?? '';
        add(VERSION_FILES[name] as RuntimeProduct, version, filePath, version);
      } else if (name === 'package.json') {
        const spec = (JSON.parse(content) as { engines?: { node?: string } }).engines?.node;
        if (spec) add('nodejs', lowestAccepted(spec), filePath, `engines.node: ${spec}`);
      } else if (name === 'composer.json') {
        const spec = (JSON.parse(content) as { require?: { php?: string } }).require?.php;
        if (spec) add('php', lowestAccepted(spec), filePath, `require.php: ${spec}`);
      } else if (name === 'pyproject.toml') {
        const spec = pythonRequirement(content);
        if (spec) add('python', lowestAccepted(spec), filePath, `python: ${spec}`);
      } else if (name === 'go.mod') {
        const match = /^go\s+(\d+\.\d+)/m.exec(content);
        if (match) add('go', match[1]!, filePath, `go ${match[1]}`);
      } else if (name === 'Gemfile') {
        const match = /^\s*ruby\s+['"]([^'"]+)['"]/m.exec(content);
        if (match) add('ruby', lowestAccepted(match[1]!), filePath, `ruby "${match[1]}"`);
      }
    } catch {
      // Fichier mal formé : on l'ignore, le scan des dépendances l'a déjà signalé.
    }
  }
  return [...found.values()];
}
