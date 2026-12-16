/**
 * Construction de l'application Express.
 *
 * `createApp` ne démarre pas de serveur : elle renvoie l'application configurée,
 * ce qui permet de la tester avec Supertest sans ouvrir de port.
 */
import path from 'node:path';
import express, { type Express } from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import type { AppContext } from './context.js';
import { logger } from './logger.js';
import { requireAuth } from './middlewares/auth.js';
import { csrfProtection } from './middlewares/csrf.js';
import { errorHandler } from './middlewares/error-handler.js';
import { notFoundHandler } from './middlewares/not-found.js';
import { createAuthRouter } from './routes/auth.js';
import { createConnectionsRouter } from './routes/connections.js';
import { createDashboardRouter } from './routes/dashboard.js';
import { createFindingsRouter } from './routes/findings.js';
import { createHealthRouter } from './routes/health.js';
import { createRepositoriesRouter } from './routes/repositories.js';
import { createSettingsRouter } from './routes/settings.js';
import { createUsersRouter } from './routes/users.js';
import { createAgentRouter } from './routes/agent.js';
import { translateResponses } from './i18n/index.js';
import { createMcpRouter } from './routes/mcp.js';
import { createTokensRouter } from './routes/tokens.js';
import { createServersRouter } from './routes/servers.js';

export interface AppDependencies {
  /** Base, configuration et file de jobs ; optionnel pour les tests qui n'en ont pas besoin. */
  context?: AppContext;
  /** Dossier du frontend compilé à servir (production uniquement). */
  webDistPath?: string;
}

export function createApp({ context, webDistPath }: AppDependencies = {}): Express {
  const app = express();

  // Derrière un reverse proxy HTTPS, l'adresse IP et le protocole réels viennent des en-têtes X-Forwarded-*.
  if (context?.config.TRUST_PROXY) app.set('trust proxy', 1);
  app.disable('x-powered-by');

  // En-têtes de sécurité HTTP (CSP, X-Content-Type-Options…).
  // Sans « upgrade-insecure-requests » ni HSTS systématique : servis sur http://localhost,
  // ils font demander les scripts en HTTPS par Safari, et la page reste blanche.
  app.use(
    helmet({
      contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
      strictTransportSecurity: false,
    }),
  );
  // HSTS seulement quand la page est réellement servie en HTTPS (derrière le reverse proxy).
  const hsts = helmet.strictTransportSecurity({ maxAge: 31_536_000, includeSubDomains: true });
  app.use((req, res, next) => (req.secure ? hsts(req, res, next) : next()));
  app.use(express.json({ limit: '1mb' }));
  app.use(
    pinoHttp({
      logger,
      autoLogging: { ignore: (req) => req.url?.startsWith('/api/v1/health') ?? false },
    }),
  );

  // Messages de l'API en anglais si l'interface est en anglais (en-tête Accept-Language).
  app.use('/api', translateResponses);

  // --- API, versionnée sous /api/v1 ---
  // Envois des serveurs : authentifiés par leur jeton, sans cookie, donc hors CSRF.
  if (context) app.use('/api/v1/agent', createAgentRouter(context));
  if (context) app.use('/api/v1/mcp', createMcpRouter(context));
  app.use('/api', csrfProtection);
  app.use('/api/v1/health', createHealthRouter(context?.db));

  if (context) {
    const { db } = context;
    // Routes publiques : création du compte et connexion.
    app.use('/api/v1/auth', createAuthRouter(db));
    // Toutes les autres routes exigent d'être connecté.
    app.use('/api/v1', requireAuth(db));
    app.use('/api/v1/dashboard', createDashboardRouter(context));
    app.use('/api/v1/connections', createConnectionsRouter(context));
    app.use('/api/v1/repositories', createRepositoriesRouter(context));
    app.use('/api/v1/findings', createFindingsRouter(context));
    app.use('/api/v1/settings', createSettingsRouter(context));
    app.use('/api/v1/users', createUsersRouter(context));
    app.use('/api/v1/servers', createServersRouter(context));
    app.use('/api/v1/tokens', createTokensRouter(context));
  }
  app.use('/api', notFoundHandler);

  // --- Frontend React compilé (production) ---
  if (webDistPath) {
    app.use(express.static(webDistPath));
    // Toute route non-API renvoie index.html : le routage est géré par React Router.
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.resolve(webDistPath, 'index.html'));
    });
  }

  app.use(errorHandler);
  return app;
}
