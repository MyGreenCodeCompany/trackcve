/**
 * Grand bouclier en nuage de particules (page de connexion).
 *
 * Sans bibliothèque 3D : quelques milliers de points placés sur la forme d'un bouclier
 * (contour, contour intérieur, coche, et un remplissage léger), avec une profondeur (z)
 * qui bombe le centre. À chaque image, le nuage tourne doucement sur lui-même, flotte de
 * haut en bas, puis il est projeté en perspective dans un <canvas>.
 *
 * Sous la souris, les particules sont repoussées puis reviennent en place comme sur un
 * ressort ; le bouclier s'incline aussi légèrement vers le pointeur.
 * L'animation se met en pause quand l'onglet est caché, et reste figée si l'utilisateur
 * a demandé à réduire les animations.
 */
import Box from '@mui/material/Box';
import { useColorScheme } from '@mui/material/styles';
import { useEffect, useRef } from 'react';
import { useReducedMotion } from './useReducedMotion';

type Point = [number, number];

interface Particle {
  x: number; // position au repos, repère du bouclier (largeur de -1 à 1)
  y: number;
  z: number;
  ox: number; // décalage dû au pointeur, en pixels écran
  oy: number;
  vx: number; // vitesse de ce décalage
  vy: number;
  size: number;
  phase: number; // pour un léger scintillement
}

const RADIUS = 120; // rayon d'influence du pointeur (px)
const PUSH = 2.4; // force de répulsion
const SPRING = 0.045; // rappel vers la position de repos
const DAMPING = 0.86; // amortissement (1 = jamais)

/** Points d'une courbe de Bézier quadratique ou cubique. */
function bezier(points: Point[], steps: number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let pts = points;
    while (pts.length > 1) {
      pts = pts
        .slice(1)
        .map((p, k) => [
          pts[k]![0] + (p[0] - pts[k]![0]) * t,
          pts[k]![1] + (p[1] - pts[k]![1]) * t,
        ]);
    }
    out.push(pts[0]!);
  }
  return out;
}

/** Contour du bouclier (polygone fermé), largeur de -1 à 1, pointe en bas. */
function shieldOutline(): Point[] {
  const right = [
    ...bezier(
      [
        [0, -1.02],
        [0.55, -1.02],
        [1, -0.82],
      ],
      30,
    ), // bord supérieur, légèrement bombé
    ...bezier(
      [
        [1, -0.82],
        [1, -0.3],
        [1, 0.1],
      ],
      20,
    ), // flanc droit
    ...bezier(
      [
        [1, 0.1],
        [0.98, 0.78],
        [0.42, 1.06],
        [0, 1.28],
      ],
      40,
    ), // jusqu'à la pointe
  ];
  const left = right.map(([x, y]) => [-x, y] as Point).reverse();
  return [...right, ...left];
}

/** Le point est-il dans le polygone ? (algorithme du rayon) */
function inside(polygon: Point[], x: number, y: number): boolean {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) result = !result;
  }
  return result;
}

/** Points répartis régulièrement le long d'une ligne brisée. */
function alongPath(path: Point[], count: number, jitter: number): Point[] {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i]![0], p[1] - path[i]![1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out: Point[] = [];
  for (let n = 0; n < count; n++) {
    let d = (n / count) * total;
    let i = 0;
    while (i < lengths.length - 1 && d > lengths[i]!) d -= lengths[i++]!;
    const [ax, ay] = path[i]!;
    const [bx, by] = path[i + 1]!;
    const t = d / (lengths[i] || 1);
    out.push([
      ax + (bx - ax) * t + (Math.random() - 0.5) * jitter,
      ay + (by - ay) * t + (Math.random() - 0.5) * jitter,
    ]);
  }
  return out;
}

/** Profondeur : le bouclier est bombé au centre, plat sur les bords. */
const bulge = (x: number, y: number) => 0.32 * Math.max(0, 1 - x * x) * (1 - Math.abs(y) * 0.35);

/** Construit le nuage de particules (le nombre dépend de la taille d'affichage). */
function buildParticles(count: number): Particle[] {
  const outline = shieldOutline();
  const inner = outline.map(([x, y]) => [x * 0.8, y * 0.8 + 0.04] as Point);
  const check: Point[] = [
    [-0.42, 0.08],
    [-0.12, 0.38],
    [0.46, -0.26],
  ];
  const points: Point[] = [
    ...alongPath([...outline, outline[0]!], Math.round(count * 0.3), 0.035),
    ...alongPath([...inner, inner[0]!], Math.round(count * 0.17), 0.025),
    ...alongPath(check, Math.round(count * 0.13), 0.06),
  ];
  // Remplissage léger de l'intérieur (tirage au hasard, gardé s'il est dans le bouclier).
  while (points.length < count) {
    const x = Math.random() * 2 - 1;
    const y = Math.random() * 2.3 - 1.02;
    if (inside(outline, x, y)) points.push([x, y]);
  }
  return points.map(([x, y]) => ({
    x,
    y,
    z: bulge(x, y) + (Math.random() - 0.5) * 0.06,
    ox: 0,
    oy: 0,
    vx: 0,
    vy: 0,
    size: 1.2 + Math.random() * 1.6,
    phase: Math.random() * Math.PI * 2,
  }));
}

/**
 * centerX : position horizontale du centre du bouclier, en fraction de la largeur
 * (0.5 = au milieu, 0.25 = à mi-chemin entre le milieu et le bord gauche).
 */
export function ParticleShield({ centerX = 0.5 }: { centerX?: number }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const reducedMotion = useReducedMotion();
  const { mode, systemMode } = useColorScheme();
  const scheme = mode === 'system' ? systemMode : mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;

    const color = getComputedStyle(canvas).color; // couleur principale du thème
    let width = 0;
    let height = 0;
    let scale = 1; // demi-largeur du bouclier en pixels
    let particles: Particle[] = [];
    let pointer: { x: number; y: number } | null = null;
    let tiltX = 0; // inclinaison suivant le pointeur (lissée)
    let tiltY = 0;
    let frame = 0;
    const start = performance.now();

    function layout() {
      ({ width, height } = canvas!.getBoundingClientRect());
      const ratio = window.devicePixelRatio || 1;
      canvas!.width = Math.round(width * ratio);
      canvas!.height = Math.round(height * ratio);
      ctx!.setTransform(ratio, 0, 0, ratio, 0, 0);
      scale = Math.min(width * 0.4, height * 0.34);
      // Plus de points sur un grand écran, sans dépasser 2 600.
      particles = buildParticles(Math.round(Math.min(3200, Math.max(1000, scale * 12))));
      draw(0);
    }

    function draw(t: number) {
      ctx!.clearRect(0, 0, width, height);
      ctx!.fillStyle = color;
      const moving = !reducedMotion;
      // Rotation lente autour de l'axe vertical, plus l'inclinaison vers le pointeur.
      const targetX = pointer ? ((pointer.x - width * centerX) / width) * 0.6 : 0;
      const targetY = pointer ? ((pointer.y - height / 2) / height) * 0.4 : 0;
      tiltX += (targetX - tiltX) * 0.05;
      tiltY += (targetY - tiltY) * 0.05;
      const angle = (moving ? Math.sin(t * 0.45) * 0.32 : 0.18) + tiltX;
      const pitch = (moving ? Math.sin(t * 0.33) * 0.06 : 0) - tiltY;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      // Flottaison : le bouclier monte et descend doucement.
      const floatY = moving ? Math.sin(t * 0.9) * scale * 0.05 : 0;
      const cx = width * centerX;
      const cy = height / 2 - scale * 0.13 + floatY; // centre visuel (la pointe descend plus bas)
      const camera = 3.2; // distance de la caméra (perspective)

      for (const p of particles) {
        // Rotation 3D puis projection en perspective.
        const x1 = p.x * cosA + p.z * sinA;
        const z1 = -p.x * sinA + p.z * cosA;
        const y2 = p.y * cosP - z1 * sinP;
        const z2 = p.y * sinP + z1 * cosP;
        const perspective = camera / (camera - z2);
        let sx = cx + x1 * scale * perspective;
        let sy = cy + y2 * scale * perspective;

        // Répulsion par le pointeur, puis retour en place (ressort amorti).
        if (moving) {
          if (pointer) {
            const dx = sx + p.ox - pointer.x;
            const dy = sy + p.oy - pointer.y;
            const distance = Math.hypot(dx, dy);
            if (distance < RADIUS && distance > 0.1) {
              const force = (1 - distance / RADIUS) ** 2 * PUSH;
              p.vx += (dx / distance) * force;
              p.vy += (dy / distance) * force;
            }
          }
          p.vx = (p.vx - p.ox * SPRING) * DAMPING;
          p.vy = (p.vy - p.oy * SPRING) * DAMPING;
          p.ox += p.vx;
          p.oy += p.vy;
        }
        sx += p.ox;
        sy += p.oy;

        // Les points proches de la caméra sont plus gros et plus lumineux.
        const depth = (z2 + 0.6) / 1.2;
        const twinkle = moving ? 0.85 + 0.15 * Math.sin(t * 2 + p.phase) : 1;
        ctx!.globalAlpha = Math.min(1, (0.45 + 0.55 * depth) * twinkle);
        const size = p.size * perspective;
        ctx!.fillRect(sx - size / 2, sy - size / 2, size, size);
      }
      ctx!.globalAlpha = 1;
    }

    function loop(now: number) {
      draw((now - start) / 1000);
      frame = requestAnimationFrame(loop);
    }

    function updateRunning() {
      const shouldRun = !reducedMotion && document.visibilityState === 'visible';
      if (shouldRun && !frame) frame = requestAnimationFrame(loop);
      if (!shouldRun && frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
    }

    function onMove(event: PointerEvent) {
      const rect = canvas!.getBoundingClientRect();
      pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    }
    function onLeave() {
      pointer = null;
    }

    const resizeObserver = new ResizeObserver(layout);
    resizeObserver.observe(canvas);
    document.addEventListener('visibilitychange', updateRunning);
    if (!reducedMotion) {
      // Écoute sur toute la fenêtre : le bouclier réagit même quand le pointeur
      // passe au-dessus du formulaire voisin.
      window.addEventListener('pointermove', onMove);
      document.addEventListener('pointerleave', onLeave);
    }
    updateRunning();

    return () => {
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', updateRunning);
      window.removeEventListener('pointermove', onMove);
      document.removeEventListener('pointerleave', onLeave);
      cancelAnimationFrame(frame);
    };
  }, [reducedMotion, scheme, centerX]);

  return (
    <Box
      component="canvas"
      ref={canvasRef}
      aria-hidden
      sx={{
        display: 'block',
        width: '100%',
        height: '100%',
        color: 'primary.main',
        // Halo léger derrière le bouclier.
        background: (theme) =>
          `radial-gradient(circle 440px at ${centerX * 100}% 45%, ${theme.vars!.palette.primary.main}1f, transparent)`,
      }}
    />
  );
}
