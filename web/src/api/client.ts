/**
 * Client HTTP vers l'API du backend.
 * Tous les appels passent par ici : un seul endroit pour gérer les erreurs,
 * l'en-tête anti-CSRF et la redirection vers la page de connexion.
 */

import { lang, t } from '../i18n';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly code?: string,
  ) {
    super(message);
  }
}

/** Appelé quand la session a expiré (réponse 401) : l'application affiche la connexion. */
let onUnauthorized: () => void = () => {};
export function setUnauthorizedHandler(handler: () => void): void {
  onUnauthorized = handler;
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1/${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      // Exigé par le serveur pour toute modification (protection CSRF).
      'X-Requested-With': 'TrackCVE',
      // Langue des messages d'erreur renvoyés par le serveur.
      'Accept-Language': lang,
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
    credentials: 'same-origin',
  });

  if (response.status === 204) return undefined as T;
  const data = (await response.json().catch(() => null)) as {
    error?: string;
    message?: string;
  } | null;
  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('auth/')) onUnauthorized();
    throw new ApiError(
      response.status,
      data?.message ?? t('Erreur {status}', { status: response.status }),
      data?.error,
    );
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};

/** Construit une chaîne de requête en ignorant les valeurs vides. */
export function queryString(
  params: Record<string, string | number | boolean | undefined | null>,
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') search.set(key, String(value));
  }
  const text = search.toString();
  return text ? `?${text}` : '';
}

// --- Types des réponses (miroir des services du backend) ----------------------

export type SecurityGrade = 'A' | 'B' | 'C' | 'D' | 'E';
export type SeverityBucket = 'critical' | 'high' | 'medium' | 'low' | 'unscored';
export type AlertLevel = 'critical' | 'high' | 'low';

export type Role = 'admin' | 'user';

export interface User {
  id: number;
  email: string;
  role: Role;
  /** Mot de passe temporaire à changer avant d'utiliser l'application. */
  mustChangePassword: boolean;
}

/** Compte vu par un administrateur (écran Utilisateurs). */
export interface ManagedUser {
  id: number;
  email: string;
  role: Role;
  blocked: boolean;
  mustChangePassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  ownedProjects: number;
  sharedProjects: number;
}

/** Personne avec qui un projet est partagé. */
export interface Share {
  userId: number;
  email: string;
  createdAt: string;
}

export interface AuthStatus {
  user: User | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface SecurityScore {
  score: number;
  grade: SecurityGrade;
  counts: Record<SeverityBucket, number>;
  /** CVE exploitées activement (catalogue KEV). */
  exploited: number;
}

/** Un jour de l'historique des CVE ouvertes (GET dashboard/history). */
export interface HistoryPoint {
  date: string;
  critical: number;
  high: number;
  other: number;
}

/** Réponse de GET /api/v1/dashboard. */
export interface DashboardSummary {
  openVulnerabilities: {
    total: number;
    critical: number;
    high: number;
    other: number;
    exploited: number;
  };
  trackedProjects: number;
  affectedProjects: number;
  trackedServers: number;
  affectedServers: number;
  averageScore: number | null;
  latestVulnerabilities: {
    vulnerabilityId: string;
    summary: string | null;
    cvssScore: number | null;
    packageName: string;
    projects: string[];
    servers: string[];
    detectedAt: string;
  }[];
  worstProjects: RepositoryScore[];
  worstServers: RepositoryScore[];
}

export type RepositoryScore = SecurityScore & {
  repositoryId: number;
  name: string;
  lastScanAt: string | null;
};

export type Forge = 'gitlab' | 'github';

/** Nom affiché d'une forge. */
export const FORGE_LABELS: Record<string, string> = { gitlab: 'GitLab', github: 'GitHub' };

export interface Connection {
  id: number;
  provider: Forge;
  label: string;
  baseUrl: string;
  tokenHint: string | null;
  tokenScopes: string[];
  tokenExpiresAt: string | null;
  username: string | null;
  hasCaCertificate: boolean;
  status: 'ok' | 'invalid' | 'expired' | 'insufficient_scope' | 'unreachable' | 'unknown';
  statusMessage: string | null;
  lastCheckAt: string | null;
  repositoriesCount: number;
  trackedCount: number;
}

export interface TokenCheck {
  status: Connection['status'];
  message: string;
  scopes: string[];
  expiresAt: string | null;
  username: string | null;
}

export interface Repository {
  id: number;
  /** Projet GitLab / GitHub, ou serveur (inventaire des paquets envoyé par le serveur). */
  kind: 'project' | 'server';
  osName: string | null;
  hostname: string | null;
  /** Serveurs : date du dernier inventaire reçu. */
  lastReportAt: string | null;
  connectionId: number;
  connectionLabel: string;
  /** Forge du projet ; « agent » pour un serveur. */
  provider: Forge | 'agent';
  fullName: string;
  description: string | null;
  webUrl: string | null;
  defaultBranch: string | null;
  trackedBranch: string | null;
  isTracked: boolean;
  lastCommitSha: string | null;
  lastScanAt: string | null;
  scanStatus: 'never' | 'queued' | 'running' | 'ok' | 'error';
  scanError: string | null;
  security: SecurityScore | null;
  /** Mon droit sur ce projet : propriétaire, ou invité en consultation. */
  access: 'owner' | 'viewer';
  ownerEmail: string;
}

export interface ScanRun {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  status: 'running' | 'ok' | 'skipped' | 'error';
  commitSha: string | null;
  inventoryChanged: boolean;
  filesCount: number | null;
  packagesCount: number | null;
  newFindingsCount: number | null;
  error: string | null;
}

export interface RepositoryDetail extends Repository {
  scans: ScanRun[];
  manifestFiles: {
    id: number;
    path: string;
    ecosystem: string;
    kind: 'lockfile' | 'manifest' | 'image' | 'system';
    dependencies: number;
  }[];
}

export interface Dependency {
  id: number;
  ecosystem: string;
  name: string;
  version: string | null;
  versionSpec: string | null;
  isDirect: boolean;
  isDev: boolean;
  purl: string | null;
  manifestPath: string | null;
  openFindings: number;
  findingsSummary: FindingsSummary | null;
  health: PackageHealth | null;
}

/** Découpage des vulnérabilités ouvertes d'une dépendance. */
export interface FindingsSummary {
  counts: Record<SeverityBucket, number>;
  exploited: number;
  /** Plus petite version qui corrige toutes les failles (null si l'une n'a pas de correctif). */
  fixAllVersion: string | null;
  withoutFix: number;
}

/** Paquet déprécié par ses auteurs, ou sans nouvelle version depuis longtemps. */
export interface PackageHealth {
  status: 'deprecated' | 'stale';
  latestVersion: string | null;
  latestPublishedAt: string | null;
  reason: string | null;
}

export interface PackageIssue extends PackageHealth {
  ecosystem: string;
  name: string;
  version: string | null;
  projects: { id: number; fullName: string }[];
}

/** Version de runtime détectée dans un projet, et sa fin de support. */
export interface RuntimeUsage {
  product: string;
  label: string;
  cycle: string;
  sourcePath: string;
  declared: string;
  status: 'eol' | 'soon' | 'ok' | 'unknown';
  eolFrom: string | null;
  latest: string | null;
  repositoryId: number;
  repositoryName: string;
}

/** Réponse de GET repositories/:id/health et dashboard/health. */
export interface HealthReport {
  runtimes: RuntimeUsage[];
  packages: PackageIssue[];
  staleMonths: number;
}

export interface Finding {
  id: number;
  status: 'open' | 'ignored' | 'fixed';
  ignoreReason: string | null;
  firstSeenAt: string;
  resolvedAt: string | null;
  fixedVersion: string | null;
  alertLevel: AlertLevel;
  notifiedAt: string | null;
  issueUrl: string | null;
  vulnerability: {
    id: string;
    aliases: string[];
    summary: string | null;
    cvssScore: number | null;
    cvssVector: string | null;
    cvssVersion: string | null;
    severity: string | null;
    publishedAt: string | null;
    references: { type: string; url: string }[];
    epssScore: number | null;
    epssPercentile: number | null;
    kev: { addedAt: string; dueDate: string | null; ransomware: boolean } | null;
  };
  dependency: {
    ecosystem: string;
    name: string;
    version: string | null;
    versionSpec: string | null;
    isDirect: boolean;
    isDev: boolean;
    manifestPath: string | null;
  };
  /** canEdit : propriétaire du projet (sinon invité en consultation). */
  repository: {
    id: number;
    fullName: string;
    webUrl: string | null;
    canEdit: boolean;
    kind: 'project' | 'server';
    provider: Forge | 'agent';
  };
}

export interface AlertSettings {
  recipientEmail: string;
  timezone: string;
  criticalMinScore: number;
  highMinScore: number;
  highDigestTime: string;
  monthlyDigestDay: number;
  immediateDirectOnly: boolean;
  lastDailyDigestAt: string | null;
  lastMonthlyDigestAt: string | null;
  /** Indice du webhook configuré (ex. « hooks.slack.com/…a1b2 »), null si aucun. */
  slackWebhookHint: string | null;
  teamsWebhookHint: string | null;
}

export interface NotificationEntry {
  id: number;
  level: AlertLevel;
  status: 'pending' | 'sent' | 'error';
  channel: 'email' | 'slack' | 'teams';
  subject: string | null;
  recipient: string | null;
  sentAt: string | null;
  createdAt: string;
  error: string | null;
  findings: number;
}

export interface SmtpSettings {
  host: string;
  port: number;
  secure: 'none' | 'starttls' | 'tls';
  username: string | null;
  hasPassword: boolean;
  fromAddress: string;
  fromName: string;
  lastTestAt: string | null;
  lastTestStatus: string | null;
}

/** Réglages système (admin) : langue des mails, messages Slack / Teams et tickets. */
export interface SystemSettings {
  notificationLanguage: 'fr' | 'en';
  /** Déconnexion après ce nombre de minutes sans activité. */
  sessionIdleMinutes: number;
  /** Durée maximale d'une session, même active (heures). */
  sessionMaxHours: number;
}

/** Réponse à l'ajout d'un serveur ou au remplacement de son jeton (affichée une fois). */
export interface ServerToken {
  id?: number;
  token: string;
  installCommand: string;
}

/** Jeton d'API personnel (serveur MCP) ; sa valeur n'est jamais renvoyée après création. */
export interface ApiToken {
  id: number;
  name: string;
  tokenHint: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}
