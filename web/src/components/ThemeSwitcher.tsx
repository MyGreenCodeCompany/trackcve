/**
 * Choix du thème : clair, automatique (comme l'ordinateur) ou sombre.
 * MUI mémorise le choix dans le navigateur (localStorage) : il est gardé d'une visite à l'autre.
 */
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import { useColorScheme } from '@mui/material/styles';
import { AutoModeIcon, DarkModeIcon, LightModeIcon } from './icons';
import { t } from '../i18n';

const MODES = [
  { value: 'light', label: t('Thème clair'), icon: <LightModeIcon fontSize="small" /> },
  {
    value: 'system',
    label: t("Thème automatique (comme l'ordinateur)"),
    icon: <AutoModeIcon fontSize="small" />,
  },
  { value: 'dark', label: t('Thème sombre'), icon: <DarkModeIcon fontSize="small" /> },
] as const;

export function ThemeSwitcher() {
  const { mode, setMode } = useColorScheme();
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      fullWidth
      value={mode ?? 'system'}
      onChange={(_, value: (typeof MODES)[number]['value'] | null) => value && setMode(value)}
      aria-label={t('Thème')}
    >
      {MODES.map((m) => (
        <Tooltip key={m.value} title={m.label}>
          <ToggleButton value={m.value} aria-label={m.label}>
            {m.icon}
          </ToggleButton>
        </Tooltip>
      ))}
    </ToggleButtonGroup>
  );
}
