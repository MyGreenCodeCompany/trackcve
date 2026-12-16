/**
 * Faux GitLab pour les tests de bout en bout (sans dépendance, Node seul).
 *
 * Il imite les quelques routes de l'API v4 qu'utilise TrackCVE, en HTTPS avec un
 * certificat émis par une autorité de test (pour vérifier le champ « certificat interne ») :
 *   GET /api/v4/personal_access_tokens/self
 *   GET /api/v4/user
 *   GET /api/v4/projects                                  (pagination par en-tête Link)
 *   GET /api/v4/projects/:id/repository/branches/:branch
 *   GET /api/v4/projects/:id/repository/tree              (pagination par en-tête Link)
 *   GET /api/v4/projects/:id/repository/files/:path/raw
 *   POST /api/v4/projects/:id/issues                      (jeton avec le scope api seulement)
 *   GET /api/v4/projects/:id/registry/repositories        (image « latest » pour acme/api-python)
 *
 * Il imite aussi GitHub Enterprise Server (API REST sous /api/v3, jeton MOCK_GITHUB_TOKEN) :
 *   GET /api/v3/user, GET /api/v3/user/repos, puis sous /api/v3/repositories/:id :
 *   branches/:branch, git/trees/:sha?recursive=1, contents/:path (brut), POST issues.
 * Les mêmes dépôts y apparaissent sous « octo/<projet> », avec un identifiant 1000 + n.
 *
 * Il sert aussi un mini registre de conteneurs (API OCI, jeton obtenu via /jwt/auth comme
 * GitLab, seulement avec le jeton api) contenant une image Alpine 3.18 avec un vieil
 * OpenSSL, et, en HTTP sur le port WEBHOOK_PORT, un faux webhook Slack / Teams qui garde
 * les messages reçus (GET /messages pour les relire).
 *
 * Les dépôts sont les dossiers de `fixtures/<groupe>/<projet>`. Le SHA du « dernier commit »
 * est l'empreinte du contenu : modifier un fichier simule donc un nouveau push.
 *
 * Variables : MOCK_TOKEN (jeton read_api), MOCK_API_TOKEN (jeton api, qui peut créer des
 * tickets), TOKEN_EXPIRES_IN_DAYS, TLS_CERT, TLS_KEY, PORT.
 */
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'node:https';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const FIXTURES = new URL('./fixtures/', import.meta.url).pathname;
const TOKEN = process.env.MOCK_TOKEN ?? 'glpat-e2e-test-token';
const API_TOKEN = process.env.MOCK_API_TOKEN ?? 'glpat-e2e-api-token';
const GITHUB_TOKEN = process.env.MOCK_GITHUB_TOKEN ?? 'github_pat_e2e_test_token';
/** Tickets créés (en mémoire). */
const issues = [];
const EXPIRES_IN_DAYS = Number(process.env.TOKEN_EXPIRES_IN_DAYS ?? 10);
const PORT = Number(process.env.PORT ?? 8443);
const WEBHOOK_PORT = Number(process.env.WEBHOOK_PORT ?? 8080);
/** Messages reçus par le faux webhook Slack / Teams. */
const webhookMessages = [];

/** En-tête tar (ustar) minimal pour un fichier. */
function tarEntry(name, content) {
  const data = Buffer.from(content);
  const header = Buffer.alloc(512);
  const octal = (value, length) => value.toString(8).padStart(length - 1, '0');
  header.write(name, 0, 100);
  header.write(octal(0o644, 8), 100);
  header.write(octal(0, 8), 108);
  header.write(octal(0, 8), 116);
  header.write(octal(data.length, 12), 124);
  header.write(octal(0, 12), 136);
  header.write('        ', 148);
  header.write('0', 156);
  header.write('ustar', 257);
  header.write('00', 263);
  let sum = 0;
  for (const byte of header) sum += byte;
  header.write(`${octal(sum, 7)}\0 `, 148);
  return Buffer.concat([header, data, Buffer.alloc((512 - (data.length % 512)) % 512)]);
}

const sha256 = (data) => `sha256:${createHash('sha256').update(data).digest('hex')}`;

/** Image de test : Alpine 3.18 avec OpenSSL 3.1.4 (vulnérable), une seule couche. */
function buildImage() {
  const layerTar = Buffer.concat([
    tarEntry('etc/alpine-release', '3.18.4\n'),
    tarEntry('etc/os-release', 'NAME="Alpine Linux"\nID=alpine\nVERSION_ID=3.18.4\n'),
    tarEntry(
      'lib/apk/db/installed',
      'P:libcrypto3\nV:3.1.4-r0\nA:x86_64\no:openssl\n\nP:musl\nV:1.2.4-r2\nA:x86_64\no:musl\n\n',
    ),
    Buffer.alloc(1024),
  ]);
  const layer = gzipSync(layerTar);
  const config = Buffer.from(
    JSON.stringify({
      architecture: 'amd64',
      os: 'linux',
      rootfs: { type: 'layers', diff_ids: [sha256(layerTar)] },
      config: {},
    }),
  );
  const manifest = Buffer.from(
    JSON.stringify({
      schemaVersion: 2,
      mediaType: 'application/vnd.oci.image.manifest.v1+json',
      config: {
        mediaType: 'application/vnd.oci.image.config.v1+json',
        digest: sha256(config),
        size: config.length,
      },
      layers: [
        {
          mediaType: 'application/vnd.oci.image.layer.v1.tar+gzip',
          digest: sha256(layer),
          size: layer.length,
        },
      ],
    }),
  );
  const blobs = new Map([
    [sha256(config), config],
    [sha256(layer), layer],
  ]);
  return { manifest, digest: sha256(manifest), blobs };
}
const IMAGE = buildImage();
/** Jetons de registre délivrés par /jwt/auth. */
const registryTokens = new Set();

/**
 * Mini registre : /jwt/auth (identifiants Basic, jeton api uniquement) puis
 * /v2/acme/api-python/manifests/latest et /v2/acme/api-python/blobs/<empreinte>.
 */
function handleRegistry(req, res, url) {
  if (url.pathname === '/jwt/auth') {
    const [, password] = Buffer.from(
      (req.headers.authorization ?? '').replace(/^Basic /, ''),
      'base64',
    )
      .toString()
      .split(':');
    if (password !== API_TOKEN) return send(res, 401, { message: 'read_registry requis' });
    const token = randomBytes(16).toString('hex');
    registryTokens.add(token);
    return send(res, 200, { token });
  }
  const bearer = (req.headers.authorization ?? '').replace(/^Bearer /, '');
  if (!registryTokens.has(bearer)) {
    res.setHeader(
      'WWW-Authenticate',
      `Bearer realm="https://${req.headers.host}/jwt/auth",service="container_registry",scope="repository:acme/api-python:pull"`,
    );
    return send(res, 401, { errors: [{ code: 'UNAUTHORIZED' }] });
  }
  if (
    url.pathname === '/v2/acme/api-python/manifests/latest' ||
    url.pathname === `/v2/acme/api-python/manifests/${IMAGE.digest}`
  ) {
    res.writeHead(200, {
      'Content-Type': 'application/vnd.oci.image.manifest.v1+json',
      'Docker-Content-Digest': IMAGE.digest,
      'Content-Length': IMAGE.manifest.length,
    });
    return res.end(req.method === 'HEAD' ? undefined : IMAGE.manifest);
  }
  const blob = /^\/v2\/acme\/api-python\/blobs\/(sha256:[a-f0-9]+)$/.exec(url.pathname);
  if (blob && IMAGE.blobs.has(blob[1])) {
    const data = IMAGE.blobs.get(blob[1]);
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': data.length,
    });
    return res.end(data);
  }
  return send(res, 404, { errors: [{ code: 'NOT_FOUND' }] });
}

/** Projets lus à chaque requête : on peut modifier les fixtures sans redémarrer. */
function loadProjects() {
  const projects = [];
  for (const group of readdirSync(FIXTURES).sort()) {
    for (const name of readdirSync(join(FIXTURES, group)).sort()) {
      const dir = join(FIXTURES, group, name);
      const files = filesUnder(dir);
      const sha = createHash('sha1');
      for (const file of files) sha.update(file).update(readFileSync(join(dir, file)));
      projects.push({
        id: projects.length + 1,
        path_with_namespace: `${group}/${name}`,
        description: `Projet de test ${name}`,
        default_branch: 'main',
        web_url: `https://mock-gitlab:${PORT}/${group}/${name}`,
        dir,
        files,
        sha: sha.digest('hex'),
      });
    }
  }
  return projects;
}

/** Fichiers d'un dossier, récursivement, en chemins relatifs triés. */
function filesUnder(dir, prefix = '') {
  return readdirSync(join(dir, prefix))
    .sort()
    .flatMap((name) => {
      const path = prefix ? `${prefix}/${name}` : name;
      return statSync(join(dir, path)).isDirectory() ? filesUnder(dir, path) : [path];
    });
}

/** Découpe une liste en pages et ajoute l'en-tête Link « next » comme GitLab. */
function paginate(req, res, url, items) {
  const perPage = Math.min(Number(url.searchParams.get('per_page') ?? 20), 100);
  const page = Number(url.searchParams.get('page') ?? 1);
  const slice = items.slice((page - 1) * perPage, page * perPage);
  if (page * perPage < items.length) {
    const next = new URL(url);
    next.searchParams.set('page', String(page + 1));
    res.setHeader(
      'Link',
      `<https://${req.headers.host}${next.pathname}${next.search}>; rel="next"`,
    );
  }
  return slice;
}

function send(res, status, body) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain' : 'application/json',
    'Content-Length': Buffer.byteLength(text),
  });
  res.end(text);
}

function handle(req, res) {
  const url = new URL(req.url, `https://${req.headers.host}`);
  console.log(req.method, url.pathname + url.search);
  if (url.pathname === '/jwt/auth' || url.pathname.startsWith('/v2/'))
    return handleRegistry(req, res, url);
  if (url.pathname.startsWith('/api/v3/')) return handleGitHub(req, res, url);
  const token = req.headers['private-token'];
  if (token !== TOKEN && token !== API_TOKEN)
    return send(res, 401, { message: '401 Unauthorized' });

  const path = url.pathname.replace(/^\/api\/v4/, '');
  if (path === '/personal_access_tokens/self') {
    const expires = new Date(Date.now() + EXPIRES_IN_DAYS * 86_400_000).toISOString().slice(0, 10);
    return send(res, 200, {
      name: 'trackcve',
      scopes: token === API_TOKEN ? ['api'] : ['read_api'],
      active: true,
      revoked: false,
      expires_at: expires,
    });
  }
  if (path === '/user') return send(res, 200, { username: 'e2e-user' });

  const projects = loadProjects();
  if (path === '/projects') {
    const list = projects.map(({ dir: _dir, files: _files, sha: _sha, ...p }) => p);
    return send(res, 200, paginate(req, res, url, list));
  }

  const registryMatch = /^\/projects\/([^/]+)\/registry\/repositories$/.exec(path);
  if (registryMatch) {
    const project = projects.find((p) => String(p.id) === decodeURIComponent(registryMatch[1]));
    if (!project) return send(res, 404, { message: '404 Project Not Found' });
    if (project.path_with_namespace !== 'acme/api-python') return send(res, 200, []);
    const location = `${req.headers.host}/acme/api-python`;
    return send(res, 200, [
      {
        path: 'acme/api-python',
        location,
        tags: [{ name: 'latest', location: `${location}:latest` }],
      },
    ]);
  }

  const issueMatch = /^\/projects\/([^/]+)\/issues$/.exec(path);
  if (issueMatch && req.method === 'POST') {
    const project = projects.find((p) => String(p.id) === decodeURIComponent(issueMatch[1]));
    if (!project) return send(res, 404, { message: '404 Project Not Found' });
    if (token !== API_TOKEN) return send(res, 403, { message: '403 Forbidden' });
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const data = JSON.parse(body);
      const iid = issues.filter((i) => i.project === project.id).length + 1;
      issues.push({ project: project.id, iid, title: data.title });
      console.log('Ticket créé :', data.title);
      send(res, 201, { iid, web_url: `${project.web_url}/-/issues/${iid}`, title: data.title });
    });
    return;
  }

  const match = /^\/projects\/([^/]+)\/repository\/(.+)$/.exec(path);
  const id = match && decodeURIComponent(match[1]);
  const project =
    match && projects.find((p) => String(p.id) === id || p.path_with_namespace === id);
  if (!project) return send(res, 404, { message: '404 Project Not Found' });
  const rest = match[2];

  if (rest.startsWith('branches/')) {
    const branch = decodeURIComponent(rest.slice('branches/'.length));
    if (branch !== 'main') return send(res, 404, { message: '404 Branch Not Found' });
    return send(res, 200, { name: 'main', commit: { id: project.sha } });
  }
  if (rest === 'tree') {
    const dirs = new Set();
    for (const file of project.files) {
      const parts = file.split('/');
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    const entries = [
      ...[...dirs].map((p) => ({ path: p, type: 'tree' })),
      ...project.files.map((p) => ({ path: p, type: 'blob' })),
    ];
    return send(res, 200, paginate(req, res, url, entries));
  }
  const fileMatch = /^files\/(.+)\/raw$/.exec(rest);
  if (fileMatch) {
    const file = decodeURIComponent(fileMatch[1]);
    if (!project.files.includes(file)) return send(res, 404, { message: '404 File Not Found' });
    return send(res, 200, readFileSync(join(project.dir, file), 'utf8'));
  }
  return send(res, 404, { message: '404 Not Found' });
}

/** Faux GitHub Enterprise Server : les dépôts des fixtures, sous « octo/ ». */
function handleGitHub(req, res, url) {
  if (req.headers.authorization !== `Bearer ${GITHUB_TOKEN}`)
    return send(res, 401, { message: 'Bad credentials' });
  const path = url.pathname.replace(/^\/api\/v3/, '');
  const repos = loadProjects().map((p) => ({
    ...p,
    id: 1000 + p.id,
    full_name: `octo/${p.path_with_namespace.split('/')[1]}`,
    html_url: `https://mock-gitlab:${PORT}/octo/${p.path_with_namespace.split('/')[1]}`,
  }));
  if (path === '/user') {
    // Jeton à accès précis : pas d'en-tête x-oauth-scopes.
    const expires = new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10);
    res.setHeader('github-authentication-token-expiration', `${expires} 00:00:00 UTC`);
    return send(res, 200, { login: 'e2e-octocat' });
  }
  if (path === '/user/repos') {
    const list = repos.map((r) => ({
      id: r.id,
      full_name: r.full_name,
      description: r.description,
      default_branch: 'main',
      html_url: r.html_url,
      archived: false,
      size: 1,
    }));
    return send(res, 200, paginate(req, res, url, list));
  }
  const match = /^\/repositories\/(\d+)\/(.+)$/.exec(path);
  const repo = match && repos.find((r) => String(r.id) === match[1]);
  if (!repo) return send(res, 404, { message: 'Not Found' });
  const rest = match[2];
  if (rest === 'issues' && req.method === 'POST') {
    let body = '';
    req.on('data', (chunk) => (body += chunk));
    req.on('end', () => {
      const data = JSON.parse(body);
      const number = issues.filter((i) => i.project === repo.id).length + 1;
      issues.push({ project: repo.id, iid: number, title: data.title });
      console.log('Ticket GitHub créé :', data.title);
      send(res, 201, { number, html_url: `${repo.html_url}/issues/${number}` });
    });
    return;
  }
  if (rest === 'branches/main') return send(res, 200, { name: 'main', commit: { sha: repo.sha } });
  if (rest.startsWith('git/trees/')) {
    const dirs = new Set();
    for (const file of repo.files) {
      const parts = file.split('/');
      for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'));
    }
    return send(res, 200, {
      sha: repo.sha,
      truncated: false,
      tree: [
        ...[...dirs].map((p) => ({ path: p, type: 'tree' })),
        ...repo.files.map((p) => ({ path: p, type: 'blob' })),
      ],
    });
  }
  if (rest.startsWith('contents/')) {
    const file = rest.slice('contents/'.length).split('/').map(decodeURIComponent).join('/');
    if (!repo.files.includes(file)) return send(res, 404, { message: 'Not Found' });
    return send(res, 200, readFileSync(join(repo.dir, file), 'utf8'));
  }
  return send(res, 404, { message: 'Not Found' });
}

createServer(
  { cert: readFileSync(process.env.TLS_CERT), key: readFileSync(process.env.TLS_KEY) },
  (req, res) => {
    try {
      handle(req, res);
    } catch (error) {
      console.error(error);
      send(res, 500, { message: String(error) });
    }
  },
).listen(PORT, () => console.log(`Faux GitLab prêt sur https://0.0.0.0:${PORT}`));

// Faux webhook Slack / Teams (HTTP) : POST /slack et /teams enregistrent le message.
createHttpServer((req, res) => {
  if (req.method === 'GET' && req.url === '/messages') return send(res, 200, webhookMessages);
  let body = '';
  req.on('data', (chunk) => (body += chunk));
  req.on('end', () => {
    webhookMessages.push({ channel: req.url.slice(1), body: JSON.parse(body || '{}') });
    console.log('Webhook reçu :', req.url);
    // Slack répond « ok » (200), un workflow Teams répond 202.
    if (req.url === '/teams') return send(res, 202, '');
    return send(res, 200, 'ok');
  });
}).listen(WEBHOOK_PORT, () => console.log(`Faux webhook prêt sur http://0.0.0.0:${WEBHOOK_PORT}`));
