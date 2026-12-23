/**
 * Langue des notifications (mails, messages Slack / Teams, tickets GitLab / GitHub) :
 * un réglage système choisi par un admin (écran « Serveur mail »).
 *
 * Même principe que l'interface : le texte français sert de clé, `notifications.en.ts`
 * donne la traduction anglaise ; {nom} marque une variable.
 */
import { notificationsEn } from './notifications.en.js';

export type Lang = 'fr' | 'en';
export const LANGS: readonly Lang[] = ['fr', 'en'];

/** Traduit un texte français dans la langue choisie. */
export type Tr = (text: string, vars?: Record<string, string | number>) => string;

export function translator(lang: Lang): Tr {
  return (text, vars) => {
    const translated = lang === 'en' ? (notificationsEn[text] ?? text) : text;
    if (!vars) return translated;
    return translated.replace(/\{(\w+)\}/g, (match: string, name: string) =>
      name in vars ? String(vars[name]) : match,
    );
  };
}

/** Traducteur par défaut (français, la langue d'origine). */
export const fr: Tr = translator('fr');

/** Locale des dates (Intl) pour une langue. */
export const localeOf = (lang: Lang) => (lang === 'en' ? 'en-US' : 'fr-FR');
