# TrackCVE

**Know the day a CVE hits one of your projects or servers.**

Self-hosted vulnerability tracking for the dependencies of your GitLab and GitHub projects and the packages of your Linux servers, with email, Slack and Teams alerts.

[Source code](https://github.com/MyGreenCodeCompany/trackcve) · [Installation guide](https://github.com/MyGreenCodeCompany/trackcve/blob/main/docs/installation.md) · [How it works](https://github.com/MyGreenCodeCompany/trackcve/blob/main/docs/how-it-works.md) · [Documentation en français](https://github.com/MyGreenCodeCompany/trackcve/blob/main/README.fr.md)

![TrackCVE dashboard](https://raw.githubusercontent.com/MyGreenCodeCompany/trackcve/main/docs/images/dashboard-en.png)

## Features

- **Connects to GitLab and GitHub** (gitlab.com, github.com, self-hosted GitLab, GitHub Enterprise Server) with a read-only token. No CI change, no code run.
- **Every common ecosystem**: npm, PyPI, Maven, Go, Cargo, Composer, RubyGems, NuGet and more, plus the OS packages of the Docker images your projects use.
- **Servers too**: a small daily inventory report on Debian, Ubuntu, RHEL, Rocky, AlmaLinux or Alpine. TrackCVE gets no access to the server.
- **Matched against [OSV.dev](https://osv.dev)**, prioritised with EPSS (exploit probability) and the CISA KEV catalog (actively exploited).
- **Alerts without noise**: immediate email for critical CVEs, daily digest, monthly report. Optional Slack and Microsoft Teams.
- **Dashboard** with an A to E security score per project and server.
- **Issues and SBOM**: one click to a GitLab or GitHub issue, CycloneDX 1.6 export.
- **Built-in MCP server**, so AI assistants can query and triage vulnerabilities.
- Multi-user, light and dark themes, English and French interface.

## Quick start

TrackCVE needs a PostgreSQL database. Create a folder with these two files.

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

Open <http://localhost:3000> and sign in with `admin@trackcve.local` / `changeme`. TrackCVE asks you to choose your own email address and password right away. Mail server, connections, projects and servers are then set up in the interface.

## Tags

| Tag                           | Content                                         |
| ----------------------------- | ----------------------------------------------- |
| `latest`                      | Latest stable release                           |
| `X.Y.Z` (for example `1.0.0`) | A precise version, recommended in production    |
| `X.Y`, `X`                    | Latest release of that branch                   |
| `edge`                        | Current state of the `main` branch, for testing |

Architectures: `linux/amd64` and `linux/arm64`. The image is also available as `ghcr.io/mygreencodecompany/trackcve`.

## Configuration

| Variable                         | Default                             | Description                                                     |
| -------------------------------- | ----------------------------------- | --------------------------------------------------------------- |
| `DATABASE_URL`                   | required                            | PostgreSQL connection string                                    |
| `APP_ENCRYPTION_KEY`             | required                            | 32 bytes in base64, encrypts stored tokens. **Back it up.**     |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@trackcve.local` / `changeme` | Default admin created on first start                            |
| `APP_PUBLIC_URL`                 | none                                | Public address, used in email links and server install commands |
| `TRUST_PROXY`                    | `false`                             | `true` behind an HTTPS reverse proxy                            |
| `SCAN_CONCURRENCY`               | `2`                                 | Repositories scanned in parallel                                |
| `LOG_LEVEL`                      | `info`                              | Log level                                                       |

All variables are listed in [`.env.example`](https://github.com/MyGreenCodeCompany/trackcve/blob/main/.env.example). In production, put TrackCVE behind an HTTPS reverse proxy.

## Upgrading

```bash
docker compose pull && docker compose up -d
```

Database migrations run automatically on startup. See the [changelog](https://github.com/MyGreenCodeCompany/trackcve/blob/main/CHANGELOG.md).

## Support and license

Questions and bug reports: [GitHub issues](https://github.com/MyGreenCodeCompany/trackcve/issues). Security issues: [SECURITY.md](https://github.com/MyGreenCodeCompany/trackcve/blob/main/SECURITY.md).

TrackCVE is free software under the [GNU AGPL](https://github.com/MyGreenCodeCompany/trackcve/blob/main/LICENSE), version 3 or later.
