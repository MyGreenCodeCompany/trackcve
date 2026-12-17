/**
 * Tableau de bord (cf. cahier des besoins, section 5ter) :
 * indicateurs, évolution dans le temps, 5 dernières vulnérabilités, 10 projets les moins sûrs,
 * runtimes en fin de support et dépendances abandonnées.
 */
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import LinearProgress from '@mui/material/LinearProgress';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableContainer from '@mui/material/TableContainer';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import Typography from '@mui/material/Typography';
import type { DashboardSummary, RepositoryScore } from '../api/client';
import { formatDateTime, useApi } from '../api/useApi';
import { CvssScore } from '../components/CvssScore';
import { GRADE_COLORS } from '../components/colors';
import { GradeBadge } from '../components/GradeBadge';
import { FolderIcon, ServerIcon, ShieldIcon } from '../components/icons';
import { StaggerItem } from '../components/motion';
import { PageHeader } from '../components/PageHeader';
import { RouterLink } from '../components/RouterLink';
import { StatCard } from '../components/StatCard';
import { HealthCard } from '../components/HealthCard';
import { TrendCard } from '../components/TrendCard';
import { t } from '../i18n';

/**
 * Grille responsive : une colonne sur mobile, trois sur grand écran.
 * `min(…, 100%)` : sur un écran plus étroit que la largeur minimale (iPhone), la colonne
 * prend toute la largeur au lieu de faire déborder la page à droite.
 */
const grid = (min: number) => ({
  display: 'grid',
  gap: 2,
  gridTemplateColumns: `repeat(auto-fit, minmax(min(${min}px, 100%), 1fr))`,
});

export function DashboardPage() {
  const { data, error } = useApi<DashboardSummary>('dashboard');

  if (error)
    return <Alert severity="error">{t('Impossible de charger le tableau de bord.')}</Alert>;
  if (!data) {
    return (
      <Box sx={grid(220)}>
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} variant="rounded" height={130} />
        ))}
      </Box>
    );
  }

  if (data.trackedProjects === 0 && data.trackedServers === 0) {
    return (
      <>
        <PageHeader title={t('Tableau de bord')} />
        <Alert severity="info">
          {t("Aucun projet suivi pour l'instant. Commencez par")}{' '}
          <RouterLink to="/connexions">{t('connecter GitLab ou GitHub')}</RouterLink>
          {t(', puis choisissez vos')} <RouterLink to="/projets">{t('projets')}</RouterLink>
          {t(', ou')} <RouterLink to="/serveurs">{t('ajoutez un serveur')}</RouterLink>.
        </Alert>
      </>
    );
  }

  const { openVulnerabilities: open } = data;

  return (
    <>
      <PageHeader
        title={t('Tableau de bord')}
        subtitle={t("Vue d'ensemble des vulnérabilités ouvertes.")}
      />

      <Box sx={{ ...grid(220), mb: 3 }}>
        <StaggerItem index={0}>
          <div>
            <StatCard
              label={t('CVE ouvertes')}
              icon={<ShieldIcon fontSize="small" />}
              value={open.total}
              detail={t('{v0}{critical} critiques · {high} élevées · {other} autres', {
                v0: open.exploited
                  ? t('{count} exploitée(s) activement · ', { count: open.exploited })
                  : '',
                critical: open.critical,
                high: open.high,
                other: open.other,
              })}
              tone={open.critical > 0 ? 'danger' : open.high > 0 ? 'warning' : 'neutral'}
            />
          </div>
        </StaggerItem>
        <StaggerItem index={1}>
          <div>
            <StatCard
              label={t('Projets touchés')}
              icon={<FolderIcon fontSize="small" />}
              value={data.affectedProjects}
              suffix={
                <Typography component="span" variant="h5" color="text.secondary">
                  {' '}
                  / {data.trackedProjects}
                </Typography>
              }
              detail={t('projets suivis avec au moins une CVE ouverte')}
            />
          </div>
        </StaggerItem>
        {data.trackedServers > 0 && (
          <StaggerItem index={1}>
            <div>
              <StatCard
                label={t('Serveurs touchés')}
                icon={<ServerIcon fontSize="small" />}
                value={data.affectedServers}
                suffix={
                  <Typography component="span" variant="h5" color="text.secondary">
                    {' '}
                    / {data.trackedServers}
                  </Typography>
                }
                detail={t('serveurs avec au moins un paquet vulnérable')}
              />
            </div>
          </StaggerItem>
        )}
        <StaggerItem index={2}>
          <div>
            <StatCard
              label={t('Note moyenne')}
              value={data.averageScore}
              suffix={
                <Typography component="span" variant="h5" color="text.secondary">
                  {' '}
                  / 100
                </Typography>
              }
              detail={t('projets et serveurs ; 100 = aucune vulnérabilité ouverte')}
            />
          </div>
        </StaggerItem>
      </Box>

      <StaggerItem index={3}>
        <Box sx={{ mb: 3 }}>
          <TrendCard />
        </Box>
      </StaggerItem>

      <Box sx={{ ...grid(420), alignItems: 'start' }}>
        <StaggerItem index={4}>
          <Card>
            <CardHeader title={t('5 dernières vulnérabilités détectées')} />
            {data.latestVulnerabilities.length === 0 ? (
              <CardContent>
                <Typography color="text.secondary">
                  {t('Aucune vulnérabilité ouverte. 🎉')}
                </Typography>
              </CardContent>
            ) : (
              <TableContainer>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('Vulnérabilité')}</TableCell>
                      <TableCell>{t('Score')}</TableCell>
                      <TableCell>{t('Touche')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {data.latestVulnerabilities.map((v) => (
                      <TableRow key={v.vulnerabilityId} hover>
                        <TableCell>
                          <RouterLink
                            to={`/vulnerabilites?search=${encodeURIComponent(v.vulnerabilityId)}`}
                            sx={{ fontWeight: 600 }}
                          >
                            {v.vulnerabilityId}
                          </RouterLink>
                          <Typography variant="body2" color="text.secondary">
                            {v.packageName} · {formatDateTime(v.detectedAt)}
                          </Typography>
                          {v.summary && (
                            <Typography
                              variant="body2"
                              color="text.secondary"
                              noWrap
                              // Plus étroit sur téléphone : les colonnes Score et Touche restent visibles.
                              sx={{ maxWidth: { xs: 150, sm: 320 } }}
                            >
                              {v.summary}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <CvssScore score={v.cvssScore} />
                        </TableCell>
                        <TableCell>
                          {v.projects.join(', ')}
                          {v.servers.length > 0 && (
                            <Typography variant="body2" color="text.secondary">
                              {v.servers.length > 1 ? t('Serveurs') : t('Serveur')} :{' '}
                              {v.servers.join(', ')}
                            </Typography>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Card>
        </StaggerItem>

        {data.trackedProjects > 0 && (
          <StaggerItem index={5}>
            <div>
              <WorstCard
                title={t('Les 10 projets les moins sûrs')}
                items={data.worstProjects}
                basePath="/projets"
              />
            </div>
          </StaggerItem>
        )}

        {data.trackedServers > 0 && (
          <StaggerItem index={5}>
            <div>
              <WorstCard
                title={t('Les 10 serveurs les moins sûrs')}
                items={data.worstServers}
                basePath="/serveurs"
              />
            </div>
          </StaggerItem>
        )}

        <StaggerItem index={6}>
          <div>
            <HealthCard />
          </div>
        </StaggerItem>
      </Box>
    </>
  );
}

/** Classement des moins bien notés (projets ou serveurs) : nom, note, barre, détail. */
function WorstCard({
  title,
  items,
  basePath,
}: {
  title: string;
  items: RepositoryScore[];
  basePath: string;
}) {
  return (
    <Card>
      <CardHeader title={title} />
      <CardContent>
        <Stack spacing={1.5}>
          {items.map((p, index) => (
            <Box key={p.repositoryId}>
              <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mb: 0.5 }}>
                <Typography color="text.secondary" sx={{ width: 20 }}>
                  {index + 1}
                </Typography>
                <RouterLink
                  to={`${basePath}/${p.repositoryId}`}
                  sx={{ flex: 1, fontWeight: 600 }}
                  noWrap
                >
                  {p.name}
                </RouterLink>
                <GradeBadge grade={p.grade} score={p.score} />
              </Stack>
              {/* Barre de la note : plus elle est courte, plus l'élément est exposé. */}
              <LinearProgress
                variant="determinate"
                value={p.score}
                sx={{
                  ml: 3.5,
                  height: 6,
                  borderRadius: 3,
                  '& .MuiLinearProgress-bar': { bgcolor: GRADE_COLORS[p.grade] },
                }}
              />
              <Typography variant="caption" color="text.secondary" sx={{ ml: 3.5 }}>
                {p.exploited > 0 && t('{exploited} exploitée(s) · ', { exploited: p.exploited })}
                {t(
                  '{critical} critiques · {high} élevées · {medium} moyennes · dernier scan {date}',
                  {
                    critical: p.counts.critical,
                    high: p.counts.high,
                    medium: p.counts.medium,
                    date: formatDateTime(p.lastScanAt, t('jamais')),
                  },
                )}
              </Typography>
            </Box>
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
