import { describe, expect, it } from 'vitest';
import { githubApiUrl, parseGitHubExpiration } from './github.client.js';

describe('GitHub', () => {
  it("donne l'URL de l'API (github.com ou Enterprise Server)", () => {
    expect(githubApiUrl('https://github.com')).toBe('https://api.github.com');
    expect(githubApiUrl('https://github.monentreprise.fr/')).toBe(
      'https://github.monentreprise.fr/api/v3',
    );
  });

  it("lit la date d'expiration du jeton", () => {
    expect(parseGitHubExpiration('2026-03-01 12:00:00 UTC')).toBe('2026-03-01T12:00:00.000Z');
    expect(parseGitHubExpiration('2026-03-01 12:00:00 +0100')).toBe('2026-03-01T11:00:00.000Z');
    expect(parseGitHubExpiration(null)).toBeNull();
    expect(parseGitHubExpiration('demain')).toBeNull();
  });
});
