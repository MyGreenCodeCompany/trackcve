/**
 * Téléchargement d'une image depuis un registre de conteneurs (Docker Hub, registre GitLab,
 * ghcr.io…), sans Docker : on parle directement l'API standard des registres (OCI
 * Distribution, https://github.com/opencontainers/distribution-spec).
 *
 * L'image est enregistrée au format « docker save » (un .tar contenant manifest.json,
 * la configuration et les couches), le format qu'osv-scanner sait lire avec --archive.
 * Rien n'est exécuté : les couches sont seulement lues par osv-scanner.
 */
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { fetch, type Agent, type Response } from 'undici';
import { createSafeAgent } from '../../lib/safe-http.js';

/** Référence d'image découpée : registre, dépôt, tag ou empreinte. */
export interface ImageReference {
  registry: string; // ex. registry-1.docker.io, registry.gitlab.com
  repository: string; // ex. library/python
  reference: string; // tag ou sha256:…
  /** Forme lisible et stable, utilisée comme clé de cache et nom du « fichier ». */
  canonical: string;
}

/**
 * Découpe une référence comme « python:3.12-slim », « ghcr.io/org/app:1.2 » ou
 * « registry.gitlab.com/groupe/projet@sha256:… ». Renvoie null si elle n'est pas valide
 * (ex. variable non résolue « ${BASE_IMAGE} »).
 */
export function parseImageReference(input: string): ImageReference | null {
  const ref = input.trim();
  if (!ref || /[\s${}]/.test(ref) || ref.toLowerCase() === 'scratch') return null;
  let rest = ref;
  let registry = 'docker.io';
  const firstSlash = rest.indexOf('/');
  const first = firstSlash === -1 ? '' : rest.slice(0, firstSlash);
  // Le premier segment est un registre s'il contient un point, un « : » ou vaut localhost.
  if (first && (first.includes('.') || first.includes(':') || first === 'localhost')) {
    registry = first;
    rest = rest.slice(firstSlash + 1);
  }
  let reference = 'latest';
  const at = rest.indexOf('@');
  if (at !== -1) {
    // « node:26-alpine@sha256:… » : l'empreinte fait foi, le tag n'est qu'indicatif.
    reference = rest.slice(at + 1);
    rest = rest.slice(0, at);
    const colon = rest.lastIndexOf(':');
    if (colon > rest.lastIndexOf('/')) rest = rest.slice(0, colon);
  } else {
    const colon = rest.lastIndexOf(':');
    if (colon !== -1) {
      reference = rest.slice(colon + 1);
      rest = rest.slice(0, colon);
    }
  }
  if (!/^[a-z0-9]+(?:[._/-][a-z0-9]+)*$/.test(rest)) return null;
  if (!/^[\w][\w.-]{0,127}$|^sha256:[a-f0-9]{64}$/.test(reference)) return null;
  if (registry === 'docker.io' && !rest.includes('/')) rest = `library/${rest}`;
  const separator = reference.startsWith('sha256:') ? '@' : ':';
  return {
    registry: registry === 'docker.io' ? 'registry-1.docker.io' : registry,
    repository: rest,
    reference,
    canonical: `${registry}/${rest}${separator}${reference}`,
  };
}

/** Identifiants pour un registre privé (ex. registre GitLab : nom d'utilisateur + jeton). */
export interface RegistryCredentials {
  username: string;
  password: string;
}

interface Descriptor {
  mediaType?: string;
  digest: string;
  size: number;
  platform?: { os: string; architecture: string; variant?: string };
}

interface Manifest {
  mediaType?: string;
  config?: Descriptor;
  layers?: Descriptor[];
  manifests?: Descriptor[]; // index multi-plateformes
}

const MANIFEST_TYPES = [
  'application/vnd.oci.image.index.v1+json',
  'application/vnd.docker.distribution.manifest.list.v2+json',
  'application/vnd.oci.image.manifest.v1+json',
  'application/vnd.docker.distribution.manifest.v2+json',
].join(', ');

export class RegistryError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Client d'un registre, pour une image donnée (le jeton d'accès dépend du dépôt). */
export class RegistryClient {
  private token: string | null = null;
  private readonly dispatcher: Agent;

  constructor(
    private readonly image: ImageReference,
    private readonly options: {
      credentials?: RegistryCredentials;
      caCertificate?: string | null;
      /** Autorise http:// (tests uniquement). */
      insecure?: boolean;
      timeoutMs?: number;
    } = {},
  ) {
    // Autorité interne éventuelle, et refus des adresses interdites (cf. lib/safe-http).
    this.dispatcher = createSafeAgent(options.caCertificate);
  }

  async close(): Promise<void> {
    await this.dispatcher.close();
  }

  private url(pathPart: string): string {
    const scheme = this.options.insecure ? 'http' : 'https';
    return `${scheme}://${this.image.registry}/v2/${this.image.repository}/${pathPart}`;
  }

  /**
   * Requête vers le registre. Sur 401, on demande un jeton au service d'authentification
   * indiqué par le registre (en-tête WWW-Authenticate), puis on recommence.
   */
  private async request(url: string, accept: string, method = 'GET'): Promise<Response> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const headers: Record<string, string> = { Accept: accept, 'User-Agent': 'TrackCVE' };
      if (this.token) headers.Authorization = `Bearer ${this.token}`;
      else if (this.options.credentials && attempt > 0) headers.Authorization = this.basicAuth();
      const response = await fetch(url, {
        method,
        headers,
        dispatcher: this.dispatcher,
        signal: AbortSignal.timeout(this.options.timeoutMs ?? 60_000),
      });
      if (response.status === 401 && attempt === 0) {
        await response.body?.cancel();
        await this.authenticate(response.headers.get('www-authenticate'));
        continue;
      }
      if (response.ok) return response;
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403)
        throw new RegistryError(
          this.options.credentials
            ? `Accès refusé par le registre ${this.image.registry} (le jeton GitLab doit avoir le scope read_registry).`
            : `Image privée ou introuvable sur ${this.image.registry}.`,
          response.status,
        );
      if (response.status === 404)
        throw new RegistryError(`Image introuvable : ${this.image.canonical}.`, 404);
      if (response.status === 429)
        throw new RegistryError(
          `Trop de téléchargements sur ${this.image.registry} (limite du registre), nouvel essai au prochain scan.`,
          429,
        );
      throw new RegistryError(
        `Le registre ${this.image.registry} a répondu ${response.status}.`,
        response.status,
      );
    }
    throw new RegistryError(`Authentification impossible auprès de ${this.image.registry}.`);
  }

  private basicAuth(): string {
    const { username, password } = this.options.credentials!;
    return `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`;
  }

  /** Obtient un jeton « pull » auprès du service indiqué par le registre. */
  private async authenticate(challenge: string | null): Promise<void> {
    const params = Object.fromEntries(
      [...(challenge ?? '').matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1]!.toLowerCase(), m[2]!]),
    );
    if (!/^bearer/i.test(challenge ?? '') || !params.realm) return; // Basic : géré par request()
    const realm = new URL(params.realm);
    if (params.service) realm.searchParams.set('service', params.service);
    realm.searchParams.set('scope', params.scope ?? `repository:${this.image.repository}:pull`);
    const response = await fetch(realm, {
      headers: this.options.credentials ? { Authorization: this.basicAuth() } : {},
      dispatcher: this.dispatcher,
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new RegistryError(
        this.options.credentials
          ? `Accès au registre ${this.image.registry} refusé (le jeton GitLab doit avoir le scope read_registry).`
          : `Accès anonyme refusé par ${this.image.registry}.`,
        response.status,
      );
    }
    const body = (await response.json()) as { token?: string; access_token?: string };
    this.token = body.token ?? body.access_token ?? null;
  }

  /** Empreinte actuelle de l'image (requête HEAD, sans télécharger le manifeste). */
  async headDigest(): Promise<string | null> {
    const response = await this.request(
      this.url(`manifests/${this.image.reference}`),
      MANIFEST_TYPES,
      'HEAD',
    );
    await response.body?.cancel();
    return response.headers.get('docker-content-digest');
  }

  /**
   * Manifeste de l'image pour linux/amd64 (choisi dans l'index multi-plateformes)
   * et son empreinte, qui sert de clé de cache.
   */
  async getManifest(): Promise<{ digest: string; manifest: Manifest }> {
    let response = await this.request(
      this.url(`manifests/${this.image.reference}`),
      MANIFEST_TYPES,
    );
    let digest = response.headers.get('docker-content-digest') ?? this.image.reference;
    let manifest = (await response.json()) as Manifest;
    if (manifest.manifests) {
      const platform =
        manifest.manifests.find(
          (m) => m.platform?.os === 'linux' && m.platform.architecture === 'amd64',
        ) ?? manifest.manifests.find((m) => m.platform?.os === 'linux');
      if (!platform) throw new RegistryError(`Aucune variante Linux pour ${this.image.canonical}.`);
      response = await this.request(this.url(`manifests/${platform.digest}`), MANIFEST_TYPES);
      digest = platform.digest;
      manifest = (await response.json()) as Manifest;
    }
    if (!manifest.config || !manifest.layers)
      throw new RegistryError(`Format d'image non pris en charge : ${this.image.canonical}.`);
    return { digest, manifest };
  }

  /**
   * Télécharge un blob (configuration ou couche) dans un fichier.
   * Intégrité vérifiée pendant le téléchargement (OWASP A08) : le registre ne peut envoyer
   * ni plus d'octets qu'annoncé (pas de disque rempli), ni un contenu dont l'empreinte
   * SHA-256 diffère de celle du manifeste (couche altérée ou substituée).
   */
  private async downloadBlob(descriptor: Descriptor, target: string): Promise<void> {
    const expected = /^sha256:([a-f0-9]{64})$/.exec(descriptor.digest)?.[1];
    if (!expected || !Number.isSafeInteger(descriptor.size) || descriptor.size < 0)
      throw new RegistryError(`Manifeste invalide pour ${this.image.canonical}.`);
    const response = await this.request(this.url(`blobs/${descriptor.digest}`), '*/*');
    if (!response.body) throw new RegistryError('Réponse vide du registre.');

    const hash = createHash('sha256');
    let received = 0;
    const tooLarge = new RegistryError(`Téléchargement incomplet de ${this.image.canonical}.`);
    await pipeline(
      Readable.fromWeb(response.body as never),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          received += chunk.length;
          if (received > descriptor.size) return callback(tooLarge);
          hash.update(chunk);
          callback(null, chunk);
        },
      }),
      createWriteStream(target),
    );
    if (received !== descriptor.size || hash.digest('hex') !== expected)
      throw new RegistryError(`Téléchargement incomplet de ${this.image.canonical}.`);
  }

  /**
   * Télécharge l'image et l'écrit au format « docker save » dans `dir/image.tar`.
   * Refuse une image plus grosse que `maxBytes` (couches compressées).
   */
  async saveArchive(manifest: Manifest, dir: string, maxBytes: number): Promise<string> {
    const layers = manifest.layers!;
    const total = layers.reduce((sum, layer) => sum + layer.size, manifest.config!.size);
    if (total > maxBytes)
      throw new RegistryError(
        `Image trop grosse (${Math.round(total / 1e6)} Mo, maximum ${Math.round(maxBytes / 1e6)} Mo) : ${this.image.canonical}.`,
      );

    const entries: { name: string; file: string }[] = [];
    const configFile = path.join(dir, 'config.json');
    await this.downloadBlob(manifest.config!, configFile);
    entries.push({ name: 'config.json', file: configFile });
    const layerNames: string[] = [];
    for (const [index, layer] of layers.entries()) {
      const name = `layer${index}.tar`;
      const file = path.join(dir, name);
      await this.downloadBlob(layer, file);
      entries.push({ name, file });
      layerNames.push(name);
    }
    const manifestFile = path.join(dir, 'manifest.json');
    await writeFile(
      manifestFile,
      JSON.stringify([{ Config: 'config.json', RepoTags: [], Layers: layerNames }]),
    );
    entries.push({ name: 'manifest.json', file: manifestFile });

    const archive = path.join(dir, 'image.tar');
    await writeTar(archive, entries);
    return archive;
  }
}

/** En-tête tar (format ustar) d'un fichier ordinaire. */
function tarHeader(name: string, size: number): Buffer {
  const header = Buffer.alloc(512);
  const field = (value: string, offset: number, length: number) =>
    header.write(value, offset, length, 'utf8');
  const octal = (value: number, length: number) => value.toString(8).padStart(length - 1, '0');
  field(name, 0, 100);
  field(octal(0o644, 8), 100, 8);
  field(octal(0, 8), 108, 8); // uid
  field(octal(0, 8), 116, 8); // gid
  field(octal(size, 12), 124, 12);
  field(octal(0, 12), 136, 12); // date
  field('        ', 148, 8); // somme de contrôle, calculée ensuite
  field('0', 156, 1); // fichier ordinaire
  field('ustar', 257, 6);
  field('00', 263, 2);
  let checksum = 0;
  for (const byte of header) checksum += byte;
  field(`${octal(checksum, 7)}\0 `, 148, 8);
  return header;
}

/** Écrit une archive tar simple (fichiers à plat, sans dossier). */
export async function writeTar(target: string, entries: { name: string; file: string }[]) {
  const out = createWriteStream(target);
  const write = (chunk: Buffer) =>
    new Promise<void>((resolve, reject) =>
      out.write(chunk, (error) => (error ? reject(error) : resolve())),
    );
  try {
    for (const entry of entries) {
      const { size } = await stat(entry.file);
      await write(tarHeader(entry.name, size));
      for await (const chunk of createReadStream(entry.file)) await write(chunk as Buffer);
      const padding = (512 - (size % 512)) % 512;
      if (padding) await write(Buffer.alloc(padding));
    }
    await write(Buffer.alloc(1024)); // fin d'archive : deux blocs vides
  } finally {
    await new Promise<void>((resolve) => out.end(resolve));
  }
}
