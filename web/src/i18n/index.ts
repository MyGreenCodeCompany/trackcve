/**
 * Traduction de l'interface (français / anglais), à la manière de gettext :
 * le texte français sert de clé, `en.ts` donne sa traduction anglaise.
 *
 *   t('Connexion')                          → « Sign in » en anglais
 *   t('Bienvenue {email}.', { email })      → variables entre accolades
 *
 * Un texte sans traduction s'affiche en français (jamais de clé brute à l'écran).
 * La langue est lue au chargement de la page ; en changer recharge la page.
 */
import { en } from './en';

export type Lang = 'fr' | 'en';
export const LANGS: Lang[] = ['fr', 'en'];
const STORAGE_KEY = 'trackcve-lang';

/** Langue choisie dans l'interface, sinon celle du navigateur (français ou anglais). */
function detectLang(): Lang {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_KEY) : null;
  if (saved === 'fr' || saved === 'en') return saved;
  const browser = typeof navigator !== 'undefined' ? navigator.language : 'fr';
  return browser.toLowerCase().startsWith('fr') ? 'fr' : 'en';
}

export const lang: Lang = detectLang();
/** Locale des dates et des nombres (Intl). */
export const locale = lang === 'fr' ? 'fr-FR' : 'en-US';

if (typeof document !== 'undefined') document.documentElement.lang = lang;

/** Traduit un texte français dans la langue de l'interface. */
export function t(text: string, vars?: Record<string, string | number>): string {
  const translated = lang === 'en' ? (en[text] ?? text) : text;
  if (!vars) return translated;
  return translated.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Change la langue (mémorisée dans le navigateur) et recharge la page. */
export function setLang(next: Lang): void {
  localStorage.setItem(STORAGE_KEY, next);
  window.location.reload();
}
