import { describe, expect, it } from 'vitest';
import { buildIssue } from '../findings/issue.service.js';
import { cveOf } from './exploitation.service.js';
import { packageHealth, runtimeStatus } from './health.views.js';
import { summarizeDepsDev, summarizePackagist } from './package-health.service.js';

describe('cveOf', () => {
  it('prend l’identifiant CVE, sinon le premier alias CVE', () => {
    expect(cveOf('CVE-2024-1', [])).toBe('CVE-2024-1');
    expect(cveOf('GHSA-x', ['PYSEC-1', 'CVE-2024-2'])).toBe('CVE-2024-2');
    expect(cveOf('GHSA-y', [])).toBeNull();
  });
});

describe('summarizeDepsDev', () => {
  it('lit la version par défaut, la dépréciation et la publication la plus récente', () => {
    expect(
      summarizeDepsDev({
        versions: [
          {
            versionKey: { version: '2.88.2' },
            publishedAt: '2020-02-11T00:00:00Z',
            isDefault: true,
            isDeprecated: true,
            deprecatedReason: 'request has been deprecated',
          },
          { versionKey: { version: '3.0.0-beta' }, publishedAt: '2021-01-01T00:00:00Z' },
        ],
      }),
    ).toEqual({
      latestVersion: '2.88.2',
      latestPublishedAt: '2021-01-01T00:00:00Z',
      isDeprecated: true,
      deprecatedReason: 'request has been deprecated',
    });
  });
});

describe('summarizePackagist', () => {
  it('signale un paquet abandonné et son remplaçant', () => {
    const health = summarizePackagist(
      {
        packages: {
          'swiftmailer/swiftmailer': [
            { version: 'v6.3.0', time: '2021-10-18T15:26:12+00:00', abandoned: 'symfony/mailer' },
          ],
        },
      },
      'swiftmailer/swiftmailer',
    );
    expect(health).toMatchObject({ latestVersion: '6.3.0', isDeprecated: true });
    expect(health?.deprecatedReason).toContain('symfony/mailer');
  });
});

describe('packageHealth', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  const base = { is_deprecated: false, deprecated_reason: null, latest_version: '1.0.0' };
  it('signale un paquet sans nouvelle version depuis plus de 24 mois', () => {
    expect(
      packageHealth({ ...base, latest_published_at: new Date('2024-06-01') }, 24, now)?.status,
    ).toBe('stale');
    expect(
      packageHealth({ ...base, latest_published_at: new Date('2025-06-01') }, 24, now),
    ).toBeNull();
  });
  it('donne la priorité à la dépréciation', () => {
    expect(
      packageHealth(
        { ...base, is_deprecated: true, latest_published_at: new Date('2026-01-01') },
        24,
        now,
      )?.status,
    ).toBe('deprecated');
  });
});

describe('runtimeStatus', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  it('distingue fin de support passée, proche et lointaine', () => {
    expect(runtimeStatus({ is_eol: true, eol_from: '2025-04-30' }, now)).toBe('eol');
    expect(runtimeStatus({ is_eol: false, eol_from: '2027-03-01' }, now)).toBe('soon');
    expect(runtimeStatus({ is_eol: false, eol_from: '2029-04-30' }, now)).toBe('ok');
    expect(runtimeStatus(undefined, now)).toBe('unknown');
  });
});

describe('buildIssue', () => {
  it('liste les dépendances touchées et la version corrigée', () => {
    const issue = buildIssue(
      {
        kind: 'project',
        vulnerability_id: 'CVE-2023-4863',
        aliases: ['GHSA-j7hp-h8jx-5ppr'],
        summary: 'libwebp: OOB write',
        cvss_score: '8.8',
        epss_score: '0.99909',
        kev_added_at: new Date('2023-09-13T00:00:00Z'),
        references: [],
        repository_id: 1,
        external_id: '42',
        full_name: 'acme/app',
        connection_id: 1,
        issue_url: null,
      },
      [
        {
          name: 'pillow',
          version: '9.5.0',
          fixed_version: '10.0.1',
          manifest_path: 'requirements.txt',
          is_direct: true,
          is_dev: false,
        },
      ],
      'https://trackcve.example',
    );
    expect(issue.title).toBe('Sécurité : CVE-2023-4863 dans pillow');
    expect(issue.description).toContain('| pillow | 9.5.0 | 10.0.1 | requirements.txt | directe |');
    expect(issue.description).toContain('Exploitée activement');
    expect(issue.description).toContain('EPSS) : 99.9 %');
    expect(issue.description).toContain('- [ ] Mettre à jour pillow en 10.0.1 ou plus');
  });
});
