# Changelog

Toutes les évolutions notables de ce projet sont documentées ici.
Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/), versions : [SemVer](https://semver.org/lang/fr/).

## [Non publié]

## [0.1.1] - 2026-12-17

### Corrigé

- La commande d'installation de l'agent proposait une adresse en `http://` derrière un reverse proxy HTTPS : elle reprend maintenant l'adresse du navigateur (ou `X-Forwarded-Proto`) quand `APP_PUBLIC_URL` n'est pas réglée.
- L'agent des serveurs suit les redirections en gardant l'envoi en POST, et signale un envoi raté (redirection, page d'erreur du proxy, jeton refusé) au lieu d'afficher la page reçue. L'installation indique si le premier envoi a échoué.
- Message d'erreur plus clair quand `APP_ENCRYPTION_KEY` est invalide.

### Documentation

- Guides en anglais (versions françaises en `.fr.md`), génération automatique de la clé et du mot de passe de la base dans `.env`.

## [0.1.0] - 2026-12-16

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

[Non publié]: https://github.com/MyGreenCodeCompany/trackcve/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/MyGreenCodeCompany/trackcve/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/MyGreenCodeCompany/trackcve/releases/tag/v0.1.0
