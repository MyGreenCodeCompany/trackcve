/**
 * Écran « Connexions » (GitLab et GitHub) : ajouter, tester, remplacer le jeton, supprimer.
 * Chaque carte porte le logo de sa forge ; à l'ajout, on choisit GitLab ou GitHub.
 * Le jeton n'est jamais réaffiché : seule une version masquée est visible.
 */
import Accordion from '@mui/material/Accordion';
import AccordionDetails from '@mui/material/AccordionDetails';
import AccordionSummary from '@mui/material/AccordionSummary';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Collapse from '@mui/material/Collapse';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogContentText from '@mui/material/DialogContentText';
import DialogTitle from '@mui/material/DialogTitle';
import Link from '@mui/material/Link';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useState, type FormEvent, type ReactNode } from 'react';
import { api, FORGE_LABELS, type Connection, type Forge, type TokenCheck } from '../api/client';
import { dateFormat, formatDateTime, useApi } from '../api/useApi';
import { ConnectionStatusBadge } from '../components/Badges';
import { AddIcon, ExpandMoreIcon, GitHubIcon, GitLabIcon } from '../components/icons';
import { StaggerItem } from '../components/motion';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { RouterLink } from '../components/RouterLink';
import { t } from '../i18n';

export function ConnectionsPage() {
  const { data: connections, error, reload } = useApi<Connection[]>('connections');
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [showForm, setShowForm] = useState(false);

  /** Exécute une action et affiche son résultat. */
  async function run(action: () => Promise<string>) {
    try {
      setNotice({ tone: 'ok', text: await action() });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  return (
    <>
      <PageHeader
        title={t('Connexions')}
        subtitle={t(
          "Une connexion = un compte GitLab ou GitHub (service public ou votre instance) et un jeton d'accès en lecture seule.",
        )}
        actions={
          !showForm && (
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setShowForm(true)}>
              {t('Ajouter une connexion')}
            </Button>
          )
        }
      />
      {error && <Alert severity="error">{error}</Alert>}

      <Collapse in={showForm} unmountOnExit>
        <NewConnectionForm
          onCancel={() => setShowForm(false)}
          onCreated={(check) => {
            setShowForm(false);
            setNotice({
              tone: 'ok',
              text: t('Connexion ajoutée. {message} Choisissez maintenant les projets à suivre.', {
                message: check.message,
              }),
            });
            reload();
          }}
        />
      </Collapse>

      {connections?.length === 0 && !showForm && (
        <Alert severity="info">{t("Aucune connexion pour l'instant.")}</Alert>
      )}
      <Stack spacing={2}>
        {connections?.map((connection, index) => (
          <StaggerItem key={connection.id} index={index}>
            <div>
              <ConnectionCard connection={connection} run={run} />
            </div>
          </StaggerItem>
        ))}
      </Stack>
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

/** Ligne « libellé : valeur ». */
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ minWidth: 0, wordBreak: 'break-word' }}>
        {children}
      </Typography>
    </>
  );
}

interface CardProps {
  connection: Connection;
  run: (action: () => Promise<string>) => Promise<void>;
}

/** Logo de la forge. */
function ForgeLogo({
  provider,
  fontSize = 'medium',
}: {
  provider: string;
  fontSize?: 'small' | 'medium' | 'large';
}) {
  return provider === 'github' ? (
    <GitHubIcon fontSize={fontSize} titleAccess={t('GitHub')} />
  ) : (
    <GitLabIcon fontSize={fontSize} titleAccess={t('GitLab')} />
  );
}

function ConnectionCard({ connection: c, run }: CardProps) {
  const github = c.provider === 'github';
  const [editing, setEditing] = useState<'token' | 'certificate' | null>(null);
  const [value, setValue] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    await run(async () => {
      const body = editing === 'token' ? { token: value } : { caCertificate: value || null };
      const { check } = await api.patch<{ check: TokenCheck | null }>(`connections/${c.id}`, body);
      setEditing(null);
      setValue('');
      return editing === 'token'
        ? t('Jeton remplacé. {v0}', { v0: check?.message ?? '' })
        : t('Certificat enregistré. {v0}', { v0: check?.message ?? '' });
    });
  }

  return (
    <Card>
      <CardHeader
        avatar={<ForgeLogo provider={c.provider} fontSize="large" />}
        title={c.label}
        subheader={
          <Link href={c.baseUrl} target="_blank" rel="noreferrer" color="inherit">
            {c.baseUrl}
          </Link>
        }
        action={<ConnectionStatusBadge status={c.status} />}
      />
      <CardContent sx={{ pt: 0 }}>
        <Box
          sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 3, rowGap: 1 }}
        >
          <Field label={t('Forge')}>{FORGE_LABELS[c.provider]}</Field>
          <Field label={t('Jeton')}>
            <code>{c.tokenHint}</code>{' '}
            {c.tokenScopes.length > 0
              ? `(${c.tokenScopes.join(', ')})`
              : github && t('(accès précis)')}
          </Field>
          <Field label={t('Expiration')}>
            {c.tokenExpiresAt ? dateFormat.format(new Date(c.tokenExpiresAt)) : t('aucune')}
          </Field>
          <Field label={t('Compte')}>{c.username ?? '–'}</Field>
          <Field label={t('Tickets')}>
            {github
              ? c.tokenScopes.length > 0
                ? c.tokenScopes.some((scope) => scope === 'repo' || scope === 'public_repo')
                  ? t('possibles (scope repo)')
                  : t('non : il faut le scope repo')
                : t('possibles si le jeton a la permission Issues en écriture')
              : c.tokenScopes.includes('api')
                ? t('possibles (scope api)')
                : t('non : remplacez le jeton par un jeton avec le scope api pour en créer')}
          </Field>
          <Field label={t('Images du registre')}>
            {github
              ? t(
                  'non : le registre GitHub (ghcr.io) n’est pas lu ; les images publiques des Dockerfile le sont',
                )
              : c.tokenScopes.some((scope) => scope === 'read_registry' || scope === 'api')
                ? t('analysées (scope read_registry)')
                : t('non : ajoutez le scope read_registry au jeton pour les analyser')}
          </Field>
          <Field label={t('Certificat interne')}>{c.hasCaCertificate ? t('oui') : t('non')}</Field>
          <Field label={t('Dernier test')}>
            {formatDateTime(c.lastCheckAt)}
            {c.statusMessage && ` · ${c.statusMessage}`}
          </Field>
          <Field label={t('Projets')}>
            <RouterLink to={`/projets?connectionId=${c.id}`}>
              {t('{tracked} suivi(s) sur {total} accessible(s)', {
                tracked: c.trackedCount,
                total: c.repositoriesCount,
              })}
            </RouterLink>
          </Field>
        </Box>

        <Collapse in={editing !== null} unmountOnExit>
          <Stack component="form" spacing={2} sx={{ mt: 2 }} onSubmit={saveEdit}>
            {editing === 'token' ? (
              <TextField
                label={
                  github
                    ? t(
                        'Nouveau jeton (Contents et Metadata en lecture, + Issues en écriture pour les tickets)',
                      )
                    : t(
                        'Nouveau jeton (read_api, + read_registry pour les images, api pour les tickets)',
                      )
                }
                type="password"
                required
                autoComplete="off"
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            ) : (
              <TextField
                label={t("Certificat de l'autorité interne (PEM), vide pour le retirer")}
                multiline
                minRows={5}
                value={value}
                placeholder={t('-----BEGIN CERTIFICATE-----')}
                onChange={(e) => setValue(e.target.value)}
                slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 12 } } }}
              />
            )}
            <Stack direction="row" spacing={1}>
              <Button type="submit" variant="contained">
                {t('Enregistrer')}
              </Button>
              <Button onClick={() => setEditing(null)}>{t('Annuler')}</Button>
            </Stack>
          </Stack>
        </Collapse>
      </CardContent>

      {!editing && (
        <CardActions sx={{ flexWrap: 'wrap', gap: 1, px: 2, pb: 2 }}>
          <Button
            variant="outlined"
            onClick={() =>
              void run(async () => (await api.post<TokenCheck>(`connections/${c.id}/test`)).message)
            }
          >
            {t('Tester')}
          </Button>
          <Button
            variant="outlined"
            onClick={() =>
              void run(async () => {
                const result = await api.post<{ total: number; added: number }>(
                  `connections/${c.id}/sync`,
                );
                return t('{total} projet(s) accessible(s), dont {added} nouveau(x).', {
                  total: result.total,
                  added: result.added,
                });
              })
            }
          >
            {t('Actualiser la liste des projets')}
          </Button>
          <Button onClick={() => setEditing('token')}>{t('Remplacer le jeton')}</Button>
          <Button onClick={() => setEditing('certificate')}>{t('Certificat interne')}</Button>
          <Box sx={{ flex: 1 }} />
          <Button color="error" onClick={() => setConfirmDelete(true)}>
            {t('Supprimer')}
          </Button>
        </CardActions>
      )}

      <Dialog open={confirmDelete} onClose={() => setConfirmDelete(false)}>
        <DialogTitle>
          {t('Supprimer «')} {c.label} » ?
        </DialogTitle>
        <DialogContent>
          <DialogContentText>
            {t(
              'Les projets, inventaires et vulnérabilités associés à cette connexion seront supprimés.',
            )}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmDelete(false)}>{t('Annuler')}</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              setConfirmDelete(false);
              void run(async () => {
                await api.delete(`connections/${c.id}`);
                return t('Connexion supprimée.');
              });
            }}
          >
            {t('Supprimer')}
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}

function NewConnectionForm({
  onCancel,
  onCreated,
}: {
  onCancel: () => void;
  onCreated: (check: TokenCheck) => void;
}) {
  const [form, setForm] = useState({
    provider: 'gitlab' as Forge,
    label: 'gitlab.com',
    baseUrl: 'https://gitlab.com',
    token: '',
    caCertificate: '',
  });
  const github = form.provider === 'github';

  /** Changer de forge remet le nom et l'URL par défaut de celle-ci. */
  function chooseForge(provider: Forge | null) {
    if (!provider) return;
    const host = provider === 'github' ? 'github.com' : 'gitlab.com';
    setForm({ ...form, provider, label: host, baseUrl: `https://${host}` });
  }
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [key]: e.target.value });

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { check } = await api.post<{ id: number; check: TokenCheck }>('connections', {
        ...form,
        caCertificate: form.caCertificate.trim() || null,
      });
      onCreated(check);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card sx={{ mb: 3, maxWidth: 720 }}>
      <CardHeader title={t('Nouvelle connexion')} />
      <CardContent component="form" onSubmit={submit} sx={{ pt: 0 }}>
        <Stack spacing={2.5}>
          <ToggleButtonGroup
            exclusive
            color="primary"
            value={form.provider}
            onChange={(_, value: Forge | null) => chooseForge(value)}
            aria-label={t('Forge')}
          >
            <ToggleButton value="gitlab" sx={{ gap: 1, px: 3 }}>
              <GitLabIcon /> {t('GitLab')}
            </ToggleButton>
            <ToggleButton value="github" sx={{ gap: 1, px: 3 }}>
              <GitHubIcon /> {t('GitHub')}
            </ToggleButton>
          </ToggleButtonGroup>
          <TextField label={t('Nom')} required value={form.label} onChange={set('label')} />
          <TextField
            label={t("URL de l'instance")}
            type="url"
            required
            value={form.baseUrl}
            onChange={set('baseUrl')}
            helperText={
              github
                ? t(
                    "https://github.com ou l'adresse de votre GitHub Enterprise Server (ex. https://github.mondomaine.fr).",
                  )
                : t(
                    "https://gitlab.com ou l'adresse de votre instance (ex. https://gitlab.mondomaine.fr).",
                  )
            }
          />
          <TextField
            label={t("Jeton d'accès")}
            type="password"
            required
            autoComplete="off"
            value={form.token}
            onChange={set('token')}
            placeholder={github ? t('github_pat_…') : t('glpat-…')}
            helperText={
              github
                ? t(
                    "Jeton à accès précis (fine-grained, recommandé) avec une date d'expiration : choisissez les dépôts, permissions Contents et Metadata en lecture ; ajoutez Issues en écriture seulement pour créer des tickets. Un jeton classic avec le scope repo marche aussi, mais il donne aussi l'écriture.",
                  )
                : t(
                    "Personal ou Group Access Token avec une date d'expiration. Scope read_api pour surveiller (recommandé). Ajoutez read_registry pour analyser les images du registre GitLab, et api seulement pour créer des tickets depuis TrackCVE. Sur votre instance, préférez un compte de service dédié.",
                  )
            }
          />
          <Accordion variant="outlined" disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Typography variant="body2">
                {t("Certificat d'autorité interne (instance avec certificat auto-signé)")}
              </Typography>
            </AccordionSummary>
            <AccordionDetails>
              <TextField
                label={t("Certificat PEM de l'autorité")}
                fullWidth
                multiline
                minRows={5}
                value={form.caCertificate}
                onChange={set('caCertificate')}
                placeholder={t('-----BEGIN CERTIFICATE-----')}
                slotProps={{ htmlInput: { style: { fontFamily: 'monospace', fontSize: 12 } } }}
              />
            </AccordionDetails>
          </Accordion>
          {error && <Alert severity="error">{error}</Alert>}
          <Stack direction="row" spacing={1}>
            <Button type="submit" variant="contained" loading={busy} loadingPosition="start">
              {busy ? t('Test du jeton…') : t('Tester et enregistrer')}
            </Button>
            <Button onClick={onCancel}>{t('Annuler')}</Button>
          </Stack>
        </Stack>
      </CardContent>
    </Card>
  );
}
