/**
 * Réglages du serveur SMTP, saisis dans l'interface (écran « Serveur mail »).
 *
 * Une seule ligne en base. Au premier démarrage, elle est créée à partir des variables
 * SMTP_* du fichier .env (par défaut : MailDev). Le mot de passe est chiffré et
 * n'est jamais renvoyé au navigateur.
 */
import type { Knex } from 'knex';
import nodemailer from 'nodemailer';
import type { AppConfig } from '../../config.js';
import type { AppContext } from '../../context.js';
import { decryptSecret, encryptSecret } from '../../lib/crypto.js';

export type SmtpSecurity = 'none' | 'starttls' | 'tls';

interface SmtpRow {
  id: number;
  host: string;
  port: number;
  secure: SmtpSecurity;
  username: string | null;
  password_encrypted: string | null;
  from_address: string;
  from_name: string;
  last_test_at: Date | null;
  last_test_status: string | null;
}

/** Réglages tels qu'envoyés au frontend. */
export interface SmtpSettingsView {
  host: string;
  port: number;
  secure: SmtpSecurity;
  username: string | null;
  hasPassword: boolean;
  fromAddress: string;
  fromName: string;
  lastTestAt: string | null;
  lastTestStatus: string | null;
}

export interface SmtpSettingsInput {
  host: string;
  port: number;
  secure: SmtpSecurity;
  username?: string | null;
  /** undefined : inchangé ; chaîne vide ou null : supprimé ; sinon : nouveau mot de passe. */
  password?: string | null;
  fromAddress: string;
  fromName: string;
}

export interface MailMessage {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/** Crée la ligne de réglages au premier démarrage, à partir du .env. */
export async function ensureSmtpSettings(db: Knex, config: AppConfig): Promise<void> {
  const existing = await db('smtp_settings').first('id');
  if (existing) return;
  await db('smtp_settings').insert({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    username: config.SMTP_USERNAME ?? null,
    password_encrypted: config.SMTP_PASSWORD
      ? encryptSecret(config.SMTP_PASSWORD, config.APP_ENCRYPTION_KEY)
      : null,
    from_address: config.SMTP_FROM,
    from_name: 'TrackCVE',
  });
}

async function getRow(db: Knex): Promise<SmtpRow> {
  const row = await db('smtp_settings').orderBy('id').first<SmtpRow | undefined>();
  if (!row) throw new Error('Réglages SMTP absents.');
  return row;
}

export async function getSmtpSettings(db: Knex): Promise<SmtpSettingsView> {
  const row = await getRow(db);
  return {
    host: row.host,
    port: row.port,
    secure: row.secure,
    username: row.username,
    hasPassword: Boolean(row.password_encrypted),
    fromAddress: row.from_address,
    fromName: row.from_name,
    lastTestAt: row.last_test_at?.toISOString() ?? null,
    lastTestStatus: row.last_test_status,
  };
}

export async function updateSmtpSettings(
  ctx: AppContext,
  input: SmtpSettingsInput,
): Promise<SmtpSettingsView> {
  const row = await getRow(ctx.db);
  const changes: Record<string, unknown> = {
    host: input.host,
    port: input.port,
    secure: input.secure,
    username: input.username || null,
    from_address: input.fromAddress,
    from_name: input.fromName,
    updated_at: ctx.db.fn.now(),
  };
  if (input.password !== undefined) {
    changes.password_encrypted = input.password
      ? encryptSecret(input.password, ctx.config.APP_ENCRYPTION_KEY)
      : null;
  }
  await ctx.db('smtp_settings').where({ id: row.id }).update(changes);
  return getSmtpSettings(ctx.db);
}

/** Envoie un mail avec les réglages SMTP enregistrés. */
export async function sendMail(ctx: AppContext, message: MailMessage): Promise<void> {
  const row = await getRow(ctx.db);
  const transport = nodemailer.createTransport({
    host: row.host,
    port: row.port,
    secure: row.secure === 'tls', // TLS dès la connexion (port 465 en général)
    requireTLS: row.secure === 'starttls', // connexion en clair puis passage en TLS (port 587)
    ignoreTLS: row.secure === 'none', // aucun chiffrement (MailDev, relais interne)
    auth: row.username
      ? {
          user: row.username,
          pass: row.password_encrypted
            ? decryptSecret(row.password_encrypted, ctx.config.APP_ENCRYPTION_KEY)
            : '',
        }
      : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  try {
    await transport.sendMail({
      from: { name: row.from_name, address: row.from_address },
      to: message.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
  } finally {
    transport.close();
  }
}

/** Enregistre le résultat du dernier mail de test. */
export async function recordSmtpTest(db: Knex, status: string): Promise<void> {
  await db('smtp_settings').update({ last_test_at: new Date(), last_test_status: status });
}
