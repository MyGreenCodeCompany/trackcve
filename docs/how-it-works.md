# TrackCVE: how it works

English · [Français](how-it-works.fr.md)

> Technical reference. To get started, see the [README](../README.md) and the
> [installation guide](installation.md).

## How it works

1. **GitLab and GitHub connections**: you declare one or more instances (URL, `read_api` token, optional internal certificate). TrackCVE tests the token (validity, permissions, expiry date) and discovers the accessible repositories.
2. **Projects**: you tick the repositories to track and, if needed, the branch (by default, the repository's default branch).
3. **Scan**: TrackCVE reads the repository tree through the API, downloads only the dependency files (lockfiles and manifests, at most 500 files and 10 MB per file), has osv-scanner analyse them and stores the inventory (package, version, direct or transitive, dev or prod). The code is never cloned or run.
4. **Matching**: the inventory is compared with OSV.dev. Aliases (CVE, GHSA, PYSEC…) are merged: one vulnerability = one row. The CVSS score (3.1, 3.0, 4.0 or 2.0) is computed from the vector.
5. **Prioritisation**: each CVE gets its **EPSS** score (exploit probability, FIRST.org) and, if it is actively exploited, the **KEV** badge (CISA catalog). A KEV vulnerability is treated as critical.
6. **Alerts**: each vulnerability is classified (immediate, daily, monthly) then sent only once per level and per channel: email, and if you enable them **Slack** and **Microsoft Teams** (incoming webhooks, same rules). If its score goes up, or if it enters the KEV catalog, it is sent again at the higher level.
7. **Fixing**: from a vulnerability's detail page, one click creates a **GitLab or GitHub issue** (affected dependencies, fixed version, links). Optional: it needs a token with the `api` scope (GitLab) or the _Issues_ write permission (GitHub).
8. **Docker images**: at each full scan, TrackCVE downloads (without Docker) the base images of the Dockerfiles and the images in the project's GitLab registry, and osv-scanner lists their system packages (Debian, Alpine, Ubuntu…) and language packages. They join the inventory as transitive dependencies of an `image:<reference>` "file".
9. **Maintenance**: TrackCVE flags direct dependencies that are **deprecated or have had no new release for 24 months** (deps.dev, Packagist) and **end-of-life runtimes** (Node.js, Python, PHP, Go, Ruby read from Dockerfiles, `.nvmrc`, `engines`, `requires-python`…, dates from endoflife.date).

| Background job | When                   | Role                                                                                            |
| -------------- | ---------------------- | ----------------------------------------------------------------------------------------------- |
| Scan           | on demand, when added  | One repository at a time per project, `SCAN_CONCURRENCY` in parallel, 2 retries                 |
| `sync-all`     | every night (2:00 UTC) | Refreshes the repository list, then rescans **only the repositories whose code changed**        |
| `match-all`    | every 6 hours          | Rechecks the whole inventory against OSV.dev (a CVE can be published for an old dependency)     |
| `enrich-daily` | every night (3:30 UTC) | Refreshes EPSS, the KEV catalog, package health and end-of-life data, then sends the alerts due |
| `alerts-tick`  | every 5 minutes        | Pending immediate emails, daily digest and monthly report when due, token checks                |

Jobs use [pg-boss](https://github.com/timgit/pg-boss): the queue lives in PostgreSQL, there is no Redis to add.

---

## Configuration

| Where         | What                                                                                                                                      |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `.env` file   | What is needed at startup: database, encryption key, port, log level. See [`.env.example`](../.env.example).                              |
| Web interface | GitLab / GitHub connections, tracked projects, alert thresholds and times, **SMTP server** (host, port, credentials, sender, test email). |

Environment variables:

| Variable                                                 | Default                             | Role                                                                                  |
| -------------------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                           | (required)                          | PostgreSQL connection                                                                 |
| `APP_ENCRYPTION_KEY`                                     | (required)                          | AES-256 key (32 bytes in base64) for the secrets stored in the database               |
| `PORT` / `LOG_LEVEL`                                     | `3000` / `info`                     | Listening port inside the container, log level                                        |
| `APP_PUBLIC_URL`                                         | –                                   | Public address of TrackCVE, for links in emails                                       |
| `TRUST_PROXY`                                            | `false`                             | `true` behind an HTTPS reverse proxy (`Secure` cookie, real IP for the sign-in limit) |
| `SCAN_CONCURRENCY`                                       | `2`                                 | Number of repositories scanned in parallel                                            |
| `OSV_API_URL`                                            | `https://api.osv.dev`               | OSV API (or an internal mirror)                                                       |
| `OSV_SCANNER_PATH`                                       | `osv-scanner`                       | Path to the binary (already installed in the Docker image)                            |
| `EPSS_API_URL`, `KEV_FEED_URL`                           | FIRST.org, CISA                     | Prioritisation sources (or internal mirrors)                                          |
| `DEPS_DEV_API_URL`, `PACKAGIST_URL`, `ENDOFLIFE_API_URL` | deps.dev, Packagist, endoflife.date | Sources for dependency and runtime health                                             |
| `STALE_PACKAGE_MONTHS`                                   | `24`                                | A package with no new release for this many months is flagged "abandoned?"            |
| `SMTP_HOST`, `SMTP_PORT`…                                | `localhost:1025`                    | **Initial** SMTP values; after that, the "Mail server" screen is the reference        |

### Connecting to GitLab

Create an access token (_Personal_ or _Group Access Token_) with:

- the **`read_api`** scope (read-only, recommended);
- additionally the **`read_registry`** scope, to analyse the images in the projects' GitLab registry; or the **`api`** scope if you want to create GitLab issues from TrackCVE (this scope also grants full write access: keep it for a service account limited to the _Reporter_ role);
- an **expiry date**;
- ideally, on your instance, a dedicated **service account** rather than your personal account.

If your instance uses a certificate issued by an internal authority, paste that authority's certificate
(PEM format) into the connection's "Internal certificate" field. It is only used for that connection.

TrackCVE warns you by email **14 days before the token expires**, or as soon as it is rejected.

### Connecting to GitHub

Menu **Connections > Add a connection > GitHub**. Preferably create a **fine-grained** token
(_Settings > Developer settings > Fine-grained tokens_):

- the repositories to monitor (or all of them);
- **Contents** and **Metadata** permissions, read-only;
- **Issues** read and write, only to create issues from TrackCVE;
- an **expiry date** (TrackCVE warns you 14 days before).

A _classic_ token with the `repo` scope works too, but it grants write access to all your repositories. For GitHub
Enterprise Server, enter the instance URL (`https://github.your-domain.com`); the `/api/v3` API path is inferred.

### Servers

Menu **Servers > Add a server**: TrackCVE shows a command to paste on the server
(`curl … | sudo TRACKCVE_TOKEN=… sh`). It schedules a daily report of the installed packages
(dpkg, rpm or apk) and sends a first one right away. The packages are compared with the distribution's OSV
advisories (Debian, Ubuntu, RHEL, Rocky Linux, AlmaLinux, Alpine), with the same alerts, the same score and the
operating system's end of life (endoflife.date). TrackCVE has no access to the servers: each one sends its inventory
with a token that can do nothing else. Details: [installation guide](installation.md#8b-monitor-your-servers-packages).

### AI assistant (MCP)

TrackCVE exposes an [MCP](https://modelcontextprotocol.io) server at `/api/v1/mcp` (HTTP transport):
an assistant such as Claude can read the dashboard, projects, servers and vulnerabilities,
start a scan, or ignore / mark a vulnerability as fixed.

1. **My account > AI assistant (MCP) > Create a token** (valid from 30 days to 1 year). The token (`tcv_pat_…`) is
   shown only once.
2. TrackCVE shows the command ready to paste, for example for Claude Code:

   ```bash
   claude mcp add --transport http trackcve https://trackcve.your-domain.com/api/v1/mcp --header "Authorization: Bearer tcv_pat_…"
   ```

The token has **exactly the rights of the account**: same visible projects, ignoring a vulnerability only on its
own projects. It stops working if it is deleted, if it expires or if the account is blocked.

| Tool                       | Role                                                                      |
| -------------------------- | ------------------------------------------------------------------------- |
| `get_dashboard`            | Open CVEs, affected projects and servers, rankings                        |
| `list_projects`            | Projects or servers, with their score                                     |
| `get_project`              | Detail: analysed files and images, end-of-life runtimes                   |
| `list_vulnerabilities`     | Vulnerabilities filtered by project, file, severity, status, exploitation |
| `rescan_project`           | Starts a scan                                                             |
| `set_vulnerability_status` | Ignores (with a reason), marks as fixed or reopens                        |

### Users and sharing

- The account created at first start is an **admin**.
- An admin creates the other accounts in "Users": TrackCVE shows a **temporary password** once, to pass on; the person chooses their own at first sign-in. The admin can also block an account, reset its password or make it an admin.
- Only admins configure the **mail server**, shared by everyone. Otherwise, an admin sees the same things as a user.
- Each user adds **their own** GitLab or GitHub connections with **their own** token and only sees their projects.
- On a project page, "Share" invites another user (who must already have an account). The guest can view the project, receives its alerts according to their own settings and can start a scan; they cannot change anything.

### Slack and Microsoft Teams

In the "Alerts" screen, paste the address of an incoming webhook, then "Send a test message":

- **Slack**: create an app at api.slack.com/apps, enable _Incoming Webhooks_ and add a webhook to the channel you want (`https://hooks.slack.com/services/…`);
- **Teams**: in the channel, "…" menu > _Workflows_ > template "Post to a channel when a webhook request is received" (Microsoft is retiring the old Office 365 connectors). The message is an Adaptive Card.

The alerts are the same as the emails (immediate, daily digest, monthly report), without duplicates, tracked separately per channel: a channel that was down catches up on its alerts at the next run. The webhook address is a secret: encrypted in the database and never shown again.

### Security

- Default admin account at first start, then accounts created by an admin; temporary password to change at first sign-in; passwords hashed with **Argon2id**; session in an `HttpOnly`, `SameSite=Strict` cookie (closed after 30 minutes of inactivity and 12 hours at most, adjustable by an admin); 10 failed sign-ins per 15 minutes per IP address. A blocked account loses its sessions immediately.
- Every request checks the right to the project: a project neither owned nor shared returns 404, a change by a guest returns 403.
- GitLab / GitHub tokens, webhooks and the SMTP password are **encrypted in the database** (AES-256-GCM) and never sent back to the interface.
- The token is only sent to the declared instance URL (including when following pagination).
- Repository content is treated as untrusted: bounded size, checked paths, no code run.
- TrackCVE never writes to GitLab or GitHub, except when you click "Create issue" (`api` scope or _Issues_ permission required, with no automatic retry so that no duplicate is ever created).
- The GitLab token is only sent to the instance's registry (host announced by the GitLab API); public images are downloaded without credentials. Images are never run: osv-scanner only reads their files.
- Data sent to public services: CVE identifiers (FIRST.org), public package names (deps.dev, Packagist). No project or repository names.
- In production, put TrackCVE behind an HTTPS reverse proxy and set `TRUST_PROXY=true`.

## Architecture

```
┌──────────────┐  /api/v1  ┌────────────────────────────────┐
│ React (Vite) │ ────────► │ Express 5 (TypeScript)         │──► GitLab / GitHub (API)
└──────────────┘           │  · GitLab, GitHub connectors   │──► OSV.dev
                           │  · osv-scanner (inventory)     │──► SMTP
                           │  · scheduled jobs + alerts     │
                           └───────────────┬────────────────┘
                                           ▼
                                     PostgreSQL 19
```

| Component   | Version                         |
| ----------- | ------------------------------- |
| Node.js     | 26 LTS                          |
| TypeScript  | 6.0                             |
| Express     | 5.3                             |
| React       | 19.3 (+ React Router 8, Vite 8) |
| Material UI | 9.6 (the only UI library)       |
| PostgreSQL  | 19 (via Knex 3)                 |
| osv-scanner | 2.7                             |

## Development

Requirements: Node.js 26 (see `.nvmrc`), Docker for the database and MailDev, and [osv-scanner](https://github.com/google/osv-scanner/releases) 2.7 in your `PATH` to run scans (already included in the Docker image). On Windows, use WSL (`npm run dev` starts two processes with `&`).

```bash
npm install
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL + MailDev
cat > .env <<EOF
NODE_ENV=development
DATABASE_URL=postgres://trackcve:trackcve@localhost:5432/trackcve
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
SMTP_HOST=localhost
EOF
npm run db:migrate
npm run dev        # API on :3000, interface on http://localhost:5173
```

| Command                              | Role                                    |
| ------------------------------------ | --------------------------------------- |
| `npm run dev`                        | Starts the API (auto reload) and the UI |
| `npm test`                           | Tests (Vitest + Supertest)              |
| `npm run lint`                       | ESLint                                  |
| `npm run format` / `format:check`    | Prettier (fix / check)                  |
| `npm run typecheck`                  | TypeScript check                        |
| `npm run build`                      | Production build                        |
| `npm run db:migrate` / `db:rollback` | Database migrations                     |

Code comments, logs and some identifiers are in French; the interface and API messages exist in English and French.

### End-to-end test

The [`e2e/`](../e2e) folder contains a **fake HTTPS GitLab** (plain Node, certificate issued by a test authority),
which also mimics GitHub Enterprise Server, a small container registry and a fake Slack / Teams webhook.
It serves sample repositories (npm, PyPI, Go, and a repository with no dependency). The full scenario covers:
account, test email, connection with an internal certificate, project tracking, scans, vulnerabilities, SBOM,
immediate emails in MailDev, no duplicates, scan skipped when the code has not changed, GitHub connection and issues.

```bash
./e2e/generate-certs.sh
docker compose -f docker-compose.yml -f e2e/docker-compose.e2e.yml up -d --build
node e2e/run.mjs    # needs Internet access (OSV.dev)
```

In the interface, the test connection uses the URL `https://mock-gitlab:8443`, the token
`glpat-e2e-test-token` and the certificate `e2e/certs/ca.pem`. Changing a file in
`e2e/mock-gitlab/fixtures/` simulates a new commit.

### Structure

```
server/   Express API (TypeScript)
  src/routes/        HTTP routes
  src/modules/       business logic by domain (alerts, connections, scans…)
  src/lib/           utilities (encryption…)
  src/db/            connection and migrations
  src/modules/jobs/  background jobs (pg-boss)
web/      React interface
  src/pages/         one component per screen
  src/components/    reusable components (paginated and sortable table, animations…)
  src/api/           backend calls
  src/auth/          sign-in screen and session
e2e/      fake GitLab and end-to-end scenario
```

The interface uses **Material UI** and nothing else (no Tailwind, no animation library):
animations rely on Material UI transitions and respect the system's "reduce motion" setting.
The theme follows the computer's light or dark mode. Lists are paginated and sorted
by the server (`?page=&pageSize=&sort=&order=`); filters, page and sort are kept in the URL.
The dashboard's history chart (SVG) and the binary wave behind the headers (canvas) are hand-made.
The history is rebuilt from the vulnerabilities' detection and resolution dates:
it only counts the projects tracked today, and a reopened vulnerability loses its resolution period.

The API is served under `/api/v1` (routes are documented at the top of each file in `server/src/routes/`).

## Known limitations

- **Only two roles** (admin, user) and two rights on a project (owner, viewer). No SSO and no email invitations: the guest must already have an account.
- **GitLab and GitHub only**: Bitbucket, Gitea and other forges are not supported. For GitHub, the container registry (ghcr.io) is not read: only the public images referenced in Dockerfiles are analysed.
- **Servers**: only packages from the distribution's package manager are checked (not software installed by hand, nor global pip/npm packages, nor the running kernel if it differs from the installed package). For RHEL, only BaseOS repository advisories are queried; packages that exist only in AppStream may be missed (Rocky Linux and AlmaLinux do not have this limitation). Debian and Ubuntu advisories include vulnerabilities the distribution will not fix (e.g. deemed minor): they show up as open.
- Without a lockfile (e.g. `requirements.txt` with `>=`), the exact version is unknown: the dependency is marked "uncertain version" and may produce false positives or negatives.
- Transitive dependencies are only known if a lockfile is present in the repository.
- **Ignored folders**: dependency files, Dockerfiles and version files under `node_modules`, `vendor`, virtual environments and test-fixture folders (`fixtures`, `__fixtures__`, `test-fixtures`, `test_fixtures`, `testdata`) are not analysed: they describe installed copies or fake projects that are never deployed. The list is not configurable yet.
- **Abandoned dependencies**: a heuristic signal (24 months without a release); only direct dependencies are checked, and only for the ecosystems covered by deps.dev and Packagist.
- **Runtimes**: only official Docker images (`node`, `python`, `php`, `golang`, `ruby`) are recognised; a `FROM` with a variable (`${NODE_VERSION}`) is ignored. Runtimes are only read during a full scan (code changed or "Rescan now").
- **No automatic fix merge request**, only the issue.
- **Docker images**: only the linux/amd64 variant is analysed; an image is downloaded again only if its digest changes (30-day cache). Docker Hub limits anonymous pulls (about 10 per hour per IP address): a rejected image is reported in the scan log and retried at the next scan. For the GitLab registry, TrackCVE takes the `latest` tag, otherwise the tag of the tracked branch. Binaries installed outside the package manager (e.g. Python compiled in the official image) are not recognised.
- No OpenAPI documentation of the API yet. The interface and API messages exist in French and English. Notifications (emails, Slack / Teams, issues) use one shared language chosen by an admin in "Mail server"; scan logs stay in French.
- The CVSS score comes from OSV.dev; a vulnerability without a CVSS vector is "unscored": it goes into the daily digest, then into an immediate email if it later gets a score ≥ 9.
