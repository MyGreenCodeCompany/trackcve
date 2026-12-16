/** Choix de la langue de l'interface (français / anglais), mémorisé dans le navigateur. */
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { lang, LANGS, setLang, t, type Lang } from '../i18n';

const NAMES: Record<Lang, string> = { fr: 'Français', en: 'English' };

export function LanguageSwitcher({ fullWidth = true }: { fullWidth?: boolean }) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      fullWidth={fullWidth}
      value={lang}
      onChange={(_, value: Lang | null) => value && value !== lang && setLang(value)}
      aria-label={t('Langue')}
    >
      {LANGS.map((code) => (
        <ToggleButton key={code} value={code} aria-label={NAMES[code]} sx={{ fontWeight: 700 }}>
          {code.toUpperCase()}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
