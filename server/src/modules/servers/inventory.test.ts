import { describe, expect, it } from 'vitest';
import { InventoryError, osEcosystem, parseInventory } from './inventory.js';

const header = (os: string, manager: string) =>
  `#trackcve-inventory 1\n#hostname web-01\n#os-release\n${os}\n#packages ${manager}\n`;

describe('osEcosystem', () => {
  it('donne l’écosystème OSV et le cycle endoflife.date', () => {
    expect(osEcosystem({ ID: 'debian', VERSION_ID: '12' })).toEqual({
      ecosystem: 'Debian:12',
      eol: { product: 'debian', cycle: '12' },
    });
    expect(
      osEcosystem({ ID: 'ubuntu', VERSION_ID: '22.04', VERSION: '22.04.4 LTS (Jammy Jellyfish)' })
        ?.ecosystem,
    ).toBe('Ubuntu:22.04:LTS');
    expect(osEcosystem({ ID: 'ubuntu', VERSION_ID: '25.10', VERSION: '25.10' })?.ecosystem).toBe(
      'Ubuntu:25.10',
    );
    expect(osEcosystem({ ID: 'alpine', VERSION_ID: '3.20.3' })).toEqual({
      ecosystem: 'Alpine:v3.20',
      eol: { product: 'alpine-linux', cycle: '3.20' },
    });
    expect(osEcosystem({ ID: 'rhel', VERSION_ID: '9.4' })?.ecosystem).toBe(
      'Red Hat:enterprise_linux:9::baseos',
    );
    expect(osEcosystem({ ID: 'rocky', VERSION_ID: '9.4' })?.ecosystem).toBe('Rocky Linux:9');
    expect(osEcosystem({ ID: 'arch' })).toBeNull();
  });
});

describe('parseInventory', () => {
  it('dpkg : garde le paquet source, une fois, et ignore les paquets retirés', () => {
    const inv = parseInventory(
      header('ID=debian\nVERSION_ID="12"\nPRETTY_NAME="Debian GNU/Linux 12 (bookworm)"', 'dpkg') +
        [
          'ii \tlibssl3\t3.0.11-1~deb12u2\topenssl\t3.0.11-1~deb12u2',
          'ii \topenssl\t3.0.11-1~deb12u2\topenssl\t3.0.11-1~deb12u2',
          'ii \tbash\t5.2.15-2+b2\tbash\t5.2.15-2',
          'rc \tvieux\t1.0\tvieux\t1.0',
        ].join('\n'),
    );
    expect(inv.hostname).toBe('web-01');
    expect(inv.osName).toBe('Debian GNU/Linux 12 (bookworm)');
    expect(inv.packages).toEqual([
      { name: 'openssl', version: '3.0.11-1~deb12u2' },
      { name: 'bash', version: '5.2.15-2' },
    ]);
  });

  it('rpm : paquet source et époque', () => {
    const inv = parseInventory(
      header('ID="rocky"\nVERSION_ID="9.4"', 'rpm') +
        [
          'openssl-libs\t1:3.0.7-27.el9\topenssl-3.0.7-27.el9.src.rpm',
          'bash\t0:5.1.8-9.el9\tbash-5.1.8-9.el9.src.rpm',
          'gpg-pubkey\t0:350d275d-6279464b\t(none)',
        ].join('\n'),
    );
    expect(inv.ecosystem).toBe('Rocky Linux:9');
    expect(inv.packages).toEqual([
      { name: 'openssl', version: '1:3.0.7-27.el9' },
      { name: 'bash', version: '5.1.8-9.el9' },
    ]);
  });

  it('apk : paquet d’origine', () => {
    const inv = parseInventory(
      header('ID=alpine\nVERSION_ID=3.20.3', 'apk') +
        'C:Q1abc\nP:libcrypto3\nV:3.3.2-r0\no:openssl\n\nP:musl\nV:1.2.5-r0\no:musl\n',
    );
    expect(inv.ecosystem).toBe('Alpine:v3.20');
    expect(inv.packages).toEqual([
      { name: 'openssl', version: '3.3.2-r0' },
      { name: 'musl', version: '1.2.5-r0' },
    ]);
  });

  it('refuse un système non géré ou un envoi invalide', () => {
    expect(() => parseInventory('bonjour')).toThrow(InventoryError);
    expect(() => parseInventory(header('ID=arch', 'pacman') + 'x')).toThrow(/Système non géré/);
    expect(() => parseInventory(header('ID=debian\nVERSION_ID=12', 'dpkg'))).toThrow(
      /Aucun paquet/,
    );
  });
});
