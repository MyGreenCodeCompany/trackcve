/**
 * Écran « Projets » : dépôts accessibles, choix des dépôts suivis et de la branche,
 * état du dernier scan, note de sécurité, « Re-scanner ».
 * Liste paginée et triable ; filtres, page et tri sont dans l'URL.
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import MenuItem from '@mui/material/MenuItem';
import Paper from '@mui/material/Paper';
import Slide from '@mui/material/Slide';
import Stack from '@mui/material/Stack';
import Switch from '@mui/material/Switch';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useEffect, useState } from 'react';
import { api, queryString, type Connection, type Page, type Repository } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import { useListParams } from '../api/useListParams';
import { ScanStatusBadge } from '../components/Badges';
import { DataTable, type Column } from '../components/DataTable';
import { GradeBadge } from '../components/GradeBadge';
import { DownloadIcon, RefreshIcon, SearchIcon } from '../components/icons';
import { Notice, type NoticeValue } from '../components/Notice';
import { PageHeader } from '../components/PageHeader';
import { RouterLink } from '../components/RouterLink';
import { t } from '../i18n';

export function ProjectsPage() {
  const { params, list, update, apiParams } = useListParams({ pageSize: 25 });
  const filters = {
    search: params.get('search') ?? '',
    tracked: params.get('tracked') ?? '',
    connectionId: params.get('connectionId') ?? '',
    ownership: params.get('ownership') ?? '',
  };
  const { data, error, loading, reload } = useApi<Page<Repository>>(
    `repositories${queryString({ ...filters, ...apiParams })}`,
  );
  const { data: connections } = useApi<Connection[]>('connections');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [notice, setNotice] = useState<NoticeValue | null>(null);
  const [search, setSearch] = useState(filters.search);

  // Tant qu'un scan est en cours, on rafraîchit la liste toutes les 5 secondes.
  const scanning = data?.items.some((r) => r.scanStatus === 'queued' || r.scanStatus === 'running');
  useEffect(() => {
    if (!scanning) return;
    const timer = setInterval(reload, 5000);
    return () => clearInterval(timer);
  }, [scanning, reload]);

  /** Exécute une action, affiche son résultat et recharge la liste. */
  async function run(action: () => Promise<string>) {
    try {
      setNotice({ tone: 'ok', text: await action() });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  // Projets partagés avec moi : consultation seulement (pas de suivi ni de branche).
  const sharedIds = new Set(data?.items.filter((r) => r.access === 'viewer').map((r) => r.id));

  const track = (allIds: number[], isTracked: boolean) =>
    run(async () => {
      const ids = allIds.filter((id) => !sharedIds.has(id));
      if (!ids.length)
        return t(
          'Les projets partagés avec vous ne peuvent être suivis que par leur propriétaire.',
        );
      await api.post('repositories/track', { ids, isTracked });
      setSelected(new Set());
      return isTracked
        ? t('{length} projet(s) suivi(s) : premier scan lancé.', { length: ids.length })
        : t('{length} projet(s) ne sont plus suivis.', { length: ids.length });
    });

  const columns: Column<Repository>[] = [
    {
      id: 'name',
      label: t('Projet'),
      sortKey: 'fullName',
      render: (repo) => (
        <>
          {repo.isTracked ? (
            <RouterLink to={`/projets/${repo.id}`} sx={{ fontWeight: 600 }}>
              {repo.fullName}
            </RouterLink>
          ) : (
            <Typography component="span" color="text.secondary">
              {repo.fullName}
            </Typography>
          )}
          <Typography variant="caption" sx={{ display: 'block' }} color="text.secondary">
            {repo.access === 'viewer'
              ? t('partagé par {ownerEmail}', { ownerEmail: repo.ownerEmail })
              : repo.connectionLabel}
          </Typography>
        </>
      ),
    },
    {
      id: 'tracked',
      label: t('Suivi'),
      sortKey: 'isTracked',
      render: (repo) => (
        <Tooltip
          title={repo.access === 'viewer' ? t('Projet partagé : géré par son propriétaire') : ''}
        >
          <span>
            <Switch
              size="small"
              checked={repo.isTracked}
              disabled={repo.access === 'viewer'}
              onChange={() => void track([repo.id], !repo.isTracked)}
              slotProps={{ input: { 'aria-label': `Suivre ${repo.fullName}` } }}
            />
          </span>
        </Tooltip>
      ),
    },
    {
      id: 'branch',
      label: t('Branche'),
      render: (repo) => <BranchInput repo={repo} onSaved={(text) => void run(async () => text)} />,
    },
    {
      id: 'grade',
      label: t('Note'),
      render: (repo) =>
        repo.security ? (
          <GradeBadge grade={repo.security.grade} score={repo.security.score} />
        ) : (
          '–'
        ),
    },
    {
      id: 'vulns',
      label: t('Vulnérabilités'),
      sortKey: 'openFindings',
      render: (repo) =>
        repo.security ? (
          <RouterLink to={`/vulnerabilites?repositoryId=${repo.id}`}>
            {t('{critical} crit. · {high} élev. · {other} autres', {
              critical: repo.security.counts.critical,
              high: repo.security.counts.high,
              other:
                repo.security.counts.medium +
                repo.security.counts.low +
                repo.security.counts.unscored,
            })}
          </RouterLink>
        ) : (
          '–'
        ),
    },
    {
      id: 'scan',
      label: t('Dernier scan'),
      sortKey: 'lastScanAt',
      render: (repo) =>
        repo.isTracked ? (
          <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
            <ScanStatusBadge status={repo.scanStatus} error={repo.scanError} />
            <Typography variant="caption" color="text.secondary">
              {formatDateTime(repo.lastScanAt, t('jamais'))}
            </Typography>
          </Stack>
        ) : (
          '–'
        ),
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      render: (repo) =>
        repo.isTracked && (
          <Box sx={{ whiteSpace: 'nowrap' }}>
            <Tooltip title={t('Re-scanner maintenant')}>
              <IconButton
                size="small"
                onClick={() =>
                  void run(async () => {
                    await api.post(`repositories/${repo.id}/scan`);
                    return t('Scan de {fullName} lancé.', { fullName: repo.fullName });
                  })
                }
              >
                <RefreshIcon fontSize="small" />
              </IconButton>
            </Tooltip>
            <Tooltip title={t('Exporter le SBOM (CycloneDX)')}>
              <IconButton size="small" href={`/api/v1/repositories/${repo.id}/sbom`} download>
                <DownloadIcon fontSize="small" />
              </IconButton>
            </Tooltip>
          </Box>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title={t('Projets')}
        subtitle={t(
          'Choisissez les dépôts à surveiller. Les autres sont listés mais jamais scannés.',
        )}
        actions={
          <Button
            variant="contained"
            startIcon={<RefreshIcon />}
            onClick={() =>
              void run(async () =>
                t('{queued} projet(s) re-vérifié(s).', {
                  queued: (await api.post<{ queued: number }>('repositories/scan')).queued,
                }),
              )
            }
          >
            {t('Re-scanner les projets suivis')}
          </Button>
        }
      />

      <Stack
        component="form"
        direction={{ xs: 'column', sm: 'row' }}
        spacing={1.5}
        useFlexGap
        // Les filtres passent à la ligne quand la largeur manque (tablette, téléphone en paysage) :
        // sinon la page déborde à droite et le dernier filtre sort de l'écran.
        sx={{ mb: 2, flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          update({ search });
        }}
      >
        <TextField
          placeholder={t('Rechercher un projet…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onBlur={() => search !== filters.search && update({ search })}
          sx={{ minWidth: 260 }}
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
        <TextField
          select
          label={t('Suivi')}
          value={filters.tracked}
          onChange={(e) => update({ tracked: e.target.value })}
          sx={{ minWidth: 160 }}
        >
          <MenuItem value="">{t('Tous les projets')}</MenuItem>
          <MenuItem value="true">{t('Suivis')}</MenuItem>
          <MenuItem value="false">{t('Non suivis')}</MenuItem>
        </TextField>
        <TextField
          select
          label={t('Propriétaire')}
          value={filters.ownership}
          onChange={(e) => update({ ownership: e.target.value })}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="">{t('Tous')}</MenuItem>
          <MenuItem value="mine">{t('Mes projets')}</MenuItem>
          <MenuItem value="shared">{t('Partagés avec moi')}</MenuItem>
        </TextField>
        <TextField
          select
          label={t('Connexions')}
          value={filters.connectionId}
          onChange={(e) => update({ connectionId: e.target.value })}
          sx={{ minWidth: 200 }}
        >
          <MenuItem value="">{t('Toutes les connexions')}</MenuItem>
          {connections?.map((c) => (
            <MenuItem key={c.id} value={String(c.id)}>
              {c.label}
            </MenuItem>
          ))}
        </TextField>
      </Stack>

      {error && <Typography color="error">{error}</Typography>}

      {/* Barre d'actions groupées, qui glisse quand des lignes sont cochées. */}
      <Slide in={selected.size > 0} direction="down" mountOnEnter unmountOnExit>
        <Paper
          variant="outlined"
          sx={{
            p: 1.5,
            mb: 2,
            display: 'flex',
            gap: 1.5,
            alignItems: 'center',
            bgcolor: 'action.selected',
          }}
        >
          <Typography sx={{ flex: 1, fontWeight: 600 }}>
            {t('{count} sélectionné(s)', { count: selected.size })}
          </Typography>
          <Button variant="contained" onClick={() => void track([...selected], true)}>
            {t('Suivre')}
          </Button>
          <Button onClick={() => void track([...selected], false)}>{t('Ne plus suivre')}</Button>
        </Paper>
      </Slide>

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        total={data?.total ?? 0}
        list={list}
        loading={loading}
        onChange={update}
        selection={{ selected, onChange: setSelected }}
        emptyText={t(
          'Aucun projet. Ajoutez une connexion GitLab ou GitHub pour découvrir vos dépôts.',
        )}
      />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

/** Champ « branche suivie » : vide = branche par défaut du dépôt. */
function BranchInput({ repo, onSaved }: { repo: Repository; onSaved: (message: string) => void }) {
  const [value, setValue] = useState(repo.trackedBranch ?? '');
  // Non suivi, ou partagé avec moi (seul le propriétaire choisit la branche) : simple texte.
  if (!repo.isTracked || repo.access === 'viewer') {
    return (
      <Typography variant="body2" color="text.secondary">
        {repo.trackedBranch ?? repo.defaultBranch ?? '–'}
      </Typography>
    );
  }
  const save = async () => {
    if ((repo.trackedBranch ?? '') === value) return;
    await api.patch(`repositories/${repo.id}`, { trackedBranch: value || null });
    onSaved(
      t('Branche suivie de {fullName} : {branch}. Nouveau scan lancé.', {
        fullName: repo.fullName,
        branch: value || repo.defaultBranch || '',
      }),
    );
  };
  return (
    <TextField
      variant="standard"
      value={value}
      placeholder={repo.defaultBranch ?? 'main'}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => void save()}
      onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      sx={{ width: 120 }}
      slotProps={{
        htmlInput: { 'aria-label': t('Branche suivie de {fullName}', { fullName: repo.fullName }) },
      }}
    />
  );
}
