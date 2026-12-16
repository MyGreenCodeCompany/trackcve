/** Carte d'indicateur du tableau de bord : un chiffre (animé) et son libellé. */
import Card from '@mui/material/Card';
import CardContent from '@mui/material/CardContent';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { CountUp } from './motion';

interface StatCardProps {
  label: string;
  value: number | null;
  suffix?: ReactNode;
  detail?: string;
  tone?: 'neutral' | 'danger' | 'warning';
  icon?: ReactNode;
}

const TONES = { neutral: 'primary.main', danger: 'error.main', warning: 'warning.main' };

export function StatCard({ label, value, suffix, detail, tone = 'neutral', icon }: StatCardProps) {
  return (
    <Card sx={{ height: '100%', borderLeft: 4, borderLeftColor: TONES[tone] }}>
      <CardContent>
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 600 }}
        >
          {icon}
          {label}
        </Typography>
        <Typography variant="h3" component="p" sx={{ fontWeight: 700, my: 0.5 }}>
          {value === null ? '–' : <CountUp value={value} />}
          {suffix}
        </Typography>
        {detail && (
          <Typography variant="body2" color="text.secondary">
            {detail}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}
