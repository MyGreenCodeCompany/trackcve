/**
 * Réglages :
 * - GET/PUT /api/v1/settings/alerts          : paramètres d'alerte
 * - GET     /api/v1/settings/alerts/history  : envois (mail, Slack, Teams), paginés
 * - PUT     /api/v1/settings/alerts/channels : webhooks Slack / Teams (adresse, ou null pour retirer)
 * - POST    /api/v1/settings/alerts/channels/test : message de test sur Slack ou Teams
 * - GET/PUT /api/v1/settings/smtp            : serveur mail (admin)
 * - POST    /api/v1/settings/smtp/test       : envoi d'un mail de test (admin)
 * - GET/PUT /api/v1/settings/system          : réglages système : langue des notifications, durée des sessions (admin)
 *
 * Les réglages d'alerte sont propres à chaque utilisateur ; le serveur mail est commun
 * à tous et réservé aux administrateurs.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { AppContext } from '../context.js';
import { badRequest, errorMessage } from '../lib/http-error.js';
import { requireAdmin } from '../middlewares/auth.js';
import { paginationSchema } from '../lib/pagination.js';
import { isValidTimeZone } from '../lib/time.js';
import { LANGS } from '../i18n/notifications.js';
import {
  getSystemSettings,
  notificationLocale,
  updateSystemSettings,
} from '../modules/settings/system-settings.service.js';
import {
  getAlertSettings,
  getChatWebhooks,
  updateAlertSettings,
  updateChatWebhooks,
} from '../modules/alerts/alert-settings.service.js';
import { postToChat, testChatMessage } from '../modules/alerts/chat.js';
import { renderTestMail } from '../modules/alerts/email-templates.js';
import {
  getSmtpSettings,
  recordSmtpTest,
  sendMail,
  updateSmtpSettings,
} from '../modules/mail/smtp-settings.service.js';

const score = z.number().min(0).max(10);

const alertSettingsSchema = z.object({
  recipientEmail: z.email(),
  timezone: z.string().refine(isValidTimeZone, 'fuseau horaire inconnu'),
  criticalMinScore: score,
  highMinScore: score,
  highDigestTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'heure au format HH:MM'),
  monthlyDigestDay: z.number().int().min(1).max(28),
  immediateDirectOnly: z.boolean(),
});

/** Adresse de webhook : https (http accepté pour un serveur de test interne). */
const webhookUrl = z
  .url({ protocol: /^https?$/ })
  .max(1000)
  .nullable()
  .optional()
  .or(z.literal('').transform(() => null));

const channelsSchema = z.object({ slack: webhookUrl, teams: webhookUrl });

const channelTestSchema = z.object({
  channel: z.enum(['slack', 'teams']),
  /** Adresse à tester avant de l'enregistrer ; sinon celle déjà enregistrée. */
  url: z
    .url({ protocol: /^https?$/ })
    .max(1000)
    .optional(),
});

const smtpSettingsSchema = z.object({
  host: z.string().trim().min(1).max(255),
  port: z.number().int().min(1).max(65535),
  secure: z.enum(['none', 'starttls', 'tls']),
  username: z.string().trim().max(255).nullable().optional(),
  password: z.string().max(500).nullable().optional(),
  fromAddress: z.email(),
  fromName: z.string().trim().min(1).max(100),
});

export function createSettingsRouter(ctx: AppContext): Router {
  const router = Router();

  router.get('/alerts', async (req, res) => {
    res.json(await getAlertSettings(ctx.db, req.user!.id));
  });

  router.put('/alerts', async (req, res) => {
    res.json(await updateAlertSettings(ctx.db, req.user!.id, alertSettingsSchema.parse(req.body)));
  });

  router.put('/alerts/channels', async (req, res) => {
    res.json(
      await updateChatWebhooks(
        ctx.db,
        req.user!.id,
        ctx.config.APP_ENCRYPTION_KEY,
        channelsSchema.parse(req.body),
      ),
    );
  });

  router.post('/alerts/channels/test', async (req, res) => {
    const { channel, url } = channelTestSchema.parse(req.body);
    const target =
      url ?? (await getChatWebhooks(ctx.db, req.user!.id, ctx.config.APP_ENCRYPTION_KEY))[channel];
    if (!target) {
      res
        .status(400)
        .json({ error: 'no_webhook', message: 'Aucune adresse de webhook enregistrée.' });
      return;
    }
    try {
      const { tr } = await notificationLocale(ctx.db);
      await postToChat(channel, target, testChatMessage(ctx.config.APP_PUBLIC_URL, tr));
      res.json({ ok: true });
    } catch (error) {
      res
        .status(502)
        .json({ error: 'webhook_error', message: `Échec de l'envoi : ${errorMessage(error)}` });
    }
  });

  router.get('/alerts/history', async (req, res) => {
    const { page, pageSize } = paginationSchema.parse(req.query);
    const mine = ctx.db('notifications').where('user_id', req.user!.id);
    const [{ count } = { count: '0' }] = await mine
      .clone()
      .count<{ count: string }[]>({ count: '*' });
    const rows = await ctx
      .db('notifications as n')
      .leftJoin('notification_items as ni', 'ni.notification_id', 'n.id')
      .where('n.user_id', req.user!.id)
      .groupBy('n.id')
      .orderBy([
        { column: 'n.created_at', order: 'desc' },
        { column: 'n.id', order: 'desc' },
      ])
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .select(
        'n.id',
        'n.level',
        'n.status',
        'n.subject',
        'n.channel',
        'n.recipient',
        'n.sent_at',
        'n.created_at',
        'n.error',
        ctx.db.raw('count(ni.finding_id) as findings'),
      );
    res.json({
      items: rows.map((row) => ({
        id: row.id,
        level: row.level,
        status: row.status,
        subject: row.subject,
        channel: row.channel,
        recipient: row.recipient,
        sentAt: row.sent_at?.toISOString() ?? null,
        createdAt: row.created_at.toISOString(),
        error: row.error,
        findings: Number(row.findings),
      })),
      total: Number(count),
      page,
      pageSize,
    });
  });

  // Serveur mail : commun à tous, réservé aux administrateurs.
  router.use('/smtp', requireAdmin);

  router.get('/smtp', async (_req, res) => {
    res.json(await getSmtpSettings(ctx.db));
  });

  router.put('/smtp', async (req, res) => {
    res.json(await updateSmtpSettings(ctx, smtpSettingsSchema.parse(req.body)));
  });

  router.post('/smtp/test', async (req, res) => {
    const { to } = z.object({ to: z.email().optional() }).parse(req.body ?? {});
    const recipient =
      to ?? (await getAlertSettings(ctx.db, req.user!.id))?.recipientEmail ?? req.user!.email;
    try {
      const { tr } = await notificationLocale(ctx.db);
      await sendMail(ctx, { to: recipient, ...renderTestMail(ctx.config.APP_PUBLIC_URL, tr) });
      await recordSmtpTest(ctx.db, 'ok');
      res.json({ ok: true, recipient });
    } catch (error) {
      const message = errorMessage(error);
      await recordSmtpTest(ctx.db, `erreur : ${message}`.slice(0, 250));
      res.status(502).json({ error: 'smtp_error', message: `Échec de l'envoi : ${message}` });
    }
  });

  // Réglages système : communs à tous, réservés aux administrateurs.
  router.use('/system', requireAdmin);

  router.get('/system', async (_req, res) => {
    res.json(await getSystemSettings(ctx.db));
  });

  router.put('/system', async (req, res) => {
    // Chaque réglage est facultatif : seuls ceux envoyés changent.
    const input = z
      .object({
        notificationLanguage: z.enum(LANGS).optional(),
        sessionIdleMinutes: z.number().int().min(5).max(1440).optional(),
        sessionMaxHours: z.number().int().min(1).max(720).optional(),
      })
      .parse(req.body);
    const next = { ...(await getSystemSettings(ctx.db)), ...input };
    if (next.sessionIdleMinutes > next.sessionMaxHours * 60) {
      throw badRequest(
        "La déconnexion après inactivité ne peut pas dépasser la durée maximale d'une session.",
      );
    }
    res.json(await updateSystemSettings(ctx.db, input));
    req.log.info(
      { audit: 'system_settings_updated', actorId: req.user!.id, ...input },
      'Réglages système modifiés',
    );
  });

  return router;
}
