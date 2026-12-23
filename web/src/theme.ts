/**
 * Thème Material UI de TrackCVE.
 * Mode clair et mode sombre : l'interface suit le réglage du système.
 * Libellés des composants (pagination, tableaux…) dans la langue de l'interface.
 */
import { createTheme } from '@mui/material/styles';
import { enUS, frFR } from '@mui/material/locale';
import { lang } from './i18n';

export const theme = createTheme(
  {
    cssVariables: { colorSchemeSelector: 'class' },
    colorSchemes: {
      light: {
        palette: {
          primary: { main: '#3949ab' },
          secondary: { main: '#00897b' },
          background: { default: '#f4f6fb', paper: '#ffffff' },
        },
      },
      dark: {
        palette: {
          primary: { main: '#8c9eff' },
          secondary: { main: '#4db6ac' },
          background: { default: '#0f1220', paper: '#171b2e' },
        },
      },
    },
    shape: { borderRadius: 10 },
    typography: {
      fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
      h4: { fontWeight: 700 },
      h5: { fontWeight: 700 },
      h6: { fontWeight: 600 },
      button: { textTransform: 'none', fontWeight: 600 },
    },
    components: {
      MuiPaper: { defaultProps: { elevation: 0 } },
      MuiCard: {
        styleOverrides: {
          root: ({ theme }) => ({ border: `1px solid ${theme.vars.palette.divider}` }),
        },
      },
      MuiButton: { defaultProps: { disableElevation: true } },
      MuiTextField: { defaultProps: { size: 'small' } },
      MuiSelect: { defaultProps: { size: 'small' } },
      MuiChip: { styleOverrides: { root: { fontWeight: 600 } } },
    },
  },
  lang === 'en' ? enUS : frFR,
);
