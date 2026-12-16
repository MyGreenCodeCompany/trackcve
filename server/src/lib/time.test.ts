import { describe, expect, it } from 'vitest';
import { isDailyDigestDue, isMonthlyDigestDue, isValidTimeZone, toLocal } from './time.js';

const TZ = 'Europe/Paris';

describe('toLocal', () => {
  it('convertit dans le fuseau demandé (UTC+1 en hiver)', () => {
    const local = toLocal(new Date('2026-12-11T23:30:00Z'), TZ);
    expect(local).toMatchObject({ dateKey: '2026-12-12', hour: 0, minute: 30 });
  });
});

describe('isDailyDigestDue', () => {
  it("n'est pas dû avant l'heure prévue", () => {
    expect(isDailyDigestDue(new Date('2026-12-11T06:59:00Z'), null, '08:00', TZ)).toBe(false);
  });

  it("est dû après l'heure prévue s'il n'a pas été fait aujourd'hui", () => {
    const yesterday = new Date('2026-12-10T07:05:00Z');
    expect(isDailyDigestDue(new Date('2026-12-11T07:01:00Z'), yesterday, '08:00', TZ)).toBe(true);
  });

  it("n'est pas dû deux fois le même jour", () => {
    const today = new Date('2026-12-11T07:05:00Z');
    expect(isDailyDigestDue(new Date('2026-12-11T15:00:00Z'), today, '08:00', TZ)).toBe(false);
  });
});

describe('isMonthlyDigestDue', () => {
  it('est dû le jour prévu, puis plus du tout dans le mois', () => {
    expect(isMonthlyDigestDue(new Date('2026-12-01T09:00:00Z'), null, 1, TZ)).toBe(true);
    const sent = new Date('2026-12-01T09:00:00Z');
    expect(isMonthlyDigestDue(new Date('2026-12-20T09:00:00Z'), sent, 1, TZ)).toBe(false);
    expect(isMonthlyDigestDue(new Date('2027-01-01T09:00:00Z'), sent, 1, TZ)).toBe(true);
  });

  it('attend le jour prévu (plafonné à 28)', () => {
    expect(isMonthlyDigestDue(new Date('2027-02-27T12:00:00Z'), null, 31, TZ)).toBe(false);
    expect(isMonthlyDigestDue(new Date('2027-02-28T12:00:00Z'), null, 31, TZ)).toBe(true);
  });
});

describe('isValidTimeZone', () => {
  it('reconnaît un fuseau valide et refuse un fuseau inconnu', () => {
    expect(isValidTimeZone('Europe/Paris')).toBe(true);
    expect(isValidTimeZone('Mars/Olympus')).toBe(false);
  });
});
