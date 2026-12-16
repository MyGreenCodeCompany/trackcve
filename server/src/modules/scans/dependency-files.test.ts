import { describe, expect, it } from 'vitest';
import { dependencyFileKind, isSafeRelativePath } from './dependency-files.js';

describe('dependencyFileKind', () => {
  it.each([
    ['package-lock.json', 'lockfile'],
    ['apps/web/pnpm-lock.yaml', 'lockfile'],
    ['go.mod', 'lockfile'],
    ['package.json', 'manifest'],
    ['backend/requirements-dev.txt', 'manifest'],
    ['requirements/prod.txt', 'manifest'],
    ['src/App/App.csproj', 'manifest'],
    ['pom.xml', 'manifest'],
  ] as const)('%s → %s', (file, kind) => {
    expect(dependencyFileKind(file)).toBe(kind);
  });

  it('ignore les fichiers ordinaires', () => {
    expect(dependencyFileKind('README.md')).toBeNull();
    expect(dependencyFileKind('src/index.ts')).toBeNull();
  });

  it('ignore les dossiers de dépendances installées', () => {
    expect(dependencyFileKind('node_modules/lodash/package.json')).toBeNull();
    expect(dependencyFileKind('app/vendor/foo/composer.json')).toBeNull();
    expect(dependencyFileKind('.venv/lib/requirements.txt')).toBeNull();
  });
});

describe('isSafeRelativePath', () => {
  it('accepte un chemin relatif normal', () => {
    expect(isSafeRelativePath('apps/web/package.json')).toBe(true);
  });
  it('refuse les chemins qui sortent du dossier', () => {
    expect(isSafeRelativePath('../etc/passwd')).toBe(false);
    expect(isSafeRelativePath('a/../../b')).toBe(false);
    expect(isSafeRelativePath('/etc/passwd')).toBe(false);
  });
});
