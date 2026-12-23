import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fetch } from 'undici';
import { describe, expect, it } from 'vitest';
import { createSafeAgent, isBlockedAddress } from './safe-http.js';

describe('isBlockedAddress', () => {
  it('refuse le lien-local, les métadonnées cloud et les adresses non spécifiées', () => {
    for (const address of [
      '169.254.169.254',
      '169.254.0.1',
      '0.0.0.0',
      '100.100.100.200',
      'fe80::1',
      '::',
      'fd00:ec2::254',
      '::ffff:169.254.169.254',
      '::ffff:a9fe:a9fe',
    ]) {
      expect(isBlockedAddress(address), address).toBe(true);
    }
  });

  it('laisse passer les adresses publiques, privées et locales (GitLab interne)', () => {
    for (const address of [
      '8.8.8.8',
      '10.0.0.5',
      '192.168.1.10',
      '172.18.0.3',
      '127.0.0.1',
      '::1',
    ]) {
      expect(isBlockedAddress(address), address).toBe(false);
    }
  });

  it('ignore ce qui n’est pas une adresse IP (nom d’hôte)', () => {
    expect(isBlockedAddress('gitlab.example.com')).toBe(false);
  });
});

describe('createSafeAgent', () => {
  it('refuse une URL vers une adresse interdite, sans se connecter', async () => {
    const agent = createSafeAgent();
    const error = await fetch('http://169.254.169.254/latest/meta-data/', { dispatcher: agent })
      .then(() => null)
      .catch((err: { cause?: { code?: string } }) => err);
    expect(error?.cause?.code).toBe('EADDRBLOCKED');
    await agent.close();
  });

  it('laisse passer une adresse locale', async () => {
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    const agent = createSafeAgent();
    try {
      const response = await fetch(`http://localhost:${port}/`, { dispatcher: agent });
      expect(await response.text()).toBe('ok');
    } finally {
      await agent.close();
      server.close();
    }
  });
});
