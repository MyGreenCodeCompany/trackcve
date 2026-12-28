# Changelog

Toutes les évolutions notables de ce projet sont documentées ici.
Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions : [SemVer](https://semver.org/lang/fr/).

## Non publié

### Ajouté

- La page Docker Hub de l'image est mise à jour automatiquement à chaque version, à partir de `docs/docker-hub.md`.

## [1.0.0] - 2026-12-23

### Modifié

- TrackCVE passe de la licence MIT à la licence AGPL, version 3 ou ultérieure (`AGPL-3.0-or-later`) : une version modifiée proposée en ligne doit fournir son code source à ses utilisateurs. Les versions 0.1.0 à 0.1.3 ont été publiées sous MIT.
- Image Docker basée sur la dernière image Node.js 26, et mise à jour des dépendances (dont React Router, Nodemailer et pg-boss).

## 0.1.3 - 2026-12-18

### Corrigé

- Le lien de retour « ← Projets » / « ← Serveurs » de la page d'un projet ne réagissait plus au clic (ordinateur comme mobile) : l'en-tête animé de la page le recouvrait. Il est maintenant affiché dans l'en-tête.
- Sur iPhone, les tableaux du tableau de bord (« 5 dernières vulnérabilités »), des jetons d'API (bouton « Supprimer ») et des onglets d'un projet (fichiers, journal des scans, runtimes) coupaient leurs dernières colonnes : ils défilent maintenant horizontalement. Le tableau de bord ne déborde plus de l'écran.
- Les filtres des pages Projets et Vulnérabilités passent à la ligne quand la largeur manque (tablette, téléphone en paysage) au lieu de faire déborder la page à droite.

## 0.1.2 - 2026-12-17

### Corrigé

- Les dossiers de fixtures de test (`fixtures`, `__fixtures__`, `test-fixtures`, `test_fixtures`, `testdata`) ne sont plus analysés : leurs faux projets, souvent volontairement vulnérables, gonflaient le nombre de vulnérabilités (ex. 430 alertes sur le dépôt de TrackCVE, toutes issues de `e2e/mock-gitlab/fixtures/`). Les Dockerfile et fichiers de version de ces dossiers sont ignorés aussi.
- Une image de base épinglée avec un tag et une empreinte (`FROM node:26-alpine@sha256:…`) était ignorée sans avertissement : elle est maintenant analysée.
- Un paquet Debian/Ubuntu annoncé avec et sans epoch (`1:2.38.1-5` et `2.38.1-5`) dans une image n'est plus compté deux fois.
- L'écosystème affiché pour une image est celui de la majorité de ses paquets (ex. `Debian:12`) et non celui du premier paquet lu.

## 0.1.1 - 2026-12-17

### Corrigé

- La commande d'installation de l'agent proposait une adresse en `http://` derrière un reverse proxy HTTPS : elle reprend maintenant l'adresse du navigateur (ou `X-Forwarded-Proto`) quand `APP_PUBLIC_URL` n'est pas réglée.
- L'agent des serveurs suit les redirections en gardant l'envoi en POST, et signale un envoi raté (redirection, page d'erreur du proxy, jeton refusé) au lieu d'afficher la page reçue. L'installation indique si le premier envoi a échoué.
- Message d'erreur plus clair quand `APP_ENCRYPTION_KEY` est invalide.

### Documentation

- Guides en anglais (versions françaises en `.fr.md`), génération automatique de la clé et du mot de passe de la base dans `.env`.

## 0.1.0 - 2026-12-16

Première version publique.

### Ajouté

- Connexions GitLab et GitHub (gitlab.com, github.com, GitLab auto-hébergé, GitHub Enterprise Server) avec un jeton en lecture seule, chiffré en base (AES-256-GCM).
- Inventaire des dépendances par osv-scanner, sans cloner le code : npm, PyPI, Maven, Go, Cargo, Composer, RubyGems, NuGet…, dépendances directes et transitives, export SBOM CycloneDX 1.6.
- Analyse des images Docker (images de base des Dockerfile et registre GitLab).
- Inventaire des paquets des serveurs Linux (Debian, Ubuntu, RHEL, Rocky, AlmaLinux, Alpine) par un petit agent quotidien.
- Correspondance avec OSV.dev, priorisation EPSS et catalogue KEV de la CISA, dépendances abandonnées et runtimes en fin de support.
- Alertes par mail, Slack et Microsoft Teams : immédiates pour les vulnérabilités critiques, récapitulatif quotidien, bilan mensuel, sans doublon.
- Tableau de bord avec note de sécurité de A à E par projet et par serveur, historique et classements.
- Ticket GitLab ou GitHub en un clic depuis une vulnérabilité.
- Serveur MCP pour les assistants IA, avec jetons personnels.
- Plusieurs utilisateurs (admin / utilisateur), partage de projets, thèmes clair et sombre, interface en français et en anglais.
- Image Docker multi-architecture (amd64, arm64) publiée sur Docker Hub et GitHub Container Registry.

[1.0.0]: https://github.com/MyGreenCodeCompany/trackcve/releases/tag/v1.0.0
