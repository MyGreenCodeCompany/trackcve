import Chip from '@mui/material/Chip';
import { t } from '../i18n';

const COLORS = {
  critical: '#c62828',
  high: '#ef6c00',
  medium: '#f9a825',
  low: '#689f38',
};

/** Score CVSS coloré selon sa gravité (ou « non noté »). */
export function CvssScore({ score }: { score: number | null }) {
  if (score === null) return <Chip size="small" label={t('non noté')} variant="outlined" />;
  const level = score >= 9 ? 'critical' : score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
  return (
    <Chip
      size="small"
      label={score.toFixed(1)}
      sx={{ bgcolor: COLORS[level], color: '#fff', minWidth: 48 }}
    />
  );
}
