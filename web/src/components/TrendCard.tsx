/** Carte « Évolution » du tableau de bord, avec le choix de la période. */
import Alert from '@mui/material/Alert';
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import CardHeader from '@mui/material/CardHeader';
import Skeleton from '@mui/material/Skeleton';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useState } from 'react';
import type { HistoryPoint } from '../api/client';
import { useApi } from '../api/useApi';
import { TrendChart } from './TrendChart';
import { t } from '../i18n';

const PERIODS = [30, 90, 365];
const MIN_DAYS = 7;

/**
 * Retire les jours vides du début (avant le premier scan), en gardant au moins
 * une semaine : le graphique commence là où l'historique commence vraiment.
 */
function trimLeadingEmptyDays(points: HistoryPoint[]): HistoryPoint[] {
  const first = points.findIndex((p) => p.critical + p.high + p.other > 0);
  if (first < 0) return points.slice(-MIN_DAYS);
  return points.slice(Math.max(0, Math.min(first - 1, points.length - MIN_DAYS)));
}

export function TrendCard() {
  const [days, setDays] = useState(30);
  const { data, error, loading } = useApi<HistoryPoint[]>(`dashboard/history?days=${days}`);

  return (
    <Card>
      <CardHeader
        title={t('Évolution des CVE ouvertes')}
        subheader={t(
          'Nombre de CVE ouvertes chaque jour sur les projets et serveurs suivis, par gravité.',
        )}
        action={
          <ToggleButtonGroup
            size="small"
            exclusive
            value={days}
            onChange={(_e, value: number | null) => value && setDays(value)}
            aria-label={t('Période')}
          >
            {PERIODS.map((period) => (
              <ToggleButton key={period} value={period}>
                {period === 365 ? t('1 an') : t('{days} j', { days: period })}
              </ToggleButton>
            ))}
          </ToggleButtonGroup>
        }
        sx={{ flexWrap: 'wrap', gap: 1 }}
      />
      <CardContent sx={{ pt: 0 }}>
        {error && <Alert severity="error">{error}</Alert>}
        {/* key : l'animation d'entrée rejoue quand on change de période. */}
        {data && !loading ? (
          <TrendChart key={days} points={trimLeadingEmptyDays(data)} />
        ) : (
          <Skeleton variant="rounded" height={268} />
        )}
      </CardContent>
    </Card>
  );
}
