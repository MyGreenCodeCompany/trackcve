import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decryptSecret, encryptSecret, maskSecret } from './crypto.js';

const key = randomBytes(32).toString('base64');

describe('encryptSecret / decryptSecret', () => {
  it('retrouve la valeur d’origine après chiffrement puis déchiffrement', () => {
    const stored = encryptSecret('glpat-secret-token', key);
    expect(stored.startsWith('v1:')).toBe(true);
    expect(stored).not.toContain('glpat-secret-token');
    expect(decryptSecret(stored, key)).toBe('glpat-secret-token');
  });

  it('produit un résultat différent à chaque appel (IV aléatoire)', () => {
    expect(encryptSecret('abc', key)).not.toBe(encryptSecret('abc', key));
  });

  it('refuse une valeur altérée', () => {
    const [v, iv, tag, data] = encryptSecret('abc', key).split(':');
    const tampered = [v, iv, tag, Buffer.from('xyz').toString('base64') + data].join(':');
    expect(() => decryptSecret(tampered, key)).toThrow();
  });

  it('refuse une clé de mauvaise taille', () => {
    expect(() => encryptSecret('abc', randomBytes(16).toString('base64'))).toThrow();
  });
});

describe('maskSecret', () => {
  it('ne montre que le début et la fin', () => {
    expect(maskSecret('glpat-1234567890abcd')).toBe('glpat-…abcd');
  });
  it('masque entièrement un secret trop court', () => {
    expect(maskSecret('short')).toBe('••••');
  });
});
