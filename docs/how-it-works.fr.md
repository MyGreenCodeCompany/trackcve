# TrackCVE : fonctionnement détaillé

[English](how-it-works.md) · Français

> Référence technique. Pour démarrer, voir le [README](../README.fr.md) et le
> [guide d'installation](installation.fr.md).

## Fonctionnement

1. **Connexions GitLab et GitHub** : vous déclarez une ou plusieurs instances (URL, jeton `read_api`, certificat interne éventuel). TrackCVE teste le jeton (validité, droits, date d'expiration) et découvre les dépôts accessibles.
2. **Projets** : vous cochez les dépôts à suivre et, si besoin, la branche (par défaut, celle du dépôt).
3. **Scan** : TrackCVE lit l'arborescence du dépôt par l'API, télécharge uniquement les fichiers de dépendances (lockfiles et manifestes, 500 fichiers et 10 Mo par fichier au plus), les fait analyser par osv-scanner et enregistre l'inventaire (paquet, version, directe ou transitive, dev ou prod). Le code n'est jamais cloné ni exécuté.
4. **Correspondance** : l'inventaire est comparé à OSV.dev. Les alias (CVE, GHSA, PYSEC…) sont fusionnés : une faille = une ligne. Le score CVSS (3.1, 3.0, 4.0 ou 2.0) est calculé à partir du vecteur.
5. **Priorisation** : chaque CVE reçoit son score **EPSS** (probabilité d'exploitation, FIRST.org) et, si elle est exploitée activement, le badge **KEV** (catalogue de la CISA). Une faille KEV est traitée comme critique.
6. **Alertes** : chaque vulnérabilité est classée (immédiat, quotidien, mensuel) puis envoyée une seule fois par niveau et par canal : mail, et si vous les activez **Slack** et **Microsoft Teams** (webhooks entrants, mêmes règles). Si son score augmente, ou si elle entre dans le catalogue KEV, elle repart au niveau supérieur.
7. **Correction** : depuis le détail d'une vulnérabilité, un clic crée un **ticket GitLab ou GitHub** (dépendances touchées, version corrigée, liens). Facultatif : il faut un jeton avec le scope `api` (GitLab) ou la permission _Issues_ en écriture (GitHub).
8. **Images Docker** : à chaque scan complet, TrackCVE télécharge (sans Docker) les images de base des Dockerfile et les images du registre GitLab du projet, et osv-scanner relève leurs paquets système (Debian, Alpine, Ubuntu…) et de langage. Ils rejoignent l'inventaire comme dépendances transitives d'un « fichier » `image:<référence>`.
9. **Maintenance** : TrackCVE signale les dépendances directes **dépréciées ou sans nouvelle version depuis 24 mois** (deps.dev, Packagist) et les **runtimes en fin de support** (Node.js, Python, PHP, Go, Ruby lus dans les Dockerfile, `.nvmrc`, `engines`, `requires-python`…, dates d'endoflife.date).

| Tâche de fond  | Quand                    | Rôle                                                                                                       |
| -------------- | ------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Scan           | à la demande, à l'ajout  | Un dépôt à la fois par projet, `SCAN_CONCURRENCY` en parallèle, 2 nouvelles tentatives                     |
| `sync-all`     | chaque nuit (2 h UTC)    | Rafraîchit la liste des dépôts, puis rescanne **seulement les dépôts dont le code a changé**               |
| `match-all`    | toutes les 6 heures      | Re-vérifie tout l'inventaire sur OSV.dev (une CVE peut sortir sur une vieille dépendance)                  |
| `enrich-daily` | chaque nuit (3 h 30 UTC) | Rafraîchit EPSS, le catalogue KEV, l'état des paquets et les fins de support, puis envoie les alertes dues |
| `alerts-tick`  | toutes les 5 minutes     | Mails immédiats en attente, récap quotidien et bilan mensuel s'ils sont dus, test des jetons               |

Les tâches utilisent [pg-boss](https://github.com/timgit/pg-boss) : la file est dans PostgreSQL, il n'y a pas de Redis à ajouter.

---

## Configuration

| Où             | Quoi                                                                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Fichier `.env` | Ce qui est nécessaire au démarrage : base de données, clé de chiffrement, port, niveau de logs. Voir [`.env.example`](../.env.example).           |
| Interface web  | Connexions GitLab / GitHub, projets suivis, tranches et horaires d'alerte, **serveur SMTP** (hôte, port, identifiants, expéditeur, mail de test). |

Variables d'environnement :

| Variable                                                 | Défaut                              | Rôle                                                                                           |
| -------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                           | (obligatoire)                       | Connexion PostgreSQL                                                                           |
| `APP_ENCRYPTION_KEY`                                     | (obligatoire)                       | Clé AES-256 (32 octets en base64) des secrets stockés en base                                  |
| `PORT` / `LOG_LEVEL`                                     | `3000` / `info`                     | Port d'écoute dans le conteneur, niveau de logs                                                |
| `APP_PUBLIC_URL`                                         | –                                   | Adresse publique de TrackCVE, pour les liens dans les mails                                    |
| `TRUST_PROXY`                                            | `false`                             | `true` derrière un reverse proxy HTTPS (cookie `Secure`, vraie IP pour la limite de connexion) |
| `SCAN_CONCURRENCY`                                       | `2`                                 | Nombre de dépôts scannés en parallèle                                                          |
| `OSV_API_URL`                                            | `https://api.osv.dev`               | API OSV (miroir interne éventuel)                                                              |
| `OSV_SCANNER_PATH`                                       | `osv-scanner`                       | Chemin du binaire (déjà installé dans l'image Docker)                                          |
| `EPSS_API_URL`, `KEV_FEED_URL`                           | FIRST.org, CISA                     | Sources de la priorisation (miroir interne éventuel)                                           |
| `DEPS_DEV_API_URL`, `PACKAGIST_URL`, `ENDOFLIFE_API_URL` | deps.dev, Packagist, endoflife.date | Sources de la santé des dépendances et des runtimes                                            |
| `STALE_PACKAGE_MONTHS`                                   | `24`                                | Un paquet sans nouvelle version depuis ce nombre de mois est signalé « abandonné ? »           |
| `SMTP_HOST`, `SMTP_PORT`…                                | `localhost:1025`                    | Valeurs SMTP **initiales** ; ensuite, c'est l'écran « Serveur mail » qui fait foi              |

### Connexion à GitLab

Créez un jeton d'accès (_Personal_ ou _Group Access Token_) avec :

- le scope **`read_api`** (lecture seule, recommandé) ;
- le scope **`read_registry`** en plus, pour analyser les images du registre GitLab des projets ; ou le scope **`api`** si vous voulez créer des tickets GitLab depuis TrackCVE (ce scope donne aussi tous les droits d'écriture : réservez-le à un compte de service limité au rôle _Reporter_) ;
- une **date d'expiration** ;
- idéalement, sur votre instance, un **compte de service** dédié plutôt que votre compte personnel.

Si votre instance utilise un certificat émis par une autorité interne, collez le certificat de cette autorité
(format PEM) dans le champ « Certificat interne » de la connexion. Il ne sert qu'à cette connexion.

TrackCVE vous prévient par mail **14 jours avant l'expiration** du jeton, ou dès qu'il est refusé.

### Connexion à GitHub

Menu **Connexions > Ajouter une connexion > GitHub**. Créez de préférence un jeton **à accès précis**
(_Settings > Developer settings > Fine-grained tokens_) :

- les dépôts à surveiller (ou tous) ;
- permissions **Contents** et **Metadata** en lecture ;
- **Issues** en écriture, seulement pour créer des tickets depuis TrackCVE ;
- une **date d'expiration** (TrackCVE prévient 14 jours avant).

Un jeton _classic_ avec le scope `repo` marche aussi, mais il donne l'écriture sur tous vos dépôts. Pour GitHub
Enterprise Server, indiquez l'URL de l'instance (`https://github.votre-domaine.fr`) ; l'API `/api/v3` est déduite.

### Serveurs

Menu **Serveurs > Ajouter un serveur** : TrackCVE affiche une commande à coller sur le serveur
(`curl … | sudo TRACKCVE_TOKEN=… sh`). Elle programme un envoi quotidien de la liste des paquets installés
(dpkg, rpm ou apk) et en envoie un premier tout de suite. Les paquets sont comparés aux avis OSV de la
distribution (Debian, Ubuntu, RHEL, Rocky Linux, AlmaLinux, Alpine), avec les mêmes alertes, la même note et la
fin de support du système (endoflife.date). TrackCVE n'a aucun accès aux serveurs : chacun envoie son inventaire
avec un jeton qui ne sert qu'à ça. Détails : [guide d'installation](installation.fr.md#8-bis-surveiller-les-paquets-de-vos-serveurs).

### Assistant IA (MCP)

TrackCVE expose un serveur [MCP](https://modelcontextprotocol.io) à l'adresse `/api/v1/mcp` (transport HTTP) :
un assistant comme Claude peut consulter le tableau de bord, les projets, les serveurs et les vulnérabilités,
relancer un scan, ou ignorer / marquer corrigée une faille.

1. **Mon compte > Assistant IA (MCP) > Créer un jeton** (validité 30 jours à 1 an). Le jeton (`tcv_pat_…`) n'est
   affiché qu'une fois.
2. TrackCVE affiche la commande prête à coller, par exemple pour Claude Code :

   ```bash
   claude mcp add --transport http trackcve https://trackcve.votre-domaine.fr/api/v1/mcp --header "Authorization: Bearer tcv_pat_…"
   ```

Le jeton a **exactement les droits du compte** : mêmes projets visibles, ignorer une faille seulement sur ses
propres projets. Il cesse de fonctionner s'il est supprimé, s'il expire ou si le compte est bloqué.

| Outil                      | Rôle                                                                       |
| -------------------------- | -------------------------------------------------------------------------- |
| `get_dashboard`            | CVE ouvertes, projets et serveurs touchés, classements                     |
| `list_projects`            | Projets ou serveurs, avec leur note                                        |
| `get_project`              | Détail : fichiers et images analysés, runtimes en fin de support           |
| `list_vulnerabilities`     | Vulnérabilités filtrées par projet, fichier, gravité, statut, exploitation |
| `rescan_project`           | Relance un scan                                                            |
| `set_vulnerability_status` | Ignore (avec raison), marque corrigée ou rouvre                            |

### Utilisateurs et partage

- Le compte créé au premier lancement est **admin**.
- Un admin crée les autres comptes dans « Utilisateurs » : TrackCVE affiche une seule fois un **mot de passe temporaire**, à transmettre ; la personne choisit le sien à la première connexion. L'admin peut aussi bloquer un compte, réinitialiser son mot de passe ou le passer admin.
- Seuls les admins règlent le **serveur mail**, commun à tous. Pour le reste, un admin voit la même chose qu'un utilisateur.
- Chaque utilisateur ajoute **ses** connexions GitLab ou GitHub avec **son** jeton et ne voit que ses projets.
- Sur la page d'un projet, « Partager » invite un autre utilisateur (il doit déjà avoir un compte). L'invité consulte le projet, reçoit ses alertes selon ses propres réglages et peut relancer un scan ; il ne peut rien modifier.

### Slack et Microsoft Teams

Dans l'écran « Alertes », collez l'adresse d'un webhook entrant, puis « Envoyer un message de test » :

- **Slack** : créez une app sur api.slack.com/apps, activez _Incoming Webhooks_ et ajoutez un webhook au canal voulu (`https://hooks.slack.com/services/…`) ;
- **Teams** : dans le canal, menu « … » > _Workflows_ > modèle « Publier dans un canal à la réception d'une requête webhook » (les anciens connecteurs Office 365 sont retirés par Microsoft). Le message est une carte adaptative.

Les alertes sont les mêmes que les mails (immédiates, récap quotidien, bilan mensuel), sans doublon, avec un suivi séparé par canal : un canal en panne rattrape ses alertes au passage suivant. L'adresse du webhook est un secret : chiffrée en base et jamais réaffichée.

### Sécurité

- Compte administrateur par défaut au premier démarrage, puis comptes créés par un admin ; mot de passe temporaire à changer à la première connexion ; mot de passe haché avec **Argon2id** ; session dans un cookie `HttpOnly`, `SameSite=Strict` (fermée après 30 minutes d'inactivité et 12 heures au plus, réglable par un admin) ; 10 échecs de connexion par quart d'heure et par adresse IP. Un compte bloqué perd ses sessions immédiatement.
- Chaque requête vérifie le droit sur le projet : un projet ni possédé ni partagé répond 404, une modification par un invité répond 403.
- Les jetons GitLab / GitHub, les webhooks et le mot de passe SMTP sont **chiffrés en base** (AES-256-GCM) et ne sont jamais renvoyés à l'interface.
- Le jeton n'est envoyé qu'à l'URL de l'instance déclarée (y compris en suivant la pagination).
- Le contenu des dépôts est traité comme non fiable : taille bornée, chemins vérifiés, aucun code exécuté.
- TrackCVE n'écrit jamais dans GitLab ou GitHub, sauf quand vous cliquez sur « Créer un ticket » (scope `api` ou permission _Issues_ requis, sans nouvel essai automatique pour ne jamais créer de doublon).
- Le jeton GitLab n'est envoyé qu'au registre de l'instance (hôte annoncé par l'API GitLab) ; les images publiques sont téléchargées sans identifiants. Les images ne sont jamais exécutées : osv-scanner lit seulement leurs fichiers.
- Données envoyées aux services publics : identifiants CVE (FIRST.org), noms de paquets publics (deps.dev, Packagist). Aucun nom de projet ni de dépôt.
- En production, placez TrackCVE derrière un reverse proxy HTTPS et mettez `TRUST_PROXY=true`.

## Architecture

```
┌──────────────┐  /api/v1  ┌────────────────────────────────┐
│ React (Vite) │ ────────► │ Express 5 (TypeScript)         │──► GitLab / GitHub (API)
└──────────────┘           │  · connecteurs GitLab, GitHub  │──► OSV.dev
                           │  · osv-scanner (inventaire)    │──► SMTP
                           │  · jobs planifiés + alertes    │
                           └───────────────┬────────────────┘
                                           ▼
                                     PostgreSQL 19
```

| Composant   | Version                              |
| ----------- | ------------------------------------ |
| Node.js     | 26 LTS                               |
| TypeScript  | 6.0                                  |
| Express     | 5.3                                  |
| React       | 19.3 (+ React Router 8, Vite 8)      |
| Material UI | 9.6 (seule bibliothèque d'interface) |
| PostgreSQL  | 19 (via Knex 3)                      |
| osv-scanner | 2.7                                  |

## Développement

Prérequis : Node.js 26 (voir `.nvmrc`), Docker pour la base et MailDev, et [osv-scanner](https://github.com/google/osv-scanner/releases) 2.7 dans le `PATH` pour lancer des scans (déjà inclus dans l'image Docker). Sous Windows, utilisez WSL (`npm run dev` lance deux processus avec `&`).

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
npm run dev        # API sur :3000, interface sur http://localhost:5173
```

| Commande                             | Rôle                                           |
| ------------------------------------ | ---------------------------------------------- |
| `npm run dev`                        | Lance l'API (rechargement auto) et l'interface |
| `npm test`                           | Tests (Vitest + Supertest)                     |
| `npm run lint`                       | ESLint                                         |
| `npm run format` / `format:check`    | Prettier (correction / vérification)           |
| `npm run typecheck`                  | Vérification TypeScript                        |
| `npm run build`                      | Compilation de production                      |
| `npm run db:migrate` / `db:rollback` | Migrations de la base                          |

### Test de bout en bout

Le dossier [`e2e/`](../e2e) contient un **faux GitLab HTTPS** (Node seul, certificat émis par une autorité de test),
qui imite aussi GitHub Enterprise Server, un mini registre de conteneurs et un faux webhook Slack / Teams.
Il sert des dépôts d'exemple (npm, PyPI, Go, et un dépôt sans dépendance). Le scénario complet couvre :
compte, mail de test, connexion avec certificat interne, suivi des projets, scans, vulnérabilités, SBOM,
mails immédiats dans MailDev, absence de doublon, scan sauté quand le code n'a pas changé, connexion GitHub et tickets.

```bash
./e2e/generate-certs.sh
docker compose -f docker-compose.yml -f e2e/docker-compose.e2e.yml up -d --build
node e2e/run.mjs    # nécessite un accès Internet (OSV.dev)
```

Dans l'interface, la connexion de test se déclare avec l'URL `https://mock-gitlab:8443`, le jeton
`glpat-e2e-test-token` et le certificat `e2e/certs/ca.pem`. Modifier un fichier de
`e2e/mock-gitlab/fixtures/` simule un nouveau commit.

### Structure

```
server/   API Express (TypeScript)
  src/routes/        routes HTTP
  src/modules/       logique métier par domaine (alertes, connexions, scans…)
  src/lib/           utilitaires (chiffrement…)
  src/db/            connexion et migrations
  src/modules/jobs/  tâches de fond (pg-boss)
web/      interface React
  src/pages/         un composant par écran
  src/components/    composants réutilisables (tableau paginé et triable, animations…)
  src/api/           appels au backend
  src/auth/          écran de connexion et session
e2e/      faux GitLab et scénario de bout en bout
```

L'interface utilise **Material UI** et rien d'autre (pas de Tailwind ni de bibliothèque d'animation) :
les animations reposent sur les transitions de Material UI et respectent le réglage « réduire les animations »
du système. Le thème suit le mode clair ou sombre de l'ordinateur. Les listes sont paginées et triées
par le serveur (`?page=&pageSize=&sort=&order=`) ; filtres, page et tri sont gardés dans l'URL.
Le graphique d'évolution du tableau de bord (SVG) et la vague binaire en fond des en-têtes (canvas) sont faits
main. L'historique est reconstitué à partir des dates de détection et de résolution des vulnérabilités :
il ne compte que les projets suivis aujourd'hui, et une vulnérabilité rouverte perd sa période de résolution.

L'API est servie sous `/api/v1` (routes documentées en tête de chaque fichier de `server/src/routes/`).

## Limites connues

- **Deux rôles seulement** (admin, utilisateur) et deux droits sur un projet (propriétaire, consultation). Pas de SSO ni d'invitation par mail : l'invité doit déjà avoir un compte.
- **GitLab et GitHub seulement** : Bitbucket, Gitea ou d'autres forges ne sont pas gérés. Pour GitHub, le registre de conteneurs (ghcr.io) n'est pas lu : seules les images publiques citées dans les Dockerfile sont analysées.
- **Serveurs** : seuls les paquets du gestionnaire de la distribution sont contrôlés (pas les logiciels installés à la main, ni les paquets pip/npm globaux, ni le noyau en cours s'il diffère du paquet installé). Pour RHEL, seuls les avis du dépôt BaseOS sont interrogés ; les paquets présents uniquement dans AppStream peuvent échapper au contrôle (Rocky Linux et AlmaLinux n'ont pas cette limite). Les avis Debian et Ubuntu incluent des failles que la distribution ne corrigera pas (ex. jugées mineures) : elles apparaissent comme ouvertes.
- Sans lockfile (ex. `requirements.txt` avec `>=`), la version exacte n'est pas connue : la dépendance est marquée « version incertaine » et peut produire des faux positifs ou négatifs.
- Les dépendances transitives ne sont connues que si un lockfile est présent dans le dépôt.
- **Dossiers ignorés** : les fichiers de dépendances, Dockerfile et fichiers de version situés sous `node_modules`, `vendor`, les environnements virtuels et les dossiers de fixtures de test (`fixtures`, `__fixtures__`, `test-fixtures`, `test_fixtures`, `testdata`) ne sont pas analysés : ce sont des copies installées ou de faux projets jamais déployés. La liste n'est pas encore réglable.
- **Dépendances abandonnées** : signal heuristique (24 mois sans version) ; seules les dépendances directes sont vérifiées, et les écosystèmes couverts par deps.dev et Packagist.
- **Runtimes** : seules les images Docker officielles (`node`, `python`, `php`, `golang`, `ruby`) sont reconnues ; un `FROM` avec variable (`${NODE_VERSION}`) est ignoré. Les runtimes ne sont relevés que lors d'un scan complet (code modifié ou « Re-scanner maintenant »).
- **Pas de merge request** de correction automatique, seulement le ticket.
- **Images Docker** : seule la variante linux/amd64 est analysée ; une image n'est re-téléchargée que si son empreinte change (cache de 30 jours). Docker Hub limite les téléchargements anonymes (environ 10 par heure et par adresse IP) : une image refusée est signalée dans le journal du scan et réessayée au scan suivant. Pour le registre GitLab, TrackCVE prend le tag `latest`, sinon celui de la branche suivie. Les binaires installés hors gestionnaire de paquets (ex. Python compilé dans l'image officielle) ne sont pas reconnus.
- Pas encore de documentation OpenAPI de l'API. L'interface et les messages de l'API existent en français et en anglais. Les notifications (mails, Slack / Teams, tickets) suivent une langue commune choisie par un admin dans « Serveur mail » ; les journaux de scan restent en français.
- Le score CVSS vient d'OSV.dev ; une vulnérabilité sans vecteur CVSS est « non notée » : elle part dans le récap quotidien, puis en mail immédiat si elle reçoit plus tard un score ≥ 9.
