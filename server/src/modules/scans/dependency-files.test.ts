import { describe, expect, it } from 'vitest';
import { dependencyFileKind, isIgnoredPath, isSafeRelativePath } from './dependency-files.js';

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

  it('ignore les fixtures de test (faux projets jamais déployés)', () => {
    expect(
      dependencyFileKind('e2e/mock-gitlab/fixtures/acme/api-python/requirements.txt'),
    ).toBeNull();
    expect(dependencyFileKind('tests/__fixtures__/package-lock.json')).toBeNull();
    expect(dependencyFileKind('internal/parser/testdata/go.mod')).toBeNull();
    expect(dependencyFileKind('test/Fixtures/composer.lock')).toBeNull();
    // Un dossier de tests ordinaire reste analysé (outillage réellement installé).
    expect(dependencyFileKind('tests/requirements.txt')).toBe('manifest');
    expect(dependencyFileKind('e2e/package-lock.json')).toBe('lockfile');
  });
});

describe('isIgnoredPath', () => {
  it('s’applique aussi aux Dockerfile et fichiers de version', () => {
    expect(isIgnoredPath('e2e/fixtures/acme/api-python/Dockerfile')).toBe(true);
    expect(isIgnoredPath('e2e/fixtures/front/.nvmrc')).toBe(true);
    expect(isIgnoredPath('Dockerfile')).toBe(false);
    // Seuls les dossiers comptent, pas le nom du fichier.
    expect(isIgnoredPath('fixtures')).toBe(false);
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
