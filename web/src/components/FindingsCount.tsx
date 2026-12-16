/**
 * Nombre de vulnérabilités ouvertes d'une dépendance (inventaire), avec une infobulle
 * qui détaille le chiffre : gravité, failles exploitées, version qui corrige tout.
 * L'infobulle s'ouvre au survol, au focus clavier et au clic (pratique sur mobile).
 */
import Box from '@mui/material/Box';
import Chip from '@mui/material/Chip';
import ClickAwayListener from '@mui/material/ClickAwayListener';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useState } from 'react';
import type { Dependency, SeverityBucket } from '../api/client';
import { t } from '../i18n';

const BUCKETS: { key: SeverityBucket; label: string }[] = [
  { key: 'critical', label: t('critiques (≥ 9)') },
  { key: 'high', label: t('élevées (7 à 8,9)') },
  { key: 'medium', label: t('moyennes (4 à 6,9)') },
  { key: 'low', label: t('faibles (< 4)') },
  { key: 'unscored', label: t('non notées') },
];

export function FindingsCount({ dependency: dep }: { dependency: Dependency }) {
  const [open, setOpen] = useState(false);
  const summary = dep.findingsSummary;
  if (dep.openFindings === 0 || !summary) return <>–</>;

  const details = (
    <Box sx={{ py: 0.5 }}>
      <Typography variant="body2" sx={{ fontWeight: 700, mb: 0.5 }}>
        {t('{count} faille(s) connue(s) dans {name} {version}', {
          count: dep.openFindings,
          name: dep.name,
          version: dep.version ?? '',
        })}
      </Typography>
      {BUCKETS.filter((b) => summary.counts[b.key] > 0).map((b) => (
        <Typography key={b.key} variant="body2">
          • {summary.counts[b.key]} {b.label}
        </Typography>
      ))}
      {summary.exploited > 0 && (
        <Typography variant="body2" sx={{ fontWeight: 700, mt: 0.5 }}>
          {t('dont {count} exploitée(s) activement (KEV)', { count: summary.exploited })}
        </Typography>
      )}
      <Typography variant="body2" sx={{ mt: 0.5 }}>
        {summary.fixAllVersion
          ? t('Mettre à jour en {fixAllVersion} ou plus corrige tout.', {
              fixAllVersion: summary.fixAllVersion,
            })
          : summary.withoutFix === dep.openFindings
            ? t('Pas encore de version corrigée publiée.')
            : t("{withoutFix} faille(s) n'ont pas encore de correctif.", {
                withoutFix: summary.withoutFix,
              })}
      </Typography>
    </Box>
  );

  return (
    <ClickAwayListener onClickAway={() => setOpen(false)}>
      <span>
        <Tooltip
          title={details}
          open={open}
          onOpen={() => setOpen(true)}
          onClose={() => setOpen(false)}
          arrow
        >
          <Chip
            size="small"
            color="error"
            label={dep.openFindings}
            onClick={(e) => {
              e.stopPropagation();
              setOpen((value) => !value);
            }}
            aria-label={t('{openFindings} vulnérabilités ouvertes, voir le détail', {
              openFindings: dep.openFindings,
            })}
          />
        </Tooltip>
      </span>
    </ClickAwayListener>
  );
}
