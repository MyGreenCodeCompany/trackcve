import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import type { SecurityGrade } from '../api/client';
import { GRADE_COLORS } from './colors';
import { t } from '../i18n';

/** Pastille affichant la note de sécurité d'un projet (ex. « D · 42 »). */
export function GradeBadge({ grade, score }: { grade: SecurityGrade; score: number }) {
  return (
    <Tooltip title={t('Note de sécurité : {score}/100', { score })}>
      <Chip
        size="small"
        label={`${grade} · ${score}`}
        sx={{ bgcolor: GRADE_COLORS[grade], color: '#fff', minWidth: 64 }}
      />
    </Tooltip>
  );
}
