import { describe, expect, it } from 'vitest';
import { translateBody, toEnglish } from './index.js';

describe('toEnglish', () => {
  it('traduit un message connu', () => {
    expect(toEnglish('Mot de passe actuel incorrect.')).toBe('Current password is incorrect.');
  });

  it('reprend les parties variables', () => {
    expect(toEnglish('Connexion refusée par https://gitlab.exemple.fr.')).toBe(
      'Connection refused by https://gitlab.exemple.fr.',
    );
  });

  it('traduit phrase par phrase un message composé', () => {
    expect(toEnglish('Connecté en tant que octocat. Le jeton expire dans 3 jour(s).')).toBe(
      'Signed in as octocat. The token expires in 3 day(s).',
    );
  });

  it('traduit les erreurs de validation', () => {
    expect(toEnglish('newPassword : au moins 12 caractères')).toBe(
      'newPassword: at least 12 characters',
    );
  });

  it('laisse en français un message inconnu', () => {
    expect(toEnglish('Message inconnu.')).toBe('Message inconnu.');
  });

  it('laisse les dates intactes en traduisant une réponse', () => {
    const date = new Date('2026-12-13T13:00:00Z');
    const body = translateBody({ lastDailyDigestAt: date, items: [{ sentAt: date }] }) as {
      lastDailyDigestAt: Date;
      items: { sentAt: Date }[];
    };
    expect(body.lastDailyDigestAt).toBe(date);
    expect(JSON.stringify(body)).toContain('2026-12-13T13:00:00.000Z');
  });
});
