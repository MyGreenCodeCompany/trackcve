import useMediaQuery from '@mui/material/useMediaQuery';

/** Vrai si l'utilisateur a demandé à réduire les animations. */
export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)', { noSsr: true });
}
