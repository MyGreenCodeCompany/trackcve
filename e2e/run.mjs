/**
 * Scénario de bout en bout, contre la pile Docker lancée avec le faux GitLab :
 *   node e2e/run.mjs
 *
 * Il crée le compte (ou s'y connecte), configure la connexion GitLab, suit les projets,
 * attend la fin des scans puis vérifie vulnérabilités, note, SBOM et mails reçus dans MailDev.
 * Les vulnérabilités viennent réellement d'OSV.dev : il faut un accès Internet.
 *
 * Variables : APP_URL (http://localhost:3000), MAILDEV_URL (http://localhost:1080),
 *             E2E_EMAIL, E2E_PASSWORD.
 */
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const APP = process.env.APP_URL ?? 'http://localhost:3000';
const MAILDEV = process.env.MAILDEV_URL ?? 'http://localhost:1080';
const EMAIL = process.env.E2E_EMAIL ?? 'admin@example.test';
const PASSWORD = process.env.E2E_PASSWORD ?? 'mot-de-passe-de-test-e2e';
const CA = readFileSync(new URL('./certs/ca.pem', import.meta.url), 'utf8');
const GITLAB = { baseUrl: 'https://mock-gitlab:8443', token: 'glpat-e2e-test-token' };

let cookie = '';

/** Appel à l'API TrackCVE (session par cookie, en-tête anti-CSRF). */
async function api(method, path, body) {
  const response = await fetch(`${APP}/api/v1/${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'TrackCVE',
      ...(cookie && { Cookie: cookie }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const setCookie = response.headers.get('set-cookie');
  if (setCookie) cookie = setCookie.split(';')[0];
  const text = await response.text();
  const type = response.headers.get('content-type') ?? '';
  return { status: response.status, body: type.includes('json') && text ? JSON.parse(text) : text };
}

async function mails() {
  return (await fetch(`${MAILDEV}/api/email`)).json();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(label, check, timeoutMs = 300_000) {
  const start = Date.now();
  for (;;) {
    const result = await check();
    if (result) return result;
    if (Date.now() - start > timeoutMs) throw new Error(`Délai dépassé : ${label}`);
    await sleep(3000);
  }
}

function step(text) {
  console.log(`\n▶ ${text}`);
}

// --- 1. Compte ------------------------------------------------------------
step('Compte administrateur');
// Base neuve : compte administrateur par défaut (admin@trackcve.local / changeme), dont le
// mot de passe et l'adresse se choisissent à la première connexion.
const login = await api('POST', 'auth/login', { email: EMAIL, password: PASSWORD });
if (login.status === 200) {
  console.log('  connecté');
} else {
  const first = await api('POST', 'auth/login', {
    email: 'admin@trackcve.local',
    password: 'changeme',
  });
  assert.equal(first.status, 200, 'connexion avec le compte par défaut');
  assert.equal(first.body.user.mustChangePassword, true, 'mot de passe à changer');
  assert.equal((await api('GET', 'dashboard')).status, 403, 'rien avant le changement');
  const weak = await api('PUT', 'auth/password', {
    currentPassword: 'changeme',
    newPassword: 'court',
    email: EMAIL,
  });
  assert.equal(weak.status, 400, 'mot de passe trop court refusé');
  const changed = await api('PUT', 'auth/password', {
    currentPassword: 'changeme',
    newPassword: PASSWORD,
    email: EMAIL,
  });
  assert.equal(changed.status, 204);
  assert.equal((await api('GET', 'auth/status')).body.user.email, EMAIL, 'adresse choisie');
  console.log('  compte par défaut configuré');
}
// Messages en anglais quand l'interface est en anglais.
const english = await fetch(`${APP}/api/v1/auth/login`, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'X-Requested-With': 'TrackCVE',
    'Accept-Language': 'en',
  },
  body: JSON.stringify({ email: EMAIL, password: 'mauvais-mot-de-passe' }),
});
assert.equal((await english.json()).message, 'Incorrect email or password.', 'message traduit');
// En anglais, les dates des réponses doivent rester des dates (régression : elles devenaient {}).
const alertsEn = await (
  await fetch(`${APP}/api/v1/settings/alerts`, {
    headers: { Cookie: cookie, 'Accept-Language': 'en' },
  })
).json();
for (const key of ['lastDailyDigestAt', 'lastMonthlyDigestAt']) {
  assert.ok(
    alertsEn[key] === null || typeof alertsEn[key] === 'string',
    `${key} reste une date en anglais`,
  );
}
const noCsrf = await fetch(`${APP}/api/v1/settings/alerts`, {
  method: 'PUT',
  headers: { Cookie: cookie, 'Content-Type': 'application/json' },
  body: '{}',
});
assert.equal(noCsrf.status, 403, 'requête sans en-tête anti-CSRF refusée');

await fetch(`${MAILDEV}/api/email/all`, { method: 'DELETE' });

// --- 2. SMTP --------------------------------------------------------------
step('Mail de test (SMTP → MailDev)');
const smtp = await api('POST', 'settings/smtp/test', {});
assert.equal(smtp.status, 200, JSON.stringify(smtp.body));
await waitFor(
  'mail de test',
  async () => (await mails()).some((m) => /test/i.test(m.subject)),
  20_000,
);
console.log(`  reçu par ${smtp.body.recipient}`);

step('Langue des notifications (réglage système)');
const initialLang = (await api('GET', 'settings/system')).body.notificationLanguage;
assert.equal(
  (await api('PUT', 'settings/system', { notificationLanguage: 'en' })).body.notificationLanguage,
  'en',
);
assert.equal((await api('PUT', 'settings/system', { notificationLanguage: 'de' })).status, 400);
await fetch(`${MAILDEV}/api/email/all`, { method: 'DELETE' });
assert.equal((await api('POST', 'settings/smtp/test', {})).status, 200);
await waitFor(
  'mail de test en anglais',
  async () => (await mails()).some((m) => m.subject === '[TrackCVE] Test email'),
  20_000,
);
// On remet la langue d'origine : le reste du scénario vérifie des textes français.
await api('PUT', 'settings/system', { notificationLanguage: initialLang });
await fetch(`${MAILDEV}/api/email/all`, { method: 'DELETE' });
console.log(`  mail de test reçu en anglais, langue remise à « ${initialLang} »`);

// --- 3. Connexion GitLab ----------------------------------------------------
step('Connexion GitLab (HTTPS, autorité interne)');
// On ne supprime que la connexion de test (jamais une vraie connexion ajoutée à la main).
const existing = (await api('GET', 'connections')).body;
for (const c of existing.filter((c) => c.baseUrl === GITLAB.baseUrl)) {
  await api('DELETE', `connections/${c.id}`);
}

const withoutCa = await api('POST', 'connections', { label: 'GitLab e2e', ...GITLAB });
assert.equal(withoutCa.status, 422, 'refusée sans le certificat interne');
console.log(`  sans CA : ${withoutCa.body.message}`);
const badToken = await api('POST', 'connections', {
  label: 'GitLab e2e',
  ...GITLAB,
  token: 'glpat-mauvais',
  caCertificate: CA,
});
assert.equal(badToken.status, 422, 'jeton refusé');
console.log(`  mauvais jeton : ${badToken.body.message}`);
const created = await api('POST', 'connections', {
  label: 'GitLab e2e',
  ...GITLAB,
  caCertificate: CA,
});
assert.equal(created.status, 201, JSON.stringify(created.body));
console.log(`  créée : ${created.body.check.message}`);

// --- 4. Projets -------------------------------------------------------------
step('Découverte et suivi des projets');
const connectionId = created.body.id;
const repos = (await api('GET', `repositories?pageSize=200&connectionId=${connectionId}`)).body;
assert.equal(repos.total, 5, '5 dépôts découverts');
const ids = repos.items.map((r) => r.id);
assert.equal((await api('POST', 'repositories/track', { ids, isTracked: true })).status, 204);

const scanned = await waitFor('fin des scans', async () => {
  const list = (
    await api('GET', `repositories?tracked=true&pageSize=200&connectionId=${connectionId}`)
  ).body.items;
  return list.every((r) => r.scanStatus === 'ok' || r.scanStatus === 'error') ? list : null;
});
for (const r of scanned) {
  console.log(
    `  ${r.fullName.padEnd(22)} ${r.scanStatus.padEnd(5)} note ${r.security?.grade ?? '–'} (${r.security?.score ?? '–'})${r.scanError ? ` — ${r.scanError}` : ''}`,
  );
  assert.equal(r.scanStatus, 'ok', `${r.fullName} scanné sans erreur`);
}
const byName = Object.fromEntries(scanned.map((r) => [r.fullName.split('/')[1], r]));
assert.equal(byName['documentation'].security.score, 100, 'projet sans dépendance : 100/100');
assert.ok(
  byName['api-python'].security.counts.critical > 0,
  'django 3.2.0 : vulnérabilités critiques',
);

// --- 5. Vulnérabilités -------------------------------------------------------
step('Vulnérabilités');
const findings = (await api('GET', 'findings?pageSize=200')).body;
console.log(`  ${findings.total} vulnérabilités ouvertes`);
// minimist et lodash viennent de boutique-front : la liste globale peut dépasser une page.
const frontFindings = (
  await api('GET', `findings?repositoryId=${byName['boutique-front'].id}&pageSize=200`)
).body;
const minimist = frontFindings.items.find((f) => f.dependency.name === 'minimist');
assert.ok(minimist?.dependency.isDev, 'minimist marquée « dev »');
const lodash = frontFindings.items.find((f) => f.dependency.name === 'lodash');
assert.ok(lodash?.fixedVersion, 'version corrigée connue pour lodash');
// Filtré par projet : d'autres projets suivis peuvent remplir la première page.
assert.ok(
  (await api('GET', `findings?repositoryId=${byName['service-go'].id}&pageSize=1`)).body.total > 0,
  'Go analysé',
);

const ignored = await api('PATCH', `findings/${lodash.id}`, { status: 'ignored' });
assert.equal(ignored.status, 400, 'ignorer sans raison refusé');
assert.equal(
  (await api('PATCH', `findings/${lodash.id}`, { status: 'ignored', ignoreReason: 'test e2e' }))
    .status,
  204,
);
assert.equal((await api('PATCH', `findings/${lodash.id}`, { status: 'open' })).status, 204);

// --- 5 bis. Priorisation, ticket GitLab, santé des dépendances ------------------
step('EPSS, KEV, ticket GitLab, runtimes en fin de support');
const withEpss = findings.items.filter((f) => f.vulnerability.epssScore !== null);
console.log(
  `  ${withEpss.length} vulnérabilité(s) avec un score EPSS, ${findings.items.filter((f) => f.vulnerability.kev).length} exploitée(s) (KEV)`,
);
assert.ok(withEpss.length > 0, 'scores EPSS récupérés auprès de FIRST.org');
const exploitedOnly = (await api('GET', 'findings?exploited=true&pageSize=200')).body;
assert.ok(
  exploitedOnly.items.every((f) => f.vulnerability.kev),
  'filtre « exploitées »',
);

// Ticket : refusé avec un jeton read_api, accepté avec un jeton api, jamais en double.
const refused = await api('POST', `findings/${lodash.id}/issue`);
assert.equal(refused.status, 403, 'ticket refusé sans le scope api');
assert.equal(refused.body.error, 'scope_api_required');
await api('PATCH', `connections/${connectionId}`, { token: 'glpat-e2e-api-token' });
const issue = await api('POST', `findings/${lodash.id}/issue`);
assert.equal(issue.status, 201, 'ticket créé avec le scope api');
assert.match(issue.body.url, /\/-\/issues\/\d+$/);
const again = await api('POST', `findings/${lodash.id}/issue`);
assert.equal(again.body.url, issue.body.url, 'pas de second ticket pour la même CVE');
console.log(`  ticket GitLab : ${issue.body.url}`);

const pythonHealth = (await api('GET', `repositories/${byName['api-python'].id}/health`)).body;
const python38 = pythonHealth.runtimes.find((r) => r.product === 'python');
assert.equal(python38?.cycle, '3.8', 'Python 3.8 détecté dans le Dockerfile');
assert.equal(python38?.status, 'eol', 'Python 3.8 en fin de support');
const nodeHealth = (await api('GET', `repositories/${byName['boutique-front'].id}/health`)).body;
assert.equal(
  nodeHealth.runtimes.find((r) => r.product === 'nodejs')?.status,
  'eol',
  'engines.node >=16 : Node.js 16 en fin de support',
);
console.log(
  `  runtimes : Python ${python38.cycle} (${python38.status}), Node.js 16 ; paquets à surveiller : ${pythonHealth.packages.length + nodeHealth.packages.length}`,
);

// --- Images Docker et canaux Slack / Teams ----------------------------------
step('Images Docker (registre GitLab, image de base) et alertes Slack / Teams');
// Faux webhooks servis par mock-gitlab en HTTP.
const channels = await api('PUT', 'settings/alerts/channels', {
  slack: 'http://mock-gitlab:8080/slack',
  teams: 'http://mock-gitlab:8080/teams',
});
assert.equal(channels.status, 200);
assert.match(channels.body.slackWebhookHint, /mock-gitlab:8080/);
for (const channel of ['slack', 'teams']) {
  const test = await api('POST', 'settings/alerts/channels/test', { channel });
  assert.equal(test.status, 200, `message de test ${channel}`);
}
console.log('  webhooks Slack et Teams enregistrés, messages de test publiés');

// Le jeton a maintenant le scope api : l'image du registre GitLab peut être téléchargée.
const apiPython = byName['api-python'];
const scansBefore = (await api('GET', `repositories/${apiPython.id}`)).body.scans.length;
await api('POST', `repositories/${apiPython.id}/scan`);
const scannedRepo = await waitFor(
  'scan des images',
  async () => {
    const r = (await api('GET', `repositories/${apiPython.id}`)).body;
    return r.scans.length > scansBefore && r.scanStatus === 'ok' ? r : null;
  },
  600_000,
);
const images = scannedRepo.manifestFiles.filter((f) => f.kind === 'image');
const registryImage = images.find(
  (f) => f.path === 'image:mock-gitlab:8443/acme/api-python:latest',
);
assert.ok(registryImage, `image du registre GitLab analysée (${scannedRepo.scanError ?? ''})`);
const baseImage = images.find((f) => f.path.includes('library/python:3.8-slim'));
console.log(
  `  images : ${images.map((f) => `${f.path.slice(6)} (${f.dependencies} paquets)`).join(', ')}`,
);
if (!baseImage) console.log(`  image de base non analysée : ${scannedRepo.scanError}`);
const openssl = (
  await api('GET', `findings?repositoryId=${apiPython.id}&search=openssl&pageSize=50`)
).body;
assert.ok(openssl.total > 0, 'failles OpenSSL trouvées dans l’image Alpine');
assert.ok(
  openssl.items.every((f) => !f.dependency.isDirect),
  'paquets d’image comptés comme transitifs',
);
console.log(`  ${openssl.total} faille(s) OpenSSL dans l'image du registre`);

// Alertes immédiates déjà envoyées par mail : elles partent aussi sur Slack et Teams.
const chatHistory = await waitFor('alertes Slack / Teams', async () => {
  const history = (await api('GET', 'settings/alerts/history?pageSize=200')).body.items;
  const sent = history.filter(
    (n) => n.channel !== 'email' && n.level === 'critical' && n.status === 'sent',
  );
  return new Set(sent.map((n) => n.channel)).size === 2 ? sent : null;
});
console.log(`  ${chatHistory.length} alerte(s) immédiate(s) publiée(s) sur Slack et Teams`);

const dashboard = (await api('GET', 'dashboard')).body;
assert.ok(dashboard.trackedProjects >= 5);
console.log(
  `  tableau de bord : ${dashboard.openVulnerabilities.total} CVE, ${dashboard.affectedProjects}/${dashboard.trackedProjects} projets touchés, moyenne ${dashboard.averageScore}`,
);

// --- 6. SBOM ----------------------------------------------------------------
step('Export SBOM');
const sbom = await api('GET', `repositories/${byName['boutique-front'].id}/sbom`);
assert.equal(sbom.status, 200);
const bom = typeof sbom.body === 'string' ? JSON.parse(sbom.body) : sbom.body;
assert.equal(bom.bomFormat, 'CycloneDX');
assert.ok(bom.components.some((c) => c.purl === 'pkg:npm/lodash@4.17.15'));
console.log(`  CycloneDX ${bom.specVersion}, ${bom.components.length} composants`);

// --- 7. Alertes immédiates ----------------------------------------------------
step('Mails immédiats (score ≥ 9, dépendance directe de production)');
const immediate = await waitFor(
  'mails immédiats',
  async () => {
    const list = (await mails()).filter((m) => !/test/i.test(m.subject));
    return list.length > 0 ? list : null;
  },
  60_000,
);
for (const m of immediate) console.log(`  ✉ ${m.subject}`);
const djangoMail = immediate.find(
  (m) => m.html.includes('acme/api-python') && m.html.includes('acme/admin-python'),
);
assert.ok(djangoMail, 'un mail liste les deux projets Python touchés par la même CVE');
assert.ok(
  !immediate.some((m) => m.html.includes('minimist')),
  'minimist (dev) ne part pas en mail immédiat',
);

// Pas de doublon : un nouveau scan forcé ne renvoie rien.
const before = (await mails()).length;
await api('POST', `repositories/${byName['api-python'].id}/scan`);
await waitFor('re-scan', async () => {
  const r = (await api('GET', `repositories/${byName['api-python'].id}`)).body;
  return r.scanStatus === 'ok' && r.scans.length >= 2;
});
await sleep(3000);
assert.equal((await mails()).length, before, 'aucun doublon après un nouveau scan');
console.log('  pas de doublon après re-scan');

// Code inchangé : le scan quotidien est sauté.
const detail = (await api('GET', `repositories/${byName['service-go'].id}`)).body;
await api('POST', 'repositories/scan');
await waitFor('scan sans changement', async () => {
  const r = (await api('GET', `repositories/${byName['service-go'].id}`)).body;
  return r.scans.length > detail.scans.length && r.scanStatus === 'ok' ? r : null;
}).then((r) => {
  assert.equal(r.scans[0].status, 'skipped', 'code inchangé : scan sauté');
  console.log('  code inchangé : scan sauté');
});

const history = (await api('GET', 'settings/alerts/history?pageSize=10')).body;
assert.ok(history.items.length <= 10 && history.total >= history.items.length, 'historique paginé');
console.log(`  historique : ${history.total} envoi(s) d'alerte enregistrés`);

// --- Utilisateurs, rôles et partage ---------------------------------------
step('Utilisateurs : rôles, mot de passe temporaire, partage en consultation, blocage');
const adminCookie = cookie;
const B = 'invite@example.test';
const B_PASSWORD = 'mot-de-passe-invite-e2e';
/** Exécute des appels avec la session de B, puis revient à celle de l'admin. */
async function asB(fn) {
  cookie = bCookie;
  try {
    return await fn();
  } finally {
    bCookie = cookie;
    cookie = adminCookie;
  }
}
let bCookie = '';

// L'admin crée B (ou réinitialise son mot de passe si le scénario a déjà tourné).
let users = (await api('GET', 'users?pageSize=200')).body.items;
let b = users.find((u) => u.email === B);
let temporary;
if (b) {
  temporary = (await api('POST', `users/${b.id}/reset-password`)).body.temporaryPassword;
  await api('PATCH', `users/${b.id}`, { blocked: false });
} else {
  const createdB = await api('POST', 'users', { email: B, role: 'user' });
  assert.equal(createdB.status, 201, 'compte créé par un admin');
  temporary = createdB.body.temporaryPassword;
  b = { id: createdB.body.id };
}
assert.ok(temporary?.length >= 12, 'mot de passe temporaire');
const me = (await api('GET', 'auth/status')).body.user;
assert.equal(me.role, 'admin', 'le premier compte est admin');
const selfDemote = await api('PATCH', `users/${me.id}`, { role: 'user' });
assert.equal(selfDemote.status, 400, 'un admin ne peut pas retirer son propre rôle');

await asB(async () => {
  const loginB = await api('POST', 'auth/login', { email: B, password: temporary });
  assert.equal(loginB.status, 200);
  assert.equal(loginB.body.user.mustChangePassword, true, 'changement de mot de passe exigé');
  assert.equal((await api('GET', 'repositories')).status, 403, 'bloqué tant que non changé');
  const changed = await api('PUT', 'auth/password', {
    currentPassword: temporary,
    newPassword: B_PASSWORD,
  });
  assert.equal(changed.status, 204, 'mot de passe changé');
  // Le changement ferme les autres sessions : on se reconnecte.
  await api('POST', 'auth/login', { email: B, password: B_PASSWORD });
  // Re-run : les partages d'un passage précédent ont été retirés plus bas.
  assert.equal((await api('GET', 'repositories')).body.total, 0, 'B ne voit aucun projet');
  assert.equal((await api('GET', 'settings/smtp')).status, 403, 'serveur mail réservé aux admins');
  assert.equal((await api('GET', 'users')).status, 403, 'utilisateurs réservés aux admins');
});

// L'admin partage api-python avec B.
const sharedId = apiPython.id;
const share = await api('POST', `repositories/${sharedId}/shares`, { email: B });
assert.equal(share.status, 201, 'projet partagé');
assert.equal(
  (await api('POST', `repositories/${sharedId}/shares`, { email: 'inconnu@example.test' })).status,
  404,
  'invitation refusée sans compte',
);

await asB(async () => {
  const list = (await api('GET', 'repositories')).body;
  assert.equal(list.total, 1, 'B voit le projet partagé');
  assert.equal(list.items[0].access, 'viewer');
  assert.equal(list.items[0].ownerEmail, EMAIL);
  assert.equal(
    (await api('POST', `repositories/${sharedId}/scan`)).status,
    202,
    'B relance un scan',
  );
  assert.equal(
    (await api('PATCH', `repositories/${sharedId}`, { trackedBranch: 'dev' })).status,
    403,
    'B ne modifie pas le projet',
  );
  const findings = (await api('GET', `findings?repositoryId=${sharedId}&pageSize=1`)).body;
  assert.ok(findings.total > 0, 'B voit les vulnérabilités');
  assert.equal(findings.items[0].repository.canEdit, false);
  assert.equal(
    (await api('PATCH', `findings/${findings.items[0].id}`, { status: 'fixed' })).status,
    403,
    'B ne change pas le statut',
  );
  assert.equal(
    (await api('GET', `repositories/${byName['service-go'].id}`)).status,
    404,
    'projet non partagé invisible',
  );
  assert.equal((await api('GET', 'connections')).body.length, 0, 'B ne voit pas les connexions');
});
console.log('  B consulte api-python, relance un scan, ne modifie rien');

// Blocage : B est déconnecté et ne peut plus se connecter.
assert.equal((await api('PATCH', `users/${b.id}`, { blocked: true })).status, 204);
await asB(async () => {
  assert.equal((await api('GET', 'repositories')).status, 401, 'session de B fermée');
  const blockedLogin = await api('POST', 'auth/login', { email: B, password: B_PASSWORD });
  assert.equal(blockedLogin.status, 403, 'compte bloqué');
});
// Ménage pour un prochain passage.
await api('DELETE', `repositories/${sharedId}/shares/${b.id}`);
console.log('  compte bloqué : connexion refusée');

// --- Serveurs : inventaire des paquets système ------------------------------
step('Serveurs : jeton, envoi de l’inventaire (Debian 12), vulnérabilités');
const createdServer = await api('POST', 'servers', { name: 'e2e-debian' });
assert.equal(createdServer.status, 201, 'serveur ajouté');
const { id: serverId, token: serverToken, installCommand } = createdServer.body;
assert.match(installCommand, /install\.sh \| sudo TRACKCVE_TOKEN=tcv_/, 'commande d’installation');
const installer = await fetch(`${APP}/api/v1/agent/install.sh`);
assert.equal(installer.status, 200, 'script d’installation servi');

/** Envoi comme le script du serveur : texte brut, jeton en en-tête, sans cookie. */
const sendInventory = (token, body) =>
  fetch(`${APP}/api/v1/agent/inventory`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'text/plain' },
    body,
  });
const debianInventory = [
  '#trackcve-inventory 1',
  '#hostname e2e-debian',
  '#os-release',
  'ID=debian',
  'VERSION_ID="12"',
  'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"',
  '#packages dpkg',
  'ii \tlibssl3\t3.0.9-1\topenssl\t3.0.9-1',
  'ii \tbash\t5.2.15-2+b2\tbash\t5.2.15-2',
].join('\n');
assert.equal(
  (await sendInventory('tcv_faux', debianInventory)).status,
  401,
  'jeton inconnu refusé',
);
assert.equal(
  (await sendInventory(serverToken, debianInventory.replace('ID=debian', 'ID=arch'))).status,
  400,
  'système non géré refusé',
);
const sent = await sendInventory(serverToken, debianInventory);
assert.equal(sent.status, 200, 'inventaire reçu');
console.log(`  ${(await sent.text()).trim()}`);
const server = await waitFor('analyse du serveur', async () => {
  const r = (await api('GET', `repositories/${serverId}`)).body;
  return r.scanStatus === 'ok' ? r : null;
});
assert.equal(server.kind, 'server');
assert.equal(server.osName, 'Debian GNU/Linux 12 (bookworm)');
const dashWithServer = (await api('GET', 'dashboard')).body;
assert.ok(
  dashWithServer.trackedServers >= 1 && dashWithServer.affectedServers >= 1,
  'serveurs comptés',
);
assert.ok(
  dashWithServer.worstServers.some((w) => w.repositoryId === serverId),
  'serveur dans le classement du tableau de bord',
);
assert.ok(
  !dashWithServer.worstProjects.some((w) => w.repositoryId === serverId),
  'serveur absent du classement des projets',
);
const serverFindings = (await api('GET', `findings?repositoryId=${serverId}&pageSize=200`)).body;
assert.ok(
  serverFindings.items.some((f) => f.dependency.name === 'openssl'),
  'openssl 3.0.9 (Debian 12) vulnérable',
);
assert.ok(
  !(await api('GET', 'repositories?pageSize=200')).body.items.some((r) => r.id === serverId),
  'le serveur n’apparaît pas dans les projets',
);
console.log(
  `  ${serverFindings.total} vulnérabilité(s) sur le serveur, note ${server.security.grade}`,
);
// Nouveau jeton : l'ancien ne marche plus.
const renewed = (await api('POST', `servers/${serverId}/token`)).body;
assert.equal(
  (await sendInventory(serverToken, debianInventory)).status,
  401,
  'ancien jeton refusé',
);
assert.equal((await sendInventory(renewed.token, debianInventory)).status, 200, 'nouveau jeton');
assert.equal((await api('DELETE', `servers/${serverId}`)).status, 204, 'serveur supprimé');

// --- Filtre par fichier et serveur MCP ------------------------------------
step('Filtre par fichier ; serveur MCP avec un jeton personnel');
const pythonDetail = (await api('GET', `repositories/${byName['api-python'].id}`)).body;
const requirements = pythonDetail.manifestFiles.find((m) => m.path === 'requirements.txt');
const byFile = (
  await api(
    'GET',
    `findings?repositoryId=${pythonDetail.id}&manifestFileId=${requirements.id}&pageSize=200`,
  )
).body;
assert.ok(byFile.total > 0, 'vulnérabilités de requirements.txt');
assert.ok(
  byFile.items.every((f) => f.dependency.manifestPath === 'requirements.txt'),
  'filtre par fichier',
);

const pat = await api('POST', 'tokens', { name: 'e2e', expiresInDays: 30 });
assert.equal(pat.status, 201);
assert.match(pat.body.token, /^tcv_pat_/);
let rpcId = 0;
/** Appel JSON-RPC au serveur MCP, comme un client (Claude Code, etc.). */
async function mcp(token, method, params = {}) {
  const response = await fetch(`${APP}/api/v1/mcp`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcId, method, params }),
  });
  return { status: response.status, body: await response.json() };
}
assert.equal((await mcp('tcv_pat_faux', 'tools/list')).status, 401, 'jeton MCP inconnu refusé');
const init = await mcp(pat.body.token, 'initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'e2e', version: '1.0.0' },
});
assert.equal(init.body.result.serverInfo.name, 'trackcve');
const tools = (await mcp(pat.body.token, 'tools/list')).body.result.tools.map((t) => t.name);
for (const name of ['get_dashboard', 'list_projects', 'list_vulnerabilities', 'rescan_project'])
  assert.ok(tools.includes(name), `outil ${name}`);
/** Appelle un outil et décode son résultat JSON. */
async function callTool(name, args = {}) {
  const { body } = await mcp(pat.body.token, 'tools/call', { name, arguments: args });
  return { isError: body.result.isError === true, data: JSON.parse(body.result.content[0].text) };
}
const mcpDashboard = await callTool('get_dashboard');
assert.equal(
  mcpDashboard.data.openVulnerabilities.total,
  (await api('GET', 'dashboard')).body.openVulnerabilities.total,
);
const mcpVulns = await callTool('list_vulnerabilities', {
  projectId: pythonDetail.id,
  fileId: requirements.id,
  pageSize: 5,
});
assert.equal(mcpVulns.data.total, byFile.total, 'MCP : mêmes vulnérabilités que l’API');
const notMine = await mcp(pat.body.token, 'tools/call', {
  name: 'get_project',
  arguments: { projectId: 999999 },
});
assert.equal(notMine.body.result.isError, true, 'projet inconnu : erreur pour le modèle');
console.log(
  `  ${tools.length} outils MCP ; ${mcpVulns.data.total} vulnérabilité(s) dans requirements.txt`,
);
await api('DELETE', `tokens/${pat.body.id}`);
assert.equal((await mcp(pat.body.token, 'tools/list')).status, 401, 'jeton supprimé refusé');

// --- GitHub (faux GitHub Enterprise Server) ---------------------------------
step('Connexion GitHub : jeton à accès précis, dépôts, scan, ticket');
const badGitHub = await api('POST', 'connections', {
  provider: 'github',
  label: 'GitHub e2e',
  baseUrl: GITLAB.baseUrl,
  token: 'github_pat_faux_jeton',
  caCertificate: CA,
});
assert.equal(badGitHub.status, 422, 'mauvais jeton GitHub refusé');
const github = await api('POST', 'connections', {
  provider: 'github',
  label: 'GitHub e2e',
  baseUrl: GITLAB.baseUrl,
  token: 'github_pat_e2e_test_token',
  caCertificate: CA,
});
assert.equal(github.status, 201, `connexion GitHub : ${JSON.stringify(github.body)}`);
console.log(`  ${github.body.check.message}`);
const githubConnection = (await api('GET', 'connections')).body.find(
  (c) => c.id === github.body.id,
);
assert.equal(githubConnection.provider, 'github');
assert.equal(githubConnection.username, 'e2e-octocat');
const githubRepos = (await api('GET', `repositories?pageSize=200&connectionId=${github.body.id}`))
  .body.items;
const goRepo = githubRepos.find((r) => r.fullName === 'octo/service-go');
assert.ok(goRepo && goRepo.provider === 'github', 'dépôts GitHub découverts');
await api('POST', 'repositories/track', { ids: [goRepo.id], isTracked: true });
const goScanned = await waitFor('scan du dépôt GitHub', async () => {
  const r = (await api('GET', `repositories/${goRepo.id}`)).body;
  return r.scanStatus === 'ok' ? r : null;
});
const goFindings = (await api('GET', `findings?repositoryId=${goRepo.id}&pageSize=200`)).body;
assert.ok(goFindings.total > 0, 'vulnérabilités trouvées dans go.mod lu sur GitHub');
assert.equal(goFindings.items[0].repository.provider, 'github');
const githubIssue = await api('POST', `findings/${goFindings.items[0].id}/issue`);
assert.equal(githubIssue.status, 201, `ticket GitHub : ${JSON.stringify(githubIssue.body)}`);
assert.match(githubIssue.body.url, /\/octo\/service-go\/issues\/\d+$/);
console.log(
  `  octo/service-go : ${goFindings.total} vulnérabilité(s), note ${goScanned.security.grade}, ticket ${githubIssue.body.url}`,
);
assert.equal((await api('DELETE', `connections/${github.body.id}`)).status, 204);

console.log('\n✅ Scénario de bout en bout réussi');
