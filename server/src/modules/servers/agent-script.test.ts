import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { agentScript, installScript } from './agent-script.js';

const BASE = 'https://trackcve.example.test';

describe('scripts des serveurs', () => {
  it('sont des scripts sh valides', () => {
    for (const script of [agentScript(BASE), installScript(BASE)]) {
      expect(() => execFileSync('sh', ['-n'], { input: script })).not.toThrow();
    }
  });

  it('contiennent l’adresse de TrackCVE et les formats attendus par le serveur', () => {
    const agent = agentScript(BASE);
    expect(agent).toContain(`URL='${BASE}/api/v1/agent/inventory'`);
    expect(agent).toContain("'${db:Status-Abbrev}\\t${Package}");
    expect(agent).toContain('%{SOURCERPM}\\n');
    expect(installScript(BASE)).toContain(`BASE='${BASE}'`);
  });

  it('font tourner l’envoi sous l’utilisateur dédié trackcve, pas en root', () => {
    const install = installScript(BASE);
    expect(install).toContain('User=trackcve');
    expect(install).toContain('NoNewPrivileges=yes');
    expect(install).toContain('* * * $AGENT_USER /usr/local/bin/trackcve-agent');
    expect(install).toContain('chmod 640 /etc/trackcve/token');
    expect(install).not.toMatch(/\* \* \* root /);
    expect(agentScript(BASE)).toContain('userdel trackcve');
  });

  it('garde l’envoi en POST si le serveur redirige (HTTP vers HTTPS)', () => {
    expect(agentScript(BASE)).toContain('curl -sS --retry 3 -L --post301 --post302 --post303');
  });

  it('signalent un premier envoi raté au lieu d’annoncer un succès', () => {
    expect(agentScript(BASE)).toContain('"TrackCVE : inventaire reçu"*)');
    expect(installScript(BASE)).toContain('le premier envoi a échoué');
  });
});
