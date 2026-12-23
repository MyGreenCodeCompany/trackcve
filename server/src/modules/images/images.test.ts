import { describe, expect, it } from 'vitest';
import { isNoise } from '../vulnerabilities/matching.service.js';
import { toSlack, toTeams, chatMessage } from '../alerts/chat.js';
import {
  baseImagesFromDockerfiles,
  dedupeImagePackages,
  imagePackages,
  isGitLabRegistry,
  pickRegistryTag,
} from './images.service.js';
import { parseImageReference } from './registry.client.js';

describe('parseImageReference', () => {
  it('complète les images officielles de Docker Hub', () => {
    expect(parseImageReference('python:3.12-slim')).toMatchObject({
      registry: 'registry-1.docker.io',
      repository: 'library/python',
      reference: '3.12-slim',
      canonical: 'docker.io/library/python:3.12-slim',
    });
    expect(parseImageReference('node')?.reference).toBe('latest');
  });

  it('reconnaît un registre privé, un port et une empreinte', () => {
    expect(parseImageReference('registry.gitlab.com/groupe/projet/app:1.2')).toMatchObject({
      registry: 'registry.gitlab.com',
      repository: 'groupe/projet/app',
      reference: '1.2',
    });
    const digest = `sha256:${'a'.repeat(64)}`;
    expect(parseImageReference(`localhost:5000/app@${digest}`)).toMatchObject({
      registry: 'localhost:5000',
      reference: digest,
    });
  });

  it('accepte un tag suivi d’une empreinte (image épinglée)', () => {
    const digest = `sha256:${'b'.repeat(64)}`;
    expect(parseImageReference(`node:26-alpine@${digest}`)).toMatchObject({
      registry: 'registry-1.docker.io',
      repository: 'library/node',
      reference: digest,
      canonical: `docker.io/library/node@${digest}`,
    });
    expect(parseImageReference(`localhost:5000/app:1.0@${digest}`)).toMatchObject({
      registry: 'localhost:5000',
      repository: 'app',
      reference: digest,
    });
  });

  it('refuse les variables non résolues et scratch', () => {
    expect(parseImageReference('${BASE_IMAGE}')).toBeNull();
    expect(parseImageReference('scratch')).toBeNull();
  });
});

describe('baseImagesFromDockerfiles', () => {
  it('résout les ARG et ignore les étapes intermédiaires', () => {
    const files = new Map([
      [
        'Dockerfile',
        'ARG NODE_VERSION=22\nFROM node:${NODE_VERSION}-alpine AS build\nRUN npm ci\nFROM build AS test\nFROM --platform=linux/amd64 nginx:1.27\n',
      ],
      ['package.json', '{}'],
    ]);
    expect(baseImagesFromDockerfiles(files).map((t) => t.image.canonical)).toEqual([
      'docker.io/library/node:22-alpine',
      'docker.io/library/nginx:1.27',
    ]);
  });
});

describe('pickRegistryTag / isGitLabRegistry', () => {
  it('préfère latest, puis la branche', () => {
    const tag = (name: string) => ({ name, location: `r/x:${name}` });
    expect(pickRegistryTag([tag('main'), tag('latest')], 'main')?.name).toBe('latest');
    expect(pickRegistryTag([tag('v1'), tag('main')], 'main')?.name).toBe('main');
    expect(pickRegistryTag([], 'main')).toBeNull();
  });

  it("n'envoie le jeton qu'au registre de l'instance", () => {
    const known = new Set(['registry.example.org']);
    expect(isGitLabRegistry('registry.gitlab.com', 'https://gitlab.com', new Set())).toBe(true);
    expect(isGitLabRegistry('registry.example.org', 'https://git.example.org', known)).toBe(true);
    expect(isGitLabRegistry('registry-1.docker.io', 'https://gitlab.com', known)).toBe(false);
  });
});

describe('isNoise', () => {
  const dep = { ecosystem: 'Debian:12', name: 'glibc' };
  it('écarte les avis DLA et les failles « unimportant »', () => {
    expect(isNoise({ id: 'DLA-1234-1', modified: '' }, dep)).toBe(true);
    expect(
      isNoise(
        {
          id: 'DEBIAN-CVE-2024-1',
          modified: '',
          affected: [{ package: dep, ecosystem_specific: { urgency: 'unimportant' } }],
        },
        dep,
      ),
    ).toBe(true);
    expect(
      isNoise(
        {
          id: 'DEBIAN-CVE-2024-2',
          modified: '',
          affected: [{ package: dep, ecosystem_specific: { urgency: 'not yet assigned' } }],
        },
        dep,
      ),
    ).toBe(false);
  });
});

describe('messages Slack / Teams', () => {
  const message = chatMessage(
    'Vulnérabilités critiques détectées',
    '1 vulnérabilité <critique>',
    [
      {
        vulnerabilityId: 'CVE-2024-1',
        summary: 'Faille *grave*',
        cvssScore: 9.8,
        aliases: [],
        projectName: 'acme/api',
        packageName: 'lodash',
        version: '4.17.15',
        fixedVersion: '4.17.21',
        isDirect: true,
        isDev: false,
        isKev: true,
        epssScore: 0.5,
      },
    ],
    'https://trackcve.example/vulnerabilites',
  );

  it('Slack : blocs mrkdwn, caractères spéciaux échappés', () => {
    const payload = toSlack(message);
    const text = JSON.stringify(payload);
    expect(text).toContain('&lt;critique&gt;');
    expect(text).toContain('exploitée activement (KEV)');
    expect(text).toContain('acme/api : lodash 4.17.15 → 4.17.21');
  });

  it('Teams : carte adaptative sans bouton', () => {
    const payload = toTeams(message);
    expect(payload.attachments[0]!.contentType).toBe('application/vnd.microsoft.card.adaptive');
    const text = JSON.stringify(payload);
    expect(text).not.toContain('Action.OpenUrl');
    expect(text).toContain('Faille \\\\*grave\\\\*');
  });
});

describe('imagePackages', () => {
  const pkg = (name: string, version: string, ecosystem = 'Debian:12') => ({
    package: { name, version, ecosystem },
  });

  it('ne garde qu’une version Debian annoncée avec et sans epoch', () => {
    for (const order of [
      ['1:2.38.1-5+deb12u1', '2.38.1-5+deb12u1'],
      ['2.38.1-5+deb12u1', '1:2.38.1-5+deb12u1'],
    ]) {
      const result = imagePackages({
        results: [{ packages: order.map((v) => pkg('util-linux', v)) }],
      });
      expect(result.map((p) => p.version)).toEqual(['2.38.1-5+deb12u1']);
    }
  });

  it('garde les versions réellement différentes et ignore les paquets sans version', () => {
    const result = imagePackages({
      results: [
        {
          packages: [
            pkg('setuptools', '56.0.0', 'PyPI'),
            pkg('setuptools', '57.5.0', 'PyPI'),
            pkg('openssl', '3.0.14-1~deb12u2'),
            { package: { name: 'mystere', ecosystem: 'Debian:12' } },
          ],
        },
      ],
    });
    expect(result.map((p) => `${p.name}@${p.version}`)).toEqual([
      'setuptools@56.0.0',
      'setuptools@57.5.0',
      'openssl@3.0.14-1~deb12u2',
    ]);
  });

  it('déduplique aussi une analyse en cache', () => {
    const cached = ['1:2.38.1-5', '2.38.1-5'].map((version) => ({
      name: 'util-linux',
      version,
      ecosystem: 'Debian:12',
      purl: null,
      groups: [],
    }));
    expect(dedupeImagePackages(cached)).toHaveLength(1);
  });
});
