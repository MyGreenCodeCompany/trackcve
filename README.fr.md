<div align="center">

<img src="docs/images/logo.svg" alt="" width="72" height="72">

# TrackCVE

**Sachez le jour même qu'une CVE touche un de vos projets ou serveurs.**

Suivi auto-hébergé des vulnérabilités des dépendances de vos projets GitLab et GitHub
et des paquets de vos serveurs Linux, avec alertes par mail, Slack et Teams.

[![Licence : AGPL v3](https://img.shields.io/badge/licence-AGPL--3.0-blue.svg)](LICENSE)
[![Image Docker](https://img.shields.io/badge/docker-mygreencode%2Ftrackcve-2496ED?logo=docker&logoColor=white)](https://hub.docker.com/r/mygreencode/trackcve)
![Node.js 26](https://img.shields.io/badge/node-26-339933?logo=node.js&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/postgres-19-4169E1?logo=postgresql&logoColor=white)
[![MCP](https://img.shields.io/badge/MCP-pr%C3%AAt-8A2BE2)](#-assistant-ia-mcp)

[English](README.md) · Français

<img src="docs/images/dashboard-fr.png" alt="Tableau de bord de TrackCVE" width="900">

</div>

## ✨ Fonctionnalités

- 🔌 **Se branche sur GitLab et GitHub** (gitlab.com, github.com, GitLab auto-hébergé, GitHub Enterprise Server) avec un jeton en lecture seule. Rien à changer dans la CI, aucun code cloné ni exécuté.
- 📦 **Tous les écosystèmes courants** : npm, PyPI, Maven, Go, Cargo, Composer, RubyGems, NuGet… lus par [osv-scanner](https://github.com/google/osv-scanner), plus les paquets système des images Docker utilisées par vos projets.
- 🖥️ **Les serveurs aussi** : une commande installe un petit envoi quotidien de l'inventaire sur Debian, Ubuntu, RHEL, Rocky, AlmaLinux ou Alpine. TrackCVE n'a aucun accès au serveur.
- 🛡️ **Comparé à [OSV.dev](https://osv.dev)**, priorisé avec l'**EPSS** (probabilité d'exploitation) et le catalogue **KEV** de la CISA (failles exploitées activement).
- 📬 **Des alertes sans bruit** : mail immédiat pour les CVE critiques, récap quotidien, bilan mensuel ; jamais en double. Slack et Microsoft Teams en option.
- 📊 **Tableau de bord** avec une note de sécurité de A à E par projet et par serveur, historique, runtimes en fin de support et paquets abandonnés.
- 🎫 **Un clic pour un ticket GitLab ou GitHub**, export SBOM (CycloneDX 1.6).
- 🤖 **Prêt pour les assistants IA** : serveur [MCP](https://modelcontextprotocol.io) intégré, pour que Claude ou un autre LLM consulte et trie les vulnérabilités.
- 👥 Multi-utilisateur, partage de projets, thèmes clair et sombre, interface **en français et en anglais**.

## 🎬 Démo

Une minute et demie, de la connexion à la première alerte : ajout d'une connexion GitLab, suivi des projets,
ajout d'un serveur Linux, vulnérabilités d'un projet, puis le tableau de bord et l'alerte par e-mail.

<p align="center">
  <img src="docs/images/demo.gif" alt="Démo de TrackCVE : connexion, ajout d'une connexion GitLab, suivi des projets, ajout d'un serveur, vulnérabilités, tableau de bord et alerte par e-mail" width="760">
</p>

<sub>Enregistrée avec des données de démonstration (GitLab, projets et serveur fictifs), interface en anglais.</sub>

## 🚀 Démarrage rapide

Il faut Docker avec Docker Compose. Créez un dossier avec ces deux fichiers :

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

**`.env`** (générez les deux secrets une seule fois et gardez-les précieusement)

```bash
POSTGRES_PASSWORD=$(openssl rand -hex 16)
cat > .env <<ENV
POSTGRES_PASSWORD=$POSTGRES_PASSWORD
DATABASE_URL=postgres://trackcve:$POSTGRES_PASSWORD@db:5432/trackcve
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
ENV
```

Puis lancez :

```bash
docker compose up -d
```

Ouvrez <http://localhost:3000> et connectez-vous avec **`admin@trackcve.local` / `changeme`**.
TrackCVE vous demande aussitôt de choisir votre adresse e-mail et votre mot de passe.

Ensuite, tout se fait dans l'interface : réglez le **Serveur mail**, ajoutez une **Connexion** GitLab ou GitHub,
choisissez les **Projets** à suivre, ou **ajoutez un serveur**.

> [!TIP]
> L'image est aussi publiée sous `ghcr.io/mygreencodecompany/trackcve`. Pour essayer les alertes sans vrai serveur SMTP,
> utilisez le [`docker-compose.yml`](docker-compose.yml) du dépôt, qui inclut [MailDev](https://github.com/maildev/maildev),
> avec un `.env` tiré de [`.env.example`](.env.example) : voir le [guide d'installation](docs/installation.fr.md).
> En production, fixez une version (`mygreencode/trackcve:1.0.0`) et placez TrackCVE derrière un reverse proxy HTTPS,
> comme décrit dans le [guide d'installation](docs/installation.fr.md#9-mettre-en-production-sur-un-serveur-interne).

## ⚙️ Configuration

Les réglages de démarrage sont dans `.env` ; tout le reste (serveur mail, connexions, règles d'alerte, utilisateurs) se règle dans l'interface.

| Variable                         | Défaut                              | Rôle                                                                                  |
| -------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------- |
| `DATABASE_URL`                   | _obligatoire_                       | Connexion PostgreSQL                                                                  |
| `APP_ENCRYPTION_KEY`             | _obligatoire_                       | 32 octets en base64, chiffre les jetons enregistrés. **À sauvegarder.**               |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | `admin@trackcve.local` / `changeme` | Administrateur créé au premier démarrage (mot de passe à changer)                     |
| `APP_PUBLIC_URL`                 | –                                   | Adresse publique, pour les liens des mails et la commande d'installation des serveurs |
| `TRUST_PROXY`                    | `false`                             | `true` derrière un reverse proxy HTTPS                                                |
| `SCAN_CONCURRENCY`               | `2`                                 | Dépôts scannés en parallèle                                                           |
| `LOG_LEVEL`                      | `info`                              | Niveau de logs                                                                        |

Toutes les variables, dont les miroirs internes d'OSV.dev, de l'EPSS ou du catalogue KEV, sont dans [`.env.example`](.env.example).

## 🤖 Assistant IA (MCP)

TrackCVE expose un serveur MCP à l'adresse `/api/v1/mcp`. Dans **Mon compte › Assistant IA (MCP)**, créez un jeton personnel :
TrackCVE affiche la commande à coller, par exemple pour Claude Code :

```bash
claude mcp add --transport http trackcve https://trackcve.example.com/api/v1/mcp --header "Authorization: Bearer tcv_pat_…"
```

Le jeton a exactement les droits de votre compte. Outils : `get_dashboard`, `list_projects`, `get_project`,
`list_vulnerabilities`, `rescan_project`, `set_vulnerability_status`.

## 📚 Documentation

| Guide                                              | Contenu                                                                 |
| -------------------------------------------------- | ----------------------------------------------------------------------- |
| [Guide d'installation](docs/installation.fr.md)    | Prérequis, accès réseau, HTTPS, sauvegardes, mises à jour, dépannage    |
| [Fonctionnement détaillé](docs/how-it-works.fr.md) | Scans, correspondance, règles d'alerte, sécurité, architecture, limites |
| [Journal des versions](CHANGELOG.md)               | Nouveautés de chaque version                                            |

## 🔄 Mise à jour

```bash
docker compose pull && docker compose up -d
```

Les migrations de la base s'appliquent automatiquement au démarrage.

## 🛠️ Développement

Il faut Node.js 26, Docker, et [osv-scanner](https://github.com/google/osv-scanner/releases) 2.7 dans le `PATH`
pour lancer des scans (sous Windows, utilisez WSL).

```bash
npm install
docker compose -f docker-compose.dev.yml up -d   # PostgreSQL + MailDev
cat > .env <<EOF
NODE_ENV=development
DATABASE_URL=postgres://trackcve:trackcve@localhost:5432/trackcve
APP_ENCRYPTION_KEY=$(openssl rand -base64 32)
SMTP_HOST=localhost
EOF
npm run db:migrate && npm run dev                 # API sur :3000, interface sur http://localhost:5173
```

`npm test`, `npm run lint`, `npm run format:check` et `npm run typecheck` lancent les vérifications. Pour construire l'image depuis les sources :
`docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`.
Un scénario de bout en bout avec un faux GitLab et un faux GitHub se trouve dans [`e2e/`](e2e).

Technologies : Node.js 26, TypeScript, Express 5, PostgreSQL, React 19, Material UI.

## 🤝 Contribuer

Les contributions sont les bienvenues : signalements de bugs, traductions, nouveaux écosystèmes. Lisez d'abord [CONTRIBUTING.fr.md](CONTRIBUTING.fr.md).
Pour signaler une faille de sécurité, suivez [SECURITY.md](SECURITY.md) plutôt que d'ouvrir un ticket public.

## 📄 Licence

Copyright (C) 2026 MyGreenCode

TrackCVE est un logiciel libre sous [licence publique générale GNU Affero](LICENSE) (AGPL), version 3 ou, à votre
choix, toute version ultérieure. Vous pouvez l'utiliser, le modifier et l'héberger librement ; si vous proposez une
version modifiée à d'autres personnes via un réseau, vous devez leur en fournir le code source sous la même licence.

Données de vulnérabilités : [OSV.dev](https://osv.dev), [FIRST EPSS](https://www.first.org/epss/),
le [catalogue KEV de la CISA](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), [deps.dev](https://deps.dev)
et [endoflife.date](https://endoflife.date).
