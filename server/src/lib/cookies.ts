/**
 * Lecture de l'en-tête `Cookie` (quelques lignes, pour éviter une dépendance).
 */
export function parseCookies(header: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try {
      cookies[name] = decodeURIComponent(value);
    } catch {
      // Valeur mal encodée : on l'ignore.
    }
  }
  return cookies;
}
