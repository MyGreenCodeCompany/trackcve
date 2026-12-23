/**
 * Paramètres d'alerte : destinataire, seuils, horaires, canaux Slack et Teams,
 * et historique des envois.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Chip from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import Skeleton from '@mui/material/Skeleton';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import {
  api,
  queryString,
  type AlertSettings,
  type NotificationEntry,
  type Page,
} from '../api/client';
import { useListParams } from '../api/useListParams';
import { DataTable, type Column } from '../components/DataTable';
import { formatDateTime, useApi } from '../api/useApi';
import { AlertLevelBadge } from '../components/Badges';
import { MailIcon } from '../components/icons';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { t } from '../i18n';

const CHANNEL_LABELS: Record<string, string> = {
  email: 'mail',
  slack: t('Slack'),
  teams: t('Teams'),
};

/** Explications affichées pour chaque canal. */
const CHANNELS = [
  {
    key: 'slack',
    label: t('Slack'),
    hintKey: 'slackWebhookHint',
    placeholder: t('https://hooks.slack.com/services/…'),
    help: t(
      'Dans Slack : créez une app (api.slack.com/apps), activez « Incoming Webhooks » et ajoutez un webhook au canal voulu, puis collez son adresse.',
    ),
  },
  {
    key: 'teams',
    label: t('Microsoft Teams'),
    hintKey: 'teamsWebhookHint',
    placeholder: t('https://…logic.azure.com/… ou https://…powerplatform.com/…'),
    help: t(
      'Dans Teams : menu « … » du canal > Workflows > modèle « Publier dans un canal à la réception d’une requête webhook », puis collez l’adresse générée.',
    ),
  },
] as const;

/**
 * Canaux Slack et Teams : mêmes alertes que les mails (immédiates, récap quotidien,
 * bilan mensuel). L'adresse du webhook est un secret : elle n'est jamais réaffichée.
 */
function ChatChannelsCard({
  initial,
  onSaved,
  onNotice,
}: {
  initial: AlertSettings;
  onSaved: (settings: AlertSettings) => void;
  onNotice: (notice: NoticeValue) => void;
}) {
  const [urls, setUrls] = useState<Record<string, string>>({ slack: '', teams: '' });
  const [busy, setBusy] = useState<string | null>(null);

  async function run(key: string, action: () => Promise<string>) {
    setBusy(key);
    try {
      onNotice({ tone: 'ok', text: await action() });
    } catch (err) {
      onNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card>
      <CardHeader
        title={t('Slack et Microsoft Teams')}
        subheader={t('Facultatif : les mêmes alertes que les mails, publiées dans un canal.')}
      />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={3}>
          {CHANNELS.map((channel) => {
            const hint = initial[channel.hintKey];
            const url = urls[channel.key]!.trim();
            return (
              <Stack key={channel.key} spacing={1.5}>
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                  <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                    {channel.label}
                  </Typography>
                  <Chip
                    size="small"
                    variant="outlined"
                    color={hint ? 'success' : 'default'}
                    label={hint ? t('activé · {hint}', { hint }) : t('non configuré')}
                  />
                </Stack>
                <Typography variant="body2" color="text.secondary">
                  {channel.help}
                </Typography>
                <TextField
                  label={hint ? t('Nouvelle adresse du webhook') : t('Adresse du webhook')}
                  placeholder={channel.placeholder}
                  value={urls[channel.key]}
                  onChange={(e) => setUrls({ ...urls, [channel.key]: e.target.value })}
                  type="password"
                  autoComplete="off"
                  fullWidth
                />
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
                  <Button
                    variant="contained"
                    disabled={!url}
                    loading={busy === `save-${channel.key}`}
                    onClick={() =>
                      void run(`save-${channel.key}`, async () => {
                        onSaved(
                          await api.put<AlertSettings>('settings/alerts/channels', {
                            [channel.key]: url,
                          }),
                        );
                        setUrls({ ...urls, [channel.key]: '' });
                        return t('{label} activé.', { label: channel.label });
                      })
                    }
                  >
                    {t('Enregistrer')}
                  </Button>
                  <Button
                    disabled={!url && !hint}
                    loading={busy === `test-${channel.key}`}
                    onClick={() =>
                      void run(`test-${channel.key}`, async () => {
                        await api.post('settings/alerts/channels/test', {
                          channel: channel.key,
                          ...(url ? { url } : {}),
                        });
                        return t('Message de test publié sur {label}.', { label: channel.label });
                      })
                    }
                  >
                    {t('Envoyer un message de test')}
                  </Button>
                  {hint && (
                    <Button
                      color="error"
                      loading={busy === `remove-${channel.key}`}
                      onClick={() =>
                        void run(`remove-${channel.key}`, async () => {
                          onSaved(
                            await api.put<AlertSettings>('settings/alerts/channels', {
                              [channel.key]: null,
                            }),
                          );
                          return t('{label} désactivé.', { label: channel.label });
                        })
                      }
                    >
                      {t('Retirer')}
                    </Button>
                  )}
                </Stack>
              </Stack>
            );
          })}
        </Stack>
      </CardContent>
    </Card>
  );
}

export function AlertSettingsPage() {
  const { data, error } = useApi<AlertSettings>('settings/alerts');
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={420} />;
  return <AlertSettingsForm initial={data} />;
}

/** Le formulaire part des réglages chargés, puis garde ses propres valeurs. */
function AlertSettingsForm({ initial }: { initial: AlertSettings }) {
  const { list, update, apiParams } = useListParams({ pageSize: 10 });
  const {
    data: history,
    loading: historyLoading,
    reload: reloadHistory,
  } = useApi<Page<NotificationEntry>>(`settings/alerts/history${queryString(apiParams)}`);
  const [form, setForm] = useState<AlertSettings>(initial);
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [saving, setSaving] = useState(false);

  const set = <K extends keyof AlertSettings>(key: K, value: AlertSettings[K]) =>
    setForm({ ...form, [key]: value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const body = {
        recipientEmail: form.recipientEmail,
        timezone: form.timezone,
        criticalMinScore: form.criticalMinScore,
        highMinScore: form.highMinScore,
        highDigestTime: form.highDigestTime,
        monthlyDigestDay: form.monthlyDigestDay,
        immediateDirectOnly: form.immediateDirectOnly,
      };
      setForm(await api.put<AlertSettings>('settings/alerts', body));
      setNotice({ tone: 'ok', text: t('Paramètres enregistrés.') });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  async function testMail() {
    try {
      const { recipient } = await api.post<{ recipient: string }>('settings/smtp/test', {
        to: form.recipientEmail,
      });
      setNotice({ tone: 'ok', text: t('Mail de test envoyé à {recipient}.', { recipient }) });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reloadHistory();
  }

  const historyColumns: Column<NotificationEntry>[] = [
    {
      id: 'date',
      label: t('Date'),
      render: (n) => (
        <Box component="span" sx={{ whiteSpace: 'nowrap' }}>
          {formatDateTime(n.sentAt ?? n.createdAt)}
        </Box>
      ),
    },
    { id: 'level', label: t('Type'), render: (n) => <AlertLevelBadge level={n.level} /> },
    {
      id: 'subject',
      label: t('Objet'),
      render: (n) => (
        <>
          {n.subject}
          <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
            {t('{count} vulnérabilité(s) · {channel}', {
              count: n.findings,
              channel: CHANNEL_LABELS[n.channel] ?? n.channel,
            })}
            {n.channel === 'email' && n.recipient ? ` (${n.recipient})` : ''}
          </Typography>
        </>
      ),
    },
    {
      id: 'status',
      label: t('État'),
      render: (n) => (
        <Tooltip title={n.error ?? ''}>
          <Chip
            size="small"
            variant="outlined"
            color={n.status === 'sent' ? 'success' : n.status === 'error' ? 'error' : 'info'}
            label={
              { sent: t('envoyé'), error: t('échec (nouvel essai)'), pending: t('en attente') }[
                n.status
              ]
            }
          />
        </Tooltip>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('Alertes')}
        subtitle={t(
          'Qui reçoit les alertes (mail, Slack, Teams), à partir de quel score et à quel moment.',
        )}
      />
      <Box
        sx={{
          display: 'grid',
          gap: 3,
          gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) minmax(0, 1fr)' },
          alignItems: 'start',
          mb: 3,
        }}
      >
        <Card component="form" onSubmit={save}>
          <CardHeader title={t('Réglages')} />
          <CardContent sx={{ pt: 0 }}>
            <Stack spacing={3}>
              <TextField
                label={t('Adresse de réception')}
                type="email"
                required
                value={form.recipientEmail}
                onChange={(e) => set('recipientEmail', e.target.value)}
              />
              <TextField
                label={t('Fuseau horaire')}
                required
                value={form.timezone}
                onChange={(e) => set('timezone', e.target.value)}
                helperText={t(
                  "Par exemple Europe/Paris. Sert à l'heure du récap et au jour du bilan.",
                )}
              />

              <Box>
                <Typography gutterBottom sx={{ fontWeight: 600 }}>
                  {t('Tranches de score CVSS')}
                </Typography>
                {/* Deux curseurs sur la même échelle 0-10 : récap quotidien, puis mail immédiat. */}
                <Slider
                  value={[form.highMinScore, form.criticalMinScore]}
                  min={0}
                  max={10}
                  step={0.1}
                  marks={[0, 4, 7, 9, 10].map((v) => ({ value: v, label: String(v) }))}
                  valueLabelDisplay="auto"
                  disableSwap
                  onChange={(_e, value) => {
                    const [high, critical] = value as number[];
                    setForm({ ...form, highMinScore: high!, criticalMinScore: critical! });
                  }}
                  getAriaLabel={(i) =>
                    i === 0 ? t('Seuil du récap quotidien') : t('Seuil du mail immédiat')
                  }
                />
                <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1, mt: 1 }}>
                  <Chip
                    size="small"
                    label={t('< {highMinScore} : bilan mensuel', {
                      highMinScore: form.highMinScore,
                    })}
                  />
                  <Chip
                    size="small"
                    color="warning"
                    label={t('{highMinScore} à {criticalMinScore} : récap quotidien', {
                      highMinScore: form.highMinScore,
                      criticalMinScore: form.criticalMinScore,
                    })}
                  />
                  <Chip
                    size="small"
                    color="error"
                    label={t('≥ {criticalMinScore} : mail immédiat', {
                      criticalMinScore: form.criticalMinScore,
                    })}
                  />
                </Stack>
                <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 1 }}>
                  {t('Les vulnérabilités non notées vont dans le récap quotidien.')}
                </Typography>
              </Box>

              <FormControlLabel
                control={
                  <Switch
                    checked={form.immediateDirectOnly}
                    onChange={(e) => set('immediateDirectOnly', e.target.checked)}
                  />
                }
                label={t(
                  'Mail immédiat seulement pour les dépendances directes de production (sinon : récap quotidien)',
                )}
              />

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label={t('Heure du récap quotidien')}
                  type="time"
                  required
                  value={form.highDigestTime}
                  onChange={(e) => set('highDigestTime', e.target.value)}
                  helperText={t("Seulement s'il y a du nouveau. Dernier : {v0}", {
                    v0: formatDateTime(form.lastDailyDigestAt, t('jamais')),
                  })}
                  slotProps={{ inputLabel: { shrink: true } }}
                  fullWidth
                />
                <TextField
                  label={t('Jour du bilan mensuel')}
                  type="number"
                  required
                  value={form.monthlyDigestDay}
                  onChange={(e) => set('monthlyDigestDay', Number(e.target.value))}
                  helperText={t('De 1 à 28. Dernier : {v0}', {
                    v0: formatDateTime(form.lastMonthlyDigestAt, t('jamais')),
                  })}
                  slotProps={{ htmlInput: { min: 1, max: 28 } }}
                  fullWidth
                />
              </Stack>

              <Stack direction="row" spacing={1}>
                <Button type="submit" variant="contained" loading={saving}>
                  {t('Enregistrer')}
                </Button>
                <Button startIcon={<MailIcon />} onClick={() => void testMail()}>
                  {t('Envoyer un mail de test')}
                </Button>
              </Stack>
            </Stack>
          </CardContent>
        </Card>

        <ChatChannelsCard
          initial={form}
          onSaved={(settings) => setForm({ ...form, ...settings })}
          onNotice={(n) => {
            setNotice(n);
            reloadHistory();
          }}
        />
      </Box>

      {/* Envois passés, sous la configuration : tableau paginé (le plus récent d'abord). */}
      <Typography variant="h6" component="h2" sx={{ mb: 1.5 }}>
        {t('Envois')}
      </Typography>
      <DataTable
        columns={historyColumns}
        rows={history?.items ?? []}
        total={history?.total ?? 0}
        list={list}
        loading={historyLoading}
        onChange={update}
        emptyText={t("Aucune alerte envoyée pour l'instant.")}
      />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}
