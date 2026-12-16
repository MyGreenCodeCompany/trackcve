import { describe, expect, it } from 'vitest';
import { parseOsvScannerOutput } from './osv-scanner.js';

describe('parseOsvScannerOutput', () => {
  it('rend les chemins relatifs et conserve les groupes', () => {
    const files = parseOsvScannerOutput(
      {
        results: [
          {
            source: { path: '/tmp/scan/front/package-lock.json', type: 'lockfile' },
            packages: [
              {
                package: {
                  name: 'lodash',
                  version: '4.17.15',
                  ecosystem: 'npm',
                  purl: 'pkg:npm/lodash@4.17.15',
                },
              },
              {
                package: { name: 'minimist', version: '1.2.5', ecosystem: 'npm' },
                dependency_groups: ['dev'],
              },
            ],
          },
          {
            source: { path: '/tmp/scan/requirements.txt', type: 'lockfile' },
            packages: [{ package: { name: 'flask', ecosystem: 'PyPI' } }],
          },
        ],
      },
      '/tmp/scan',
    );
    expect(files[0]!.path).toBe('front/package-lock.json');
    expect(files[0]!.packages[1]).toEqual({
      name: 'minimist',
      version: '1.2.5',
      ecosystem: 'npm',
      purl: null,
      groups: ['dev'],
    });
    expect(files[1]!.packages[0]!.version).toBe('');
  });

  it('accepte une sortie vide', () => {
    expect(parseOsvScannerOutput({}, '/tmp')).toEqual([]);
  });
});
