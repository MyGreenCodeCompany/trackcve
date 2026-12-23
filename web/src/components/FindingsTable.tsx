/**
 * Tableau des vulnérabilités, partagé par l'écran « Vulnérabilités » (tous les projets) et
 * l'onglet « Vulnérabilités » d'un projet (repositoryId fixé) : liste paginée et triable,
 * filtres (projet, gravité, exploitation, statut, recherche), détail dépliable (CVE,
 * versions, liens) et actions ignorer / marquer corrigée / rouvrir / créer un ticket (GitLab ou GitHub).
 * Par défaut, les failles exploitées activement (catalogue KEV) sont en tête.
 * Filtres, page et tri sont dans l'URL pour pouvoir partager une vue.
 */
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Link from '@mui/material/Link';
import MenuItem from '@mui/material/MenuItem';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState, type ReactNode, Fragment } from 'react';
import {
  api,
  FORGE_LABELS,
  queryString,
  type Finding,
  type Page,
  type Repository,
  type RepositoryDetail,
} from '../api/client';
import { dateFormat, formatDateTime, useApi } from '../api/useApi';
import { useListParams } from '../api/useListParams';
import { AlertLevelBadge, DependencyTags, FindingStatusBadge } from './Badges';
import { CvssScore } from './CvssScore';
import { DataTable, type Column } from './DataTable';
import { ExpandMoreIcon, OpenInNewIcon, SearchIcon } from './icons';
import { Notice, type NoticeValue } from './Notice';
import { RouterLink } from './RouterLink';
import { EpssBadge, KevBadge } from './RiskBadges';
import { t } from '../i18n';

const SEVERITIES = [
  { value: 'critical', label: t('Critique (≥ 9)') },
  { value: 'high', label: t('Élevée (7 à 8,9)') },
  { value: 'medium', label: t('Moyenne (4 à 6,9)') },
  { value: 'low', label: t('Faible (< 4)') },
  { value: 'unscored', label: t('Non notée') },
];

/** Chemin ou image avec des points de coupure après « / », « : » et « @ » (retour à la ligne propre). */
function breakablePath(path: string) {
  return path.split(/(?<=[/:@])/).map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ));
}

export function FindingsTable({
  repositoryId,
  manifestFiles = [],
}: {
  repositoryId?: number;
  /** Fichiers et images du projet, pour le filtre « Fichier ». */
  manifestFiles?: RepositoryDetail['manifestFiles'];
}) {
  const { params, list, update, apiParams } = useListParams({ pageSize: 25 });
  // Dans un projet, le filtre projet est fixe (et masqué).
  const inProject = repositoryId !== undefined;
  const filters = {
    repositoryId: inProject ? String(repositoryId) : (params.get('repositoryId') ?? ''),
    manifestFileId: inProject ? (params.get('manifestFileId') ?? '') : '',
    severity: params.get('severity') ?? '',
    exploited: params.get('exploited') ?? '',
    status: params.get('status') ?? 'open',
    search: params.get('search') ?? '',
  };
  const { data, error, loading, reload } = useApi<Page<Finding>>(
    `findings${queryString({ ...filters, ...apiParams })}`,
  );
  const { data: repos } = useApi<Page<Repository>>(
    inProject ? null : 'repositories?tracked=true&pageSize=200',
  );
  const [search, setSearch] = useState(filters.search);
  const [openId, setOpenId] = useState<number | null>(null);
  const [ignoring, setIgnoring] = useState<Finding | null>(null);
  const [notice, setNotice] = useState<NoticeValue | null>(null);

  async function changeStatus(finding: Finding, status: Finding['status'], ignoreReason?: string) {
    try {
      await api.patch(`findings/${finding.id}`, { status, ignoreReason: ignoreReason ?? null });
      const labels = {
        open: t('{id} rouverte.', { id: finding.vulnerability.id }),
        ignored: t('{id} ignorée.', { id: finding.vulnerability.id }),
        fixed: t('{id} marquée corrigée.', { id: finding.vulnerability.id }),
      };
      setNotice({ tone: 'ok', text: labels[status] });
    } catch (err) {
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  /** Crée le ticket (ou retrouve celui déjà créé) et l'ouvre dans un nouvel onglet. */
  async function createIssue(finding: Finding) {
    // Onglet ouvert tout de suite (sinon le navigateur le bloque après l'appel réseau).
    const tab = window.open('', '_blank');
    // La page ouverte ne doit pas pouvoir piloter TrackCVE via window.opener (« tabnabbing »).
    if (tab) tab.opener = null;
    try {
      const { url, created } = await api.post<{ url: string; created: boolean }>(
        `findings/${finding.id}/issue`,
      );
      if (tab) tab.location.href = url;
      setNotice({
        tone: 'ok',
        text: created
          ? t('Ticket {v0} créé.', { v0: FORGE_LABELS[finding.repository.provider] ?? '' })
          : t('Ce ticket existait déjà.'),
      });
    } catch (err) {
      tab?.close();
      setNotice({ tone: 'error', text: (err as Error).message });
    }
    reload();
  }

  const columns: Column<Finding>[] = [
    {
      id: 'toggle',
      label: '',
      width: 40,
      render: (f) => (
        <IconButton
          size="small"
          aria-label={t('Détail')}
          aria-expanded={openId === f.id}
          onClick={(e) => {
            e.stopPropagation();
            setOpenId(openId === f.id ? null : f.id);
          }}
          sx={{
            transition: 'transform 200ms',
            transform: openId === f.id ? 'rotate(180deg)' : 'none',
          }}
        >
          <ExpandMoreIcon fontSize="small" />
        </IconButton>
      ),
    },
    {
      id: 'score',
      label: t('Score'),
      sortKey: 'cvssScore',
      render: (f) => <CvssScore score={f.vulnerability.cvssScore} />,
    },
    {
      id: 'exploitation',
      label: t('Exploitation'),
      sortKey: 'epss',
      render: (f) => (
        <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
          <KevBadge kev={f.vulnerability.kev} />
          <EpssBadge
            score={f.vulnerability.epssScore}
            percentile={f.vulnerability.epssPercentile}
          />
        </Stack>
      ),
    },
    {
      id: 'vulnerability',
      label: t('Vulnérabilité'),
      sortKey: 'vulnerabilityId',
      render: (f) => (
        <>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {f.vulnerability.id}
          </Typography>
          {f.vulnerability.summary && (
            // Résumé coupé à 3 lignes (texte complet dans le détail) : le tableau reste lisible.
            <Typography
              variant="body2"
              color="text.secondary"
              title={f.vulnerability.summary}
              sx={{
                maxWidth: 280,
                overflowWrap: 'anywhere',
                display: '-webkit-box',
                WebkitLineClamp: 3,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {f.vulnerability.summary}
            </Typography>
          )}
        </>
      ),
    },
    {
      id: 'package',
      label: t('Paquet'),
      sortKey: 'packageName',
      render: (f) => (
        <>
          {f.dependency.name}{' '}
          <Typography component="code" variant="body2" color="text.secondary">
            {f.dependency.version ?? f.dependency.versionSpec ?? '?'}
          </Typography>
          <Box>
            <DependencyTags
              isDirect={f.dependency.isDirect}
              isDev={f.dependency.isDev}
              uncertain={!f.dependency.version}
            />
          </Box>
        </>
      ),
    },
    // Dans un projet, on montre le fichier de dépendances à la place du projet.
    inProject
      ? {
          id: 'manifest',
          label: t('Fichier'),
          render: (f) => (
            // Largeur bornée, retour à la ligne possible n'importe où (chemins et images longs).
            <Typography
              component="code"
              variant="body2"
              sx={{ display: 'block', minWidth: 120, maxWidth: 220, overflowWrap: 'anywhere' }}
            >
              {breakablePath(f.dependency.manifestPath ?? '–')}
            </Typography>
          ),
        }
      : {
          id: 'repository',
          label: t('Projet'),
          sortKey: 'repository',
          render: (f) => (
            <RouterLink
              to={`/${f.repository.kind === 'server' ? 'serveurs' : 'projets'}/${f.repository.id}`}
              onClick={(e) => e.stopPropagation()}
            >
              {f.repository.fullName}
            </RouterLink>
          ),
        },
    {
      id: 'fixed',
      label: t('Corrigée en'),
      render: (f) =>
        f.fixedVersion ? (
          <code>{f.fixedVersion}</code>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('pas de correctif')}
          </Typography>
        ),
    },
    {
      id: 'alert',
      label: t('Alerte'),
      render: (f) => (
        <Stack spacing={0.5} sx={{ alignItems: 'flex-start' }}>
          <AlertLevelBadge level={f.alertLevel} />
          <Typography variant="caption" color="text.secondary">
            {f.notifiedAt
              ? t('envoyée le {date}', { date: formatDateTime(f.notifiedAt) })
              : t('pas encore envoyée')}
          </Typography>
        </Stack>
      ),
    },
    {
      id: 'firstSeen',
      label: t('Détectée le'),
      sortKey: 'firstSeenAt',
      render: (f) => formatDateTime(f.firstSeenAt),
    },
    {
      id: 'status',
      label: t('Statut'),
      sortKey: 'status',
      render: (f) => <FindingStatusBadge status={f.status} />,
    },
  ];

  return (
    <>
      <Stack
        component="form"
        direction={{ xs: 'column', md: 'row' }}
        spacing={1.5}
        useFlexGap
        // Passage à la ligne des filtres quand la largeur manque (sinon la page déborde à droite).
        sx={{ mb: 2, flexWrap: 'wrap' }}
        onSubmit={(e) => {
          e.preventDefault();
          update({ search });
        }}
      >
        <TextField
          placeholder={t('CVE, paquet, résumé…')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onBlur={() => search !== filters.search && update({ search })}
          sx={{ minWidth: 240 }}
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
        {!inProject && (
          <TextField
            select
            label={t('Projet')}
            value={filters.repositoryId}
            onChange={(e) => update({ repositoryId: e.target.value })}
            sx={{ minWidth: 200 }}
          >
            <MenuItem value="">{t('Tous les projets')}</MenuItem>
            {repos?.items.map((r) => (
              <MenuItem key={r.id} value={String(r.id)}>
                {r.fullName}
              </MenuItem>
            ))}
          </TextField>
        )}
        {inProject && manifestFiles.length > 1 && (
          <TextField
            select
            label={t('Fichier ou image')}
            value={filters.manifestFileId}
            onChange={(e) => update({ manifestFileId: e.target.value })}
            sx={{ minWidth: 220, maxWidth: 360 }}
          >
            <MenuItem value="">{t('Tous')}</MenuItem>
            {manifestFiles.map((m) => (
              <MenuItem key={m.id} value={String(m.id)} sx={{ overflowWrap: 'anywhere' }}>
                {m.kind === 'image' ? `🐳 ${m.path}` : m.path}
              </MenuItem>
            ))}
          </TextField>
        )}
        <TextField
          select
          label={t('Gravité')}
          value={filters.severity}
          onChange={(e) => update({ severity: e.target.value })}
          sx={{ minWidth: 180 }}
        >
          <MenuItem value="">{t('Toutes')}</MenuItem>
          {SEVERITIES.map((s) => (
            <MenuItem key={s.value} value={s.value}>
              {s.label}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          select
          label={t('Exploitation')}
          value={filters.exploited}
          onChange={(e) => update({ exploited: e.target.value })}
          sx={{ minWidth: 170 }}
        >
          <MenuItem value="">{t('Toutes')}</MenuItem>
          <MenuItem value="true">{t('Exploitées (KEV)')}</MenuItem>
        </TextField>
        <TextField
          select
          label={t('Statut')}
          value={filters.status}
          onChange={(e) => update({ status: e.target.value === 'open' ? null : e.target.value })}
          sx={{ minWidth: 140 }}
        >
          <MenuItem value="open">{t('Ouvertes')}</MenuItem>
          <MenuItem value="ignored">{t('Ignorées')}</MenuItem>
          <MenuItem value="fixed">{t('Corrigées')}</MenuItem>
          <MenuItem value="all">{t('Toutes')}</MenuItem>
        </TextField>
      </Stack>

      {error && <Typography color="error">{error}</Typography>}

      <DataTable
        columns={columns}
        rows={data?.items ?? []}
        total={data?.total ?? 0}
        list={list}
        loading={loading}
        onChange={update}
        onRowClick={(f) => setOpenId(openId === f.id ? null : f.id)}
        emptyText={t('Aucune vulnérabilité pour ces filtres.')}
        detail={{
          openId,
          render: (f) => (
            <FindingDetail
              finding={f}
              onIgnore={() => setIgnoring(f)}
              onStatus={(s) => void changeStatus(f, s)}
              onIssue={() => void createIssue(f)}
            />
          ),
        }}
      />

      <IgnoreDialog
        finding={ignoring}
        onClose={() => setIgnoring(null)}
        onConfirm={(reason) => {
          if (ignoring) void changeStatus(ignoring, 'ignored', reason);
          setIgnoring(null);
        }}
      />
      <Notice notice={notice} onClose={() => setNotice(null)} />
    </>
  );
}

/** Ligne « libellé : valeur » du détail. */
function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <Typography variant="body2" color="text.secondary" sx={{ fontWeight: 600 }}>
        {label}
      </Typography>
      <Box sx={{ minWidth: 0, wordBreak: 'break-word' }}>{children}</Box>
    </>
  );
}

function FindingDetail({
  finding: f,
  onIgnore,
  onStatus,
  onIssue,
}: {
  finding: Finding;
  onIgnore: () => void;
  onStatus: (status: Finding['status']) => void;
  onIssue: () => void;
}) {
  const v = f.vulnerability;
  const ids = [v.id, ...v.aliases].filter((id, i, all) => all.indexOf(id) === i);
  return (
    <Box>
      <Box
        sx={{ display: 'grid', gridTemplateColumns: 'max-content 1fr', columnGap: 3, rowGap: 1 }}
      >
        <Detail label={t('Identifiants')}>{ids.join(', ')}</Detail>
        <Detail label="CVSS">
          {v.cvssVector ? (
            <>
              <code>{v.cvssVector}</code> (v{v.cvssVersion})
            </>
          ) : (
            (v.severity ?? t('non noté'))
          )}
        </Detail>
        <Detail label={t('Exploitation')}>
          {v.kev || v.epssScore !== null ? (
            <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap', gap: 1 }}>
              <KevBadge kev={v.kev} />
              <EpssBadge score={v.epssScore} percentile={v.epssPercentile} />
            </Stack>
          ) : (
            t('aucune exploitation connue (pas de score EPSS)')
          )}
        </Detail>
        <Detail label={t('Version corrigée')}>
          {f.fixedVersion ? (
            <>
              <code>{f.fixedVersion}</code>{' '}
              {t(': mettre à jour {name} en {version} ou plus', {
                name: f.dependency.name,
                version: f.fixedVersion,
              })}
            </>
          ) : (
            t('pas encore de correctif publié')
          )}
        </Detail>
        <Detail label={t('Publiée le')}>
          {v.publishedAt ? dateFormat.format(new Date(v.publishedAt)) : '–'}
        </Detail>
        <Detail label={t('Fichier')}>
          <code>{f.dependency.manifestPath ?? '–'}</code> ({f.dependency.ecosystem})
        </Detail>
        {f.status === 'ignored' && <Detail label={t('Raison')}>{f.ignoreReason}</Detail>}
        <Detail label={t('Liens')}>
          <Stack spacing={0.5}>
            <Link
              href={`https://osv.dev/vulnerability/${encodeURIComponent(v.id)}`}
              target="_blank"
              rel="noreferrer"
              sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}
            >
              {t('Fiche OSV')} <OpenInNewIcon sx={{ fontSize: 14 }} />
            </Link>
            {v.references.slice(0, 8).map((ref) => (
              <Link key={ref.url} href={ref.url} target="_blank" rel="noreferrer" variant="body2">
                {ref.url}
              </Link>
            ))}
          </Stack>
        </Detail>
      </Box>
      <Stack direction="row" spacing={1} sx={{ mt: 2, flexWrap: 'wrap', gap: 1 }}>
        {f.issueUrl ? (
          <Button
            variant="contained"
            href={f.issueUrl}
            target="_blank"
            rel="noreferrer"
            endIcon={<OpenInNewIcon />}
          >
            {t('Voir le ticket')} {FORGE_LABELS[f.repository.provider]}
          </Button>
        ) : (
          f.status === 'open' &&
          f.repository.canEdit &&
          f.repository.kind === 'project' && (
            <Tooltip
              title={
                f.repository.provider === 'github'
                  ? t(
                      'Crée un ticket dans le dépôt GitHub, avec les dépendances touchées et la version qui corrige. Demande un jeton qui peut écrire les tickets (Issues).',
                    )
                  : t(
                      'Crée un ticket dans le projet GitLab, avec les dépendances touchées et la version qui corrige. Demande un jeton avec le scope api.',
                    )
              }
            >
              <Button variant="contained" onClick={onIssue}>
                {t('Créer un ticket')} {FORGE_LABELS[f.repository.provider]}
              </Button>
            </Tooltip>
          )
        )}
        {/* Projet partagé avec moi : consultation seulement, pas de changement de statut. */}
        {!f.repository.canEdit ? (
          <Typography variant="body2" color="text.secondary" sx={{ alignSelf: 'center' }}>
            {t('Projet partagé en consultation : seul son propriétaire peut changer le statut.')}
          </Typography>
        ) : f.status === 'open' ? (
          <>
            <Button variant="outlined" onClick={onIgnore}>
              {t('Ignorer…')}
            </Button>
            <Button variant="outlined" color="success" onClick={() => onStatus('fixed')}>
              {t('Marquer corrigée')}
            </Button>
          </>
        ) : (
          <Button variant="outlined" onClick={() => onStatus('open')}>
            {t('Rouvrir')}
          </Button>
        )}
      </Stack>
    </Box>
  );
}

/** Demande la raison avant d'ignorer une vulnérabilité (obligatoire, gardée dans l'historique). */
function IgnoreDialog({
  finding,
  onClose,
  onConfirm,
}: {
  finding: Finding | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState('');
  return (
    <Dialog
      open={finding !== null}
      onClose={onClose}
      fullWidth
      maxWidth="sm"
      slotProps={{ transition: { onExited: () => setReason('') } }}
    >
      <DialogTitle>{t('Ignorer {id}', { id: finding?.vulnerability.id ?? '' })}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t(
            "Dans {project}. Elle ne fera plus l'objet d'alertes ; vous pourrez la rouvrir à tout moment.",
            { project: finding?.repository.fullName ?? '' },
          )}
        </Typography>
        <TextField
          autoFocus
          fullWidth
          multiline
          minRows={2}
          label={t('Raison')}
          placeholder={t('Ex. fonction vulnérable non utilisée')}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>{t('Annuler')}</Button>
        <Button
          variant="contained"
          disabled={!reason.trim()}
          onClick={() => onConfirm(reason.trim())}
        >
          {t('Ignorer')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
