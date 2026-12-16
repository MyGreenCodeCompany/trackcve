/**
 * Ce qui est commun aux forges (GitLab, GitHub) : erreurs, pagination, et l'interface
 * que le reste de TrackCVE utilise pour lire un dépôt sans savoir de quelle forge il vient.
 */

/** Nature d'une erreur, pour afficher un message utile à l'utilisateur. */
export type ForgeErrorKind =
  | 'unreachable' // DNS, connexion refusée, délai dépassé
  | 'tls' // certificat non reconnu
  | 'unauthorized' // jeton invalide, expiré ou révoqué
  | 'forbidden' // droits insuffisants
  | 'not_found'
  | 'too_large'
  | 'http';

export class ForgeError extends Error {
  constructor(
    public readonly kind: ForgeErrorKind,
    message: string,
    public readonly status?: number,
  ) {
    super(message);
  }
}

/** Un dépôt, quelle que soit la forge. */
export interface ForgeProject {
  /** Identifiant stable (ne change pas si le dépôt est renommé). */
  id: number;
  /** Chemin complet, ex. « groupe/projet » ou « organisation/dépôt ». */
  path_with_namespace: string;
  description: string | null;
  default_branch: string | null;
  web_url: string;
}

export interface ForgeTreeEntry {
  path: string;
  type: 'blob' | 'tree' | 'commit';
}

/** Image du registre de conteneurs d'un projet (GitLab seulement). */
export interface RegistryImage {
  path: string;
  location: string;
  tags: { name: string; location: string }[];
}

/** Opérations dont TrackCVE a besoin sur une forge. */
export interface ForgeClient {
  close(): Promise<void>;
  listProjects(): AsyncGenerator<ForgeProject>;
  getBranchHead(projectId: string, branch: string): Promise<string>;
  listTree(projectId: string, ref: string): AsyncGenerator<ForgeTreeEntry>;
  getRawFile(projectId: string, filePath: string, ref: string, maxBytes: number): Promise<Buffer>;
  listRegistryImages(projectId: string): Promise<RegistryImage[]>;
  createIssue(
    projectId: string,
    issue: { title: string; description: string; labels: string[] },
  ): Promise<{ iid: number; web_url: string }>;
}

/** Extrait l'URL « page suivante » d'un en-tête Link (RFC 8288). */
export function nextLink(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  for (const part of linkHeader.split(',')) {
    const match = /<([^>]+)>\s*;\s*rel="?next"?/.exec(part);
    if (match) return match[1]!;
  }
  return null;
}

/** Traduit une erreur réseau de Node/undici en erreur compréhensible. */
export function describeNetworkError(error: unknown, baseUrl: string): ForgeError {
  const cause = (error as { cause?: { code?: string; message?: string } }).cause;
  const code = cause?.code ?? (error as { code?: string }).code ?? '';
  if (/CERT|SELF_SIGNED|UNABLE_TO_VERIFY|ERR_TLS/.test(code)) {
    return new ForgeError(
      'tls',
      `Certificat de ${baseUrl} non reconnu (${code}). S'il est émis par une autorité interne, ajoutez son certificat (PEM) dans la connexion.`,
    );
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return new ForgeError('unreachable', `Nom d'hôte introuvable depuis le serveur (${code}).`);
  }
  if (code === 'EADDRBLOCKED') {
    return new ForgeError(
      'unreachable',
      `Adresse refusée par TrackCVE : ${baseUrl} pointe vers une adresse réservée (lien-local, métadonnées cloud).`,
    );
  }
  if (code === 'ECONNREFUSED') {
    return new ForgeError('unreachable', `Connexion refusée par ${baseUrl}.`);
  }
  if (/TIMEOUT|ETIMEDOUT|AbortError/i.test(code + String((error as Error).name))) {
    return new ForgeError('unreachable', `${baseUrl} ne répond pas (délai dépassé).`);
  }
  return new ForgeError(
    'unreachable',
    `Impossible de joindre ${baseUrl} : ${cause?.message ?? (error as Error).message}`,
  );
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Lit un corps de réponse en refusant d'aller au-delà de `maxBytes`. */
export async function readLimited(
  body: AsyncIterable<Uint8Array> | null,
  filePath: string,
  maxBytes: number,
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of body ?? []) {
    size += chunk.length;
    if (size > maxBytes)
      throw new ForgeError('too_large', `${filePath} dépasse ${maxBytes} octets.`);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}
