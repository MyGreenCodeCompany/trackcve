/** Couleurs partagées par plusieurs composants. */
import type { SecurityGrade } from '../api/client';

/** Couleur de chaque note : du vert (A) au rouge (E). */
export const GRADE_COLORS: Record<SecurityGrade, string> = {
  A: '#2e7d32',
  B: '#689f38',
  C: '#f9a825',
  D: '#ef6c00',
  E: '#c62828',
};
