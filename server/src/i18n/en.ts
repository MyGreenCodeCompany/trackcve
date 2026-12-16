/**
 * Messages de l'API en anglais : texte français → texte anglais.
 * {0}, {1}… : parties variables (nom, code…), reprises telles quelles.
 */
export const en: Record<string, string> = {
  // Validation des champs (« champ : message »).
  '{0} : au moins 12 caractères': '{0}: at least 12 characters',
  '{0} : nom de branche invalide': '{0}: invalid branch name',
  '{0} : heure au format HH:MM': '{0}: time must be HH:MM',
  'Une erreur interne est survenue.': 'An internal error occurred.',
  'Corps JSON invalide.': 'Invalid JSON body.',
  'En-tête X-Requested-With manquant.': 'Missing X-Requested-With header.',
  'Connexion requise.': 'Sign-in required.',
  "La déconnexion après inactivité ne peut pas dépasser la durée maximale d'une session.":
    'The inactivity timeout cannot exceed the maximum session length.',
  'Adresse refusée par TrackCVE : {0} pointe vers une adresse réservée (lien-local, métadonnées cloud).':
    'Address refused by TrackCVE: {0} points to a reserved address (link-local, cloud metadata).',
  'Choisissez un nouveau mot de passe pour continuer.': 'Choose a new password to continue.',
  'Réservé aux administrateurs.': 'Administrators only.',
  'Ressource introuvable.': 'Resource not found.',
  'Suivez ce dépôt avant de le scanner.': 'Track this repository before scanning it.',
  'Aucune adresse de webhook enregistrée.': 'No webhook address saved.',
  "Échec de l'envoi : {0}": 'Sending failed: {0}',
  'Adresse publique de TrackCVE invalide.': 'Invalid TrackCVE public address.',
  'Trop de tentatives, réessayez plus tard.': 'Too many attempts, try again later.',
  'Jeton TrackCVE manquant, invalide ou expiré.': 'Missing, invalid or expired TrackCVE token.',
  'Identifiants incorrects.': 'Incorrect email or password.',
  'Dépôt introuvable.': 'Repository not found.',
  'Connexion introuvable.': 'Connection not found.',
  'Correspondance introuvable.': 'Finding not found.',
  'Utilisateur introuvable.': 'User not found.',
  'Serveur introuvable.': 'Server not found.',
  'Jeton introuvable.': 'Token not found.',
  'Suivez ce projet avant de le partager.': 'Track this project before sharing it.',
  "Aucun compte TrackCVE avec cette adresse. Demandez à un administrateur de le créer d'abord.":
    'No TrackCVE account with this address. Ask an administrator to create it first.',
  'Vous êtes déjà le propriétaire de ce projet.': 'You already own this project.',
  'Projet partagé en consultation : seul son propriétaire peut faire cette action.':
    'Project shared read-only: only its owner can do this.',
  'Ce compte est bloqué. Contactez un administrateur.':
    'This account is blocked. Contact an administrator.',
  'Mot de passe actuel incorrect.': 'Current password is incorrect.',
  'Cette adresse est déjà utilisée par un autre compte.':
    'This address is already used by another account.',
  'Le seuil « élevé » doit être inférieur au seuil « critique ».':
    'The “high” threshold must be lower than the “critical” threshold.',
  'Réglages SMTP absents.': 'SMTP settings missing.',
  'Le jeton n’a pas de date d’expiration.': 'The token has no expiration date.',
  'Le jeton expire dans {0} jour(s).': 'The token expires in {0} day(s).',
  'Jeton à accès précis : il doit avoir Contents et Metadata en lecture (et Issues en écriture pour créer des tickets).':
    'Fine-grained token: it needs Contents and Metadata read access (and Issues write access to create issues).',
  'Scope « repo » : il donne aussi l’écriture sur vos dépôts. Un jeton à accès précis en lecture seule est plus sûr.':
    '“repo” scope: it also grants write access to your repositories. A read-only fine-grained token is safer.',
  'Sans le scope « repo », seuls les dépôts publics sont lus.':
    'Without the “repo” scope, only public repositories are read.',
  'Connecté en tant que {0}.': 'Signed in as {0}.',
  'Le jeton a expiré.': 'The token has expired.',
  'Le jeton a été révoqué.': 'The token has been revoked.',
  'Scope read_api manquant (scopes du jeton : {0}).': 'Missing read_api scope (token scopes: {0}).',
  'Scope « api » : la création de tickets est possible, mais le jeton a aussi tous les droits d’écriture. Sans besoin de tickets, préférez read_api.':
    '“api” scope: issues can be created, but the token also has full write access. If you do not need issues, prefer read_api.',
  'URL inattendue renvoyée par GitLab : {0}': 'Unexpected URL returned by GitLab: {0}',
  'Jeton refusé par GitLab (invalide, expiré ou révoqué).':
    'Token rejected by GitLab (invalid, expired or revoked).',
  'Accès refusé : le jeton doit avoir le scope read_api.':
    'Access denied: the token needs the read_api scope.',
  'Ressource introuvable sur GitLab.': 'Resource not found on GitLab.',
  'GitLab a répondu {0}.': 'GitLab responded {0}.',
  'GitLab refuse la création du ticket : le jeton doit avoir le scope api, et le compte au moins le rôle Reporter sur le projet.':
    'GitLab refused to create the issue: the token needs the api scope, and the account at least the Reporter role on the project.',
  'Projet introuvable, ou tickets désactivés sur ce projet.':
    'Project not found, or issues are disabled on this project.',
  'URL inattendue renvoyée par GitHub : {0}': 'Unexpected URL returned by GitHub: {0}',
  'Limite de requêtes GitHub atteinte, nouvel essai plus tard.':
    'GitHub rate limit reached, will retry later.',
  'Jeton refusé par GitHub (invalide, expiré ou révoqué).':
    'Token rejected by GitHub (invalid, expired or revoked).',
  'Accès refusé par GitHub : le jeton doit pouvoir lire le contenu des dépôts.':
    'Access denied by GitHub: the token must be able to read repository contents.',
  'Ressource introuvable sur GitHub.': 'Resource not found on GitHub.',
  'GitHub a répondu {0}.': 'GitHub responded {0}.',
  'GitHub refuse la création du ticket : le jeton doit avoir le scope repo (jeton classic) ou la permission Issues en écriture (jeton à accès précis).':
    'GitHub refused to create the issue: the token needs the repo scope (classic token) or Issues write permission (fine-grained token).',
  'Les tickets sont désactivés sur ce dépôt.': 'Issues are disabled on this repository.',
  "Certificat de {0} non reconnu ({1}). S'il est émis par une autorité interne, ajoutez son certificat (PEM) dans la connexion.":
    'Certificate of {0} not recognized ({1}). If it is issued by an internal authority, add its certificate (PEM) to the connection.',
  "Nom d'hôte introuvable depuis le serveur ({0}).": 'Host name not found from the server ({0}).',
  'Connexion refusée par {0}.': 'Connection refused by {0}.',
  '{0} ne répond pas (délai dépassé).': '{0} is not responding (timeout).',
  'Impossible de joindre {0} : {1}': 'Unable to reach {0}: {1}',
  'Indiquez pourquoi cette vulnérabilité est ignorée.':
    'Explain why this vulnerability is ignored.',
  'Pas de ticket pour un serveur.': 'No issues for a server.',
  "Le jeton de cette connexion n'a pas le scope api, nécessaire pour créer un ticket. Remplacez-le dans l'écran Connexions par un jeton avec le scope api (et gardez read_api si vous le souhaitez).":
    "This connection's token lacks the api scope, needed to create an issue. Replace it on the Connections screen with a token that has the api scope (you may keep read_api).",
  'Un compte existe déjà avec cette adresse.': 'An account already exists with this address.',
  'Vous ne pouvez ni bloquer votre propre compte ni retirer votre rôle admin.':
    'You cannot block your own account or remove your own admin role.',
  'Il doit rester au moins un administrateur actif.':
    'There must be at least one active administrator.',
  'Inventaire invalide : en-tête #trackcve-inventory absent.':
    'Invalid inventory: missing #trackcve-inventory header.',
  'Système non géré : {0}. Systèmes gérés : Debian, Ubuntu, Alpine, RHEL, Rocky Linux, AlmaLinux.':
    'Unsupported system: {0}. Supported systems: Debian, Ubuntu, Alpine, RHEL, Rocky Linux, AlmaLinux.',
  'Gestionnaire de paquets non géré : {0}.': 'Unsupported package manager: {0}.',
  'Aucun paquet installé trouvé dans l’inventaire.': 'No installed package found in the inventory.',
  'Trop de paquets (plus de {0}).': 'Too many packages (more than {0}).',
  'Vous avez déjà un serveur de ce nom.': 'You already have a server with this name.',
};
