/** Mon compte : changement de mot de passe, jetons pour un assistant IA (MCP). */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import { useState, type FormEvent } from 'react';
import { api } from '../api/client';
import { useAuth } from '../auth/auth-context';
import { ApiTokensCard } from '../components/ApiTokensCard';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { t } from '../i18n';

export function AccountPage() {
  const { user } = useAuth();
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');
  const [confirm, setConfirm] = useState('');
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm !== '' && confirm !== newPassword;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (mismatch) return;
    setBusy(true);
    try {
      await api.put('auth/password', { currentPassword, newPassword });
      setCurrent('');
      setNew('');
      setConfirm('');
      setNotice({
        tone: 'ok',
        text: t('Mot de passe changé. Vos autres sessions ont été fermées.'),
      });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={t('Mon compte')}
        subtitle={t('Connecté en tant que {email}.', { email: user.email })}
      />
      <Card component="form" onSubmit={submit} sx={{ maxWidth: 520, mb: 3 }}>
        <CardHeader title={t('Changer de mot de passe')} />
        <CardContent sx={{ pt: 0 }}>
          <Stack spacing={2.5}>
            <TextField
              label={t('Mot de passe actuel')}
              type="password"
              required
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrent(e.target.value)}
            />
            <TextField
              label={t('Nouveau mot de passe')}
              type="password"
              required
              autoComplete="new-password"
              value={newPassword}
              onChange={(e) => setNew(e.target.value)}
              helperText={t('Au moins 12 caractères.')}
              slotProps={{ htmlInput: { minLength: 12 } }}
            />
            <TextField
              label={t('Confirmation')}
              type="password"
              required
              autoComplete="new-password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              error={mismatch}
              helperText={mismatch ? t('Les deux mots de passe ne correspondent pas.') : ' '}
            />
            <Box>
              <Button type="submit" variant="contained" loading={busy} disabled={mismatch}>
                {t('Changer le mot de passe')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
      <ApiTokensCard onNotice={setNotice} />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}
