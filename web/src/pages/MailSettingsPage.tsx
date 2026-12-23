/**
 * Serveur mail (SMTP) : réglages modifiables dans l'application et mail de test.
 * Le mot de passe n'est jamais renvoyé par l'API : champ vide = on garde l'actuel.
 * On y règle aussi la langue des notifications (mails, Slack / Teams, tickets), commune à tous.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import MenuItem from '@mui/material/MenuItem';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { api, type SmtpSettings, type SystemSettings } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import { MailIcon } from '../components/icons';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { t } from '../i18n';

export function MailSettingsPage() {
  const { data, error, reload } = useApi<SmtpSettings>('settings/smtp');
  if (error) return <Alert severity="error">{error}</Alert>;
  if (!data) return <Skeleton variant="rounded" height={420} />;
  return <MailSettingsForm saved={data} onChange={reload} />;
}

/** `saved` = réglages enregistrés (rechargés après chaque action), `form` = saisie en cours. */
function MailSettingsForm({
  saved,
  onChange: reload,
}: {
  saved: SmtpSettings;
  onChange: () => void;
}) {
  const [form, setForm] = useState<SmtpSettings>(saved);
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [testTo, setTestTo] = useState('');
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [busy, setBusy] = useState<'save' | 'test' | null>(null);

  const set = <K extends keyof SmtpSettings>(key: K, value: SmtpSettings[K]) =>
    setForm({ ...form, [key]: value });

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy('save');
    try {
      await api.put('settings/smtp', {
        host: form.host,
        port: form.port,
        secure: form.secure,
        username: form.username || null,
        // undefined = inchangé, null = effacé, texte = nouveau mot de passe
        password: clearPassword ? null : password || undefined,
        fromAddress: form.fromAddress,
        fromName: form.fromName,
      });
      setPassword('');
      setClearPassword(false);
      setNotice({ tone: 'ok', text: t('Réglages enregistrés.') });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
    reload();
  }

  async function test() {
    setBusy('test');
    try {
      const { recipient } = await api.post<{ recipient: string }>(
        'settings/smtp/test',
        testTo ? { to: testTo } : {},
      );
      setNotice({
        tone: 'ok',
        text: t('Mail de test envoyé à {recipient}. Vérifiez votre boîte de réception.', {
          recipient,
        }),
      });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(null);
    }
    reload();
  }

  return (
    <>
      <PageHeader
        title={t('Serveur mail (SMTP)')}
        subtitle={t(
          'Le serveur qui envoie les alertes. Enregistrez, puis envoyez un mail de test.',
        )}
      />
      <Box
        sx={{
          display: 'grid',
          gap: 3,
          gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 3fr) minmax(0, 2fr)' },
          alignItems: 'start',
        }}
      >
        <Card component="form" onSubmit={save}>
          <CardHeader title={t('Réglages')} />
          <CardContent sx={{ pt: 0 }}>
            <Stack spacing={2.5}>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label={t('Hôte')}
                  required
                  fullWidth
                  value={form.host}
                  onChange={(e) => set('host', e.target.value)}
                />
                <TextField
                  label={t('Port')}
                  type="number"
                  required
                  value={form.port}
                  onChange={(e) => set('port', Number(e.target.value))}
                  slotProps={{ htmlInput: { min: 1, max: 65535 } }}
                  sx={{ width: { sm: 140 } }}
                />
              </Stack>
              <TextField
                select
                label={t('Sécurité')}
                value={form.secure}
                onChange={(e) => set('secure', e.target.value as SmtpSettings['secure'])}
              >
                <MenuItem value="starttls">{t('STARTTLS (port 587 en général)')}</MenuItem>
                <MenuItem value="tls">{t('TLS direct (port 465 en général)')}</MenuItem>
                <MenuItem value="none">{t('Aucune (réseau local ou test seulement)')}</MenuItem>
              </TextField>
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label={t('Identifiant')}
                  fullWidth
                  autoComplete="off"
                  value={form.username ?? ''}
                  onChange={(e) => set('username', e.target.value)}
                />
                <TextField
                  label={t('Mot de passe')}
                  type="password"
                  fullWidth
                  autoComplete="new-password"
                  disabled={clearPassword}
                  value={password}
                  placeholder={saved.hasPassword ? t('•••••• (enregistré)') : t('aucun')}
                  helperText={
                    saved.hasPassword ? t('Laisser vide pour garder l’actuel.') : undefined
                  }
                  onChange={(e) => setPassword(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
              </Stack>
              {saved.hasPassword && (
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={clearPassword}
                      onChange={(e) => setClearPassword(e.target.checked)}
                    />
                  }
                  label={t('Effacer le mot de passe enregistré')}
                />
              )}
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
                <TextField
                  label={t("Adresse d'expéditeur")}
                  type="email"
                  required
                  fullWidth
                  value={form.fromAddress}
                  onChange={(e) => set('fromAddress', e.target.value)}
                />
                <TextField
                  label={t("Nom d'expéditeur")}
                  required
                  fullWidth
                  value={form.fromName}
                  onChange={(e) => set('fromName', e.target.value)}
                />
              </Stack>
              <Box>
                <Button type="submit" variant="contained" loading={busy === 'save'}>
                  {t('Enregistrer')}
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>

        <Stack spacing={3}>
          <NotificationLanguageCard onNotice={setNotice} />
          <Card>
            <CardHeader title={t('Mail de test')} />
            <CardContent sx={{ pt: 0 }}>
              <Stack spacing={2}>
                <TextField
                  label={t('Destinataire')}
                  type="email"
                  placeholder={t('Par défaut : adresse des alertes')}
                  value={testTo}
                  onChange={(e) => setTestTo(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true } }}
                />
                <Box>
                  <Button
                    variant="outlined"
                    startIcon={<MailIcon />}
                    loading={busy === 'test'}
                    loadingPosition="start"
                    onClick={() => void test()}
                  >
                    {t('Envoyer un mail de test')}
                  </Button>
                </Box>
                <Typography variant="body2" color="text.secondary">
                  {t('Dernier test :')} {formatDateTime(saved.lastTestAt, t('jamais'))}
                  {saved.lastTestStatus && ` (${saved.lastTestStatus})`}
                </Typography>
              </Stack>
            </CardContent>
          </Card>
        </Stack>
      </Box>
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

/** Langue des notifications : enregistrée dès qu'on la change. */
function NotificationLanguageCard({ onNotice }: { onNotice: (notice: NoticeValue) => void }) {
  const { data, reload } = useApi<SystemSettings>('settings/system');
  const [busy, setBusy] = useState(false);

  async function change(notificationLanguage: SystemSettings['notificationLanguage']) {
    setBusy(true);
    try {
      await api.put('settings/system', { notificationLanguage });
      onNotice({ tone: 'ok', text: t('Langue des notifications enregistrée.') });
    } catch (err) {
      onNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
    reload();
  }

  return (
    <Card>
      <CardHeader title={t('Langue des notifications')} />
      <CardContent sx={{ pt: 0 }}>
        <Stack spacing={2}>
          <TextField
            select
            label={t('Langue')}
            value={data?.notificationLanguage ?? ''}
            disabled={!data || busy}
            onChange={(e) => void change(e.target.value as SystemSettings['notificationLanguage'])}
          >
            <MenuItem value="fr">Français</MenuItem>
            <MenuItem value="en">English</MenuItem>
          </TextField>
          <Typography variant="body2" color="text.secondary">
            {t(
              "Pour tous les utilisateurs : mails d'alerte, récapitulatifs, messages Slack et Teams, tickets GitLab et GitHub.",
            )}
          </Typography>
        </Stack>
      </CardContent>
    </Card>
  );
}
