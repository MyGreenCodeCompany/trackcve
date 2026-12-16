import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from './password.js';

describe('hashPassword / verifyPassword', () => {
  it('accepte le bon mot de passe et refuse un mauvais', async () => {
    const stored = await hashPassword('correct horse battery staple');
    expect(stored.startsWith('$argon2id$v=19$')).toBe(true);
    expect(await verifyPassword('correct horse battery staple', stored)).toBe(true);
    expect(await verifyPassword('mauvais', stored)).toBe(false);
  });

  it('refuse une empreinte mal formée', async () => {
    expect(await verifyPassword('x', 'pas-une-empreinte')).toBe(false);
  });
});
