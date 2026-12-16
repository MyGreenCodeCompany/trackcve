/**
 * Partage d'un projet (propriétaire seulement) : inviter un autre utilisateur de TrackCVE
 * par son adresse. L'invité consulte le projet et peut relancer un scan ; il ne modifie rien.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import List from '@mui/material/List';
import ListItem from '@mui/material/ListItem';
import ListItemText from '@mui/material/ListItemText';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent } from 'react';
import { api, type Share } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import { t } from '../i18n';

export function ShareDialog({
  repositoryId,
  projectName,
  open,
  onClose,
}: {
  repositoryId: number;
  projectName: string;
  open: boolean;
  onClose: () => void;
}) {
  const { data: shares, reload } = useApi<Share[]>(
    open ? `repositories/${repositoryId}/shares` : null,
  );
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post(`repositories/${repositoryId}/shares`, { email });
      setEmail('');
      reload();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove(share: Share) {
    try {
      await api.delete(`repositories/${repositoryId}/shares/${share.userId}`);
      reload();
    } catch (err) {
      setError((err as Error).message);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>
        {t('Partager')} {projectName}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {t(
              'La personne invitée voit ce projet (inventaire, vulnérabilités, SBOM), reçoit ses alertes selon ses propres réglages, et peut relancer un scan. Elle ne peut rien modifier. Elle doit déjà avoir un compte TrackCVE.',
            )}
          </Typography>
          <Stack component="form" direction="row" spacing={1} onSubmit={invite}>
            <TextField
              label={t('Adresse e-mail')}
              type="email"
              required
              size="small"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              sx={{ flex: 1 }}
            />
            <Button type="submit" variant="contained" loading={busy}>
              {t('Inviter')}
            </Button>
          </Stack>
          {error && <Alert severity="error">{error}</Alert>}
          <Box>
            <Typography variant="subtitle2">{t('Partagé avec')}</Typography>
            {shares?.length === 0 ? (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {t("Personne pour l'instant.")}
              </Typography>
            ) : (
              <List dense>
                {shares?.map((share) => (
                  <ListItem
                    key={share.userId}
                    disableGutters
                    secondaryAction={
                      <Button size="small" color="error" onClick={() => void remove(share)}>
                        {t('Retirer')}
                      </Button>
                    }
                  >
                    <ListItemText
                      primary={share.email}
                      secondary={t('Invité le {v0} · consultation et scan', {
                        v0: formatDateTime(share.createdAt),
                      })}
                    />
                  </ListItem>
                ))}
              </List>
            )}
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Fermer')}</Button>
      </DialogActions>
    </Dialog>
  );
}
