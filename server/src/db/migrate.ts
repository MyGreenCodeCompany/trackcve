/**
 * Applique les migrations en attente puis se termine.
 * Usage : `npm run db:migrate`.
 */
import { loadConfig } from '../config.js';
import { logger } from '../logger.js';
import { createDb } from './knex.js';

const config = loadConfig();
const db = createDb(config.DATABASE_URL);

try {
  const [batch, applied] = await db.migrate.latest();
  logger.info({ batch, applied }, 'Migrations appliquées');
} finally {
  await db.destroy();
}
