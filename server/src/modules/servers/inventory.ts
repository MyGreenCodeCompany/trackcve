/**
 * Lecture de l'inventaire envoyé par le script des serveurs (voir agent-script.ts).
 *
 * Format (texte, une section après l'autre) :
 *
 *   #trackcve-inventory 1
 *   #hostname web-01
 *   #os-release
 *   ID=debian
 *   VERSION_ID="12"
 *   PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"
 *   #packages dpkg            ← ou « apk » ou « rpm »
 *   <une ligne par paquet>
 *
 * Lignes de paquets selon le gestionnaire :
 * - dpkg : `état \t paquet \t version \t paquet source \t version source`
 * - rpm  : `paquet \t époque:version-release \t paquet source (.src.rpm)`
 * - apk  : le fichier /lib/apk/db/installed tel quel (blocs P:, V:, o:)
 *
 * Les avis OSV des distributions portent sur le paquet SOURCE (ex. « openssl » et non
 * « libssl3 ») : c'est lui qu'on garde, une seule fois par paquet source et version.
 */

export interface ServerPackage {
  name: string;
  version: string;
}

export interface ServerInventory {
  hostname: string | null;
  /** Nom lisible du système, ex. « Debian GNU/Linux 12 (bookworm) ». */
  osName: string;
  /** Écosystème OSV, ex. « Debian:12 », « Alpine:v3.20 », « Red Hat:enterprise_linux:9::baseos ». */
  ecosystem: string;
  /** Produit et cycle sur endoflife.date, pour la fin de support du système. */
  eol: { product: string; cycle: string } | null;
  packages: ServerPackage[];
}

/** Limites : le contenu envoyé n'est pas fiable. */
export const INVENTORY_LIMITS = { maxBytes: 5 * 1024 * 1024, maxPackages: 20_000 };

export class InventoryError extends Error {}

/** Lit un fichier os-release (clé=valeur, valeurs éventuellement entre guillemets). */
export function parseOsRelease(text: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const match = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (match) result[match[1]!] = match[2]!.replace(/^["']|["']$/g, '');
  }
  return result;
}

/**
 * Écosystème OSV et cycle de vie d'après os-release. Null si le système n'est pas géré.
 * Pour RHEL, OSV distingue les dépôts : on interroge « baseos », qui couvre les paquets
 * du système (les paquets seulement présents dans AppStream peuvent échapper au contrôle).
 */
export function osEcosystem(
  os: Record<string, string>,
): Pick<ServerInventory, 'ecosystem' | 'eol'> | null {
  const id = (os.ID ?? '').toLowerCase();
  const version = os.VERSION_ID ?? '';
  const major = version.split('.')[0] ?? '';
  switch (id) {
    case 'debian':
      return major
        ? { ecosystem: `Debian:${major}`, eol: { product: 'debian', cycle: major } }
        : null;
    case 'ubuntu':
      // OSV : « Ubuntu:22.04:LTS » pour une version LTS, « Ubuntu:23.10 » sinon.
      return version
        ? {
            ecosystem: /LTS/i.test(os.VERSION ?? '')
              ? `Ubuntu:${version}:LTS`
              : `Ubuntu:${version}`,
            eol: { product: 'ubuntu', cycle: version },
          }
        : null;
    case 'alpine': {
      const cycle = version.split('.').slice(0, 2).join('.');
      return cycle
        ? { ecosystem: `Alpine:v${cycle}`, eol: { product: 'alpine-linux', cycle } }
        : null;
    }
    case 'rhel':
      return major
        ? {
            ecosystem: `Red Hat:enterprise_linux:${major}::baseos`,
            eol: { product: 'rhel', cycle: major },
          }
        : null;
    case 'rocky':
      return major
        ? { ecosystem: `Rocky Linux:${major}`, eol: { product: 'rocky-linux', cycle: major } }
        : null;
    case 'almalinux':
      return major
        ? { ecosystem: `AlmaLinux:${major}`, eol: { product: 'almalinux', cycle: major } }
        : null;
    default:
      return null;
  }
}

/** dpkg : seuls les paquets installés (« ii ») ; paquet source si connu. */
function dpkgPackages(lines: string[]): ServerPackage[] {
  const result: ServerPackage[] = [];
  for (const line of lines) {
    const [status, name, version, sourceName, sourceVersion] = line.split('\t');
    if (!status?.startsWith('ii') || !name || !version) continue;
    result.push({ name: sourceName || name, version: sourceVersion || version });
  }
  return result;
}

/** rpm : paquet source tiré de « openssl-3.0.7-24.el9.src.rpm », époque reprise du paquet. */
function rpmPackages(lines: string[]): ServerPackage[] {
  const result: ServerPackage[] = [];
  for (const line of lines) {
    const [name, fullVersion, sourceRpm] = line.split('\t');
    if (!name || !fullVersion || name === 'gpg-pubkey') continue;
    const epoch = /^(\d+):/.exec(fullVersion)?.[1];
    const source = /^(.+)-([^-]+)-([^-]+)\.src\.rpm$/.exec(sourceRpm ?? '');
    if (source) {
      const version = `${source[2]}-${source[3]}`;
      result.push({
        name: source[1]!,
        version: epoch && epoch !== '0' ? `${epoch}:${version}` : version,
      });
    } else {
      result.push({ name, version: fullVersion.replace(/^0:/, '') });
    }
  }
  return result;
}

/** apk : blocs séparés par une ligne vide ; P = paquet, V = version, o = paquet d'origine. */
function apkPackages(lines: string[]): ServerPackage[] {
  const result: ServerPackage[] = [];
  let current: Record<string, string> = {};
  const flush = () => {
    if (current.P && current.V) result.push({ name: current.o || current.P, version: current.V });
    current = {};
  };
  for (const line of lines) {
    if (!line.trim()) flush();
    else if (line[1] === ':') current[line[0]!] = line.slice(2).trim();
  }
  flush();
  return result;
}

/** Lit l'inventaire complet ; lève InventoryError s'il est invalide ou d'un système non géré. */
export function parseInventory(text: string): ServerInventory {
  if (!text.startsWith('#trackcve-inventory'))
    throw new InventoryError('Inventaire invalide : en-tête #trackcve-inventory absent.');

  const sections = new Map<string, string[]>();
  let hostname: string | null = null;
  let current: string[] | null = null;
  let manager: string | null = null;
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    if (raw.startsWith('#hostname ')) hostname = raw.slice(10).trim().slice(0, 255) || null;
    else if (raw === '#os-release') sections.set('os', (current = []));
    else if (raw.startsWith('#packages ')) {
      manager = raw.slice(10).trim();
      sections.set('packages', (current = []));
    } else if (raw.startsWith('#trackcve-inventory')) continue;
    else current?.push(raw);
  }

  const os = parseOsRelease((sections.get('os') ?? []).join('\n'));
  const target = osEcosystem(os);
  if (!target)
    throw new InventoryError(
      `Système non géré : ${os.PRETTY_NAME || os.ID || 'inconnu'}. Systèmes gérés : Debian, Ubuntu, Alpine, RHEL, Rocky Linux, AlmaLinux.`,
    );

  const lines = sections.get('packages') ?? [];
  const parsers: Record<string, (l: string[]) => ServerPackage[]> = {
    dpkg: dpkgPackages,
    rpm: rpmPackages,
    apk: apkPackages,
  };
  const parse = manager ? parsers[manager] : undefined;
  if (!parse)
    throw new InventoryError(`Gestionnaire de paquets non géré : ${manager ?? 'absent'}.`);

  // Un paquet source donne souvent plusieurs paquets binaires : une seule ligne suffit.
  const unique = new Map<string, ServerPackage>();
  for (const pkg of parse(lines)) unique.set(`${pkg.name}\u0000${pkg.version}`, pkg);
  if (unique.size === 0)
    throw new InventoryError('Aucun paquet installé trouvé dans l’inventaire.');
  if (unique.size > INVENTORY_LIMITS.maxPackages)
    throw new InventoryError(`Trop de paquets (plus de ${INVENTORY_LIMITS.maxPackages}).`);

  return {
    hostname,
    osName: (os.PRETTY_NAME || `${os.ID} ${os.VERSION_ID ?? ''}`).slice(0, 255),
    ...target,
    packages: [...unique.values()],
  };
}
