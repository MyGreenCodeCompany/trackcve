/**
 * Détail d'un projet : note, fichiers de dépendances lus, inventaire (paginé, triable)
 * et journal des scans.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Chip, { type ChipProps } from '@mui/material/Chip';
import FormControlLabel from '@mui/material/FormControlLabel';
import InputAdornment from '@mui/material/InputAdornment';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import Tab from '@mui/material/Tab';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Tabs from '@mui/material/Tabs';
import TextField from '@mui/material/TextField';
import Typography from '@mui/material/Typography';
import { useEffect, useState, type ReactNode } from 'react';
import { useParams, useSearchParams } from 'react-router';
import {
  api,
  FORGE_LABELS,
  queryString,
  type Dependency,
  type Finding,
  type Page,
  type RepositoryDetail,
  type ScanRun,
  type HealthReport,
} from '../api/client';
import { dateFormat, formatDateTime, useApi } from '../api/useApi';
import { useListParams } from '../api/useListParams';
import { DependencyTags, ScanStatusBadge } from '../components/Badges';
import { FindingsCount } from '../components/FindingsCount';
import { FindingsTable } from '../components/FindingsTable';
import { PackageHealthBadge, RuntimeStatusBadge } from '../components/RiskBadges';
import { DataTable, type Column } from '../components/DataTable';
import { GradeBadge } from '../components/GradeBadge';
import {
  DownloadIcon,
  OpenInNewIcon,
  RefreshIcon,
  SearchIcon,
  ShareIcon,
} from '../components/icons';
import { StaggerItem } from '../components/motion';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { RouterLink } from '../components/RouterLink';
import { ShareDialog } from '../components/ShareDialog';
import { t } from '../i18n';

const SCAN_RUN_STATUS: Record<ScanRun['status'], { label: string; color: ChipProps['color'] }> = {
  ok: { label: t('terminé'), color: 'success' },
  error: { label: t('erreur'), color: 'error' },
  running: { label: t('en cours'), color: 'info' },
  skipped: { label: t('code inchangé'), color: 'default' },
};

const dependencyColumns: Column<Dependency>[] = [
  {
    id: 'name',
    label: t('Paquet'),
    sortKey: 'name',
    render: (dep) => (
      <>
        {dep.name}
        <DependencyTags isDirect={dep.isDirect} isDev={dep.isDev} uncertain={!dep.version} />{' '}
        <PackageHealthBadge health={dep.health} />
      </>
    ),
  },
  {
    id: 'version',
    label: t('Version'),
    sortKey: 'version',
    render: (dep) => <code>{dep.version ?? dep.versionSpec ?? '?'}</code>,
  },
  { id: 'ecosystem', label: t('Écosystème'), sortKey: 'ecosystem', render: (dep) => dep.ecosystem },
  {
    id: 'file',
    label: t('Fichier'),
    sortKey: 'manifestPath',
    render: (dep) => (
      <Typography variant="body2" color="text.secondary">
        {dep.manifestPath}
      </Typography>
    ),
  },
  {
    id: 'findings',
    label: t('Vulnérabilités'),
    sortKey: 'openFindings',
    align: 'right',
    hint: t(
      "Nombre de failles de sécurité connues (CVE) encore ouvertes dans cette version du paquet. Ce n'est pas un nombre de dépendances. Les failles ignorées ou corrigées ne comptent pas. Survolez ou cliquez sur le chiffre pour le détail.",
    ),
    render: (dep) => <FindingsCount dependency={dep} />,
  },
];

export function ProjectDetailPage() {
  const { id } = useParams();
  const { data: repo, error, reload } = useApi<RepositoryDetail>(`repositories/${id}`);
  const { params, list, update, apiParams } = useListParams({ pageSize: 25 });
  const [, setParams] = useSearchParams();
  // Onglet courant dans l'URL (?tab=…), pour pouvoir y revenir ou partager le lien.
  const tab = (params.get('tab') as TabId | null) ?? 'inventaire';
  // Les onglets partagent les paramètres de liste (page, tri, recherche) : on repart de zéro.
  const setTab = (next: TabId) => setParams(next === 'inventaire' ? {} : { tab: next });
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [sharing, setSharing] = useState(false);
  const filters = {
    search: params.get('search') ?? '',
    vulnerableOnly: params.get('vulnerableOnly') ?? '',
  };
  const [search, setSearch] = useState(filters.search);
  const { data: health } = useApi<HealthReport>(`repositories/${id}/health`);
  // Nombre de lignes ouvertes de l'onglet Vulnérabilités (même compte que son tableau).
  const { data: openFindings } = useApi<Page<Finding>>(
    `findings?repositoryId=${id}&status=open&pageSize=1`,
  );
  const {
    data: deps,
    loading: depsLoading,
    reload: reloadDeps,
  } = useApi<Page<Dependency>>(
    `repositories/${id}/dependencies${queryString({ ...filters, ...apiParams })}`,
  );

  // Rafraîchissement automatique pendant un scan.
  const scanning = repo?.scanStatus === 'queued' || repo?.scanStatus === 'running';
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(() => {
      reload();
      reloadDeps();
    }, 4000);
    return () => clearInterval(timer);
  }, [scanning, reload, reloadDeps]);

  if (error) return <Alert severity="error">{error}</Alert>;
  if (!repo) return <Skeleton variant="rounded" height={240} />;

  async function rescan() {
    try {
      await api.post(`repositories/${id}/scan`);
      setNotice({ tone: 'ok', text: t('Scan lancé.') });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  const counts = repo.security?.counts;
  const isServer = repo.kind === 'server';

  return (
    <>
      <ShareDialog
        repositoryId={repo.id}
        projectName={repo.fullName}
        open={sharing}
        onClose={() => setSharing(false)}
      />
      <PageHeader
        back={
          isServer ? (
            <RouterLink to="/serveurs" variant="body2">
              {t('← Serveurs')}
            </RouterLink>
          ) : (
            <RouterLink to="/projets" variant="body2">
              {t('← Projets')}
            </RouterLink>
          )
        }
        title={repo.fullName}
        subtitle={
          repo.access === 'viewer'
            ? t('Partagé par {ownerEmail} · consultation et nouveau scan', {
                ownerEmail: repo.ownerEmail,
              })
            : isServer
              ? [repo.osName, repo.hostname].filter(Boolean).join(' · ') || t('Serveur')
              : repo.description
        }
        actions={
          <>
            <Button variant="contained" startIcon={<RefreshIcon />} onClick={() => void rescan()}>
              {t('Re-scanner maintenant')}
            </Button>
            {repo.access === 'owner' && (
              <Button variant="outlined" startIcon={<ShareIcon />} onClick={() => setSharing(true)}>
                {t('Partager')}
              </Button>
            )}
            <Button
              variant="outlined"
              startIcon={<DownloadIcon />}
              href={`/api/v1/repositories/${repo.id}/sbom`}
              download
            >
              {t('SBOM CycloneDX')}
            </Button>
            {repo.webUrl && (
              <Button
                startIcon={<OpenInNewIcon />}
                href={repo.webUrl}
                target="_blank"
                rel="noreferrer"
              >
                {FORGE_LABELS[repo.provider] ?? t('Ouvrir')}
              </Button>
            )}
          </>
        }
      />

      <Box
        sx={{
          display: 'grid',
          gap: 2,
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          mb: 3,
        }}
      >
        <StaggerItem index={0}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600, mb: 1 }}>
                {t('Note de sécurité')}
              </Typography>
              {repo.security ? (
                <GradeBadge grade={repo.security.grade} score={repo.security.score} />
              ) : (
                '–'
              )}
            </CardContent>
          </Card>
        </StaggerItem>
        <StaggerItem index={1}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600, mb: 1 }}>
                {t('Vulnérabilités ouvertes')}
              </Typography>
              {counts && (
                <RouterLink to="?tab=vulnerabilites">
                  {t(
                    '{critical} critiques · {high} élevées · {medium} moyennes · {low} faibles · {unscored} non notées',
                    { ...counts },
                  )}
                </RouterLink>
              )}
            </CardContent>
          </Card>
        </StaggerItem>
        <StaggerItem index={2}>
          <Card sx={{ height: '100%' }}>
            <CardContent>
              <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600, mb: 1 }}>
                {t('Dernier scan')}
              </Typography>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <ScanStatusBadge status={repo.scanStatus} />
                <Typography variant="body2">
                  {formatDateTime(repo.lastScanAt, t('jamais'))}
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {isServer ? (
                  t('Dernier inventaire reçu : {v0}', {
                    v0: formatDateTime(repo.lastReportAt, t('jamais')),
                  })
                ) : (
                  <>
                    {t('Branche')}{' '}
                    {repo.trackedBranch ??
                      t('{branch} (par défaut)', { branch: repo.defaultBranch ?? '–' })}{' '}
                    {t('· commit')} <code>{repo.lastCommitSha?.slice(0, 10) ?? '–'}</code>
                  </>
                )}
              </Typography>
            </CardContent>
          </Card>
        </StaggerItem>
      </Box>

      {repo.scanError && (
        <Alert severity={repo.scanStatus === 'error' ? 'error' : 'warning'} sx={{ mb: 3 }}>
          {repo.scanError}
        </Alert>
      )}

      <Tabs
        value={tab}
        onChange={(_e, value: TabId) => setTab(value)}
        variant="scrollable"
        allowScrollButtonsMobile
        sx={{ mb: 2 }}
      >
        <Tab value="inventaire" label={t('Inventaire') + (deps ? ` (${deps.total})` : '')} />
        <Tab
          value="vulnerabilites"
          label={t('Vulnérabilités{v0}', { v0: openFindings ? ` (${openFindings.total})` : '' })}
        />
        <Tab
          value="fichiers"
          label={`${isServer ? t('Système') : t('Fichiers et images')} (${repo.manifestFiles.length})`}
        />
        <Tab value="scans" label={t('Journal des scans')} />
        <Tab
          value="sante"
          label={`${isServer ? t('Fin de support') : t('Runtimes et maintenance')}${health ? ` (${healthIssues(health)})` : ''}`}
        />
      </Tabs>

      {tab === 'inventaire' && (
        <>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} sx={{ mb: 2 }}>
            <TextField
              placeholder={t('Rechercher un paquet…')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onBlur={() => search !== filters.search && update({ search })}
              onKeyDown={(e) => e.key === 'Enter' && update({ search })}
              slotProps={{
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <SearchIcon fontSize="small" />
                    </InputAdornment>
                  ),
                },
              }}
            />
            <FormControlLabel
              control={
                <Switch
                  checked={filters.vulnerableOnly === 'true'}
                  onChange={(e) => update({ vulnerableOnly: e.target.checked ? 'true' : null })}
                />
              }
              label={t('Vulnérables seulement')}
            />
          </Stack>
          <DataTable
            columns={dependencyColumns}
            rows={deps?.items ?? []}
            total={deps?.total ?? 0}
            list={list}
            loading={depsLoading}
            onChange={update}
            emptyText={t('Aucune dépendance.')}
          />
        </>
      )}

      {tab === 'vulnerabilites' && (
        <FindingsTable repositoryId={repo.id} manifestFiles={repo.manifestFiles} />
      )}

      {tab === 'fichiers' && (
        <SimpleTable
          head={[t('Fichier'), t('Écosystème'), t('Type'), t('Dépendances')]}
          empty={t("Aucun fichier de dépendances reconnu pour l'instant.")}
          rows={repo.manifestFiles.map((file) => ({
            key: file.id,
            cells: [
              <code key="p">{file.path}</code>,
              file.ecosystem,
              {
                lockfile: 'versions exactes',
                manifest: 'manifeste',
                image: t('image Docker'),
                system: t('paquets du système'),
              }[file.kind],
              file.dependencies,
            ],
          }))}
        />
      )}

      {tab === 'scans' && (
        <SimpleTable
          head={[
            t('Début'),
            t('Statut'),
            t('Commit'),
            t('Fichiers'),
            t('Paquets'),
            t('Nouvelles CVE'),
            t('Détail'),
          ]}
          empty={t("Aucun scan pour l'instant.")}
          rows={repo.scans.map((scan) => ({
            key: scan.id,
            cells: [
              formatDateTime(scan.startedAt),
              <Chip
                key="s"
                size="small"
                variant="outlined"
                label={SCAN_RUN_STATUS[scan.status].label}
                color={SCAN_RUN_STATUS[scan.status].color}
              />,
              <code key="c">{scan.commitSha?.slice(0, 8) ?? '–'}</code>,
              scan.filesCount ?? '–',
              scan.packagesCount ?? '–',
              scan.newFindingsCount ?? '–',
              <Typography key="e" variant="body2" color="text.secondary">
                {scan.error}
              </Typography>,
            ],
          }))}
        />
      )}
      {tab === 'sante' && health && <HealthTab health={health} />}
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

type TabId = 'inventaire' | 'vulnerabilites' | 'fichiers' | 'scans' | 'sante';

/** Nombre de points à traiter : runtimes en fin de support (ou proche) et paquets à surveiller. */
const healthIssues = (health: HealthReport) =>
  health.runtimes.filter((r) => r.status === 'eol' || r.status === 'soon').length +
  health.packages.length;

/** Onglet « Runtimes et maintenance » : fins de support et dépendances directes à remplacer. */
function HealthTab({ health }: { health: HealthReport }) {
  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h6" gutterBottom>
          {t('Runtimes')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t(
            "Versions lues dans les Dockerfile, .nvmrc, .python-version, engines, requires-python… Pour une contrainte (ex. « >=16 »), c'est la plus ancienne version acceptée qui compte. Source des dates : endoflife.date.",
          )}
        </Typography>
        <SimpleTable
          head={[t('Runtime'), t('Fichier'), t('Déclaré'), t('Fin de support'), t('État')]}
          empty={t('Aucune version de runtime trouvée dans ce projet.')}
          rows={health.runtimes.map((r, i) => ({
            key: i,
            cells: [
              <strong key="n">
                {r.label} {r.cycle}
              </strong>,
              <code key="f">{r.sourcePath}</code>,
              <code key="d">{r.declared}</code>,
              r.eolFrom ? dateFormat.format(new Date(`${r.eolFrom}T12:00:00`)) : '–',
              <RuntimeStatusBadge key="s" runtime={r} />,
            ],
          }))}
        />
      </Box>
      <Box>
        <Typography variant="h6" gutterBottom>
          {t('Dépendances directes à surveiller')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t(
            'Paquets dépréciés par leurs auteurs, ou sans nouvelle version depuis plus de {months} mois. Sources : deps.dev et Packagist, vérifiés chaque semaine.',
            { months: health.staleMonths },
          )}
        </Typography>
        <SimpleTable
          head={[
            t('Paquet'),
            t('Version utilisée'),
            t('Dernière version'),
            t('Dernière publication'),
            t('État'),
          ]}
          empty={t('Aucune dépendance directe dépréciée ou abandonnée.')}
          rows={health.packages.map((p, i) => ({
            key: i,
            cells: [
              <Box key="n">
                <strong>{p.name}</strong>
                {p.reason && (
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    {p.reason}
                  </Typography>
                )}
              </Box>,
              <code key="v">{p.version ?? '?'}</code>,
              <code key="l">{p.latestVersion ?? '?'}</code>,
              p.latestPublishedAt ? dateFormat.format(new Date(p.latestPublishedAt)) : '–',
              <PackageHealthBadge key="s" health={p} />,
            ],
          }))}
        />
      </Box>
    </Stack>
  );
}

/** Petit tableau sans pagination (listes courtes). */
function SimpleTable({
  head,
  rows,
  empty,
}: {
  head: string[];
  rows: { key: number; cells: ReactNode[] }[];
  empty: string;
}) {
  return (
    <Card>
      {rows.length === 0 ? (
        <CardContent>
          <Typography color="text.secondary">{empty}</Typography>
        </CardContent>
      ) : (
        <TableContainer>
          <Table size="small">
            <TableHead>
              <TableRow>
                {head.map((h) => (
                  <TableCell key={h} sx={{ fontWeight: 700 }}>
                    {h}
                  </TableCell>
                ))}
              </TableRow>
            </TableHead>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.key} hover>
                  {row.cells.map((cell, i) => (
                    <TableCell key={i}>{cell}</TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </TableContainer>
      )}
    </Card>
  );
}
