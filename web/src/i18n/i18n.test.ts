/**
 * Chaque texte passé à t('…') dans l'interface doit avoir sa traduction anglaise (en.ts),
 * avec les mêmes variables {…}. Lance : npm test -w web
 */
import { describe, expect, it } from 'vitest';
import { en } from './en';
import { t } from './index';

// Sources de l'interface, lues comme du texte par Vite.
const sources = import.meta.glob(['../**/*.{ts,tsx}', '!../**/*.test.ts', '!./**'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Textes littéraux passés en premier argument de t(). */
function keysOf(source: string): string[] {
  const keys: string[] = [];
  for (const m of source.matchAll(/\bt\(\s*(['"])((?:\\.|(?!\1).)*?)\1/gs)) {
    keys.push(m[2]!.replace(/\\(['"\\])/g, '$1'));
  }
  return keys;
}

const variables = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('traductions', () => {
  const keys = new Set(Object.values(sources).flatMap(keysOf));

  it('trouve les textes de l’interface', () => {
    expect(keys.size).toBeGreaterThan(300);
  });

  it('a une traduction anglaise pour chaque texte, avec les mêmes variables', () => {
    const missing = [...keys].filter((key) => !(key in en));
    expect(missing).toEqual([]);
    const wrongVars = [...keys].filter(
      (key) => JSON.stringify(variables(key)) !== JSON.stringify(variables(en[key]!)),
    );
    expect(wrongVars).toEqual([]);
  });

  it('n’a pas de traduction inutilisée', () => {
    expect(Object.keys(en).filter((key) => !keys.has(key))).toEqual([]);
  });

  it('remplace les variables', () => {
    expect(t('Bienvenue {email}.', { email: 'a@b.c' })).toBe('Bienvenue a@b.c.');
  });
});
