/**
 * Garde d'accès : affiche la connexion, le choix d'un nouveau mot de passe (mot de passe
 * temporaire : compte administrateur par défaut, ou compte créé par un admin),
 * ou l'application si l'utilisateur est connecté.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CircularProgress from '@mui/material/CircularProgress';
import Grow from '@mui/material/Grow';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { ShieldIcon } from '../components/icons';
import { LanguageSwitcher } from '../components/LanguageSwitcher';
import { ParticleShield } from '../components/ParticleShield';
import { api, setUnauthorizedHandler, type AuthStatus, type User } from '../api/client';
import { AuthContext } from './auth-context';
import { t } from '../i18n';

export function AuthGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Mot de passe temporaire saisi à la connexion, pour le changer sans le redemander.
  const [temporaryPassword, setTemporaryPassword] = useState('');

  const refresh = useCallback(() => {
    api
      .get<AuthStatus>('auth/status')
      .then(setStatus)
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    refresh();
    // Session expirée pendant l'utilisation : retour à l'écran de connexion.
    setUnauthorizedHandler(() => setStatus((s) => (s ? { ...s, user: null } : s)));
  }, [refresh]);

  const logout = useCallback(async () => {
    await api.post('auth/logout');
    setStatus((s) => (s ? { ...s, user: null } : s));
  }, []);

  if (error) {
    return (
      <Alert severity="error" sx={{ m: 4 }}>
        {t('Serveur injoignable :')} {error}
      </Alert>
    );
  }
  if (!status) {
    return (
      <Box sx={{ display: 'grid', placeItems: 'center', minHeight: '100vh' }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!status.user) {
    return (
      <AuthForm
        onSuccess={(user, password) => {
          setTemporaryPassword(user.mustChangePassword ? password : '');
          setStatus({ user });
        }}
      />
    );
  }
  if (status.user.mustChangePassword) {
    return (
      <ChangePasswordForm
        user={status.user}
        currentPassword={temporaryPassword}
        onDone={(email) =>
          setStatus((s) =>
            s?.user ? { ...s, user: { ...s.user, email, mustChangePassword: false } } : s,
          )
        }
        onLogout={() => void logout()}
      />
    );
  }
  return (
    <AuthContext.Provider value={{ user: status.user, logout }}>{children}</AuthContext.Provider>
  );
}

/** Formulaire de connexion. */
function AuthForm({ onSuccess }: { onSuccess: (user: User, password: string) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = await api.post<{ user: User }>('auth/login', { email, password });
      onSuccess(user, password);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'grid',
        // Deux moitiés collées à l'axe central : le bouclier finit juste avant le milieu,
        // le formulaire commence juste après (petite marge entre les deux).
        // Sur un petit écran, le formulaire seul, centré.
        gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' },
        alignItems: 'center',
        justifyItems: { xs: 'center', md: 'start' },
        columnGap: { md: 3 },
        p: 2,
        background: (theme) =>
          `radial-gradient(circle at 20% 20%, ${theme.vars!.palette.primary.main}22, transparent 50%), ${theme.vars!.palette.background.default}`,
      }}
    >
      <Box
        sx={{
          display: { xs: 'none', md: 'block' },
          justifySelf: 'end',
          // Cadre ajusté à la forme du bouclier : son bord droit est près du milieu.
          height: 'min(80vh, 720px)',
          aspectRatio: '0.72',
          maxWidth: '100%',
        }}
      >
        <ParticleShield />
      </Box>
      <Grow in appear>
        <Card sx={{ width: '100%', maxWidth: 420, ml: { md: 5 } }}>
          <CardContent component="form" onSubmit={submit} sx={{ p: 4 }}>
            <Stack spacing={2.5}>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <ShieldIcon color="primary" fontSize="large" />
                <Typography variant="h5" component="span" sx={{ fontWeight: 800, flex: 1 }}>
                  TrackCVE
                </Typography>
                <LanguageSwitcher fullWidth={false} />
              </Box>
              <Typography variant="h6" component="h1">
                {t('Connexion')}
              </Typography>
              <TextField
                label={t('Adresse e-mail')}
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                size="medium"
              />
              <TextField
                label={t('Mot de passe')}
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                size="medium"
              />
              {error && <Alert severity="error">{error}</Alert>}
              <Button type="submit" variant="contained" size="large" loading={busy}>
                {t('Se connecter')}
              </Button>
            </Stack>
          </CardContent>
        </Card>
      </Grow>
    </Box>
  );
}

/**
 * Premier passage avec un mot de passe temporaire (compte administrateur par défaut, ou
 * compte créé ou réinitialisé par un admin) : l'utilisateur choisit son mot de passe.
 * Un administrateur peut aussi choisir son adresse (le compte par défaut en a une fictive).
 */
function ChangePasswordForm({
  user,
  currentPassword,
  onDone,
  onLogout,
}: {
  user: User;
  currentPassword: string;
  onDone: (email: string) => void;
  onLogout: () => void;
}) {
  const [email, setEmail] = useState(user.email);
  // Session reprise après un rechargement : le mot de passe temporaire est redemandé.
  const [temporary, setTemporary] = useState(currentPassword);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mismatch = confirm !== '' && confirm !== password;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (mismatch) return;
    setBusy(true);
    setError(null);
    try {
      await api.put('auth/password', {
        currentPassword: temporary,
        newPassword: password,
        ...(user.role === 'admin' ? { email } : {}),
      });
      onDone(user.role === 'admin' ? email.toLowerCase() : user.email);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Box sx={{ minHeight: '100vh', display: 'grid', placeItems: 'center', p: 2 }}>
      <Card sx={{ width: '100%', maxWidth: 420 }}>
        <CardContent component="form" onSubmit={submit} sx={{ p: 4 }}>
          <Stack spacing={2.5}>
            <Typography variant="h6" component="h1">
              {t('Choisissez votre mot de passe')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t(
                'Bienvenue {email}. Le mot de passe reçu est temporaire : remplacez-le par le vôtre pour continuer.',
                { email: user.email },
              )}
            </Typography>
            {user.role === 'admin' && (
              <TextField
                label={t('Votre adresse e-mail')}
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                helperText={t('Elle sert à vous connecter et à recevoir les alertes.')}
              />
            )}
            {!currentPassword && (
              <TextField
                label={t('Mot de passe temporaire')}
                type="password"
                required
                autoComplete="current-password"
                value={temporary}
                onChange={(e) => setTemporary(e.target.value)}
              />
            )}
            <TextField
              label={t('Nouveau mot de passe')}
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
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
            {error && <Alert severity="error">{error}</Alert>}
            <Button
              type="submit"
              variant="contained"
              size="large"
              loading={busy}
              disabled={mismatch}
            >
              {t('Enregistrer et continuer')}
            </Button>
            <Button onClick={onLogout}>{t('Se déconnecter')}</Button>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
