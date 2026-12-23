import Typography from '@mui/material/Typography';
import { RouterLink } from '../components/RouterLink';
import { t } from '../i18n';

export function NotFoundPage() {
  return (
    <>
      <Typography variant="h4" component="h1" gutterBottom>
        {t('Page introuvable')}
      </Typography>
      <RouterLink to="/">{t('Retour au tableau de bord')}</RouterLink>
    </>
  );
}
