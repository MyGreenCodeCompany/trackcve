import { describe, expect, it } from 'vitest';
import {
  classifyFinding,
  DEFAULT_THRESHOLDS,
  groupByVulnerability,
  selectPending,
  type AlertLevel,
} from './alert-level.js';

const directProd = { isDirect: true, isDev: false };

describe('classifyFinding', () => {
  it.each([
    [9.8, 'critical'],
    [9.0, 'critical'],
    [8.9, 'high'],
    [7.0, 'high'],
    [6.9, 'low'],
    [0, 'low'],
  ] as const)('score %s → %s', (score, expected) => {
    expect(classifyFinding({ cvssScore: score, ...directProd })).toBe(expected);
  });

  it('place une vulnérabilité sans score dans le récapitulatif', () => {
    expect(classifyFinding({ cvssScore: null, ...directProd })).toBe('high');
  });

  it('rétrograde une dépendance transitive critique au récapitulatif', () => {
    expect(classifyFinding({ cvssScore: 9.8, isDirect: false, isDev: false })).toBe('high');
  });

  it('rétrograde une dépendance de dev critique au récapitulatif', () => {
    expect(classifyFinding({ cvssScore: 9.8, isDirect: true, isDev: true })).toBe('high');
  });

  it('respecte des seuils personnalisés', () => {
    const thresholds = { ...DEFAULT_THRESHOLDS, criticalMinScore: 8, immediateDirectOnly: false };
    expect(classifyFinding({ cvssScore: 8.1, isDirect: false, isDev: true }, thresholds)).toBe(
      'critical',
    );
  });
});

describe('groupByVulnerability', () => {
  it('regroupe les projets touchés par une même CVE', () => {
    const groups = groupByVulnerability([
      {
        vulnerabilityId: 'CVE-1',
        projectName: 'a',
        packageName: 'x',
        version: '1',
        fixedVersion: '2',
      },
      {
        vulnerabilityId: 'CVE-1',
        projectName: 'b',
        packageName: 'x',
        version: '1',
        fixedVersion: '2',
      },
      {
        vulnerabilityId: 'CVE-2',
        projectName: 'a',
        packageName: 'y',
        version: '3',
        fixedVersion: null,
      },
    ]);
    expect(groups.size).toBe(2);
    expect(groups.get('CVE-1')?.map((f) => f.projectName)).toEqual(['a', 'b']);
  });
});

describe('selectPending', () => {
  const finding = (cvssScore: number | null, sentLevels: AlertLevel[] = []) => ({
    cvssScore,
    isDirect: true,
    isDev: false,
    sentLevels,
  });

  it('sélectionne les correspondances jamais notifiées du niveau demandé', () => {
    const findings = [finding(9.8), finding(7.5), finding(3)];
    expect(selectPending(findings, 'critical')).toEqual([findings[0]]);
    expect(selectPending(findings, 'high')).toEqual([findings[1]]);
    expect(selectPending(findings, 'low')).toEqual([findings[2]]);
  });

  it('ne renvoie jamais une correspondance déjà notifiée au même niveau ou plus haut', () => {
    expect(selectPending([finding(9.8, ['critical'])], 'critical')).toEqual([]);
    expect(selectPending([finding(7.5, ['critical'])], 'high')).toEqual([]);
  });

  it('renvoie une correspondance dont le score augmente et change de niveau', () => {
    // Non notée → récap quotidien ; puis notée 9,8 → mail immédiat.
    expect(selectPending([finding(9.8, ['high'])], 'critical')).toHaveLength(1);
    expect(selectPending([finding(8, ['low'])], 'high')).toHaveLength(1);
  });
});

describe('classifyFinding et catalogue KEV', () => {
  it('traite une faille exploitée activement comme critique, quel que soit son score', () => {
    expect(classifyFinding({ cvssScore: 5.3, isDirect: true, isDev: false, isKev: true })).toBe(
      'critical',
    );
    expect(classifyFinding({ cvssScore: null, isDirect: true, isDev: false, isKev: true })).toBe(
      'critical',
    );
  });
  it('respecte la règle « dépendances directes de production seulement »', () => {
    expect(classifyFinding({ cvssScore: 5.3, isDirect: false, isDev: false, isKev: true })).toBe(
      'high',
    );
  });
});
