/**
 * Traduction anglaise des notifications (mails, Slack / Teams, tickets).
 * Clé : le texte français tel qu'il apparaît dans le code ; {nom} : variable à garder.
 * Le test `notifications.test.ts` vérifie qu'aucune clé ne manque.
 */
export const notificationsEn: Record<string, string> = {
  '### Dépendances concernées': '### Affected dependencies',
  '### Liens': '### Links',
  '### À faire': '### To do',
  "- Probabilité d'exploitation (EPSS) : {percent} %": '- Exploit probability (EPSS): {percent}%',
  '- Score CVSS : {score}': '- CVSS score: {score}',
  '- [ ] Mettre à jour {name} en {version} ou plus': '- [ ] Upgrade {name} to {version} or later',
  '- ⚠️ **Exploitée activement** : inscrite au catalogue KEV de la CISA le {date}':
    "- ⚠️ **Actively exploited**: added to CISA's KEV catalog on {date}",
  'Bilan mensuel de {month}': 'Monthly report for {month}',
  'Configuration SMTP valide.': 'SMTP configuration is valid.',
  "Créez un nouveau jeton ({rights}) puis remplacez-le dans l'écran « Connexions ».":
    'Create a new token ({rights}) and replace it on the "Connections" page.',
  'Créez un nouveau jeton ({rights}, avec une date d’expiration) puis remplacez-le dans l’écran « Connexions ». Les projets suivis sont conservés.':
    'Create a new token ({rights}, with an expiration date) and replace it on the "Connections" page. Tracked projects are kept.',
  'EXPLOITÉE ACTIVEMENT (KEV)': 'ACTIVELY EXPLOITED (KEV)',
  'Exploitée activement (KEV)': 'Actively exploited (KEV)',
  'Jeton {forge} à renouveler': '{forge} token needs renewing',
  'La connexion {forge} « {label} » ({baseUrl}) demande votre attention : {message}':
    'The {forge} connection "{label}" ({baseUrl}) needs your attention: {message}',
  'Mail de test': 'Test email',
  "Mail envoyé par TrackCVE. Les seuils et fréquences d'envoi se règlent dans l'écran « Alertes ».":
    'Sent by TrackCVE. Thresholds and frequencies are set on the "Alerts" page.',
  'NOUVELLES CE MOIS-CI': 'NEW THIS MONTH',
  'Nouvelles ce mois-ci': 'New this month',
  'Ouvrir TrackCVE': 'Open TrackCVE',
  Paquet: 'Package',
  Projet: 'Project',
  Projets: 'Projects',
  'Récapitulatif du {date}': 'Digest for {date}',
  'Si vous lisez ce message, TrackCVE peut publier ses alertes dans ce canal. ✅':
    'If you can read this, TrackCVE can post its alerts to this channel. ✅',
  'Si vous lisez ce message, TrackCVE peut vous envoyer ses alertes.':
    'If you can read this, TrackCVE can send you its alerts.',
  'Sécurité : {id} dans {packages}': 'Security: {id} in {packages}',
  'TOUJOURS OUVERTES': 'STILL OPEN',
  'Ticket créé par TrackCVE': 'Issue created by TrackCVE',
  'Toujours ouvertes': 'Still open',
  'TrackCVE : message de test': 'TrackCVE: test message',
  Version: 'Version',
  'Version corrigée': 'Fixed version',
  Vulnérabilité: 'Vulnerability',
  'Vulnérabilités critiques détectées': 'Critical vulnerabilities detected',
  '[TrackCVE] Bilan mensuel de {month}': '[TrackCVE] Monthly report for {month}',
  '[TrackCVE] Critique : {id} touche {projects} projet(s)':
    '[TrackCVE] Critical: {id} affects {projects} project(s)',
  '[TrackCVE] Jeton {forge} « {label} » : action requise':
    '[TrackCVE] {forge} token "{label}": action required',
  '[TrackCVE] Mail de test': '[TrackCVE] Test email',
  '[TrackCVE] Récapitulatif du {date} : {vulns} nouvelle(s) vulnérabilité(s)':
    '[TrackCVE] Digest for {date}: {vulns} new vulnerability(ies)',
  '[TrackCVE] {vulns} vulnérabilités critiques touchent {projects} projet(s)':
    '[TrackCVE] {vulns} critical vulnerabilities affect {projects} project(s)',
  'aucune pour l’instant': 'none yet',
  directe: 'direct',
  'exploitée activement (KEV)': 'actively exploited (KEV)',
  fr: 'en',
  'jeton à accès précis avec Contents en lecture, ou jeton classic avec le scope repo':
    'fine-grained token with read access to Contents, or classic token with the repo scope',
  'non noté': 'unscored',
  'non notée': 'unscored',
  'pas encore de correctif': 'no fix yet',
  transitive: 'transitive',
  '{count} projet(s) touché(s) :': '{count} affected project(s):',
  '{vulns} nouvelle(s) vulnérabilité(s) de gravité moyenne ou faible ce mois-ci, et {open} vulnérabilité(s) encore ouverte(s) au total.':
    '{vulns} new medium or low severity vulnerability(ies) this month, and {open} vulnerability(ies) still open in total.',
  '{vulns} nouvelle(s) vulnérabilité(s) élevée(s) ou non notée(s) depuis le dernier récapitulatif.':
    '{vulns} new high or unscored vulnerability(ies) since the last digest.',
  "{vulns} vulnérabilité(s) critique(s) viennent d'être détectées dans vos projets. À corriger en priorité.":
    '{vulns} critical vulnerability(ies) just detected in your projects. Fix these first.',
  "{vulns} vulnérabilité(s) critique(s), dont {exploited} exploitée(s) activement, viennent d'être détectées dans vos projets. À corriger en priorité.":
    '{vulns} critical vulnerability(ies), {exploited} of them actively exploited, just detected in your projects. Fix these first.',
  '| Paquet | Version | Corrigée en | Fichier | Type |':
    '| Package | Version | Fixed in | File | Type |',
  '… et {count} autre(s)': '… and {count} more',
  '… et {count} autre(s) vulnérabilité(s).': '… and {count} more vulnerability(ies).',
};
