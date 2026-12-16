/**
 * Chiffrement des secrets stockés en base (jetons GitLab, mot de passe SMTP).
 *
 * Algorithme : AES-256-GCM (chiffrement authentifié : toute modification du
 * texte chiffré est détectée au déchiffrement).
 *
 * Format stocké : `v1:<iv>:<tag>:<données>`, chaque partie en base64.
 * Le préfixe de version permettra de changer d'algorithme plus tard.
 */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12; // Taille recommandée pour GCM.
const VERSION = 'v1';

/** Convertit la clé base64 en Buffer et vérifie sa taille (32 octets). */
function parseKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key, 'base64');
  if (key.length !== 32) {
    throw new Error('La clé de chiffrement doit faire 32 octets (base64).');
  }
  return key;
}

/** Chiffre une chaîne en clair et renvoie la valeur à stocker en base. */
export function encryptSecret(plainText: string, base64Key: string): string {
  const key = parseKey(base64Key);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, encrypted]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64')))
    .join(':');
}

/** Déchiffre une valeur produite par `encryptSecret`. Lève une erreur si elle a été altérée. */
export function decryptSecret(stored: string, base64Key: string): string {
  const [version, iv, tag, data] = stored.split(':');
  if (version !== VERSION || !iv || !tag || !data) {
    throw new Error('Format de secret chiffré inconnu.');
  }
  const decipher = createDecipheriv(ALGORITHM, parseKey(base64Key), Buffer.from(iv, 'base64'));
  decipher.setAuthTag(Buffer.from(tag, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64')), decipher.final()]).toString(
    'utf8',
  );
}

/**
 * Masque un secret pour l'affichage (ex. `glpat-…a1b2`).
 * Le frontend ne reçoit jamais la valeur complète.
 */
export function maskSecret(secret: string, visibleChars = 4): string {
  if (secret.length <= visibleChars * 2) return '••••';
  return `${secret.slice(0, 6)}…${secret.slice(-visibleChars)}`;
}
