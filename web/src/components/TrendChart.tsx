/**
 * Graphique d'évolution des CVE ouvertes, en aires empilées par gravité.
 * SVG fait main (pas de bibliothèque de graphiques) : axes, survol et légende.
 */
import Box from '@mui/material/Box';
import Paper from '@mui/material/Paper';
import Stack from '@mui/material/Stack';
import { useTheme } from '@mui/material/styles';
import Typography from '@mui/material/Typography';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { HistoryPoint } from '../api/client';
import { useReducedMotion } from './useReducedMotion';
import { locale, t } from '../i18n';

const HEIGHT = 240;
const MARGIN = { top: 12, right: 12, bottom: 28, left: 36 };
const dayFormat = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' });
const longDayFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'full' });

/** Séries empilées de bas en haut : les critiques forment la base. */
const SERIES = [
  { key: 'critical', label: t('Critiques (≥ 9)'), color: 'error' },
  { key: 'high', label: t('Élevées (7 à 9)'), color: 'warning' },
  { key: 'other', label: t('Autres'), color: 'info' },
] as const;

/** Graduations « rondes » pour l'axe vertical (0, 5, 10… ou 0, 20, 40…). */
function niceTicks(max: number): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough) ?? rough;
  const ticks = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(v);
  if (ticks.at(-1)! < max) ticks.push(ticks.at(-1)! + step);
  return ticks;
}

const parseDay = (date: string) => new Date(`${date}T12:00:00`);

export function TrendChart({ points }: { points: HistoryPoint[] }) {
  const theme = useTheme();
  const reducedMotion = useReducedMotion();
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(reducedMotion);

  // Le SVG prend la largeur de son conteneur (recalculée au redimensionnement).
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry!.contentRect.width));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);

  // Animation d'entrée : les aires se dévoilent de gauche à droite.
  useEffect(() => {
    if (reducedMotion || width === 0) return;
    const frame = requestAnimationFrame(() => setRevealed(true));
    return () => cancelAnimationFrame(frame);
  }, [reducedMotion, width]);

  const innerWidth = Math.max(0, width - MARGIN.left - MARGIN.right);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const totals = points.map((p) => p.critical + p.high + p.other);
  const ticks = niceTicks(Math.max(0, ...totals));
  const maxY = ticks.at(-1)!;
  const x = (i: number) =>
    MARGIN.left + (points.length > 1 ? (i / (points.length - 1)) * innerWidth : 0);
  const y = (value: number) => MARGIN.top + innerHeight - (value / maxY) * innerHeight;

  // Pour chaque série : sa base (somme des séries du dessous) et son sommet.
  const areas = SERIES.map((serie, index) => {
    const below = SERIES.slice(0, index);
    const base = points.map((p) => below.reduce((sum, b) => sum + p[b.key], 0));
    const top = points.map((p, i) => base[i]! + p[serie.key]);
    const line = top.map((v, i) => `${i ? 'L' : 'M'}${x(i)},${y(v)}`).join('');
    const back = base
      .map((v, i) => `L${x(i)},${y(v)}`)
      .reverse()
      .join('');
    return { ...serie, path: `${line}${back}Z`, line };
  });

  // Une étiquette de date tous les ~90 px.
  const labelEvery = Math.max(1, Math.ceil(points.length / Math.max(1, innerWidth / 90)));

  function onPointerMove(event: PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left - MARGIN.left) / innerWidth;
    const index = Math.round(ratio * (points.length - 1));
    setHover(Math.min(points.length - 1, Math.max(0, index)));
  }

  const hovered = hover === null ? null : points[hover];

  return (
    <Box>
      <Box ref={boxRef} sx={{ position: 'relative', height: HEIGHT }}>
        {width > 0 && (
          <svg
            width={width}
            height={HEIGHT}
            role="img"
            aria-label={t('Évolution du nombre de CVE ouvertes par gravité')}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setHover(null)}
            style={{ display: 'block', touchAction: 'pan-y' }}
          >
            <defs>
              <clipPath id="trend-reveal">
                <rect
                  x={0}
                  y={0}
                  height={HEIGHT}
                  width={revealed ? width : 0}
                  style={{ transition: reducedMotion ? 'none' : 'width 1s ease-out' }}
                />
              </clipPath>
            </defs>

            {/* Grille horizontale et graduations */}
            {ticks.map((tick) => (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={width - MARGIN.right}
                  y1={y(tick)}
                  y2={y(tick)}
                  stroke={theme.vars!.palette.divider}
                />
                <text
                  x={MARGIN.left - 8}
                  y={y(tick)}
                  textAnchor="end"
                  dominantBaseline="middle"
                  fontSize={11}
                  fill={theme.vars!.palette.text.secondary}
                >
                  {tick}
                </text>
              </g>
            ))}
            {points.map(
              (p, i) =>
                i % labelEvery === 0 && (
                  <text
                    key={p.date}
                    x={x(i)}
                    y={HEIGHT - 8}
                    textAnchor="middle"
                    fontSize={11}
                    fill={theme.vars!.palette.text.secondary}
                  >
                    {dayFormat.format(parseDay(p.date))}
                  </text>
                ),
            )}

            {/* Aires empilées */}
            <g clipPath="url(#trend-reveal)">
              {areas.map((area) => (
                <g key={area.key}>
                  <path
                    d={area.path}
                    fill={theme.vars!.palette[area.color].main}
                    fillOpacity={0.22}
                  />
                  <path
                    d={area.line}
                    fill="none"
                    stroke={theme.vars!.palette[area.color].main}
                    strokeWidth={1.75}
                    strokeLinejoin="round"
                  />
                </g>
              ))}
            </g>

            {/* Repère du survol */}
            {hover !== null && (
              <g>
                <line
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={MARGIN.top}
                  y2={MARGIN.top + innerHeight}
                  stroke={theme.vars!.palette.text.secondary}
                  strokeDasharray="3 3"
                />
                <circle
                  cx={x(hover)}
                  cy={y(totals[hover]!)}
                  r={4}
                  fill={theme.vars!.palette.background.paper}
                  stroke={theme.vars!.palette.text.primary}
                  strokeWidth={1.5}
                />
              </g>
            )}
          </svg>
        )}

        {hovered && hover !== null && (
          <Paper
            elevation={4}
            sx={{
              position: 'absolute',
              top: MARGIN.top,
              // L'infobulle passe à gauche du repère sur la moitié droite du graphique.
              ...(x(hover) > width / 2
                ? { right: width - x(hover) + 12 }
                : { left: x(hover) + 12 }),
              px: 1.5,
              py: 1,
              pointerEvents: 'none',
              minWidth: 170,
            }}
          >
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
              {longDayFormat.format(parseDay(hovered.date))}
            </Typography>
            <Typography variant="subtitle2">
              {t('{count} CVE ouvertes', { count: totals[hover] ?? 0 })}
            </Typography>
            {[...SERIES].reverse().map((serie) => (
              <Stack key={serie.key} direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                <Box
                  sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: `${serie.color}.main` }}
                />
                <Typography variant="caption" sx={{ flex: 1 }}>
                  {serie.label}
                </Typography>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  {hovered[serie.key]}
                </Typography>
              </Stack>
            ))}
          </Paper>
        )}
      </Box>

      {/* Légende */}
      <Stack direction="row" spacing={2} sx={{ mt: 1, flexWrap: 'wrap', justifyContent: 'center' }}>
        {SERIES.map((serie) => (
          <Stack key={serie.key} direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
            <Box
              sx={{ width: 10, height: 10, borderRadius: 0.5, bgcolor: `${serie.color}.main` }}
            />
            <Typography variant="caption" color="text.secondary">
              {serie.label}
            </Typography>
          </Stack>
        ))}
      </Stack>
    </Box>
  );
}
