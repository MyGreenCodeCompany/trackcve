/**
 * Pastilles de priorisation et de santé :
 * - KEV : faille exploitée activement (catalogue de la CISA) ;
 * - EPSS : probabilité d'exploitation dans les 30 jours (FIRST.org) ;
 * - paquet déprécié ou abandonné ; runtime en fin de support.
 */
import Chip from '@mui/material/Chip';
import Tooltip from '@mui/material/Tooltip';
import type { Finding, PackageHealth, RuntimeUsage } from '../api/client';
import { dateFormat } from '../api/useApi';
import { t } from '../i18n';

const formatDay = (day: string) => dateFormat.format(new Date(`${day}T12:00:00`));

/** « Exploitée » : la CVE figure dans le catalogue KEV. */
export function KevBadge({ kev }: { kev: Finding['vulnerability']['kev'] }) {
  if (!kev) return null;
  const details = [
    t('Exploitée activement : inscrite au catalogue KEV de la CISA le {v0}.', {
      v0: formatDay(kev.addedAt),
    }),
    kev.dueDate
      ? t('Correctif exigé des agences américaines avant le {v0}.', { v0: formatDay(kev.dueDate) })
      : null,
    kev.ransomware ? t('Utilisée dans des campagnes de rançongiciel.') : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <Tooltip title={details}>
      <Chip
        size="small"
        color="error"
        label={kev.ransomware ? t('Exploitée · rançongiciel') : t('Exploitée')}
      />
    </Tooltip>
  );
}

/** Pourcentage EPSS, coloré à partir de 10 % (probabilité déjà forte à cette échelle). */
export function EpssBadge({
  score,
  percentile,
}: {
  score: number | null;
  percentile: number | null;
}) {
  if (score === null) return null;
  const percent = score * 100;
  // Arrondi vers le bas pour ne jamais afficher « 100 % ».
  const shown =
    percent < 1 ? percent.toFixed(2) : percent < 10 ? percent.toFixed(1) : Math.floor(percent);
  const label = `EPSS ${shown} %`;
  const color = score >= 0.5 ? 'error' : score >= 0.1 ? 'warning' : 'default';
  const title = t(
    "Probabilité d'exploitation dans les 30 jours : {v0} %{v1}. Source : FIRST.org.",
    {
      v0: percent.toFixed(2),
      v1:
        percentile !== null
          ? t(' (plus que {percent} % des CVE)', { percent: Math.floor(percentile * 100) })
          : '',
    },
  );
  return (
    <Tooltip title={title}>
      <Chip size="small" variant="outlined" color={color} label={label} />
    </Tooltip>
  );
}

/** État d'une dépendance directe sur son registre. */
export function PackageHealthBadge({ health }: { health: PackageHealth | null }) {
  if (!health) return null;
  const last = health.latestPublishedAt
    ? t('Dernière publication le {v0}.', {
        v0: dateFormat.format(new Date(health.latestPublishedAt)),
      })
    : '';
  if (health.status === 'deprecated') {
    return (
      <Tooltip title={`${health.reason ?? t('Paquet déprécié par ses auteurs.')} ${last}`}>
        <Chip size="small" color="error" variant="outlined" label={t('dépréciée')} />
      </Tooltip>
    );
  }
  return (
    <Tooltip
      title={t(
        "Aucune nouvelle version depuis longtemps : le paquet n'est peut-être plus maintenu. {last}",
        { last },
      )}
    >
      <Chip size="small" color="warning" variant="outlined" label={t('abandonnée ?')} />
    </Tooltip>
  );
}

const RUNTIME_STATUS = {
  eol: { label: t('fin de support'), color: 'error' },
  soon: { label: t('fin de support proche'), color: 'warning' },
  ok: { label: t('maintenu'), color: 'success' },
  unknown: { label: t('inconnu'), color: 'default' },
} as const;

/** État d'une version de runtime (Node.js 18, Python 3.8…). */
export function RuntimeStatusBadge({ runtime }: { runtime: RuntimeUsage }) {
  const { label, color } = RUNTIME_STATUS[runtime.status];
  const title = runtime.eolFrom
    ? runtime.status === 'eol'
      ? t('Plus de correctifs de sécurité depuis le {date}.', { date: formatDay(runtime.eolFrom) })
      : t('Correctifs de sécurité jusqu’au {date}.', { date: formatDay(runtime.eolFrom) })
    : t('Version inconnue d’endoflife.date.');
  return (
    <Tooltip title={title}>
      <Chip
        size="small"
        variant={runtime.status === 'ok' ? 'outlined' : 'filled'}
        color={color}
        label={label}
      />
    </Tooltip>
  );
}
