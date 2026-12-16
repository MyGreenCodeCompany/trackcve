/**
 * Réglages système (une seule ligne), modifiables par un admin :
 * - langue des notifications (mails, Slack / Teams, tickets) ;
 * - durée des sessions : déconnexion après inactivité, durée maximale.
 */
import type { Knex } from 'knex';
import { localeOf, translator, type Lang, type Tr } from '../../i18n/notifications.js';

export interface SystemSettings {
  notificationLanguage: Lang;
  /** Déconnexion après ce nombre de minutes sans activité. */
  sessionIdleMinutes: number;
  /** Durée maximale d'une session, même active (heures). */
  sessionMaxHours: number;
}

/** Valeurs par défaut (avant le premier réglage, ou ligne absente). */
export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  notificationLanguage: 'fr',
  sessionIdleMinutes: 30,
  sessionMaxHours: 12,
};

interface SystemSettingsRow {
  notification_language: Lang;
  session_idle_minutes: number;
  session_max_hours: number;
}

export async function getSystemSettings(db: Knex): Promise<SystemSettings> {
  const row = await db('system_settings')
    .orderBy('id')
    .first<SystemSettingsRow | undefined>(
      'notification_language',
      'session_idle_minutes',
      'session_max_hours',
    );
  if (!row) return DEFAULT_SYSTEM_SETTINGS;
  return {
    notificationLanguage: row.notification_language,
    sessionIdleMinutes: row.session_idle_minutes,
    sessionMaxHours: row.session_max_hours,
  };
}

/** Enregistre les réglages fournis ; les autres restent inchangés. */
export async function updateSystemSettings(
  db: Knex,
  input: Partial<SystemSettings>,
): Promise<SystemSettings> {
  const changes = {
    ...(input.notificationLanguage ? { notification_language: input.notificationLanguage } : {}),
    ...(input.sessionIdleMinutes ? { session_idle_minutes: input.sessionIdleMinutes } : {}),
    ...(input.sessionMaxHours ? { session_max_hours: input.sessionMaxHours } : {}),
    updated_at: db.fn.now(),
  };
  const updated = await db('system_settings').update(changes);
  if (!updated) await db('system_settings').insert(changes);
  return getSystemSettings(db);
}

/** Traducteur et locale des notifications, selon le réglage système. */
export async function notificationLocale(
  db: Knex,
): Promise<{ lang: Lang; tr: Tr; locale: string }> {
  const { notificationLanguage: lang } = await getSystemSettings(db);
  return { lang, tr: translator(lang), locale: localeOf(lang) };
}
