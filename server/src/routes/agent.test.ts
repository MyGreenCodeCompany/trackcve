import type { Request } from 'express';
import { describe, expect, it } from 'vitest';
import type { AppContext } from '../context.js';
import { publicBaseUrl } from './agent.js';

/** Requête minimale : protocole vu par Express et en-têtes. */
function fakeRequest(protocol: string, headers: Record<string, string>): Request {
  return { protocol, get: (name: string) => headers[name.toLowerCase()] } as unknown as Request;
}

function context(appPublicUrl?: string): AppContext {
  return { config: { APP_PUBLIC_URL: appPublicUrl } } as unknown as AppContext;
}

describe('publicBaseUrl', () => {
  it('prend APP_PUBLIC_URL quand elle est réglée', () => {
    const req = fakeRequest('http', { host: 'interne:3000' });
    expect(publicBaseUrl(context('https://trackcve.example.test/'), req)).toBe(
      'https://trackcve.example.test',
    );
  });

  it('prend l’adresse du navigateur (Origin) derrière un proxy HTTPS', () => {
    const req = fakeRequest('http', {
      host: 'trackcve.example.test',
      origin: 'https://trackcve.example.test',
    });
    expect(publicBaseUrl(context(), req)).toBe('https://trackcve.example.test');
  });

  it('ignore un Origin d’un autre hôte', () => {
    const req = fakeRequest('http', {
      host: 'trackcve.example.test',
      origin: 'https://ailleurs.test',
    });
    expect(publicBaseUrl(context(), req)).toBe('http://trackcve.example.test');
  });

  it('passe en HTTPS si le proxy l’annonce, jamais l’inverse', () => {
    const viaProxy = fakeRequest('http', {
      host: 'trackcve.example.test',
      'x-forwarded-proto': 'https',
    });
    expect(publicBaseUrl(context(), viaProxy)).toBe('https://trackcve.example.test');
    const downgrade = fakeRequest('https', {
      host: 'trackcve.example.test',
      'x-forwarded-proto': 'http',
    });
    expect(publicBaseUrl(context(), downgrade)).toBe('https://trackcve.example.test');
  });
});
