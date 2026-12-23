/**
 * Annule le dernier lot de migrations (utile en développement).
 * Usage : `npm run db:rollback`.
 */
import { loadConfig } from '../config.js';
import { logger } from '../logger.js';
import { createDb } from './knex.js';

const db = createDb(loadConfig().DATABASE_URL);

try {
  const [batch, reverted] = await db.migrate.rollback();
  logger.info({ batch, reverted }, 'Migrations annulées');
} finally {
  await db.destroy();
}
