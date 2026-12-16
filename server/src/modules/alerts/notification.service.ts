/**
 * Envoi des alertes (job `notify`), selon les règles de la section 5bis :
 *
 * - immédiat : après chaque scan ou recherche de vulnérabilités, les nouvelles
 *   correspondances critiques partent dans UN mail, regroupées par CVE ;
 * - quotidien : à l'heure réglée, les nouvelles correspondances élevées ou non notées,
 *   seulement s'il y en a ;
 * - mensuel : le jour réglé, les nouvelles correspondances moyennes/faibles et un rappel
 *   de tout ce qui reste ouvert.
 *
 * Chaque utilisateur reçoit les alertes des projets qu'il voit (les siens et ceux partagés
 * avec lui), selon SES réglages, sur SES canaux ; l'anti-doublon est propre à chacun.
 *
 * Canaux : le mail, et si configurés Slack et Microsoft Teams (webhooks, voir chat.ts).
 * Mêmes règles et même regroupement pour tous ; chaque canal a son propre anti-doublon.
 *
 * Anti-doublon : chaque envoi est enregistré (`notifications`, avec son canal) avec la liste
 * des correspondances qu'il contient (`notification_items`) et leur niveau. Une
 * correspondance n'est renvoyée sur un canal que si son niveau augmente. Un envoi en
 * échec n'est pas compté : il sera retenté au passage suivant.
 *
 * Un verrou PostgreSQL garantit qu'un seul envoi a lieu à la fois (pas de doublon même
 * si deux scans se terminent en même temps).
 */
import { toEnglish } from '../../i18n/index.js';
import { notificationLocale } from '../settings/system-settings.service.js';
import type { Knex } from 'knex';
import type { AppContext } from '../../context.js';
import { errorMessage } from '../../lib/http-error.js';
import { isDailyDigestDue, isMonthlyDigestDue } from '../../lib/time.js';
import { logger } from '../../logger.js';
import { visibleRepositoryIds } from '../access/access.service.js';
import { EXPIRY_WARNING_DAYS, testConnection, FORGES } from '../connections/connections.service.js';
import { sendMail } from '../mail/smtp-settings.service.js';
import { selectPending, type AlertLevel, type OpenFindingForAlert } from './alert-level.js';
import {
  getAlertSettings,
  getChatWebhooks,
  listActiveAlertSettings,
  thresholdsOf,
  type AlertSettings,
} from './alert-settings.service.js';
import { chatMessage, postToChat, type ChatChannel, type ChatMessage } from './chat.js';
import {
  renderDailyDigest,
  renderImmediateMail,
  renderMonthlyDigest,
  renderTokenWarning,
  type MailFinding,
  type OpenVulnerabilitySummary,
  type RenderedMail,
} from './email-templates.js';

/** Identifiant arbitraire du verrou consultatif (pg_advisory_xact_lock). */
const NOTIFY_LOCK_ID = 7_283_401;

/** Correspondance ouverte, prête à être classée puis présentée dans un mail. */
interface OpenFinding extends OpenFindingForAlert, MailFinding {
  findingId: number;
  /** Niveaux déjà envoyés, par canal (« email », « slack », « teams »). */
  sentByChannel: Record<string, AlertLevel[]>;
}

type Channel = 'email' | ChatChannel;

/** Un canal d'envoi actif : le mail (toujours) et les webhooks configurés. */
interface ActiveChannel {
  kind: Channel;
  recipient: string; // adresse mail, ou « Slack » / « Teams » (l'adresse du webhook est secrète)
  webhookUrl?: string;
}

async function activeChannels(ctx: AppContext, settings: AlertSettings): Promise<ActiveChannel[]> {
  const webhooks = await getChatWebhooks(ctx.db, settings.userId, ctx.config.APP_ENCRYPTION_KEY);
  const channels: ActiveChannel[] = [{ kind: 'email', recipient: settings.recipientEmail }];
  if (webhooks.slack)
    channels.push({ kind: 'slack', recipient: 'Slack', webhookUrl: webhooks.slack });
  if (webhooks.teams)
    channels.push({ kind: 'teams', recipient: 'Teams', webhookUrl: webhooks.teams });
  return channels;
}

/** Les correspondances vues depuis un canal : seuls ses propres envois comptent. */
const forChannel = (open: OpenFinding[], channel: Channel): OpenFinding[] =>
  open.map((f) => ({ ...f, sentLevels: f.sentByChannel[channel] ?? [] }));

/** Contenu d'un envoi : le mail et sa version courte pour Slack / Teams. */
interface AlertContent {
  mail: RenderedMail;
  chat: ChatMessage;
}

/** Correspondances ouvertes des projets suivis visibles par l'utilisateur, avec SES envois passés. */
async function loadOpenFindings(db: Knex, userId: number): Promise<OpenFinding[]> {
  const repositoryIds = await visibleRepositoryIds(db, userId);
  const rows = await db('findings as f')
    .join('dependencies as d', 'd.id', 'f.dependency_id')
    .join('repositories as r', 'r.id', 'd.repository_id')
    .join('vulnerabilities as v', 'v.id', 'f.vulnerability_id')
    .where({ 'f.status': 'open', 'r.is_tracked': true })
    .whereIn('r.id', repositoryIds)
    .whereNull('d.removed_at')
    .select<
      {
        id: number;
        vulnerability_id: string;
        summary: string | null;
        cvss_score: string | null;
        aliases: string[];
        full_name: string;
        name: string;
        version: string | null;
        fixed_version: string | null;
        is_direct: boolean;
        is_dev: boolean;
        kev_added_at: Date | null;
        epss_score: string | null;
        sent_levels: string[] | null;
      }[]
    >(
      'f.id',
      'f.vulnerability_id',
      'v.summary',
      'v.cvss_score',
      'v.aliases',
      'r.full_name',
      'd.name',
      'd.version',
      'f.fixed_version',
      'd.is_direct',
      'd.is_dev',
      'v.kev_added_at',
      'v.epss_score',
      // Envois déjà réussis pour cette correspondance, sous la forme « canal:niveau ».
      db.raw(
        `array(
          select n.channel || ':' || ni.level_at_send::text from notification_items ni
          join notifications n on n.id = ni.notification_id and n.status = 'sent' and n.user_id = ?
          where ni.finding_id = f.id
        ) as sent_levels`,
        [userId],
      ),
    );

  return rows.map((row) => ({
    findingId: row.id,
    vulnerabilityId: row.vulnerability_id,
    summary: row.summary,
    cvssScore: row.cvss_score === null ? null : Number(row.cvss_score),
    aliases: row.aliases,
    projectName: row.full_name,
    packageName: row.name,
    version: row.version ?? '?',
    fixedVersion: row.fixed_version,
    isDirect: row.is_direct,
    isDev: row.is_dev,
    isKev: row.kev_added_at !== null,
    epssScore: row.epss_score === null ? null : Number(row.epss_score),
    sentLevels: [],
    sentByChannel: (row.sent_levels ?? []).reduce<Record<string, AlertLevel[]>>((acc, entry) => {
      const [channel, level] = entry.split(':') as [string, AlertLevel];
      (acc[channel] ??= []).push(level);
      return acc;
    }, {}),
  }));
}

/**
 * Envoie une alerte sur un canal et l'enregistre avec les correspondances qu'elle contient.
 * En cas d'échec, l'envoi est enregistré « en erreur » : ces correspondances ne sont pas
 * considérées comme notifiées sur ce canal et seront retentées.
 */
async function sendAndRecord(
  ctx: AppContext,
  trx: Knex.Transaction,
  userId: number,
  level: AlertLevel,
  channel: ActiveChannel,
  content: AlertContent,
  findings: OpenFinding[],
): Promise<boolean> {
  const [notification] = await trx('notifications')
    .insert({
      user_id: userId,
      level,
      channel: channel.kind,
      status: 'pending',
      subject: content.mail.subject,
      recipient: channel.recipient,
    })
    .returning<{ id: number }[]>('id');
  if (findings.length) {
    await trx('notification_items').insert(
      findings.map((f) => ({
        notification_id: notification!.id,
        finding_id: f.findingId,
        level_at_send: level,
        score_at_send: f.cvssScore,
      })),
    );
  }
  try {
    if (channel.kind === 'email') await sendMail(ctx, { to: channel.recipient, ...content.mail });
    else await postToChat(channel.kind, channel.webhookUrl!, content.chat);
    await trx('notifications')
      .where({ id: notification!.id })
      .update({ status: 'sent', sent_at: new Date() });
    logger.info(
      { level, channel: channel.kind, findings: findings.length, subject: content.mail.subject },
      'Alerte envoyée',
    );
    return true;
  } catch (error) {
    await trx('notifications')
      .where({ id: notification!.id })
      .update({ status: 'error', error: errorMessage(error) });
    logger.error(
      { err: error, level, channel: channel.kind },
      "Échec de l'envoi d'une alerte (nouvel essai au prochain passage)",
    );
    return false;
  }
}

const appLink = (ctx: AppContext, path = '/') =>
  ctx.config.APP_PUBLIC_URL ? new URL(path, ctx.config.APP_PUBLIC_URL).toString() : undefined;

/** Exécute `task` sous verrou : un seul envoi d'alertes à la fois, sur toute l'application. */
async function withNotifyLock<T>(
  db: Knex,
  task: (trx: Knex.Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (trx) => {
    await trx.raw('select pg_advisory_xact_lock(?)', [NOTIFY_LOCK_ID]);
    return task(trx);
  });
}

/**
 * Alertes immédiates de tous les utilisateurs actifs.
 * Renvoie le nombre total de correspondances envoyées.
 */
export async function sendImmediateAlerts(ctx: AppContext): Promise<number> {
  let total = 0;
  for (const settings of await listActiveAlertSettings(ctx.db))
    total += await sendImmediateAlertsTo(ctx, settings);
  return total;
}

/**
 * Alerte immédiate d'un utilisateur pour les nouvelles correspondances critiques,
 * sur chaque canal. Renvoie le nombre envoyé (le plus grand des canaux).
 */
async function sendImmediateAlertsTo(ctx: AppContext, settings: AlertSettings): Promise<number> {
  const channels = await activeChannels(ctx, settings);
  const { tr } = await notificationLocale(ctx.db);
  return withNotifyLock(ctx.db, async (trx) => {
    const open = await loadOpenFindings(trx, settings.userId);
    let sentCount = 0;
    for (const channel of channels) {
      const pending = selectPending(
        forChannel(open, channel.kind),
        'critical',
        thresholdsOf(settings),
      );
      if (!pending.length) continue;
      const link = appLink(ctx, '/vulnerabilites');
      const mail = renderImmediateMail(pending, link, tr);
      const chat = chatMessage(
        tr('Vulnérabilités critiques détectées'),
        mail.text.split('\n')[0]!,
        pending,
        link,
        [],
        tr,
      );
      if (
        await sendAndRecord(ctx, trx, settings.userId, 'critical', channel, { mail, chat }, pending)
      )
        sentCount = Math.max(sentCount, pending.length);
    }
    return sentCount;
  });
}

const dateLabel = (date: Date, timeZone: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { timeZone, dateStyle: 'short' }).format(date);
const monthLabel = (date: Date, timeZone: string, locale: string) =>
  new Intl.DateTimeFormat(locale, { timeZone, month: 'long', year: 'numeric' }).format(date);

/**
 * Récapitulatif quotidien, s'il est dû. Envoyé uniquement s'il y a du nouveau.
 * Le récap du jour est considéré comme fait quand le mail est parti ; un canal Slack ou
 * Teams en échec reprendra ses correspondances au récap suivant.
 */
export async function sendDailyDigestIfDue(
  ctx: AppContext,
  settings: AlertSettings,
  now = new Date(),
): Promise<boolean> {
  if (
    !isDailyDigestDue(now, settings.lastDailyDigestAt, settings.highDigestTime, settings.timezone)
  ) {
    return false;
  }
  const channels = await activeChannels(ctx, settings);
  const { tr, locale } = await notificationLocale(ctx.db);
  return withNotifyLock(ctx.db, async (trx) => {
    const open = await loadOpenFindings(trx, settings.userId);
    let mailSent = true;
    let anySent = false;
    for (const channel of channels) {
      const pending = selectPending(forChannel(open, channel.kind), 'high', thresholdsOf(settings));
      if (!pending.length) continue;
      const date = dateLabel(now, settings.timezone, locale);
      const title = tr('Récapitulatif du {date}', { date });
      const link = appLink(ctx, '/vulnerabilites');
      const mail = renderDailyDigest(pending, date, link, tr);
      const chat = chatMessage(title, mail.text.split('\n')[0]!, pending, link, [], tr);
      const ok = await sendAndRecord(
        ctx,
        trx,
        settings.userId,
        'high',
        channel,
        { mail, chat },
        pending,
      );
      if (channel.kind === 'email') mailSent = ok;
      anySent ||= ok;
    }
    // Le récap du jour est fait (même vide) ; en cas d'échec du mail, on retentera.
    if (mailSent)
      await trx('alert_settings')
        .where({ user_id: settings.userId })
        .update({ last_daily_digest_at: now });
    return anySent;
  });
}

/** Bilan mensuel, s'il est dû (même logique que le récap quotidien). */
export async function sendMonthlyDigestIfDue(
  ctx: AppContext,
  settings: AlertSettings,
  now = new Date(),
): Promise<boolean> {
  if (
    !isMonthlyDigestDue(
      now,
      settings.lastMonthlyDigestAt,
      settings.monthlyDigestDay,
      settings.timezone,
    )
  ) {
    return false;
  }
  const channels = await activeChannels(ctx, settings);
  const { tr, locale } = await notificationLocale(ctx.db);
  return withNotifyLock(ctx.db, async (trx) => {
    const open = await loadOpenFindings(trx, settings.userId);
    let mailSent = true;
    let anySent = false;
    if (open.length) {
      const stillOpen = summarizeOpen(open);
      const month = monthLabel(now, settings.timezone, locale);
      for (const channel of channels) {
        const pending = selectPending(
          forChannel(open, channel.kind),
          'low',
          thresholdsOf(settings),
        );
        const link = appLink(ctx, '/vulnerabilites');
        const mail = renderMonthlyDigest(pending, stillOpen, month, link, tr);
        const chat = chatMessage(
          tr('Bilan mensuel de {month}', { month }),
          mail.text.split('\n')[0]!,
          pending,
          link,
          stillOpen,
          tr,
        );
        const ok = await sendAndRecord(
          ctx,
          trx,
          settings.userId,
          'low',
          channel,
          { mail, chat },
          pending,
        );
        if (channel.kind === 'email') mailSent = ok;
        anySent ||= ok;
      }
    }
    if (mailSent)
      await trx('alert_settings')
        .where({ user_id: settings.userId })
        .update({ last_monthly_digest_at: now });
    return anySent;
  });
}

/** Une ligne par vulnérabilité encore ouverte, avec ses projets, de la plus grave à la moins grave. */
function summarizeOpen(open: OpenFinding[]): OpenVulnerabilitySummary[] {
  const byVuln = new Map<string, OpenVulnerabilitySummary>();
  for (const finding of open) {
    const entry = byVuln.get(finding.vulnerabilityId) ?? {
      vulnerabilityId: finding.vulnerabilityId,
      cvssScore: finding.cvssScore,
      projects: [],
    };
    if (!entry.projects.includes(finding.projectName)) entry.projects.push(finding.projectName);
    byVuln.set(finding.vulnerabilityId, entry);
  }
  return [...byVuln.values()].sort((a, b) => (b.cvssScore ?? 5) - (a.cvssScore ?? 5));
}

/**
 * Vérification quotidienne des jetons GitLab / GitHub : un mail prévient le propriétaire de la
 * connexion si son jeton expire bientôt, a expiré ou a été révoqué (une fois par jeton).
 */
export async function checkConnectionsIfDue(ctx: AppContext, now = new Date()): Promise<void> {
  const connections = await ctx
    .db('git_connections')
    .whereIn('provider', FORGES)
    // Re-test une fois par jour, et tout de suite si le jeton expire bientôt sans que
    // l'avertissement soit parti (ex. connexion créée avec un jeton qui expire dans 10 jours).
    .where((q) =>
      q
        .whereNull('last_check_at')
        .orWhere('last_check_at', '<', new Date(now.getTime() - 86_400_000))
        .orWhere((soon) =>
          soon
            .whereNull('expiry_warning_sent_at')
            .where(
              'token_expires_at',
              '<',
              new Date(now.getTime() + EXPIRY_WARNING_DAYS * 86_400_000),
            ),
        ),
    )
    .select<{ id: number; user_id: number }[]>('id', 'user_id');

  for (const { id, user_id: ownerId } of connections) {
    const check = await testConnection(ctx, id);
    const row = await ctx.db('git_connections').where({ id }).first<{
      label: string;
      base_url: string;
      provider: 'gitlab' | 'github';
      expiry_warning_sent_at: Date | null;
    }>();
    const expiresSoon =
      check.expiresAt !== null &&
      check.expiresAt.getTime() - now.getTime() < EXPIRY_WARNING_DAYS * 86_400_000;
    const needsAction =
      check.status === 'invalid' ||
      check.status === 'expired' ||
      (check.status === 'ok' && expiresSoon);
    if (!needsAction || row?.expiry_warning_sent_at) continue;
    const settings = await getAlertSettings(ctx.db, ownerId);
    if (!settings) continue;

    try {
      const { lang, tr } = await notificationLocale(ctx.db);
      const mail = renderTokenWarning(
        row!.label,
        row!.base_url,
        lang === 'en' ? toEnglish(check.message) : check.message,
        appLink(ctx, '/connexions'),
        row!.provider,
        tr,
      );
      await sendMail(ctx, { to: settings.recipientEmail, ...mail });
      await ctx.db('git_connections').where({ id }).update({ expiry_warning_sent_at: now });
    } catch (error) {
      logger.error(
        { err: error, connectionId: id },
        "Échec de l'envoi de l'avertissement de jeton",
      );
    }
  }
}

/**
 * Passage périodique (toutes les 5 minutes) : alertes immédiates en attente
 * (y compris les envois en échec à retenter), récapitulatifs dus, vérification des jetons.
 */
export async function runAlertsTick(ctx: AppContext, now = new Date()): Promise<void> {
  await sendImmediateAlerts(ctx);
  // Chaque utilisateur a son heure de récap et son jour de bilan.
  for (const settings of await listActiveAlertSettings(ctx.db)) {
    await sendDailyDigestIfDue(ctx, settings, now);
    await sendMonthlyDigestIfDue(ctx, settings, now);
  }
  await checkConnectionsIfDue(ctx, now);
}
