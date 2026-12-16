import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderImmediateMail, renderTestMail } from '../modules/alerts/email-templates.js';
import { notificationsEn } from './notifications.en.js';
import { translator } from './notifications.js';

/** Fichiers qui produisent des notifications (appels à tr('…')). */
const SOURCES = [
  '../modules/alerts/email-templates.ts',
  '../modules/alerts/chat.ts',
  '../modules/findings/issue.service.ts',
  '../modules/alerts/notification.service.ts',
  '../routes/settings.ts',
];

function usedKeys(): Set<string> {
  const keys = new Set<string>();
  const re = /\btr\(\s*(['"`])((?:\\.|(?!\1).)*)\1/gs;
  for (const file of SOURCES) {
    const source = readFileSync(new URL(file, import.meta.url), 'utf8');
    for (const match of source.matchAll(re))
      keys.add(match[2]!.replace(/\\'/g, "'").replace(/\\"/g, '"'));
  }
  return keys;
}

const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('langue des notifications', () => {
  it('chaque texte a sa traduction anglaise, avec les mêmes variables', () => {
    for (const key of usedKeys()) {
      expect(notificationsEn, key).toHaveProperty([key]);
      expect(vars(notificationsEn[key]!), key).toEqual(vars(key));
    }
  });

  it("aucune traduction n'est inutilisée", () => {
    const used = usedKeys();
    expect(Object.keys(notificationsEn).filter((key) => !used.has(key))).toEqual([]);
  });

  it('produit un mail en anglais ou en français', () => {
    const finding = {
      vulnerabilityId: 'CVE-2024-0001',
      summary: null,
      cvssScore: 9.8,
      aliases: [],
      projectName: 'acme/api',
      packageName: 'lodash',
      version: '4.17.20',
      fixedVersion: null,
      isDirect: true,
      isDev: false,
    };
    const en = renderImmediateMail([finding], undefined, translator('en'));
    expect(en.subject).toBe('[TrackCVE] Critical: CVE-2024-0001 affects 1 project(s)');
    expect(en.html).toContain('none yet');
    expect(en.text).toContain('no fix yet');
    expect(en.html).toContain('<html lang="en">');
    expect(renderImmediateMail([finding]).subject).toContain('Critique');
    expect(renderTestMail(undefined, translator('en')).subject).toBe('[TrackCVE] Test email');
  });
});
