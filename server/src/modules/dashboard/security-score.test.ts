import { describe, expect, it } from 'vitest';
import {
  compareWorstFirst,
  computeSecurityScore,
  gradeFor,
  type OpenVulnerability,
} from './security-score.js';

/** Crée une vulnérabilité directe de production avec le score donné. */
function vuln(id: string, cvssScore: number | null, extra: Partial<OpenVulnerability> = {}) {
  return { vulnerabilityId: id, cvssScore, isDirect: true, isDev: false, ...extra };
}

describe('computeSecurityScore', () => {
  it('donne 100 (A) à un projet sans vulnérabilité', () => {
    expect(computeSecurityScore([])).toMatchObject({ score: 100, grade: 'A' });
  });

  it('retire 10 points pour une vulnérabilité élevée', () => {
    expect(computeSecurityScore([vuln('CVE-1', 7.5)])).toMatchObject({ score: 90, grade: 'A' });
  });

  it('cumule les pénalités (2 élevées + 3 moyennes = 71, C)', () => {
    const result = computeSecurityScore([
      vuln('H1', 8),
      vuln('H2', 7),
      vuln('M1', 5),
      vuln('M2', 5),
      vuln('M3', 4),
    ]);
    expect(result).toMatchObject({ score: 71, grade: 'C' });
    expect(result.counts).toMatchObject({ high: 2, medium: 3 });
  });

  it('plafonne à 49 un projet avec une critique directe', () => {
    expect(computeSecurityScore([vuln('C1', 9.8)])).toMatchObject({ score: 49, grade: 'D' });
  });

  it('compte une dépendance de dev pour moitié, sans plafond', () => {
    expect(computeSecurityScore([vuln('C1', 9.8, { isDev: true })])).toMatchObject({
      score: 88,
      grade: 'B',
    });
  });

  it('ne compte qu’une fois une même CVE présente dans plusieurs fichiers', () => {
    const result = computeSecurityScore([
      vuln('CVE-1', 7.5, { isDirect: false }),
      vuln('CVE-1', 7.5),
    ]);
    expect(result.score).toBe(90);
    expect(result.counts.high).toBe(1);
  });

  it('ne descend pas sous 0', () => {
    const many = Array.from({ length: 10 }, (_, i) => vuln(`C${i}`, 10));
    expect(computeSecurityScore(many)).toMatchObject({ score: 0, grade: 'E' });
  });

  it('pénalise une vulnérabilité non notée de 5 points', () => {
    expect(computeSecurityScore([vuln('U1', null)]).score).toBe(95);
  });
});

describe('gradeFor', () => {
  it.each([
    [100, 'A'],
    [90, 'A'],
    [89, 'B'],
    [75, 'B'],
    [74, 'C'],
    [50, 'C'],
    [49, 'D'],
    [25, 'D'],
    [24, 'E'],
    [0, 'E'],
  ] as const)('%s → %s', (score, grade) => {
    expect(gradeFor(score)).toBe(grade);
  });
});

describe('compareWorstFirst', () => {
  it('place la note la plus basse en premier, puis le plus de critiques', () => {
    const a = computeSecurityScore([vuln('C1', 9.5)]); // 49
    const b = computeSecurityScore([vuln('H1', 8)]); // 90
    const c = { ...a, counts: { ...a.counts, critical: 3 } };
    expect([b, a, c].sort(compareWorstFirst)).toEqual([c, a, b]);
  });
});

describe('computeSecurityScore et catalogue KEV', () => {
  it('pénalise une faille exploitée comme une critique et la compte à part', () => {
    const result = computeSecurityScore([
      { vulnerabilityId: 'K1', cvssScore: 5.0, isDirect: true, isDev: false, isKev: true },
    ]);
    expect(result).toMatchObject({ score: 49, grade: 'D', exploited: 1 });
    expect(result.counts.medium).toBe(1);
  });
});
