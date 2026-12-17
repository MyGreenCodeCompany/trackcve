/**
 * En-tête d'écran : titre, sous-titre facultatif et actions à droite,
 * sur un fond animé (vague de chiffres binaires, voir BinaryWave).
 * Le lien de retour éventuel (`back`) est rendu dans l'en-tête : posé avant,
 * il serait recouvert par la marge négative de l'en-tête et ne recevrait
 * plus les clics.
 */
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';
import { BinaryWave } from './BinaryWave';

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
}: {
  title: ReactNode;
  back?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Box
      sx={{
        position: 'relative',
        // L'animation déborde jusqu'aux bords de la zone de contenu (pas de cadre).
        mx: { xs: -2, sm: -3, lg: -4 },
        mt: { xs: -2, sm: -3, lg: -4 },
        px: { xs: 2, sm: 3, lg: 4 },
        pt: { xs: 3, sm: 4, lg: 5 },
        pb: { xs: 3, sm: 4 },
        mb: 2,
        overflow: 'hidden',
      }}
    >
      <BinaryWave />
      {/* Le contenu passe au-dessus du canvas. */}
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        spacing={2}
        sx={{
          position: 'relative',
          justifyContent: 'space-between',
          alignItems: { sm: 'flex-start' },
        }}
      >
        <Box>
          {back && <Box sx={{ mb: 1 }}>{back}</Box>}
          <Typography variant="h4" component="h1">
            {title}
          </Typography>
          {subtitle && (
            <Typography color="text.secondary" sx={{ mt: 0.5 }}>
              {subtitle}
            </Typography>
          )}
        </Box>
        {actions && (
          <Stack
            direction="row"
            useFlexGap
            // Boutons jamais rétrécis : ils passent à la ligne s'il manque de place.
            sx={{
              flexWrap: 'wrap',
              gap: 1,
              justifyContent: { sm: 'flex-end' },
              '& > *': { flexShrink: 0 },
            }}
          >
            {actions}
          </Stack>
        )}
      </Stack>
    </Box>
  );
}
