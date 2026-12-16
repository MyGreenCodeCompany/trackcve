/**
 * Serveurs : paquets système installés sur vos serveurs, croisés avec les CVE.
 *
 * « Ajouter un serveur » donne une seule commande à copier-coller sur le serveur : elle
 * programme un envoi quotidien de la liste des paquets et en envoie un premier tout de
 * suite. TrackCVE n'a aucun accès au serveur : c'est le serveur qui envoie son inventaire.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Chip from '@mui/material/Chip';
import CircularProgress from '@mui/material/CircularProgress';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type FormEvent } from 'react';
import { api, queryString, type Page, type Repository, type ServerToken } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import { useListParams } from '../api/useListParams';
import { DataTable, type Column } from '../components/DataTable';
import { GradeBadge } from '../components/GradeBadge';
import { AddIcon, RefreshIcon } from '../components/icons';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { RouterLink } from '../components/RouterLink';
import { t } from '../i18n';

/** Plus de 2 jours sans inventaire : l'envoi quotidien ne fonctionne probablement plus. */
const STALE_MS = 2 * 86_400_000;

/** État de l'envoi : en attente du premier, à jour, ou en retard. */
function ReportStatus({ server, now }: { server: Repository; now: number }) {
  if (!server.lastReportAt)
    return <Chip size="small" variant="outlined" label={t('en attente du premier envoi')} />;
  const stale = now - new Date(server.lastReportAt).getTime() > STALE_MS;
  return (
    <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
      <Chip
        size="small"
        variant="outlined"
        color={stale ? 'warning' : 'success'}
        label={stale ? t('pas d’envoi depuis 2 jours') : t('à jour')}
      />
      <Typography variant="caption" color="text.secondary">
        {formatDateTime(server.lastReportAt)}
      </Typography>
    </Stack>
  );
}

export function ServersPage() {
  const { list, update, apiParams } = useListParams({ pageSize: 25 });
  const { data, error, loading, reload } = useApi<Page<Repository>>(
    `repositories${queryString({ kind: 'server', ...apiParams })}`,
  );
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  // Heure d'ouverture de l'écran, pour repérer les serveurs qui n'envoient plus.
  const [now] = useState(() => Date.now());
  const [adding, setAdding] = useState(false);
  /** Commande d'installation affichée (nouveau serveur ou nouveau jeton). */
  const [install, setInstall] = useState<(ServerToken & { name: string }) | null>(null);

  // Rafraîchit la liste pendant une analyse, ou tant que la commande est affichée
  // (pour voir arriver le premier inventaire).
  const busy =
    install !== null ||
    data?.items.some((s) => s.scanStatus === 'queued' || s.scanStatus === 'running');
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(reload, 4000);
    return () => clearInterval(timer);
  }, [busy, reload]);

  async function run(action: () => Promise<string | void>) {
    try {
      const text = await action();
      if (text) setNotice({ tone: 'ok', text });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  const newToken = (server: Repository) => {
    if (
      !window.confirm(
        t(
          "Nouveau jeton pour {fullName} ? L'ancien cesse de fonctionner : relancez la commande sur le serveur.",
          { fullName: server.fullName },
        ),
      )
    )
      return;
    void run(async () => {
      const result = await api.post<ServerToken>(`servers/${server.id}/token`);
      setInstall({ ...result, id: server.id, name: server.fullName });
    });
  };

  const remove = (server: Repository) => {
    if (
      !window.confirm(
        t(
          'Supprimer {fullName} et son inventaire ? Sur le serveur, lancez aussi : sudo trackcve-agent --uninstall',
          { fullName: server.fullName },
        ),
      )
    )
      return;
    void run(async () => {
      await api.delete(`servers/${server.id}`);
      return t('{fullName} supprimé.', { fullName: server.fullName });
    });
  };

  const columns: Column<Repository>[] = [
    {
      id: 'name',
      label: t('Serveur'),
      sortKey: 'fullName',
      render: (s) => (
        <>
          <RouterLink to={`/serveurs/${s.id}`} sx={{ fontWeight: 600 }}>
            {s.fullName}
          </RouterLink>
          <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
            {s.access === 'viewer'
              ? t('partagé par {ownerEmail}', { ownerEmail: s.ownerEmail })
              : [s.osName, s.hostname].filter(Boolean).join(' · ') || '–'}
          </Typography>
        </>
      ),
    },
    {
      id: 'grade',
      label: t('Note'),
      render: (s) =>
        s.lastReportAt && s.security ? (
          <GradeBadge grade={s.security.grade} score={s.security.score} />
        ) : (
          '–'
        ),
    },
    {
      id: 'vulns',
      label: t('Vulnérabilités'),
      sortKey: 'openFindings',
      render: (s) =>
        s.lastReportAt && s.security ? (
          <RouterLink to={`/vulnerabilites?repositoryId=${s.id}`}>
            {t('{critical} crit. · {high} élev. · {other} autres', {
              critical: s.security.counts.critical,
              high: s.security.counts.high,
              other: s.security.counts.medium + s.security.counts.low + s.security.counts.unscored,
            })}
          </RouterLink>
        ) : (
          '–'
        ),
    },
    {
      id: 'report',
      label: t('Dernier inventaire'),
      sortKey: 'lastReportAt',
      render: (s) => <ReportStatus server={s} now={now} />,
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      render: (s) => (
        <Box sx={{ whiteSpace: 'nowrap' }}>
          {s.lastReportAt && (
            <Tooltip title={t("Re-vérifier l'inventaire sur OSV.dev")}>
              <IconButton
                size="small"
                onClick={() =>
                  void run(async () => {
                    await api.post(`repositories/${s.id}/scan`);
                    return t('Analyse de {fullName} lancée.', { fullName: s.fullName });
                  })
                }
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          )}
          {s.access === 'owner' && (
            <>
              <Button size="small" onClick={() => newToken(s)}>
                {t('Nouveau jeton')}
              </Button>
              <Button size="small" color="error" onClick={() => remove(s)}>
                {t('Supprimer')}
              </Button>
            </>
          )}
        </Box>
      ),
    },
  ];

  const installed = install && data?.items.find((s) => s.id === install.id)?.lastReportAt;

  return (
    <>
      <PageHeader
        title={t('Serveurs')}
        subtitle={t(
          'Paquets système de vos serveurs (Debian, Ubuntu, RHEL, Rocky, AlmaLinux, Alpine), comparés chaque jour aux CVE.',
        )}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
            {t('Ajouter un serveur')}
          </Button>
        }
      />
      {error && <Typography color="error">{error}</Typography>}
      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        total={data?.total ?? 0}
        list={list}
        loading={loading}
        onChange={update}
        emptyText={t(
          'Aucun serveur. Cliquez sur « Ajouter un serveur » : une commande à copier sur le serveur suffit.',
        )}
      />

      <AddServerDialog
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(result, name) => {
          setAdding(false);
          setInstall({ ...result, name });
          reload();
        }}
      />
      <InstallDialog
        install={install}
        installed={Boolean(installed)}
        onClose={() => setInstall(null)}
      />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

function AddServerDialog({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (result: ServerToken, name: string) => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onCreated(await api.post<ServerToken>('servers', { name }), name);
      setName('');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <Box component="form" onSubmit={submit}>
        <DialogTitle>{t('Ajouter un serveur')}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label={t('Nom du serveur')}
              placeholder="ex. web-prod-01"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              slotProps={{ htmlInput: { maxLength: 100 } }}
            />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('Annuler')}</Button>
          <Button type="submit" variant="contained" loading={busy}>
            {t('Continuer')}
          </Button>
        </DialogActions>
      </Box>
    </Dialog>
  );
}

/** Commande d'installation (contient le jeton : affichée une seule fois). */
function InstallDialog({
  install,
  installed,
  onClose,
}: {
  install: (ServerToken & { name: string }) | null;
  installed: boolean;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const close = () => {
    setCopied(false);
    onClose();
  };
  return (
    <Dialog open={install !== null} onClose={close} fullWidth maxWidth="md">
      <DialogTitle>
        {t("Installer l'envoi sur")} {install?.name}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="body2">
            {t(
              "Sur le serveur, collez cette commande dans un terminal. Elle programme un envoi quotidien de la liste des paquets installés et en envoie un premier tout de suite. Rien d'autre n'est installé ; TrackCVE n'aura aucun accès au serveur.",
            )}
          </Typography>
          <TextField
            value={install?.installCommand ?? ''}
            multiline
            fullWidth
            slotProps={{
              htmlInput: { readOnly: true, style: { fontFamily: 'monospace', fontSize: 13 } },
            }}
            onFocus={(e) => e.target.select()}
          />
          <Typography variant="caption" color="text.secondary">
            {t(
              "La commande contient le jeton du serveur : il n'est affiché qu'une fois. Besoin : sudo, et curl ou wget. Le serveur doit pouvoir joindre TrackCVE à cette adresse.",
            )}
          </Typography>
          {installed ? (
            <Alert severity="success">{t("Inventaire reçu : l'analyse est lancée.")}</Alert>
          ) : (
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <CircularProgress size={18} />
              <Typography variant="body2" color="text.secondary">
                {t('En attente du premier inventaire…')}
              </Typography>
            </Stack>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button
          onClick={() =>
            void navigator.clipboard
              ?.writeText(install?.installCommand ?? '')
              .then(() => setCopied(true))
          }
        >
          {copied ? t('Copié') : t('Copier la commande')}
        </Button>
        <Button variant="contained" onClick={close}>
          {t('Terminé')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
