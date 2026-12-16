# Contribuer à TrackCVE

Merci de votre intérêt ! Quelques règles simples pour garder le projet lisible.

Tickets et pull requests sont bienvenus en français ou en anglais (_issues and pull requests are welcome in English or French_).
En participant, vous acceptez le [code de conduite](CODE_OF_CONDUCT.md). Une faille de sécurité se signale
en privé, jamais dans un ticket public : voir [SECURITY.md](SECURITY.md).

## Proposer une modification

1. Pour un changement important, ouvrez d'abord un ticket pour en discuter.
2. Forkez le dépôt et créez une branche (`feat/…`, `fix/…`).
3. Ouvrez une pull request vers `main` en remplissant le modèle ; la CI doit être verte.

## Mise en place

Voir la section « Développement » du [README](README.md).

## Conventions

- **Langage** : TypeScript en mode `strict`, modules ES.
- **Style** : Prettier (`npm run format`) et ESLint (`npm run lint`) doivent passer.
- **Commentaires** : chaque fonction exportée a un commentaire TSDoc qui explique _pourquoi_, pas seulement _quoi_.
- **Tests** : toute nouvelle règle métier (parsing, alertes, chiffrement…) est accompagnée de tests Vitest.
- **Commits** : format [Conventional Commits](https://www.conventionalcommits.org/fr/)
  (`feat: …`, `fix: …`, `docs: …`, `refactor: …`, `test: …`, `chore: …`).
- **Versions** : [SemVer](https://semver.org/lang/fr/), changements notés dans [CHANGELOG.md](CHANGELOG.md).

## Organisation du code

```
server/src/
  routes/        Déclaration des routes HTTP
  middlewares/   Middlewares Express (erreurs, 404…)
  modules/       Logique métier, un dossier par domaine (alerts, connections, scans…)
  lib/           Utilitaires transverses (chiffrement…)
  db/            Connexion, migrations
web/src/
  pages/         Un composant par écran
  components/    Composants réutilisables
  api/           Appels au backend
```

## Traductions

L'interface existe en français (langue d'origine) et en anglais, à la manière de gettext :

- dans le code, entourez chaque texte affiché de `t('…')` (`web/src/i18n`), avec les variables entre accolades :
  `t('Bienvenue {email}.', { email })` ;
- ajoutez la traduction anglaise dans `web/src/i18n/en.ts` (clé = texte français) ;
- `npm test -w web` échoue s'il manque une traduction ou si les variables diffèrent.

Les messages d'erreur de l'API destinés à l'utilisateur se traduisent dans `server/src/i18n/en.ts`.
Pour ajouter une langue : un fichier comme `en.ts`, et son code dans `LANGS` (`web/src/i18n/index.ts`).

## Avant d'ouvrir une pull request

```bash
npm run lint && npm run typecheck && npm test && npm run build
```
