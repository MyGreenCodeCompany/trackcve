/**
 * Hachage des mots de passe avec Argon2id, intégré à Node.js (`crypto.argon2`).
 *
 * Format stocké (chaîne PHC, le standard des bibliothèques argon2) :
 *   $argon2id$v=19$m=19456,t=2,p=1$<sel base64>$<empreinte base64>
 * Paramètres : recommandation OWASP (19 Mio de mémoire, 2 passes, 1 fil).
 */
import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

interface Argon2Params {
  memory: number;
  passes: number;
  parallelism: number;
  tagLength: number;
}

const PARAMS: Argon2Params = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

/** Calcule l'empreinte Argon2id brute. */
function derive(password: string, salt: Buffer, params: Argon2Params): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: password, nonce: salt, ...params }, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

const toBase64 = (buffer: Buffer) => buffer.toString('base64').replace(/=+$/, '');

/** Hache un mot de passe ; le résultat contient le sel et les paramètres. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await derive(password, salt, PARAMS);
  const { memory, passes, parallelism } = PARAMS;
  return `$argon2id$v=19$m=${memory},t=${passes},p=${parallelism}$${toBase64(salt)}$${toBase64(hash)}`;
}

/** Vérifie un mot de passe contre une empreinte produite par `hashPassword`. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([^$]+)\$([^$]+)$/.exec(stored);
  if (!match) return false;
  const [, memory, passes, parallelism, salt, hash] = match;
  const expected = Buffer.from(hash!, 'base64');
  const actual = await derive(password, Buffer.from(salt!, 'base64'), {
    memory: Number(memory),
    passes: Number(passes),
    parallelism: Number(parallelism),
    tagLength: expected.length,
  });
  // Comparaison en temps constant, pour ne rien révéler par la durée de réponse.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
