import { describe, expect, it } from 'vitest';
import { buildCycloneDx } from './sbom.js';

describe('buildCycloneDx', () => {
  const sbom = buildCycloneDx(
    {
      fullName: 'groupe/front',
      commitSha: 'abc123',
      webUrl: 'https://gitlab.example.com/groupe/front',
    },
    [
      {
        ecosystem: 'npm',
        name: 'lodash',
        version: '4.17.15',
        version_spec: null,
        purl: 'pkg:npm/lodash@4.17.15',
        is_direct: true,
        is_dev: false,
        manifest_path: 'package-lock.json',
      },
      {
        ecosystem: 'npm',
        name: 'lodash',
        version: '4.17.15',
        version_spec: null,
        purl: 'pkg:npm/lodash@4.17.15',
        is_direct: true,
        is_dev: false,
        manifest_path: 'apps/package-lock.json',
      },
      {
        ecosystem: 'npm',
        name: 'minimist',
        version: '1.2.5',
        version_spec: null,
        purl: 'pkg:npm/minimist@1.2.5',
        is_direct: true,
        is_dev: true,
        manifest_path: 'package-lock.json',
      },
    ],
    [
      {
        id: 'CVE-2021-23337',
        summary: 'Command Injection in lodash',
        cvss_score: '7.2',
        cvss_vector: 'CVSS:3.1/AV:N/AC:L/PR:H/UI:N/S:U/C:H/I:H/A:H',
        cvss_version: '3.1',
        purl: 'pkg:npm/lodash@4.17.15',
        status: 'open',
        ignore_reason: null,
      },
    ],
  );

  it('produit un document CycloneDX 1.6', () => {
    expect(sbom).toMatchObject({
      bomFormat: 'CycloneDX',
      specVersion: '1.6',
      metadata: { component: { name: 'groupe/front', version: 'abc123' } },
    });
  });

  it('ne crée qu’un composant par purl et marque les dépendances de dev', () => {
    expect(sbom.components).toHaveLength(2);
    expect(sbom.components.find((c) => c.name === 'minimist')).toMatchObject({ scope: 'optional' });
  });

  it('liste les vulnérabilités avec leur score et les composants touchés', () => {
    expect(sbom.vulnerabilities[0]).toMatchObject({
      id: 'CVE-2021-23337',
      ratings: [{ score: 7.2, method: 'CVSSv31' }],
      affects: [{ ref: 'pkg:npm/lodash@4.17.15' }],
    });
  });
});
