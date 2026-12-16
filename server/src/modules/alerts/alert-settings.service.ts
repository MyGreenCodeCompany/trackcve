/**
 * Paramètres d'alerte (écran « Alertes ») : adresse de réception, tranches de score,
 * heure du récapitulatif quotidien, jour du bilan mensuel, webhooks Slack et Teams.
 * Les adresses de webhook sont des secrets : chiffrées en base, jamais renvoyées à
 * l'interface (seulement un indice, ex. « hooks.slack.com/…a1b2 »).
 */
import type { Knex } from 'knex';
import { decryptSecret, encryptSecret } from '../../lib/crypto.js';
import { HttpError } from '../../lib/http-error.js';
import type { AlertThresholds } from './alert-level.js';
import { webhookHint, type ChatChannel } from './chat.js';

export interface AlertSettings {
  userId: number;
  recipientEmail: string;
  timezone: string;
  criticalMinScore: number;
  highMinScore: number;
  highDigestTime: string;
  monthlyDigestDay: number;
  immediateDirectOnly: boolean;
  lastDailyDigestAt: Date | null;
  lastMonthlyDigestAt: Date | null;
  /** Indice du webhook configuré (null si aucun). */
  slackWebhookHint: string | null;
  teamsWebhookHint: string | null;
}

interface AlertSettingsRow {
  user_id: number;
  recipient_email: string;
  timezone: string;
  critical_min_score: string; // decimal renvoyé en texte par pg
  high_min_score: string;
  high_digest_time: string;
  monthly_digest_day: number;
  immediate_direct_only: boolean;
  last_daily_digest_at: Date | null;
  last_monthly_digest_at: Date | null;
  slack_webhook_encrypted: string | null;
  teams_webhook_encrypted: string | null;
  slack_webhook_hint: string | null;
  teams_webhook_hint: string | null;
}

function fromRow(row: AlertSettingsRow): AlertSettings {
  return {
    userId: row.user_id,
    recipientEmail: row.recipient_email,
    timezone: row.timezone,
    criticalMinScore: Number(row.critical_min_score),
    highMinScore: Number(row.high_min_score),
    highDigestTime: row.high_digest_time,
    monthlyDigestDay: row.monthly_digest_day,
    immediateDirectOnly: row.immediate_direct_only,
    lastDailyDigestAt: row.last_daily_digest_at,
    lastMonthlyDigestAt: row.last_monthly_digest_at,
    slackWebhookHint: row.slack_webhook_encrypted ? row.slack_webhook_hint : null,
    teamsWebhookHint: row.teams_webhook_encrypted ? row.teams_webhook_hint : null,
  };
}

/** Réglages d'alerte d'un utilisateur (null s'il n'en a pas). */
export async function getAlertSettings(db: Knex, userId: number): Promise<AlertSettings | null> {
  const row = await db('alert_settings')
    .where({ user_id: userId })
    .first<AlertSettingsRow | undefined>();
  return row ? fromRow(row) : null;
}

/** Réglages de tous les comptes actifs (non bloqués), pour l'envoi des alertes. */
export async function listActiveAlertSettings(db: Knex): Promise<AlertSettings[]> {
  const rows = await db('alert_settings as a')
    .join('users as u', 'u.id', 'a.user_id')
    .whereNull('u.blocked_at')
    .orderBy('a.user_id')
    .select<AlertSettingsRow[]>('a.*');
  return rows.map(fromRow);
}

export function thresholdsOf(settings: AlertSettings): AlertThresholds {
  return {
    criticalMinScore: settings.criticalMinScore,
    highMinScore: settings.highMinScore,
    immediateDirectOnly: settings.immediateDirectOnly,
  };
}

export type AlertSettingsInput = Pick<
  AlertSettings,
  | 'recipientEmail'
  | 'timezone'
  | 'criticalMinScore'
  | 'highMinScore'
  | 'highDigestTime'
  | 'monthlyDigestDay'
  | 'immediateDirectOnly'
>;

export async function updateAlertSettings(
  db: Knex,
  userId: number,
  input: AlertSettingsInput,
): Promise<AlertSettings> {
  if (input.highMinScore >= input.criticalMinScore) {
    throw new HttpError(
      400,
      'invalid_thresholds',
      'Le seuil « élevé » doit être inférieur au seuil « critique ».',
    );
  }
  await db('alert_settings').where({ user_id: userId }).update({
    recipient_email: input.recipientEmail,
    timezone: input.timezone,
    critical_min_score: input.criticalMinScore,
    high_min_score: input.highMinScore,
    high_digest_time: input.highDigestTime,
    monthly_digest_day: input.monthlyDigestDay,
    immediate_direct_only: input.immediateDirectOnly,
    updated_at: db.fn.now(),
  });
  return (await getAlertSettings(db, userId))!;
}

const WEBHOOK_COLUMNS: Record<ChatChannel, 'slack_webhook_encrypted' | 'teams_webhook_encrypted'> =
  {
    slack: 'slack_webhook_encrypted',
    teams: 'teams_webhook_encrypted',
  };

/** Adresses des webhooks d'un utilisateur (déchiffrées), pour l'envoi des alertes. */
export async function getChatWebhooks(
  db: Knex,
  userId: number,
  encryptionKey: string,
): Promise<Partial<Record<ChatChannel, string>>> {
  const row = await db('alert_settings')
    .where({ user_id: userId })
    .first<
      Pick<AlertSettingsRow, 'slack_webhook_encrypted' | 'teams_webhook_encrypted'> | undefined
    >('slack_webhook_encrypted', 'teams_webhook_encrypted');
  const webhooks: Partial<Record<ChatChannel, string>> = {};
  for (const channel of ['slack', 'teams'] as const) {
    const encrypted = row?.[WEBHOOK_COLUMNS[channel]];
    if (encrypted) webhooks[channel] = decryptSecret(encrypted, encryptionKey);
  }
  return webhooks;
}

/**
 * Enregistre ou retire les webhooks : une adresse la remplace, null la retire,
 * undefined la laisse inchangée.
 */
export async function updateChatWebhooks(
  db: Knex,
  userId: number,
  encryptionKey: string,
  input: Partial<Record<ChatChannel, string | null>>,
): Promise<AlertSettings> {
  const changes: Record<string, string | null> = {};
  for (const channel of ['slack', 'teams'] as const) {
    const value = input[channel];
    if (value === undefined) continue;
    changes[WEBHOOK_COLUMNS[channel]] = value ? encryptSecret(value, encryptionKey) : null;
    changes[`${channel}_webhook_hint`] = value ? webhookHint(value) : null;
  }
  if (Object.keys(changes).length)
    await db('alert_settings').where({ user_id: userId }).update(changes);
  return (await getAlertSettings(db, userId))!;
}
