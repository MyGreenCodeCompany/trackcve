# Installer TrackCVE

[English](installation.md) · Français

Ce guide part d'un serveur vide et va jusqu'à une instance en production derrière HTTPS.
Comptez une demi-heure. Pour un simple essai sur votre poste, les étapes 1 à 5 suffisent.

## Sommaire

1. [Prérequis](#1-prérequis)
2. [Récupérer TrackCVE](#2-récupérer-trackcve)
3. [Configurer le fichier `.env`](#3-configurer-le-fichier-env)
4. [Lancer avec Docker Compose](#4-lancer-avec-docker-compose)
5. [Première connexion (compte administrateur par défaut)](#5-première-connexion-compte-administrateur-par-défaut)
6. [Configurer le serveur mail](#6-configurer-le-serveur-mail)
7. [Connecter GitLab ou GitHub et choisir les projets](#7-connecter-gitlab-ou-github-et-choisir-les-projets)
8. [Ajouter des utilisateurs](#8-ajouter-des-utilisateurs)
   - [8 bis. Surveiller les paquets de vos serveurs](#8-bis-surveiller-les-paquets-de-vos-serveurs)
   - [8 ter. Piloter TrackCVE avec un assistant IA (MCP)](#8-ter-piloter-trackcve-avec-un-assistant-ia-mcp)
9. [Mettre en production sur un serveur interne](#9-mettre-en-production-sur-un-serveur-interne)
10. [Sauvegarder et restaurer](#10-sauvegarder-et-restaurer)
11. [Mettre à jour](#11-mettre-à-jour)
12. [Dépannage](#12-dépannage)

---

## 1. Prérequis

| Élément          | Minimum conseillé                                                                |
| ---------------- | -------------------------------------------------------------------------------- |
| Système          | Linux (Debian, Ubuntu, RHEL…), macOS ou Windows avec Docker Desktop              |
| Docker           | Docker Engine 24+ avec le plugin **Compose v2** (commande `docker compose`)      |
| Mémoire / disque | 2 Go de RAM, 10 Go libres (la base, plus les images Docker analysées en transit) |
| GitLab / GitHub  | gitlab.com, github.com ou votre instance, et un compte qui peut créer un jeton   |
| Serveur mail     | Un serveur SMTP pour les alertes (facultatif pour un essai : MailDev est fourni) |

Vérifiez Docker :

```bash
docker --version
docker compose version
```

**Accès réseau sortant.** Le serveur doit joindre votre GitLab ou GitHub et ces services publics (HTTPS, port 443) :

| Adresse                                                                   | Pourquoi                                       |
| ------------------------------------------------------------------------- | ---------------------------------------------- |
| `api.osv.dev`                                                             | Base des vulnérabilités (obligatoire)          |
| `api.first.org`, `www.cisa.gov`                                           | Priorisation EPSS et catalogue KEV             |
| `api.deps.dev`, `repo.packagist.org`, `endoflife.date`                    | Paquets abandonnés, runtimes en fin de support |
| `registry-1.docker.io`, `auth.docker.io` (et les registres de vos images) | Images de base des Dockerfile                  |

Seuls des identifiants CVE et des noms de paquets publics sont envoyés à ces services, jamais le nom de vos projets.
Si une source n'est pas joignable, TrackCVE continue sans elle (sauf OSV.dev). Chaque URL peut être remplacée
par un miroir interne dans `.env`.

## 2. Récupérer TrackCVE

Avec git :

```bash
git clone https://github.com/MyGreenCodeCompany/trackcve.git
cd trackcve
```

Sans git, il suffit de copier `docker-compose.yml` et `.env.example` dans un dossier : l'image Docker est
publiée, Node.js n'a pas besoin d'être installé sur le serveur (le [README](../README.fr.md#-démarrage-rapide)
donne aussi un `docker-compose.yml` minimal).

## 3. Configurer le fichier `.env`

**a. Créez le fichier et ses deux secrets.** Lancez ces commandes dans le dossier de TrackCVE (Linux et macOS) :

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

Elles copient `.env.example` en `.env`, puis y écrivent :

- la **clé de chiffrement** (`APP_ENCRYPTION_KEY`, 32 octets aléatoires en base64), qui chiffre en base les jetons
  GitLab/GitHub, le mot de passe SMTP et les webhooks ;
- le **mot de passe de la base**, aux deux endroits où il sert (`POSTGRES_PASSWORD` et `DATABASE_URL`).

La dernière commande affiche les trois lignes : chacune doit avoir une valeur après le `=`.

> ⚠️ Sauvegardez la clé hors du serveur (gestionnaire de mots de passe). Sans elle, les secrets enregistrés
> ne peuvent plus être déchiffrés et il faut ressaisir jetons et mot de passe SMTP.

Pour modifier `.env` à la main, lancez `openssl rand -base64 32` et collez **son résultat** après `APP_ENCRYPTION_KEY=`.
N'écrivez jamais la commande elle-même dans `.env` (`APP_ENCRYPTION_KEY=$(openssl rand -base64 32)`) : Docker ne
l'exécute pas, et TrackCVE refuse de démarrer.

**b. Les ports**, si 3000 (application) ou 1080 (MailDev) sont déjà pris sur la machine :

```ini
APP_PORT=8080
MAILDEV_PORT=8025
```

Le reste peut garder ses valeurs par défaut. La liste complète des variables est dans le
[README](../README.fr.md#%EF%B8%8F-configuration) et dans [`.env.example`](../.env.example). Ne mettez jamais `.env` dans git.

## 4. Lancer avec Docker Compose

```bash
docker compose up -d
```

Docker télécharge l'image publiée `mygreencode/trackcve` (rien à compiler). Pour construire l'image depuis
les sources à la place : `docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build`. Docker démarre trois conteneurs :

| Conteneur | Rôle                                                                                          |
| --------- | --------------------------------------------------------------------------------------------- |
| `app`     | TrackCVE (interface, API, tâches de fond)                                                     |
| `db`      | PostgreSQL ; ses données sont dans le volume `trackcve_db-data`, jamais exposé hors de Docker |
| `maildev` | Faux serveur mail pour les essais : les mails s'affichent sur <http://localhost:1080>         |

MailDev n'a pas de mot de passe : il n'écoute que sur la machine qui fait tourner Docker. Si Docker tourne sur un
autre serveur, ouvrez un tunnel SSH depuis votre poste (`ssh -L 1080:localhost:1080 votre-serveur`), puis
<http://localhost:1080>.

Vérifiez que tout tourne :

```bash
docker compose ps                         # app doit être « healthy »
curl http://localhost:3000/api/v1/health  # répond {"status":"ok"}
docker compose logs -f app                # journaux (Ctrl+C pour quitter)
```

Les migrations de la base sont appliquées automatiquement à chaque démarrage.

## 5. Première connexion (compte administrateur par défaut)

Au tout premier démarrage (base vide), TrackCVE crée un compte **admin** :

| Adresse                | Mot de passe |
| ---------------------- | ------------ |
| `admin@trackcve.local` | `changeme`   |

Ouvrez <http://localhost:3000> (ou le port choisi) et connectez-vous avec ces identifiants. TrackCVE demande
aussitôt de **choisir votre adresse e-mail et un mot de passe** de 12 caractères au moins : rien n'est accessible
avant. Les alertes partent ensuite à votre adresse (modifiable dans « Alertes »).

Pour d'autres valeurs initiales, renseignez `ADMIN_EMAIL` et `ADMIN_PASSWORD` dans `.env` **avant** le premier
démarrage (elles ne servent plus une fois un compte créé). Ne laissez pas une instance neuve exposée sur Internet
avant cette première connexion.

> Conseil : créez plus tard un second compte admin (étape 8). Si un admin oublie son mot de passe,
> un autre admin peut le réinitialiser.

## 6. Configurer le serveur mail

Menu **Serveur mail** (visible des admins seulement ; le réglage vaut pour tout le monde) :

1. hôte, port et chiffrement de votre SMTP (STARTTLS sur 587, ou TLS sur 465) ;
2. identifiant et mot de passe si besoin ;
3. adresse d'expéditeur (ex. `trackcve@votre-domaine.fr`) ;
4. **Envoyer un mail de test**.

Tant que ce n'est pas fait, les mails arrivent dans MailDev (<http://localhost:1080>), pratique pour essayer.

Dans **Alertes**, chacun règle ensuite ses seuils, l'heure du récap quotidien, le jour du bilan mensuel et,
s'il le souhaite, Slack ou Teams (voir [Slack et Microsoft Teams](how-it-works.fr.md#slack-et-microsoft-teams)).

## 7. Connecter GitLab ou GitHub et choisir les projets

**a. Créez un jeton dans GitLab** : _Preferences > Access tokens_ (ou un _Group / Project Access Token_) avec :

- le scope **`read_api`** (lecture seule, suffit pour surveiller) ;
- en plus, **`read_registry`** pour analyser les images du registre GitLab de vos projets ;
- ou **`api`** à la place, seulement si vous voulez créer des tickets GitLab depuis TrackCVE
  (ce scope donne aussi des droits d'écriture : réservez-le à un compte de service limité au rôle _Reporter_) ;
- une **date d'expiration**. TrackCVE vous prévient par mail 14 jours avant.

**b. Dans TrackCVE**, menu **Connexions > Ajouter une connexion**, choisissez **GitLab** :

- l'URL de votre instance (`https://gitlab.votre-domaine.fr`) ou `https://gitlab.com` ;
- le jeton (il est chiffré, et jamais réaffiché) ;
- si votre GitLab utilise un certificat émis par une **autorité interne**, collez le certificat de cette autorité
  (fichier PEM, `-----BEGIN CERTIFICATE-----…`) dans « Certificat interne ».

**Pour GitHub**, choisissez **GitHub** dans le même formulaire. Jeton recommandé : _Settings > Developer settings >
Fine-grained tokens_, avec les dépôts voulus, **Contents** et **Metadata** en lecture (et **Issues** en écriture
seulement pour créer des tickets), et une date d'expiration. URL : `https://github.com`, ou celle de votre
GitHub Enterprise Server.

Chaque connexion porte le logo de sa forge dans la liste.

**Tester** vérifie le jeton, ses droits et sa date d'expiration. TrackCVE découvre ensuite les dépôts accessibles.

**c. Menu Projets** : cochez les dépôts à surveiller, puis **Suivre**. Le premier scan part tout de suite ;
ensuite TrackCVE rescanne chaque nuit les dépôts dont le code a changé, et revérifie l'inventaire toutes les 6 heures.

Chaque utilisateur ajoute **ses propres** connexions avec **son propre** jeton : il ne voit que les dépôts
auxquels ce jeton donne accès.

## 8. Ajouter des utilisateurs

Menu **Utilisateurs** (admins) > **Ajouter un utilisateur** : adresse et rôle.

- TrackCVE affiche un **mot de passe temporaire**, une seule fois. Transmettez-le par un canal sûr.
- À sa première connexion, la personne choisit son propre mot de passe.
- Un admin peut ensuite bloquer un compte, réinitialiser son mot de passe ou changer son rôle.

| Rôle        | Peut                                                                                       |
| ----------- | ------------------------------------------------------------------------------------------ |
| Utilisateur | Gérer ses connexions GitLab, ses projets, ses alertes ; voir les projets partagés avec lui |
| Admin       | Tout cela, plus le serveur mail et les comptes                                             |

Pour partager un projet : page du projet > **Partager** > adresse d'un utilisateur existant. L'invité consulte
le projet, reçoit ses alertes et peut relancer un scan, sans rien pouvoir modifier.

## 8 bis. Surveiller les paquets de vos serveurs

TrackCVE peut aussi contrôler les **paquets système** de vos serveurs (openssl, nginx, glibc…) :
Debian, Ubuntu, RHEL, Rocky Linux, AlmaLinux et Alpine.

1. Menu **Serveurs > Ajouter un serveur**, donnez-lui un nom.
2. TrackCVE affiche **une commande** ; collez-la dans un terminal du serveur :

   ```bash
   curl -fsSL https://trackcve.votre-domaine.fr/api/v1/agent/install.sh | sudo TRACKCVE_TOKEN=tcv_… sh
   ```

3. Le premier inventaire arrive tout de suite (la fenêtre l'indique), puis un envoi par jour.

Ce que fait la commande : elle crée l'utilisateur système `trackcve` (sans mot de passe ni shell), enregistre
le jeton du serveur (`/etc/trackcve/token`, lisible par root et `trackcve` seulement), installe un petit script
shell (`/usr/local/bin/trackcve-agent`) et programme un envoi quotidien (timer systemd, sinon cron).
Rien d'autre n'est installé : il faut seulement `sh`, `curl` ou `wget`.

- **Sans root** : seule l'installation demande `sudo`. L'envoi quotidien tourne sous l'utilisateur `trackcve`,
  car lire la liste des paquets ne demande aucun droit particulier. Relancer
  `curl -fsSL https://trackcve.votre-domaine.fr/api/v1/agent/install.sh | sudo sh` met à jour l'agent en gardant son jeton.

- **Sécurité** : c'est le serveur qui envoie sa liste de paquets ; TrackCVE n'a **aucun accès** au serveur.
  Le jeton ne permet que d'envoyer l'inventaire de ce serveur. En cas de doute, « Nouveau jeton » invalide l'ancien.
- **Réseau** : le serveur doit joindre TrackCVE à l'adresse affichée dans la commande. Derrière un reverse proxy,
  réglez `APP_PUBLIC_URL` sur l'adresse en HTTPS (étape 9) pour que la commande n'utilise jamais `http://`.
  Si TrackCVE utilise un certificat interne, ce certificat doit être reconnu par le serveur.
- **Envoi manuel** : `sudo -u trackcve trackcve-agent`. **Désinstallation** : `sudo trackcve-agent --uninstall`
  (retire aussi l'utilisateur `trackcve`), puis « Supprimer » dans TrackCVE.
- Un serveur qui n'a rien envoyé depuis 2 jours est signalé dans la liste.

Le serveur a ensuite les mêmes écrans qu'un projet : vulnérabilités, note, alertes, partage, SBOM, et la
**fin de support du système** (ex. « Debian 11 : plus de correctifs »).

## 8 ter. Piloter TrackCVE avec un assistant IA (MCP)

Chaque utilisateur peut brancher un assistant (Claude Desktop, Claude Code, ou tout client MCP) sur TrackCVE :
**Mon compte > Assistant IA (MCP) > Créer un jeton**, puis copier la commande ou la configuration affichée.
L'adresse est `https://trackcve.votre-domaine.fr/api/v1/mcp` ; le jeton s'envoie dans l'en-tête
`Authorization: Bearer tcv_pat_…`. Il a les mêmes droits que le compte, et se supprime d'un clic.

## 9. Mettre en production sur un serveur interne

**a. Écouter seulement en local.** L'application ne doit être joignable qu'à travers le reverse proxy :

```ini
# .env
APP_PORT=127.0.0.1:3000
TRUST_PROXY=true
APP_PUBLIC_URL=https://trackcve.votre-domaine.fr
```

`TRUST_PROXY=true` active les cookies `Secure` et la vraie adresse IP du client (limite des tentatives de connexion).
`APP_PUBLIC_URL` sert aux liens dans les mails et les messages Slack / Teams.

**b. Retirez MailDev** une fois un vrai SMTP configuré : supprimez (ou commentez) le bloc `maildev:` de
`docker-compose.yml`, puis :

```bash
docker compose up -d --remove-orphans
```

Sans cela, chaque `docker compose up -d` (par exemple lors d'une mise à jour) le relancerait.

**c. Placez un reverse proxy HTTPS devant.** Exemple avec **Caddy** (certificat automatique, ou le vôtre) :

```caddy
trackcve.votre-domaine.fr {
    # Certificat interne : décommentez et indiquez vos fichiers.
    # tls /etc/ssl/trackcve.crt /etc/ssl/trackcve.key
    reverse_proxy 127.0.0.1:3000
}
```

Ou avec **nginx** :

```nginx
server {
    listen 443 ssl;
    server_name trackcve.votre-domaine.fr;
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

Puis relancez l'application pour prendre en compte `.env` : `docker compose up -d app`.

**d. Redémarrage automatique.** Les conteneurs ont `restart: unless-stopped` : ils repartent après un
redémarrage du serveur, pourvu que le service Docker soit activé (`sudo systemctl enable docker`).

**e. Proxy sortant.** Si le serveur sort par un proxy d'entreprise, ajoutez dans `.env`
`HTTPS_PROXY=http://proxy:3128`, `NO_PROXY=db,maildev,localhost` et `NODE_USE_ENV_PROXY=1`
(osv-scanner suit `HTTPS_PROXY` de lui-même). Cette configuration n'est pas encore testée officiellement : vos retours sont les bienvenus.

## 10. Sauvegarder et restaurer

À sauvegarder : **la base** et **le fichier `.env`** (dont `APP_ENCRYPTION_KEY`).

```bash
# Sauvegarde (à planifier, par exemple chaque nuit avec cron)
docker compose exec -T db sh -c 'pg_dump -U "$POSTGRES_USER" -Fc "$POSTGRES_DB"' > trackcve-$(date +%F).dump

# Restauration dans une instance arrêtée côté app
docker compose stop app
docker compose exec -T db sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < trackcve-2026-12-12.dump
docker compose start app
```

## 11. Mettre à jour

```bash
# 1. Sauvegardez d'abord (étape 10)
# 2. Téléchargez les nouvelles images (TrackCVE et correctifs de PostgreSQL 19) et relancez
docker compose pull
docker compose up -d
# (installation construite depuis les sources : git pull, puis
#  docker compose -f docker-compose.yml -f docker-compose.build.yml up -d --build app)
```

Les migrations s'appliquent au démarrage. Lisez le [CHANGELOG](../CHANGELOG.md) avant une mise à jour.

`docker compose pull` n'apporte que les correctifs de PostgreSQL 19, jamais une nouvelle version majeure. Pour
passer un jour à PostgreSQL 20 : sauvegarde (étape 10), changement du tag `postgres:` dans `docker-compose.yml`,
nouveau volume vide, puis restauration de la sauvegarde.

## 12. Dépannage

| Symptôme                                                                          | Cause probable et solution                                                                                                                 |
| --------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `docker compose up` : « env file .env not found »                                 | Créez le fichier : `cp .env.example .env`, puis l'étape 3.                                                                                 |
| `docker compose up` : « port is already allocated »                               | Le port est pris : changez `APP_PORT` ou `MAILDEV_PORT` dans `.env`.                                                                       |
| `app` redémarre en boucle, journal « APP_ENCRYPTION_KEY doit contenir 32 octets » | Clé absente, mal copiée, ou commande écrite à la place de son résultat : refaites l'étape 3.a.                                             |
| Journal « password authentication failed »                                        | Mot de passe différent entre `POSTGRES_PASSWORD` et `DATABASE_URL`. Si la base a déjà été créée avec l'ancien, remettez l'ancien.          |
| Connexion GitLab : « certificat non reconnu »                                     | Collez le certificat de l'autorité interne (PEM) dans la connexion.                                                                        |
| Connexion GitLab : « jeton refusé »                                               | Jeton expiré, révoqué ou mal copié ; vérifiez aussi qu'il a le scope `read_api`.                                                           |
| Aucun mail reçu                                                                   | Écran Serveur mail > « Envoyer un mail de test », puis lisez le message d'erreur. En essai, regardez MailDev.                              |
| « Trop de tentatives, réessayez plus tard »                                       | 10 échecs de connexion en 15 minutes depuis la même adresse : attendez 15 minutes.                                                         |
| Scan : « image non analysée » (Docker Hub)                                        | Limite de téléchargements anonymes de Docker Hub : l'image sera réessayée au scan suivant.                                                 |
| Images du registre GitLab non analysées                                           | Ajoutez le scope `read_registry` au jeton de la connexion.                                                                                 |
| L'agent d'un serveur affiche « 301 Moved »                                        | La commande utilisait `http://` derrière un proxy HTTPS : réglez `APP_PUBLIC_URL`, puis relancez la commande donnée par « Nouveau jeton ». |

Les journaux détaillés : `docker compose logs app`. Pour plus de détails, passez `LOG_LEVEL=debug` dans `.env`
puis `docker compose up -d app`.
