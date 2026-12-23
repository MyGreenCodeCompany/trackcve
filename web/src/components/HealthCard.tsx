/**
 * Carte « Maintenance » du tableau de bord : runtimes en fin de support (ou bientôt)
 * et dépendances directes dépréciées ou abandonnées, tous projets suivis confondus.
 */
import Box from '@mui/material/Box';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Divider from '@mui/material/Divider';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { HealthReport } from '../api/client';
import { dateFormat, useApi } from '../api/useApi';
import { PackageHealthBadge, RuntimeStatusBadge } from './RiskBadges';
import { RouterLink } from './RouterLink';
import { t } from '../i18n';

/** Nombre de lignes affichées par liste (le détail est dans chaque projet). */
const MAX_ROWS = 6;

export function HealthCard() {
  const { data } = useApi<HealthReport>('dashboard/health');

  return (
    <Card>
      <CardHeader
        title={t('Maintenance')}
        subheader={t('Runtimes en fin de support et dépendances directes abandonnées.')}
      />
      <CardContent sx={{ pt: 0 }}>
        {!data ? (
          <Skeleton variant="rounded" height={160} />
        ) : (
          <Stack spacing={2} divider={<Divider flexItem />}>
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                {t('Runtimes (')}
                {data.runtimes.length})
              </Typography>
              {data.runtimes.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  {t('Aucun runtime en fin de support. 🎉')}
                </Typography>
              )}
              <Stack spacing={1}>
                {data.runtimes.slice(0, MAX_ROWS).map((r) => (
                  <Stack
                    key={`${r.repositoryId}-${r.sourcePath}-${r.product}`}
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: 'center' }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {r.label} {r.cycle}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap component="div">
                        <RouterLink to={`/projets/${r.repositoryId}`}>
                          {r.repositoryName}
                        </RouterLink>{' '}
                        · {r.sourcePath}
                        {r.eolFrom && ` · ${dateFormat.format(new Date(`${r.eolFrom}T12:00:00`))}`}
                      </Typography>
                    </Box>
                    <RuntimeStatusBadge runtime={r} />
                  </Stack>
                ))}
              </Stack>
            </Box>
            <Box>
              <Typography variant="subtitle2" gutterBottom>
                {t('Dépendances à surveiller (')}
                {data.packages.length})
              </Typography>
              {data.packages.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  {t('Aucune dépendance directe dépréciée ou abandonnée.')}
                </Typography>
              )}
              <Stack spacing={1}>
                {data.packages.slice(0, MAX_ROWS).map((p) => (
                  <Stack
                    key={`${p.ecosystem}-${p.name}`}
                    direction="row"
                    spacing={1}
                    sx={{ alignItems: 'center' }}
                  >
                    <Box sx={{ flex: 1, minWidth: 0 }}>
                      <Typography variant="body2" sx={{ fontWeight: 600 }}>
                        {p.name}{' '}
                        <Typography component="code" variant="caption" color="text.secondary">
                          {p.version ?? ''}
                        </Typography>
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap component="div">
                        {p.projects.map((project, i) => (
                          <span key={project.id}>
                            {i > 0 && ', '}
                            <RouterLink to={`/projets/${project.id}`}>
                              {project.fullName}
                            </RouterLink>
                          </span>
                        ))}
                        {p.latestPublishedAt &&
                          t(' · dernière version {v0}', {
                            v0: dateFormat.format(new Date(p.latestPublishedAt)),
                          })}
                      </Typography>
                    </Box>
                    <PackageHealthBadge health={p} />
                  </Stack>
                ))}
              </Stack>
            </Box>
          </Stack>
        )}
      </CardContent>
    </Card>
  );
}
