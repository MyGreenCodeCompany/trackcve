/**
 * Point d'entrée : charge la configuration, applique les migrations,
 * démarre les tâches de fond puis le serveur HTTP.
 */
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createDb } from './db/knex.js';
import { logger } from './logger.js';
import { startJobs } from './modules/jobs/queue.js';
import { ensureDefaultAdmin } from './modules/auth/auth.service.js';
import { ensureSmtpSettings } from './modules/mail/smtp-settings.service.js';

const config = loadConfig();
const db = createDb(config.DATABASE_URL);

// Les migrations sont appliquées au démarrage : une nouvelle version
// de l'image met la base à jour automatiquement.
await db.migrate.latest();
// Réglages SMTP initiaux (repris du .env au tout premier démarrage).
await ensureSmtpSettings(db, config);
// Base vide : compte administrateur par défaut, mot de passe à changer à la première connexion.
if (await ensureDefaultAdmin(db, config.ADMIN_EMAIL, config.ADMIN_PASSWORD)) {
  logger.warn(
    { email: config.ADMIN_EMAIL },
    'Compte administrateur par défaut créé : connectez-vous pour choisir votre mot de passe.',
  );
}

const jobs = await startJobs({ db, config });

const app = createApp({
  context: { db, config, jobs: jobs.queue },
  webDistPath: config.NODE_ENV === 'production' ? config.WEB_DIST_PATH : undefined,
});

const server = app.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, 'TrackCVE démarré');
});

/** Arrêt propre (docker stop envoie SIGTERM) : on laisse finir les jobs en cours. */
async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Arrêt en cours…');
  server.close();
  await jobs.stop();
  await db.destroy();
  process.exit(0);
}
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
