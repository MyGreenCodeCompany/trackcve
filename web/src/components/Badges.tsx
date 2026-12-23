/** Pastilles d'état (Chip Material UI) réutilisées dans plusieurs écrans. */
import Chip, { type ChipProps } from '@mui/material/Chip';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import type { AlertLevel, Connection, Finding, Repository } from '../api/client';
import { t } from '../i18n';

type Color = ChipProps['color'];

function StatusChip({
  label,
  color,
  title,
}: {
  label: string;
  color: Color;
  title?: string | null;
}) {
  const chip = <Chip size="small" label={label} color={color} variant="outlined" />;
  return title ? <Tooltip title={title}>{chip}</Tooltip> : chip;
}

const SCAN_STATUS: Record<Repository['scanStatus'], { label: string; color: Color }> = {
  never: { label: t('jamais scanné'), color: 'default' },
  queued: { label: t('en attente'), color: 'info' },
  running: { label: t('scan en cours'), color: 'info' },
  ok: { label: t('à jour'), color: 'success' },
  error: { label: t('erreur'), color: 'error' },
};

export function ScanStatusBadge({
  status,
  error,
}: {
  status: Repository['scanStatus'];
  error?: string | null;
}) {
  const { label, color } = SCAN_STATUS[status] ?? SCAN_STATUS.never;
  return <StatusChip label={label} color={color} title={error} />;
}

const CONNECTION_STATUS: Record<Connection['status'], { label: string; color: Color }> = {
  ok: { label: t('connectée'), color: 'success' },
  invalid: { label: t('jeton refusé'), color: 'error' },
  expired: { label: t('jeton expiré'), color: 'error' },
  insufficient_scope: { label: t('droits insuffisants'), color: 'error' },
  unreachable: { label: t('injoignable'), color: 'warning' },
  unknown: { label: t('non testée'), color: 'default' },
};

export function ConnectionStatusBadge({ status }: { status: Connection['status'] }) {
  const { label, color } = CONNECTION_STATUS[status] ?? CONNECTION_STATUS.unknown;
  return <StatusChip label={label} color={color} />;
}

const ALERT_LEVEL: Record<AlertLevel, { label: string; color: Color }> = {
  critical: { label: t('alerte immédiate'), color: 'error' },
  high: { label: t('récap quotidien'), color: 'warning' },
  low: { label: t('bilan mensuel'), color: 'default' },
};

export function AlertLevelBadge({ level }: { level: AlertLevel }) {
  const { label, color } = ALERT_LEVEL[level];
  return <StatusChip label={label} color={color} />;
}

const FINDING_STATUS: Record<Finding['status'], { label: string; color: Color }> = {
  open: { label: t('ouverte'), color: 'error' },
  ignored: { label: t('ignorée'), color: 'default' },
  fixed: { label: t('corrigée'), color: 'success' },
};

export function FindingStatusBadge({ status }: { status: Finding['status'] }) {
  const { label, color } = FINDING_STATUS[status];
  return <StatusChip label={label} color={color} />;
}

/** Précisions sur une dépendance : transitive, dev, version incertaine. */
export function DependencyTags({
  isDirect,
  isDev,
  uncertain,
}: {
  isDirect: boolean;
  isDev: boolean;
  uncertain?: boolean;
}) {
  if (isDirect && !isDev && !uncertain) return null;
  return (
    <Stack direction="row" spacing={0.5} component="span" sx={{ display: 'inline-flex', ml: 0.5 }}>
      {!isDirect && <Chip size="small" label="transitive" sx={{ height: 20 }} />}
      {isDev && <Chip size="small" label="dev" sx={{ height: 20 }} />}
      {uncertain && (
        <Tooltip title={t('Seul un intervalle de versions est connu (pas de lockfile)')}>
          <Chip size="small" color="warning" label="version incertaine" sx={{ height: 20 }} />
        </Tooltip>
      )}
    </Stack>
  );
}
