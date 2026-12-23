/**
 * Package URL (purl) : identifiant standard d'un paquet, utilisé par CycloneDX.
 * Ex. pkg:npm/lodash@4.17.21, pkg:maven/org.apache.logging.log4j/log4j-core@2.17.1
 * Spécification : https://github.com/package-url/purl-spec
 */

/** Type purl de chaque écosystème OSV. */
const PURL_TYPES: Record<string, string> = {
  npm: 'npm',
  PyPI: 'pypi',
  Maven: 'maven',
  Go: 'golang',
  'crates.io': 'cargo',
  RubyGems: 'gem',
  Packagist: 'composer',
  NuGet: 'nuget',
  Pub: 'pub',
  Hex: 'hex',
  CRAN: 'cran',
  SwiftURL: 'swift',
  ConanCenter: 'conan',
  Hackage: 'hackage',
};

/** Paquets système (images Docker) : type et espace de noms purl. */
const OS_PURLS: Record<string, string> = {
  Debian: 'deb/debian',
  Ubuntu: 'deb/ubuntu',
  Alpine: 'apk/alpine',
  'Red Hat': 'rpm/redhat',
  'Rocky Linux': 'rpm/rocky-linux',
  AlmaLinux: 'rpm/almalinux',
  Wolfi: 'apk/wolfi',
  Chainguard: 'apk/chainguard',
};

/** Construit un purl quand osv-scanner n'en fournit pas. */
export function buildPurl(ecosystem: string, name: string, version: string | null): string {
  // Paquets système des images Docker : « Debian:12 » → pkg:deb/debian/…
  const os = OS_PURLS[ecosystem.split(':')[0]!];
  if (os)
    return `pkg:${os}/${encodeURIComponent(name)}${version ? `@${encodeURIComponent(version)}` : ''}`;
  const type = PURL_TYPES[ecosystem] ?? ecosystem.toLowerCase();
  // Maven : « groupe:artefact » devient « groupe/artefact ».
  const namePart = (type === 'maven' ? name.replace(':', '/') : name)
    .split('/')
    .map((segment) => encodeURIComponent(segment).replace(/%40/g, '@'))
    .join('/');
  return `pkg:${type}/${namePart}${version ? `@${encodeURIComponent(version)}` : ''}`;
}
