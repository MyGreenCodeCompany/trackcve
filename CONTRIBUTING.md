# Contributing to TrackCVE

English · [Français](CONTRIBUTING.fr.md)

Thanks for your interest! A few simple rules keep the project easy to read.

Issues and pull requests are welcome in English or French. By taking part, you agree to the
[code of conduct](CODE_OF_CONDUCT.md). Security issues must be reported privately, never in a public
issue: see [SECURITY.md](SECURITY.md).

> [!NOTE]
> TrackCVE was written in French: code comments, log messages and the UI source strings (translation keys)
> are in French. You can contribute in English; the [Translations](#translations) section explains how the
> UI strings work.

## Proposing a change

1. For a significant change, open an issue first to discuss it.
2. Fork the repository and create a branch (`feat/…`, `fix/…`).
3. Open a pull request against `main` and fill in the template; CI must be green.

## Setup

See the "Development" section of the [README](README.md#%EF%B8%8F-development) and, for details
(commands, osv-scanner, end-to-end test), [docs/how-it-works.md](docs/how-it-works.md#development).

## Conventions

- **Language**: TypeScript in `strict` mode, ES modules.
- **Style**: Prettier (`npm run format`, checked by `npm run format:check`) and ESLint (`npm run lint`) must pass.
- **Comments**: every exported function has a TSDoc comment explaining _why_, not only _what_.
- **Tests**: every new business rule (parsing, alerts, encryption…) comes with Vitest tests.
- **Commits**: [Conventional Commits](https://www.conventionalcommits.org/)
  (`feat: …`, `fix: …`, `docs: …`, `refactor: …`, `test: …`, `chore: …`).
- **Versions**: [SemVer](https://semver.org/), changes recorded in [CHANGELOG.md](CHANGELOG.md).

## Code layout

```
server/src/
  routes/        HTTP route declarations
  middlewares/   Express middlewares (errors, 404…)
  modules/       Business logic, one folder per domain (alerts, connections, scans…)
  lib/           Cross-cutting utilities (encryption…)
  db/            Connection, migrations
web/src/
  pages/         One component per screen
  components/    Reusable components
  api/           Backend calls
```

## Translations

The interface exists in French (original language) and English, gettext-style:

- in the code, wrap every displayed text in `t('…')` (`web/src/i18n`), with variables in braces:
  `t('Bienvenue {email}.', { email })`;
- add the English translation in `web/src/i18n/en.ts` (key = French text);
- `npm test -w web` fails if a translation is missing or if the variables differ.

User-facing API error messages are translated in `server/src/i18n/en.ts`.
To add a language: a file like `en.ts`, and its code in `LANGS` (`web/src/i18n/index.ts`).

## Before opening a pull request

```bash
npm run format:check && npm run lint && npm run typecheck && npm test && npm run build
```

This is exactly what CI runs. The end-to-end scenario (`e2e/`, fake GitLab and GitHub) is not part of CI:
run it if you touch connections, scans or alerts (see
[docs/how-it-works.md](docs/how-it-works.md#end-to-end-test)).
