/**
 * Animation de fond des en-têtes : une vague de chiffres binaires (0 et 1) qui ondule
 * en continu. Les chiffres s'écartent du pointeur de la souris puis reviennent en place.
 *
 * Sans bibliothèque : une grille de caractères dessinée dans un <canvas> à chaque image
 * (requestAnimationFrame). Seuls les chiffres proches de la crête de la vague sont visibles.
 * L'animation se met en pause quand l'en-tête n'est pas à l'écran ou que l'onglet est caché,
 * et reste figée si l'utilisateur a demandé à réduire les animations.
 */
import Box from '@mui/material/Box';
import { useColorScheme } from '@mui/material/styles';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from './useReducedMotion';

const CELL_X = 13; // largeur d'une colonne de chiffres, en pixels
const CELL_Y = 15; // hauteur d'une ligne
const FONT = '600 11px ui-monospace, SFMono-Regular, Menlo, monospace';
const BAND = 26; // demi-épaisseur de la vague (les chiffres plus loin sont invisibles)
const RADIUS = 90; // rayon d'influence du pointeur
const PUSH = 26; // déplacement maximal d'un chiffre sous le pointeur
const FLIP_RATE = 0.004; // probabilité qu'un chiffre bascule (0 ↔ 1) à chaque image

interface Glyph {
  col: number;
  row: number;
  bit: '0' | '1';
  dx: number; // décalage dû au pointeur (lissé)
  dy: number;
}

const randomBit = (): '0' | '1' => (Math.random() < 0.5 ? '0' : '1');

export function BinaryWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  // Mode clair ou sombre effectif : on relit la couleur du thème quand il change.
  const { mode, systemMode } = useColorScheme();
  const scheme = mode === 'system' ? systemMode : mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    const parent = canvas?.parentElement;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !parent || !ctx) return;

    const color = getComputedStyle(canvas).color; // couleur principale du thème
    let width = 0;
    let height = 0;
    let glyphs: Glyph[] = [];
    let pointer: { x: number; y: number } | null = null;
    let frame = 0;
    let visible = true;
    const start = performance.now();

    /** Recrée la grille à la taille du parent (et à la densité de l'écran). */
    function layout() {
      ({ width, height } = parent!.getBoundingClientRect());
      const ratio = window.devicePixelRatio || 1;
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      glyphs = [];
      for (let row = 0; row * CELL_Y < height + CELL_Y; row++) {
        for (let col = 0; col * CELL_X < width + CELL_X; col++) {
          glyphs.push({ col, row, bit: randomBit(), dx: 0, dy: 0 });
        }
      }
      draw(reducedMotion ? 0 : (performance.now() - start) / 1000);
    }

    /** Hauteur de la crête de la vague pour une abscisse x, à l'instant t (secondes). */
    function crest(x: number, t: number): number {
      return (
        height * 0.55 +
        Math.sin(x * 0.012 + t * 0.9) * height * 0.18 +
        Math.sin(x * 0.027 - t * 1.3) * height * 0.08
      );
    }

    function draw(t: number) {
      ctx!.clearRect(0, 0, width, height);
      ctx!.font = FONT;
      ctx!.textAlign = 'center';
      ctx!.textBaseline = 'middle';
      ctx!.fillStyle = color;
      for (const g of glyphs) {
        const x = g.col * CELL_X + CELL_X / 2;
        const y = g.row * CELL_Y + CELL_Y / 2;

        // Écartement par le pointeur : chaque chiffre tend vers sa cible, en douceur.
        let tx = 0;
        let ty = 0;
        if (pointer) {
          const vx = x - pointer.x;
          const vy = y - pointer.y;
          const distance = Math.hypot(vx, vy);
          if (distance > 0 && distance < RADIUS) {
            const force = (1 - distance / RADIUS) ** 2 * PUSH;
            tx = (vx / distance) * force;
            ty = (vy / distance) * force;
          }
        }
        g.dx += (tx - g.dx) * 0.15;
        g.dy += (ty - g.dy) * 0.15;
        if (!reducedMotion && Math.random() < FLIP_RATE) g.bit = randomBit();

        // Opacité : forte sur la crête, nulle loin de la vague (courbe en cloche).
        const distanceToCrest = (y - crest(x, t)) / BAND;
        const wave = Math.exp(-distanceToCrest * distanceToCrest);
        const nudged = Math.min(1, Math.hypot(g.dx, g.dy) / PUSH);
        const alpha = 0.06 + 0.6 * wave + 0.3 * nudged;
        if (alpha < 0.08) continue;
        ctx!.globalAlpha = Math.min(1, alpha);
        ctx!.fillText(g.bit, x + g.dx, y + g.dy);
      }
      ctx!.globalAlpha = 1;
    }

    function loop(now: number) {
      draw((now - start) / 1000);
      frame = requestAnimationFrame(loop);
    }

    /** Lance ou arrête la boucle selon la visibilité (pas de calcul inutile). */
    function updateRunning() {
      const shouldRun = !reducedMotion && visible && document.visibilityState === 'visible';
      if (shouldRun && !frame) frame = requestAnimationFrame(loop);
      if (!shouldRun && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    function onMove(event: PointerEvent) {
      const rect = parent!.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    function onLeave() {
      pointer = null;
    }

    const resizeObserver = new ResizeObserver(layout);
    resizeObserver.observe(parent);
    const intersectionObserver = new IntersectionObserver(([entry]) => {
      visible = entry!.isIntersecting;
      updateRunning();
    });
    intersectionObserver.observe(parent);
    document.addEventListener('visibilitychange', updateRunning);
    if (!reducedMotion) {
      parent.addEventListener('pointermove', onMove);
      parent.addEventListener('pointerleave', onLeave);
    }
    updateRunning();

    return () => {
      resizeObserver.disconnect();
      intersectionObserver.disconnect();
      document.removeEventListener('visibilitychange', updateRunning);
      parent.removeEventListener('pointermove', onMove);
      parent.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frame);
    };
  }, [reducedMotion, scheme]);

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      aria-hidden
      sx={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        color: 'primary.main',
        // Fondu sur les bords : la vague s'efface vers la gauche (sous le titre) et en bas.
        maskImage:
          'linear-gradient(to right, rgba(0,0,0,0.25), #000 45%), linear-gradient(to bottom, #000 60%, transparent)',
        maskComposite: 'intersect',
      }}
    />
  );
}
