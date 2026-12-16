/**
 * Utilisateurs (administrateurs seulement) : création des comptes, rôle, blocage,
 * réinitialisation du mot de passe, et durée des sessions (pour tous les comptes).
 *
 * Un compte créé ou réinitialisé reçoit un mot de passe temporaire, affiché une seule
 * fois ici : l'admin le transmet à la personne, qui le change à sa première connexion.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Chip from '@mui/material/Chip';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import {
  api,
  queryString,
  type ManagedUser,
  type Page,
  type Role,
  type SystemSettings,
} from '../api/client';
import { useListParams } from '../api/useListParams';
import { DataTable, type Column } from '../components/DataTable';
import { formatDateTime, useApi } from '../api/useApi';
import { useAuth } from '../auth/auth-context';
import { AddIcon } from '../components/icons';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { t } from '../i18n';

/** Mot de passe temporaire à transmettre (affiché une seule fois). */
interface Credentials {
  email: string;
  password: string;
}

export function UsersPage() {
  const { user: me } = useAuth();
  const { list, update, apiParams } = useListParams({ pageSize: 25 });
  const {
    data: users,
    loading,
    reload,
  } = useApi<Page<ManagedUser>>(`users${queryString(apiParams)}`);
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [creating, setCreating] = useState(false);
  const [credentials, setCredentials] = useState<Credentials | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  /** Exécute une action sur un compte, puis recharge la liste. */
  async function act(id: number, action: () => Promise<void>, success?: string) {
    setBusyId(id);
    try {
      await action();
      if (success) setNotice({ tone: 'ok', text: success });
      reload();
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusyId(null);
    }
  }

  const changeRole = (u: ManagedUser, role: Role) =>
    act(
      u.id,
      () => api.patch('users/' + u.id, { role }),
      role === 'admin'
        ? t('{email} est maintenant admin.', { email: u.email })
        : t("{email} n'est plus admin.", { email: u.email }),
    );

  const toggleBlocked = (u: ManagedUser) =>
    act(
      u.id,
      () => api.patch('users/' + u.id, { blocked: !u.blocked }),
      u.blocked
        ? t('{email} est débloqué.', { email: u.email })
        : t('{email} est bloqué : ses sessions sont fermées.', { email: u.email }),
    );

  const resetPassword = (u: ManagedUser) => {
    if (
      !window.confirm(
        t('Réinitialiser le mot de passe de {email} ? Ses sessions seront fermées.', {
          email: u.email,
        }),
      )
    )
      return;
    void act(u.id, async () => {
      const { temporaryPassword } = await api.post<{ temporaryPassword: string }>(
        `users/${u.id}/reset-password`,
      );
      setCredentials({ email: u.email, password: temporaryPassword });
    });
  };

  const columns: Column<ManagedUser>[] = [
    {
      id: 'email',
      label: t('Adresse'),
      render: (u) => (
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {u.email}
          {u.id === me.id && (
            <Typography component="span" variant="body2" color="text.secondary">
              {' '}
              {t('(vous)')}
            </Typography>
          )}
        </Typography>
      ),
    },
    {
      id: 'role',
      label: t('Rôle'),
      render: (u) => (
        <TextField
          select
          size="small"
          value={u.role}
          disabled={u.id === me.id || busyId === u.id}
          onChange={(e) => void changeRole(u, e.target.value as Role)}
          sx={{ minWidth: 150 }}
          slotProps={{ htmlInput: { 'aria-label': t('Rôle de {email}', { email: u.email }) } }}
        >
          <MenuItem value="user">{t('Utilisateur')}</MenuItem>
          <MenuItem value="admin">{t('Admin')}</MenuItem>
        </TextField>
      ),
    },
    {
      id: 'status',
      label: t('État'),
      render: (u) =>
        u.blocked ? (
          <Chip size="small" color="error" label={t('bloqué')} />
        ) : u.mustChangePassword ? (
          <Chip
            size="small"
            color="warning"
            variant="outlined"
            label={t('mot de passe temporaire')}
          />
        ) : (
          <Chip size="small" color="success" variant="outlined" label="actif" />
        ),
    },
    {
      id: 'projects',
      label: t('Projets'),
      align: 'right',
      render: (u) => (
        <>
          <Typography variant="body2">{t('{count} suivis', { count: u.ownedProjects })}</Typography>
          {u.sharedProjects > 0 && (
            <Typography variant="caption" color="text.secondary">
              {t('+ {count} partagé(s) avec lui', { count: u.sharedProjects })}
            </Typography>
          )}
        </>
      ),
    },
    {
      id: 'lastLogin',
      label: t('Dernière connexion'),
      render: (u) => formatDateTime(u.lastLoginAt, t('jamais')),
    },
    {
      id: 'actions',
      label: t('Actions'),
      align: 'right',
      render: (u) => (
        <Stack direction="row" spacing={1} sx={{ justifyContent: 'flex-end' }}>
          <Button size="small" disabled={busyId === u.id} onClick={() => resetPassword(u)}>
            {t('Réinitialiser le mot de passe')}
          </Button>
          <Button
            size="small"
            color={u.blocked ? 'primary' : 'error'}
            disabled={u.id === me.id || busyId === u.id}
            onClick={() => void toggleBlocked(u)}
          >
            {u.blocked ? t('Débloquer') : t('Bloquer')}
          </Button>
        </Stack>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('Utilisateurs')}
        subtitle={t('Comptes, rôles et accès. Chaque utilisateur voit ses propres projets.')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            {t('Ajouter un utilisateur')}
          </Button>
        }
      />

      <DataTable
        columns={columns}
        rows={users?.items ?? []}
        total={users?.total ?? 0}
        list={list}
        loading={loading}
        onChange={update}
        emptyText={t('Aucun compte.')}
      />

      <SessionDurationCard onNotice={setNotice} />

      <CreateUserDialog
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(created) => {
          setCreating(false);
          setCredentials(created);
          reload();
        }}
      />
      <CredentialsDialog credentials={credentials} onClose={() => setCredentials(null)} />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

function CreateUserDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (credentials: Credentials) => void;
}) {
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { temporaryPassword } = await api.post<{ temporaryPassword: string }>('users', {
        email,
        role,
      });
      onCreated({ email, password: temporaryPassword });
      setEmail('');
      setRole('user');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={submit}>
        <DialogTitle>{t('Ajouter un utilisateur')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            <TextField
              label={t('Adresse e-mail')}
              type="email"
              required
              autoFocus
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <TextField
              select
              label={t('Rôle')}
              value={role}
              onChange={(e) => setRole(e.target.value as Role)}
              helperText={
                role === 'admin'
                  ? t('Gère aussi les comptes et le serveur mail.')
                  : t('Voit ses projets et ceux partagés avec lui.')
              }
            >
              <MenuItem value="user">{t('Utilisateur')}</MenuItem>
              <MenuItem value="admin">{t('Admin')}</MenuItem>
            </TextField>
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Annuler')}</Button>
          <Button type="submit" variant="contained" loading={busy}>
            {t('Créer le compte')}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Affiche une seule fois le mot de passe temporaire à transmettre. */
function CredentialsDialog({
  credentials,
  onClose,
}: {
  credentials: Credentials | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Dialog open={credentials !== null} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('Mot de passe temporaire')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2">
            {t('Transmettez ce mot de passe à')} <strong>{credentials?.email}</strong>{' '}
            {t(
              'par un canal sûr. Il devra le changer à sa première connexion. Il ne sera plus affiché.',
            )}
          </Typography>
          <TextField
            value={credentials?.password ?? ''}
            slotProps={{ htmlInput: { readOnly: true, style: { fontFamily: 'monospace' } } }}
            onFocus={(e) => e.target.select()}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() => {
            void navigator.clipboard
              ?.writeText(credentials?.password ?? '')
              .then(() => setCopied(true));
          }}
        >
          {copied ? t('Copié') : t('Copier')}
        </Button>
        <Button
          variant="contained"
          onClick={() => {
            setCopied(false);
            onClose();
          }}
        >
          {t('Terminé')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Durée des sessions, pour tous les comptes : déconnexion après inactivité et durée maximale
 * (même en restant actif). Une valeur raccourcie ferme aussitôt les sessions trop anciennes.
 */
function SessionDurationCard({ onNotice }: { onNotice: (notice: NoticeValue) => void }) {
  const { data } = useApi<SystemSettings>('settings/system');
  // Valeurs saisies ; null tant que l'admin n'a rien modifié (on affiche alors celles du serveur).
  const [idle, setIdle] = useState<string | null>(null);
  const [max, setMax] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      await api.put('settings/system', {
        sessionIdleMinutes: Number(idle ?? data?.sessionIdleMinutes),
        sessionMaxHours: Number(max ?? data?.sessionMaxHours),
      });
      onNotice({ tone: 'ok', text: t('Durée des sessions enregistrée.') });
    } catch (err) {
      onNotice({ tone: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card sx={{ mt: 3 }}>
      <CardHeader title={t('Durée des sessions')} />
      <CardContent sx={{ pt: 0 }}>
        <Box component="form" onSubmit={(e) => void save(e)}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            spacing={2}
            sx={{ alignItems: 'flex-start' }}
          >
            <TextField
              type="number"
              label={t('Déconnexion après inactivité (minutes)')}
              value={idle ?? data?.sessionIdleMinutes ?? ''}
              onChange={(e) => setIdle(e.target.value)}
              disabled={!data || busy}
              slotProps={{ htmlInput: { min: 5, max: 1440 } }}
              required
            />
            <TextField
              type="number"
              label={t('Durée maximale (heures)')}
              value={max ?? data?.sessionMaxHours ?? ''}
              onChange={(e) => setMax(e.target.value)}
              disabled={!data || busy}
              slotProps={{ htmlInput: { min: 1, max: 720 } }}
              required
            />
            <Button type="submit" variant="contained" disabled={!data || busy} sx={{ mt: 1 }}>
              {t('Enregistrer')}
            </Button>
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
            {t(
              'Pour tous les comptes. Sans activité pendant ce délai, il faut se reconnecter ; au-delà de la durée maximale aussi, même en restant actif.',
            )}
          </Typography>
        </Box>
      </CardContent>
    </Card>
  );
}
