# Security policy

_[Version française ci-dessous](#politique-de-sécurité)._

TrackCVE stores access tokens to your repositories: security comes first.

## Supported versions

Only the latest release receives security fixes. Upgrade with `docker compose pull && docker compose up -d`.

| Version        | Supported |
| -------------- | --------- |
| Latest release | ✅        |
| Older releases | ❌        |

## Reporting a vulnerability

**Please do not open a public issue.** Use GitHub's private reporting instead:
**Security** tab of the repository › **Report a vulnerability**. Include the affected version, the steps
to reproduce and the estimated impact. You will get an answer within 7 days, and credit in the release
notes if you wish.

## Deployment good practices

- Use **read-only** GitLab / GitHub tokens (`read_api`, or fine-grained "Contents: read"), with an expiry date.
- Keep `APP_ENCRYPTION_KEY` secret and backed up: without it, stored tokens cannot be decrypted.
- Change the default admin password at first login (TrackCVE requires it) and expose the app only on an internal network or behind HTTPS (`TRUST_PROXY=true`).
- Use a strong `POSTGRES_PASSWORD` and never publish MailDev outside the machine: its interface has no password.
- TrackCVE refuses link-local and cloud metadata addresses; private addresses stay allowed (internal GitLab). If TrackCVE shares a network with sensitive internal services, isolate it (dedicated Docker network, outbound firewall).

---

## Politique de sécurité

**Merci de ne pas ouvrir de ticket public** pour une faille. Utilisez le signalement privé de GitHub :
onglet **Security** du dépôt › **Report a vulnerability**, en indiquant la version concernée, les étapes
pour reproduire et l'impact estimé. Réponse sous 7 jours. Seule la dernière version publiée reçoit des
correctifs de sécurité. Les bonnes pratiques de déploiement ci-dessus s'appliquent ; elles sont détaillées
dans le [guide d'installation](docs/installation.fr.md).
