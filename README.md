<div align="center">

<img src="docs/images/logo.svg" alt="" width="72" height="72">

# TrackCVE

**Know the day a CVE hits one of your projects or servers.**

Self-hosted vulnerability tracking for the dependencies of your GitLab and GitHub projects
and the packages of your Linux servers, with email, Slack and Teams alerts.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Docker image](https://img.shields.io/badge/docker-mygreencode%2Ftrackcve-2496ED?logo=docker&logoColor=white)](https://hub.docker.com/r/mygreencode/trackcve)
![Node.js 26](https://img.shields.io/badge/node-26-339933?logo=node.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/postgres-19-4169E1?logo=postgresql&logoColor=white)
[![MCP](https://img.shields.io/badge/MCP-ready-8A2BE2)](#-ai-assistant-mcp)

English · [Français](README.fr.md)

<img src="docs/images/dashboard-en.png" alt="TrackCVE dashboard" width="900">

</div>

## ✨ Features

- 🔌 **Connects to GitLab and GitHub** (gitlab.com, github.com, self-hosted GitLab, GitHub Enterprise Server) with a read-only token. No CI change, no code cloned or run.
- 📦 **Every common ecosystem**: npm, PyPI, Maven, Go, Cargo, Composer, RubyGems, NuGet… read by [osv-scanner](https://github.com/google/osv-scanner), plus the OS packages of the Docker images your projects use.
- 🖥️ **Servers too**: one command installs a tiny daily inventory report on Debian, Ubuntu, RHEL, Rocky, AlmaLinux or Alpine. TrackCVE gets no access to the server.
- 🛡️ **Matched against [OSV.dev](https://osv.dev)**, prioritised with **EPSS** (exploit probability) and the CISA **KEV** catalog (actively exploited).
- 📬 **Alerts without noise**: immediate email for critical CVEs, daily digest, monthly report; never twice. Optional Slack and Microsoft Teams.
- 📊 **Dashboard** with an A to E security score per project and server, history, end-of-life runtimes and abandoned packages.
- 🎫 **One click to a GitLab or GitHub issue**, SBOM export (CycloneDX 1.6).
- 🤖 **AI assistant ready**: built-in [MCP](https://modelcontextprotocol.io) server, so Claude and other LLMs can query and triage vulnerabilities.
- 👥 Multi-user, project sharing, light and dark themes, **English and French** interface.

## 🎬 Demo

A minute and a half, from sign-in to the first alert: add a GitLab connection, track the projects,
add a Linux server, read a project's vulnerabilities, then the dashboard and the email alert.

<p align="center">
  <img src="docs/images/demo.gif" alt="TrackCVE demo: sign in, add a GitLab connection, track projects, add a server, browse vulnerabilities, dashboard and email alert" width="880">
</p>

<sub>Recorded with demo data (fictitious GitLab, projects and server).</sub>

## 🚀 Quick start

You need Docker with Docker Compose. Create a folder with these two files:

**`docker-compose.yml`**

```yaml
services:
  app:
    image: mygreencode/trackcve:latest
    restart: unless-stopped
    env_file: .env
    ports:
      - '3000:3000'
    depends_on:
      db:
        condition: service_healthy
  db:
    image: postgres:19-alpine
    restart: unless-stopped
    environment:
      POSTGRES_USER: trackcve
      POSTGRES_PASSWORD: ${POSTGRES_PASSWORD}
      POSTGRES_DB: trackcve
    volumes:
      - db-data:/var/lib/postgresql
    healthcheck:
      test: ['CMD-SHELL', 'pg_isready -U trackcve']
      interval: 5s
      retries: 10
volumes:
  db-data:
```

**`.env`** (generate the two secrets once and keep them safe)

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 16)
cat > .env <<ENV
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
DATABASE_URL=postgres://trackcve:$POSTGRES_PASSWORD@db:5432/trackcve
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
```

Then start it:

```bash
docker compose up -d
```

Open <http://localhost:3000> and sign in with **`admin@trackcve.local` / `changeme`**.
TrackCVE asks you to choose your own email address and password right away.

Next steps, all in the interface: set up the **Mail server**, add a **Connection** to GitLab or GitHub,
pick the **Projects** to track, or **add a server**.

> [!TIP]
> The repository's [`docker-compose.yml`](docker-compose.yml) also ships [MailDev](https://github.com/maildev/maildev) to try alerts
> without a real SMTP server. Pin a version (`mygreencode/trackcve:1.0.0`) in production and put TrackCVE behind an HTTPS reverse proxy.

## ⚙️ Configuration

Startup settings live in `.env`; everything else (mail server, connections, alert rules, users) is set in the interface.

| Variable                         | Default                             | Description                                                     |
| -------------------------------- | ----------------------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`                   | _required_                          | PostgreSQL connection string                                    |
| `APP_ENCRYPTION_KEY`             | _required_                          | 32 bytes in base64, encrypts stored tokens. **Back it up.**     |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@trackcve.local` / `changeme` | Default admin created on first start (password must be changed) |
| `APP_PUBLIC_URL`                 | –                                   | Public address, used in email links and server install commands |
| `TRUST_PROXY`                    | `false`                             | `true` behind an HTTPS reverse proxy                            |
| `SCAN_CONCURRENCY`               | `2`                                 | Repositories scanned in parallel                                |
| `LOG_LEVEL`                      | `info`                              | Log level                                                       |

All variables, including internal mirrors for OSV.dev, EPSS or the KEV feed, are listed in [`.env.example`](.env.example).

## 🤖 AI assistant (MCP)

TrackCVE exposes an MCP server at `/api/v1/mcp`. In **My account › AI assistant (MCP)**, create a personal token:
TrackCVE shows the command to paste, for example for Claude Code:

```bash
claude mcp add --transport http trackcve https://trackcve.example.com/api/v1/mcp --header "Authorization: Bearer tcv_pat_…"
```

The token has exactly the rights of your account. Tools: `get_dashboard`, `list_projects`, `get_project`,
`list_vulnerabilities`, `rescan_project`, `set_vulnerability_status`.

## 📚 Documentation

| Guide                                           | Content                                                                 |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| [Installation guide](docs/installation.md) (FR) | Requirements, network access, HTTPS, backups, upgrades, troubleshooting |
| [How it works](docs/fonctionnement.md) (FR)     | Scans, matching, alert rules, security model, architecture, limits      |
| [Changelog](CHANGELOG.md)                       | Release notes                                                           |

## 🔄 Upgrading

```bash
docker compose pull && docker compose up -d
```

Database migrations run automatically on startup.

## 🛠️ Development

```bash
npm install
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL + MailDev
npm run db:migrate && npm run dev                 # API on :3000, UI on http://localhost:5173
```

`npm test`, `npm run lint` and `npm run typecheck` run the checks. Build the image from source with
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
An end-to-end scenario with a fake GitLab and GitHub lives in [`e2e/`](e2e).

Stack: Node.js 26, TypeScript, Express 5, PostgreSQL, React 19, Material UI.

## 🤝 Contributing

Contributions are welcome: bug reports, translations, new ecosystems. Read [CONTRIBUTING.md](CONTRIBUTING.md) first.
To report a security issue, please follow [SECURITY.md](SECURITY.md) instead of opening a public issue.

## 📄 License

TrackCVE is open source under the [MIT License](LICENSE).

Vulnerability data comes from [OSV.dev](https://osv.dev), [FIRST EPSS](https://www.first.org/epss/),
the [CISA KEV catalog](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), [deps.dev](https://deps.dev)
and [endoflife.date](https://endoflife.date).
