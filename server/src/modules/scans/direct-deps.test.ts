import { describe, expect, it } from 'vitest';
import {
  declaredDependenciesFor,
  normalizeName,
  parseCargoToml,
  parseGemfileLock,
  parseGoMod,
  parsePomXml,
  parsePythonToml,
  parseRequirementsTxt,
} from './direct-deps.js';

describe('normalizeName', () => {
  it('rapproche les écritures équivalentes', () => {
    expect(normalizeName('Django_REST.framework')).toBe('django-rest-framework');
  });
});

describe('declaredDependenciesFor', () => {
  it('lit le package.json à côté du lockfile, et ceux des workspaces', () => {
    const files = new Map([
      ['package-lock.json', '{}'],
      [
        'package.json',
        JSON.stringify({ dependencies: { express: '^5.0.0' }, devDependencies: { vitest: '^5' } }),
      ],
      ['packages/ui/package.json', JSON.stringify({ dependencies: { react: '^19' } })],
      ['other/package.json', '{}'],
    ]);
    const declared = declaredDependenciesFor('package-lock.json', files)!;
    expect(declared.get('express')).toEqual({ dev: false, spec: '^5.0.0' });
    expect(declared.get('vitest')?.dev).toBe(true);
    expect(declared.has('react')).toBe(true);
  });

  it("renvoie null quand le manifeste n'est pas disponible", () => {
    expect(declaredDependenciesFor('yarn.lock', new Map([['yarn.lock', '']]))).toBeNull();
    expect(declaredDependenciesFor('gradle.lockfile', new Map())).toBeNull();
  });

  it('lit composer.json en ignorant php et les extensions', () => {
    const files = new Map([
      ['api/composer.lock', '{}'],
      [
        'api/composer.json',
        JSON.stringify({ require: { php: '>=8.3', 'ext-json': '*', 'symfony/http-kernel': '^7' } }),
      ],
    ]);
    const declared = declaredDependenciesFor('api/composer.lock', files)!;
    expect([...declared.keys()]).toEqual(['symfony/http-kernel']);
  });
});

describe('parseGoMod', () => {
  it('ignore les dépendances indirectes', () => {
    const declared = parseGoMod(`module x

require golang.org/x/text v0.3.0
require (
\tgithub.com/gin-gonic/gin v1.6.0
\tgithub.com/ugorji/go v1.1.7 // indirect
)`);
    expect(declared.has('golang-org/x/text')).toBe(true);
    expect(declared.has('github-com/gin-gonic/gin')).toBe(true);
    expect(declared.has('github-com/ugorji/go')).toBe(false);
    expect(declared.has('stdlib')).toBe(true);
  });
});

describe('parseGemfileLock', () => {
  it('lit la section DEPENDENCIES', () => {
    const declared = parseGemfileLock(`GEM
  remote: https://rubygems.org/
  specs:
    rack (2.2.3)
    rails (7.0.0)
      rack (>= 2.2)

DEPENDENCIES
  rails (~> 7.0)
  puma!

BUNDLED WITH
   2.4.0`);
    expect([...declared.keys()]).toEqual(['rails', 'puma']);
    expect(declared.get('rails')?.spec).toBe('~> 7.0');
  });
});

describe('parseRequirementsTxt', () => {
  it('lit les noms et contraintes, en ignorant options et commentaires', () => {
    const declared = parseRequirementsTxt(
      '# web\nDjango[argon2]>=3.2,<4 ; python_version > "3"\n-r base.txt\nrequests==2.19.0\n',
      false,
    );
    expect(declared.get('django')).toEqual({ dev: false, spec: '>=3.2,<4' });
    expect(declared.get('requests')?.spec).toBe('==2.19.0');
    expect(declared.size).toBe(2);
  });
});

describe('parsePythonToml', () => {
  it('lit un pyproject PEP 621 avec groupes de dev', () => {
    const declared = parsePythonToml(`[project]
name = "app"
dependencies = [
  "fastapi>=0.110",  # API
  "pydantic",
]

[dependency-groups]
dev = ["pytest>=8"]
`);
    expect(declared.get('fastapi')).toEqual({ dev: false, spec: '>=0.110' });
    expect(declared.has('pydantic')).toBe(true);
    expect(declared.get('pytest')?.dev).toBe(true);
    expect(declared.has('app')).toBe(false);
  });

  it('lit un pyproject Poetry', () => {
    const declared = parsePythonToml(`[tool.poetry.dependencies]
python = "^3.12"
django = "^5.0"

[tool.poetry.group.dev.dependencies]
black = { version = "^24" }
`);
    expect(declared.has('python')).toBe(false);
    expect(declared.get('django')).toEqual({ dev: false, spec: '^5.0' });
    expect(declared.get('black')).toEqual({ dev: true, spec: '^24' });
  });

  it('lit un Pipfile', () => {
    const declared = parsePythonToml(`[packages]\nflask = "*"\n\n[dev-packages]\npytest = "*"\n`);
    expect(declared.get('flask')?.dev).toBe(false);
    expect(declared.get('pytest')?.dev).toBe(true);
  });
});

describe('parseCargoToml', () => {
  it('lit les différentes formes de dépendances', () => {
    const declared = parseCargoToml(`[package]
name = "app"
version = "0.1.0"

[dependencies]
serde = "1.0"
tokio = { version = "1", features = ["full"] }

[dependencies.reqwest]
version = "0.12"

[dev-dependencies]
criterion = "0.5"
`);
    expect(declared.get('serde')?.spec).toBe('1.0');
    expect(declared.get('tokio')?.spec).toBe('1');
    expect(declared.has('reqwest')).toBe(true);
    expect(declared.get('criterion')?.dev).toBe(true);
    expect(declared.has('app')).toBe(false);
  });
});

describe('parsePomXml', () => {
  it('lit les dépendances du projet, sans dependencyManagement ni plugins', () => {
    const declared = parsePomXml(`<project>
  <dependencyManagement><dependencies><dependency>
    <groupId>org.bom</groupId><artifactId>bom</artifactId>
  </dependency></dependencies></dependencyManagement>
  <dependencies>
    <dependency><groupId>org.apache.logging.log4j</groupId><artifactId>log4j-core</artifactId><version>2.14.1</version></dependency>
    <dependency><groupId>junit</groupId><artifactId>junit</artifactId><scope>test</scope></dependency>
  </dependencies>
  <build><plugins><plugin><dependencies><dependency><groupId>p</groupId><artifactId>q</artifactId></dependency></dependencies></plugin></plugins></build>
</project>`);
    expect(declared.get('org-apache-logging-log4j:log4j-core')).toEqual({
      dev: false,
      spec: '2.14.1',
    });
    expect(declared.get('junit:junit')?.dev).toBe(true);
    expect(declared.size).toBe(2);
  });
});
