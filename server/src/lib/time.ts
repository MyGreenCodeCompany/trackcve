/**
 * Calculs de dates dans le fuseau horaire choisi par l'utilisateur,
 * sans bibliothèque : on s'appuie sur `Intl.DateTimeFormat`.
 */

/** Date et heure « murales » dans un fuseau donné. */
export interface LocalDateTime {
  year: number;
  month: number; // 1 à 12
  day: number;
  hour: number;
  minute: number;
  /** Clé AAAA-MM-JJ, pratique pour comparer deux jours. */
  dateKey: string;
  /** Clé AAAA-MM, pratique pour comparer deux mois. */
  monthKey: string;
}

/** Convertit un instant en date locale dans le fuseau `timeZone` (ex. Europe/Paris). */
export function toLocal(date: Date, timeZone: string): LocalDateTime {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const year = get('year');
  const month = get('month');
  const day = get('day');
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    year,
    month,
    day,
    hour: get('hour'),
    minute: get('minute'),
    dateKey: `${year}-${pad(month)}-${pad(day)}`,
    monthKey: `${year}-${pad(month)}`,
  };
}

/** Vérifie qu'un nom de fuseau horaire est connu (ex. « Europe/Paris »). */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Le récapitulatif quotidien est-il dû ?
 * Oui si l'heure prévue (« HH:MM ») est passée aujourd'hui et qu'aucun récap
 * n'a encore été fait aujourd'hui (dans le fuseau de l'utilisateur).
 */
export function isDailyDigestDue(
  now: Date,
  lastRunAt: Date | null,
  digestTime: string,
  timeZone: string,
): boolean {
  const local = toLocal(now, timeZone);
  const [hour = 0, minute = 0] = digestTime.split(':').map(Number);
  const timeReached = local.hour > hour || (local.hour === hour && local.minute >= minute);
  if (!timeReached) return false;
  return !lastRunAt || toLocal(lastRunAt, timeZone).dateKey !== local.dateKey;
}

/**
 * Le bilan mensuel est-il dû ?
 * Oui à partir du jour prévu du mois, s'il n'a pas encore été fait ce mois-ci.
 * Le jour est plafonné à 28 pour exister dans tous les mois.
 */
export function isMonthlyDigestDue(
  now: Date,
  lastRunAt: Date | null,
  dayOfMonth: number,
  timeZone: string,
): boolean {
  const local = toLocal(now, timeZone);
  if (local.day < Math.min(Math.max(dayOfMonth, 1), 28)) return false;
  return !lastRunAt || toLocal(lastRunAt, timeZone).monthKey !== local.monthKey;
}
