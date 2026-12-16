/**
 * Petites animations, sans bibliothèque supplémentaire : on utilise les transitions
 * fournies par Material UI (Fade, Grow…) et requestAnimationFrame pour le compteur.
 * Elles reprennent l'esprit d'Animate UI (apparition en fondu, cascade, compteur animé).
 *
 * Toutes respectent le réglage « réduire les animations » du système.
 */
import Fade from '@mui/material/Fade';
import Grow from '@mui/material/Grow';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { useReducedMotion } from './useReducedMotion';
import { locale } from '../i18n';

/** Apparition d'une page en fondu. */
export function PageTransition({ children }: { children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <Fade in appear={!reduce} timeout={300}>
      <div>{children}</div>
    </Fade>
  );
}

/**
 * Apparition « en cascade » : chaque élément grandit légèrement, avec un décalage
 * selon sa position (`index`) dans la liste.
 */
export function StaggerItem({ index, children }: { index: number; children: ReactElement }) {
  const reduce = useReducedMotion();
  return (
    <Grow
      in
      appear={!reduce}
      timeout={350}
      style={{ transformOrigin: '0 0 0', transitionDelay: reduce ? '0ms' : `${index * 70}ms` }}
    >
      {children}
    </Grow>
  );
}

/** Nombre qui « compte » jusqu'à sa valeur, en 0,8 seconde. */
export function CountUp({ value }: { value: number }) {
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(0);

  useEffect(() => {
    if (reduce) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const progress = Math.min((now - start) / 800, 1);
      const eased = 1 - (1 - progress) ** 3; // ralentit en arrivant
      setShown(Math.round(value * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, reduce]);

  return <>{(reduce ? value : shown).toLocaleString(locale)}</>;
}
