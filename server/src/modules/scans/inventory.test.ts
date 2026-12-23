import { describe, expect, it } from 'vitest';
import { buildPurl } from './purl.js';
import { buildInventory, mainEcosystem } from './scan.service.js';

describe('buildInventory', () => {
  const files = new Map([
    ['package-lock.json', '{}'],
    [
      'package.json',
      JSON.stringify({
        dependencies: { express: '4.17.1' },
        devDependencies: { minimist: '1.2.5' },
      }),
    ],
  ]);

  it('distingue dépendances directes, transitives et de dev', () => {
    const inventory = buildInventory(
      {
        path: 'package-lock.json',
        packages: [
          {
            name: 'express',
            version: '4.17.1',
            ecosystem: 'npm',
            purl: 'pkg:npm/express@4.17.1',
            groups: [],
          },
          { name: 'qs', version: '6.7.0', ecosystem: 'npm', purl: null, groups: [] },
          { name: 'qs', version: '6.7.0', ecosystem: 'npm', purl: null, groups: [] },
          { name: 'minimist', version: '1.2.5', ecosystem: 'npm', purl: null, groups: ['dev'] },
        ],
      },
      files,
    );
    expect(inventory).toHaveLength(3); // le doublon de qs est retiré
    expect(inventory.find((d) => d.name === 'express')).toMatchObject({
      isDirect: true,
      isDev: false,
    });
    expect(inventory.find((d) => d.name === 'qs')).toMatchObject({
      isDirect: false,
      isDev: false,
      purl: 'pkg:npm/qs@6.7.0',
    });
    expect(inventory.find((d) => d.name === 'minimist')).toMatchObject({
      isDirect: true,
      isDev: true,
    });
  });

  it('garde la contrainte quand la version exacte est inconnue', () => {
    const [dep] = buildInventory(
      {
        path: 'requirements.txt',
        packages: [{ name: 'django', version: '', ecosystem: 'PyPI', purl: null, groups: [] }],
      },
      new Map([['requirements.txt', 'django>=3.2,<4\n']]),
    );
    expect(dep).toMatchObject({ version: null, versionSpec: '>=3.2,<4', isDirect: true });
  });

  it('considère comme directes les dépendances sans manifeste lisible', () => {
    const [dep] = buildInventory(
      {
        path: 'gradle.lockfile',
        packages: [{ name: 'a:b', version: '1', ecosystem: 'Maven', purl: null, groups: [] }],
      },
      new Map(),
    );
    expect(dep!.isDirect).toBe(true);
  });
});

describe('buildPurl', () => {
  it('suit la spécification purl', () => {
    expect(buildPurl('npm', '@types/node', '26.0.0')).toBe('pkg:npm/@types/node@26.0.0');
    expect(buildPurl('Maven', 'org.apache.logging.log4j:log4j-core', '2.14.1')).toBe(
      'pkg:maven/org.apache.logging.log4j/log4j-core@2.14.1',
    );
    expect(buildPurl('PyPI', 'django', null)).toBe('pkg:pypi/django');
  });
});

describe('mainEcosystem', () => {
  it('retient l’écosystème le plus représenté (paquets système d’une image)', () => {
    const inventory = [
      { ecosystem: 'PyPI' },
      { ecosystem: 'Debian:12' },
      { ecosystem: 'Debian:12' },
      { ecosystem: 'PyPI' },
      { ecosystem: 'Debian:12' },
    ];
    expect(mainEcosystem(inventory)).toBe('Debian:12');
    expect(mainEcosystem([])).toBeNull();
  });
});
