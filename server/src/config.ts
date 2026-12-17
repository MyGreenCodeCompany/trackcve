/**
 * Configuration de l'application, lue depuis les variables d'environnement.
 *
 * Toutes les valeurs sont validées au démarrage avec zod : si une variable
 * obligatoire manque ou est invalide, l'application s'arrête avec un message clair
 * plutôt que de planter plus tard (principe « fail fast », cf. 12-factor).
 */
import { z } from 'zod';

/** Booléen lu depuis une variable d'environnement (« true », « 1 », « yes »). */
const envBoolean = z
  .string()
  .optional()
  .transform((value) => ['true', '1', 'yes'].includes((value ?? '').toLowerCase()));

/** Booléen activé par défaut : seul « false », « 0 » ou « no » le désactive. */
const envBooleanTrue = z
  .string()
  .optional()
  .transform((value) => !['false', '0', 'no'].includes((value ?? '').toLowerCase()));

const configSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),

  /** URL de connexion PostgreSQL, ex. postgres://user:pass@db:5432/trackcve */
  DATABASE_URL: z.url(),

  /** Clé AES-256 (32 octets en base64) servant à chiffrer les secrets en base. */
  APP_ENCRYPTION_KEY: z.string().refine((value) => Buffer.from(value, 'base64').length === 32, {
    message:
      'APP_ENCRYPTION_KEY doit contenir 32 octets encodés en base64. Générez-la avec ' +
      '`openssl rand -base64 32` et copiez le résultat (pas la commande) dans .env',
  }),

  /**
   * À activer quand l'application est derrière un reverse proxy HTTPS (Traefik, Caddy…) :
   * Express fait alors confiance à l'en-tête X-Forwarded-Proto et le cookie de session
   * reçoit l'attribut `Secure`.
   */
  TRUST_PROXY: envBoolean,

  /** Adresse publique de l'application, utilisée pour les liens dans les mails. */
  APP_PUBLIC_URL: z.url().optional(),

  /** Dossier contenant le frontend compilé, servi par Express en production. */
  WEB_DIST_PATH: z.string().default('../web/dist'),

  /** Chemin du binaire osv-scanner (installé dans l'image Docker). */
  OSV_SCANNER_PATH: z.string().default('osv-scanner'),
  /** API OSV.dev (modifiable pour un miroir interne). */
  OSV_API_URL: z.url().default('https://api.osv.dev'),

  // --- Sources de données complémentaires (modifiables pour un miroir interne). ---
  /** Score EPSS de FIRST.org : probabilité qu'une CVE soit exploitée. */
  EPSS_API_URL: z.url().default('https://api.first.org/data/v1/epss'),
  /** Catalogue KEV de la CISA : CVE exploitées activement. */
  KEV_FEED_URL: z
    .url()
    .default('https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json'),
  /** deps.dev (Google) : dernière version et dépréciation des paquets. */
  DEPS_DEV_API_URL: z.url().default('https://api.deps.dev/v3'),
  /** Packagist : paquets PHP abandonnés (non couverts par deps.dev). */
  PACKAGIST_URL: z.url().default('https://repo.packagist.org'),
  /** endoflife.date : dates de fin de support des runtimes. */
  ENDOFLIFE_API_URL: z.url().default('https://endoflife.date/api/v1'),
  /** Un paquet sans nouvelle version depuis ce nombre de mois est signalé comme abandonné. */
  STALE_PACKAGE_MONTHS: z.coerce.number().int().min(6).max(120).default(24),

  /** Analyse des images Docker (images de base des Dockerfile, registre GitLab du projet). */
  IMAGE_SCAN: envBooleanTrue,
  /** Taille maximale d'une image téléchargée (Mo, couches compressées). */
  IMAGE_MAX_MB: z.coerce.number().int().min(50).max(10_000).default(1500),
  /** Nombre maximal d'images analysées par projet et par scan. */
  IMAGES_PER_REPOSITORY: z.coerce.number().int().min(1).max(50).default(5),

  /** Nombre de dépôts analysés en parallèle. */
  SCAN_CONCURRENCY: z.coerce.number().int().min(1).max(20).default(2),

  // --- Compte administrateur créé au tout premier démarrage (base vide). ---
  // Le mot de passe est temporaire : il est à changer à la première connexion.
  ADMIN_EMAIL: z.email().default('admin@trackcve.local'),
  ADMIN_PASSWORD: z.string().min(1).default('changeme'),

  // --- Valeurs SMTP par défaut, utilisées une seule fois au premier démarrage. ---
  // Elles sont ensuite modifiables dans l'interface (écran « Serveur mail »).
  SMTP_HOST: z.string().default('localhost'),
  SMTP_PORT: z.coerce.number().int().positive().default(1025),
  SMTP_SECURE: z.enum(['none', 'starttls', 'tls']).default('none'),
  SMTP_USERNAME: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  SMTP_FROM: z.string().default('trackcve@localhost'),
});

export type AppConfig = z.infer<typeof configSchema>;

/**
 * Valide un objet d'environnement et renvoie la configuration typée.
 * Lève une erreur lisible si la configuration est invalide.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Configuration invalide :\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
