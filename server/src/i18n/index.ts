/**
 * Messages de l'API en français (langue d'origine) ou en anglais, selon l'en-tête
 * Accept-Language envoyé par l'interface. Seuls les messages destinés à l'utilisateur
 * (champs `message` et `statusMessage` des réponses) sont traduits.
 */
import type { RequestHandler } from 'express';
import { en } from './en.js';

/**
 * Clé avec {0}, {1}… → expression régulière qui capture les parties variables
 * (une partie variable ne s'étend pas sur la phrase suivante).
 */
const patterns = Object.entries(en)
  .filter(([fr]) => /\{\d\}/.test(fr))
  .map(([fr, english]) => ({
    regex: new RegExp(
      `^${fr.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\\?\{\d\\?\}/g, '((?:(?!\\. ).)+?)')}$`,
    ),
    english,
  }));

function translateSentence(text: string): string {
  if (en[text]) return en[text];
  for (const { regex, english } of patterns) {
    const match = regex.exec(text);
    if (match) return english.replace(/\{(\d)\}/g, (_, i: string) => match[Number(i) + 1] ?? '');
  }
  return text;
}

/** Traduit un message en anglais ; phrase par phrase s'il en assemble plusieurs. */
export function toEnglish(text: string): string {
  const whole = translateSentence(text);
  if (whole !== text) return whole;
  return text
    .split(/(?<=[.!?])\s+/)
    .map(translateSentence)
    .join(' ');
}

const FIELDS = new Set(['message', 'statusMessage']);

/** Traduit les champs de message d'un corps de réponse (objets et listes, 3 niveaux). */
export function translateBody(value: unknown, depth = 0): unknown {
  if (depth > 3 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => translateBody(item, depth + 1));
  // Seuls les objets simples sont parcourus : une date (Date) ou un Buffer est laissé tel quel,
  // sinon il deviendrait {} dans la réponse.
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return value;
  const result: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    result[key] =
      FIELDS.has(key) && typeof field === 'string'
        ? toEnglish(field)
        : translateBody(field, depth + 1);
  }
  return result;
}

/** Middleware : si le client préfère l'anglais, traduit les messages des réponses JSON. */
export const translateResponses: RequestHandler = (req, res, next) => {
  if (req.acceptsLanguages('fr', 'en') === 'en') {
    const json = res.json.bind(res);
    res.json = (body: unknown) => json(translateBody(body));
  }
  next();
};
