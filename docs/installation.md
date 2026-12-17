# Installing TrackCVE

English · [Français](installation.fr.md)

This guide starts from an empty server and ends with a production instance behind HTTPS.
Allow about half an hour. For a quick try on your own machine, steps 1 to 5 are enough.

## Contents

1. [Requirements](#1-requirements)
2. [Get TrackCVE](#2-get-trackcve)
3. [Fill in the `.env` file](#3-fill-in-the-env-file)
4. [Start with Docker Compose](#4-start-with-docker-compose)
5. [First sign-in (default admin account)](#5-first-sign-in-default-admin-account)
6. [Set up the mail server](#6-set-up-the-mail-server)
7. [Connect GitLab or GitHub and pick projects](#7-connect-gitlab-or-github-and-pick-projects)
8. [Add users](#8-add-users)
   - [8b. Monitor your servers' packages](#8b-monitor-your-servers-packages)
   - [8c. Drive TrackCVE from an AI assistant (MCP)](#8c-drive-trackcve-from-an-ai-assistant-mcp)
9. [Run in production on an internal server](#9-run-in-production-on-an-internal-server)
10. [Back up and restore](#10-back-up-and-restore)
11. [Upgrade](#11-upgrade)
12. [Troubleshooting](#12-troubleshooting)

---

## 1. Requirements

| Item            | Recommended minimum                                                                 |
| --------------- | ----------------------------------------------------------------------------------- |
| OS              | Linux (Debian, Ubuntu, RHEL…), macOS, or Windows with Docker Desktop                |
| Docker          | Docker Engine 24+ with the **Compose v2** plugin (`docker compose` command)         |
| Memory / disk   | 2 GB RAM, 10 GB free (the database, plus Docker images downloaded for analysis)     |
| GitLab / GitHub | gitlab.com, github.com or your own instance, and an account that can create a token |
| Mail server     | An SMTP server for alerts (optional for a trial: MailDev is included)               |

Check Docker:

```bash
docker --version
docker compose version
```

**Outbound network access.** The server must reach your GitLab or GitHub and these public services (HTTPS, port 443):

| Address                                                                      | Why                                      |
| ---------------------------------------------------------------------------- | ---------------------------------------- |
| `api.osv.dev`                                                                | Vulnerability database (required)        |
| `api.first.org`, `www.cisa.gov`                                              | EPSS prioritisation and KEV catalog      |
| `api.deps.dev`, `repo.packagist.org`, `endoflife.date`                       | Abandoned packages, end-of-life runtimes |
| `registry-1.docker.io`, `auth.docker.io` (and the registries of your images) | Base images of Dockerfiles               |

Only CVE identifiers and public package names are sent to these services, never the names of your projects.
If a source is unreachable, TrackCVE carries on without it (except OSV.dev). Each URL can be replaced
by an internal mirror in `.env`.

## 2. Get TrackCVE

With git:

```bash
git clone https://github.com/MyGreenCodeCompany/trackcve.git
cd trackcve
```

Without git, copying `docker-compose.yml` and `.env.example` into a folder is enough: the Docker image is
published, and Node.js does not need to be installed on the server (the [README](../README.md#-quick-start)
also gives a minimal `docker-compose.yml`).

## 3. Fill in the `.env` file

**a. Create the file and its two secrets.** Run these commands in the TrackCVE folder (Linux and macOS):

```bash
cp .env.example .env
KEY=$(openssl rand -base64 32)
DB_PASSWORD=$(openssl rand -hex 24)
sed -i.bak \
  -e "s|^APP_ENCRYPTION_KEY=.*|APP_ENCRYPTION_KEY=$KEY|" \
  -e "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$DB_PASSWORD|" \
  -e "s|^DATABASE_URL=.*|DATABASE_URL=postgres://trackcve:$DB_PASSWORD@db:5432/trackcve|" \
  .env && rm .env.bak
grep -E '^(APP_ENCRYPTION_KEY|POSTGRES_PASSWORD|DATABASE_URL)=' .env
```

They copy `.env.example` to `.env`, then write in it:

- the **encryption key** (`APP_ENCRYPTION_KEY`, 32 random bytes in base64), which encrypts the GitLab/GitHub tokens,
  the SMTP password and the webhooks stored in the database;
- the **database password**, in both places where it is needed (`POSTGRES_PASSWORD` and `DATABASE_URL`).

The last command shows the three lines: each one must have a value after the `=`.

> ⚠️ Keep a copy of the key outside the server (password manager). Without it, stored secrets
> can no longer be decrypted and you have to enter the tokens and SMTP password again.

To edit `.env` by hand instead, run `openssl rand -base64 32` and paste **its result** after `APP_ENCRYPTION_KEY=`.
Never write the command itself in `.env` (`APP_ENCRYPTION_KEY=$(openssl rand -base64 32)`): Docker does not run it,
and TrackCVE refuses to start.

**b. The ports**, if 3000 (application) or 1080 (MailDev) are already taken on the machine:

```ini
APP_PORT=8080
MAILDEV_PORT=8025
```

Everything else can keep its default value. The full list of variables is in the
[README](../README.md#%EF%B8%8F-configuration) and in [`.env.example`](../.env.example). Never commit `.env` to git.

## 4. Start with Docker Compose

```bash
docker compose up -d
```

Docker pulls the published `mygreencode/trackcve` image (nothing to compile). It is also published as
`ghcr.io/mygreencodecompany/trackcve`. To build the image from source instead:
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`. Docker starts three containers:

| Container | Role                                                                                      |
| --------- | ----------------------------------------------------------------------------------------- |
| `app`     | TrackCVE (interface, API, background jobs)                                                |
| `db`      | PostgreSQL; its data lives in the `trackcve_db-data` volume, never exposed outside Docker |
| `maildev` | Fake mail server for trials: emails show up at <http://localhost:1080>                    |

MailDev has no password: it only listens on the machine running Docker. If Docker runs on another
server, open an SSH tunnel from your computer (`ssh -L 1080:localhost:1080 your-server`), then go to
<http://localhost:1080>.

Check that everything is running:

```bash
docker compose ps                         # app must be "healthy"
curl http://localhost:3000/api/v1/health  # returns {"status":"ok"}
docker compose logs -f app                # logs (Ctrl+C to quit)
```

Database migrations are applied automatically at every start.

## 5. First sign-in (default admin account)

On the very first start (empty database), TrackCVE creates an **admin** account:

| Email                  | Password   |
| ---------------------- | ---------- |
| `admin@trackcve.local` | `changeme` |

Open <http://localhost:3000> (or the port you chose) and sign in with these credentials. TrackCVE immediately
asks you to **choose your email address and a password** of at least 12 characters: nothing is available
before that. Alerts then go to your address (you can change it in "Alerts").

For other initial values, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` **before** the first start
(they are ignored once an account exists). Do not leave a fresh instance exposed to the Internet
before this first sign-in.

> Tip: create a second admin account later (step 8). If an admin forgets their password,
> another admin can reset it.

## 6. Set up the mail server

**Mail server** menu (admins only; the setting applies to everyone):

1. host, port and encryption of your SMTP server (STARTTLS on 587, or TLS on 465);
2. username and password if needed;
3. sender address (e.g. `trackcve@your-domain.com`);
4. **Send a test email**.

Until this is done, emails go to MailDev (<http://localhost:1080>), which is handy for a trial.

In **Alerts**, each user then sets their thresholds, the time of the daily digest, the day of the monthly report
and, if they want, Slack or Teams (see [Slack and Microsoft Teams](how-it-works.md#slack-and-microsoft-teams)).

## 7. Connect GitLab or GitHub and pick projects

**a. Create a token in GitLab**: _Preferences > Access tokens_ (or a _Group / Project Access Token_) with:

- the **`read_api`** scope (read-only, enough for monitoring);
- additionally **`read_registry`** to analyse the images in your projects' GitLab registry;
- or **`api`** instead, only if you want to create GitLab issues from TrackCVE
  (this scope also grants write access: keep it for a service account limited to the _Reporter_ role);
- an **expiry date**. TrackCVE warns you by email 14 days before.

**b. In TrackCVE**, menu **Connections > Add a connection**, choose **GitLab**:

- the URL of your instance (`https://gitlab.your-domain.com`) or `https://gitlab.com`;
- the token (it is encrypted and never shown again);
- if your GitLab uses a certificate issued by an **internal authority**, paste that authority's certificate
  (PEM file, `-----BEGIN CERTIFICATE-----…`) into "Internal certificate".

**For GitHub**, choose **GitHub** in the same form. Recommended token: _Settings > Developer settings >
Fine-grained tokens_, with the repositories you want, **Contents** and **Metadata** read-only (and **Issues** read and write
only to create issues), and an expiry date. URL: `https://github.com`, or that of your
GitHub Enterprise Server.

Each connection shows its forge's logo in the list.

**Test** checks the token, its permissions and its expiry date. TrackCVE then discovers the accessible repositories.

**c. Projects menu**: tick the repositories to monitor, then **Track**. The first scan starts right away;
after that TrackCVE rescans every night the repositories whose code changed, and rechecks the inventory every 6 hours.

Each user adds **their own** connections with **their own** token: they only see the repositories
that token can access.

## 8. Add users

**Users** menu (admins) > **Add a user**: email address and role.

- TrackCVE shows a **temporary password**, once. Pass it on through a safe channel.
- On first sign-in, the person chooses their own password.
- An admin can later block an account, reset its password or change its role.

| Role  | Can                                                                                            |
| ----- | ---------------------------------------------------------------------------------------------- |
| User  | Manage their GitLab/GitHub connections, projects and alerts; see the projects shared with them |
| Admin | All of that, plus the mail server and the accounts                                             |

To share a project: project page > **Share** > address of an existing user. The guest can view
the project, receives its alerts and can start a scan, but cannot change anything.

## 8b. Monitor your servers' packages

TrackCVE can also check the **system packages** of your servers (openssl, nginx, glibc…):
Debian, Ubuntu, RHEL, Rocky Linux, AlmaLinux and Alpine.

1. Menu **Servers > Add a server**, give it a name.
2. TrackCVE shows **a command**; paste it into a terminal on the server:

   ```bash
   curl -fsSL https://trackcve.your-domain.com/api/v1/agent/install.sh | sudo TRACKCVE_TOKEN=tcv_… sh
   ```

3. The first inventory arrives right away (the window says so), then one report a day.

What the command does: it creates the `trackcve` system user (no password, no shell), stores
the server's token (`/etc/trackcve/token`, readable by root and `trackcve` only), installs a small shell
script (`/usr/local/bin/trackcve-agent`) and schedules a daily report (systemd timer, or cron).
Nothing else is installed: it only needs `sh` and `curl` or `wget`.

- **Without root**: only the installation needs `sudo`. The daily report runs as the `trackcve` user,
  because reading the package list needs no special rights. Running
  `curl -fsSL https://trackcve.your-domain.com/api/v1/agent/install.sh | sudo sh` again updates the agent and keeps its token.
- **Security**: the server sends its package list; TrackCVE has **no access** to the server.
  The token can only send this server's inventory. If in doubt, "New token" invalidates the old one.
- **Network**: the server must reach TrackCVE at the address shown in the command. Behind a reverse proxy, set
  `APP_PUBLIC_URL` to the HTTPS address (step 9) so the command never uses `http://`.
  If TrackCVE uses an internal certificate, the server must trust it.
- **Manual report**: `sudo -u trackcve trackcve-agent`. **Uninstall**: `sudo trackcve-agent --uninstall`
  (also removes the `trackcve` user), then "Delete" in TrackCVE.
- A server that has sent nothing for 2 days is flagged in the list.

The server then has the same screens as a project: vulnerabilities, score, alerts, sharing, SBOM, and the
**operating system's end of life** (e.g. "Debian 11: no more fixes").

## 8c. Drive TrackCVE from an AI assistant (MCP)

Each user can connect an assistant (Claude Desktop, Claude Code, or any MCP client) to TrackCVE:
**My account > AI assistant (MCP) > Create a token**, then copy the command or configuration shown.
The address is `https://trackcve.your-domain.com/api/v1/mcp`; the token goes in the
`Authorization: Bearer tcv_pat_…` header. It has the same rights as the account and can be deleted in one click.

## 9. Run in production on an internal server

**a. Listen locally only.** The application must only be reachable through the reverse proxy:

```ini
# .env
APP_PORT=127.0.0.1:3000
TRUST_PROXY=true
APP_PUBLIC_URL=https://trackcve.your-domain.com
```

`TRUST_PROXY=true` enables `Secure` cookies and the real client IP address (sign-in attempt limit).
`APP_PUBLIC_URL` is used for links in emails and Slack / Teams messages.

**b. Remove MailDev** once a real SMTP server is set up: delete (or comment out) the `maildev:` block in
`docker-compose.yml`, then:

```bash
docker compose up -d --remove-orphans
```

Otherwise every `docker compose up -d` (during an upgrade, for example) would start it again.

**c. Put an HTTPS reverse proxy in front.** Example with **Caddy** (automatic certificate, or your own):

```caddy
trackcve.your-domain.com {
    # Internal certificate: uncomment and point to your files.
    # tls /etc/ssl/trackcve.crt /etc/ssl/trackcve.key
    reverse_proxy 127.0.0.1:3000
}
```

Or with **nginx**:

```nginx
server {
    listen 443 ssl;
    server_name trackcve.your-domain.com;
    ssl_certificate     /etc/ssl/trackcve.crt;
    ssl_certificate_key /etc/ssl/trackcve.key;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

Then restart the application so it reads `.env` again: `docker compose up -d app`.

**d. Automatic restart.** The containers have `restart: unless-stopped`: they come back after a
server reboot, as long as the Docker service is enabled (`sudo systemctl enable docker`).

**e. Outbound proxy.** If the server goes out through a corporate proxy, add to `.env`
`HTTPS_PROXY=http://proxy:3128`, `NO_PROXY=db,maildev,localhost` and `NODE_USE_ENV_PROXY=1`
(osv-scanner follows `HTTPS_PROXY` on its own). This setup has not been officially tested yet: feedback is welcome.

## 10. Back up and restore

Back up: **the database** and **the `.env` file** (including `APP_ENCRYPTION_KEY`).

```bash
# Backup (schedule it, for example every night with cron)
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > trackcve-$(date +%F).dump

# Restore, with the app stopped
docker compose stop app
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < trackcve-2026-12-12.dump
docker compose start app
```

## 11. Upgrade

```bash
# 1. Back up first (step 10)
# 2. Pull the new images (TrackCVE and PostgreSQL 19 fixes) and restart
docker compose pull
docker compose up -d
# (installation built from source: git pull, then
#  docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build app)
```

Migrations are applied at startup. Read the [CHANGELOG](../CHANGELOG.md) before upgrading.

`docker compose pull` only brings PostgreSQL 19 fixes, never a new major version. To move to
PostgreSQL 20 one day: back up (step 10), change the `postgres:` tag in `docker-compose.yml`,
use a new empty volume, then restore the backup.

## 12. Troubleshooting

| Symptom                                                                | Likely cause and fix                                                                                                       |
| ---------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `docker compose up`: "env file .env not found"                         | Create the file: `cp .env.example .env`, then step 3.                                                                      |
| `docker compose up`: "port is already allocated"                       | The port is taken: change `APP_PORT` or `MAILDEV_PORT` in `.env`.                                                          |
| `app` keeps restarting, log says `APP_ENCRYPTION_KEY` must be 32 bytes | Key missing, badly copied, or the command written instead of its result: redo step 3.a.                                    |
| Log says "password authentication failed"                              | `POSTGRES_PASSWORD` and `DATABASE_URL` differ. If the database was already created with the old one, put the old one back. |
| GitLab connection: "certificate not recognised"                        | Paste the internal authority's certificate (PEM) into the connection.                                                      |
| GitLab connection: "token rejected"                                    | Token expired, revoked or badly copied; also check it has the `read_api` scope.                                            |
| No email received                                                      | Mail server screen > "Send a test email", then read the error message. During a trial, look in MailDev.                    |
| "Too many attempts, try again later"                                   | 10 failed sign-ins in 15 minutes from the same address: wait 15 minutes.                                                   |
| Scan: "image not analysed" (Docker Hub)                                | Docker Hub's anonymous pull limit: the image will be retried at the next scan.                                             |
| GitLab registry images not analysed                                    | Add the `read_registry` scope to the connection's token.                                                                   |
| Server agent prints "301 Moved"                                        | The command used `http://` behind an HTTPS proxy: set `APP_PUBLIC_URL`, then run the new command from "New token" again.   |

Detailed logs: `docker compose logs app`. For more detail, set `LOG_LEVEL=debug` in `.env`
then run `docker compose up -d app`.
