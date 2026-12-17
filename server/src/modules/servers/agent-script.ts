/**
 * Scripts shell servis aux serveurs :
 *
 * - le script d'installation (`GET /api/v1/agent/install.sh`), lancé une fois avec la
 *   commande copiée depuis TrackCVE :
 *     curl -fsSL https://trackcve…/api/v1/agent/install.sh | sudo TRACKCVE_TOKEN=… sh
 *   Il crée l'utilisateur système `trackcve` (sans mot de passe ni shell), enregistre le jeton
 *   (/etc/trackcve/token, lisible par root et cet utilisateur seulement), installe le script
 *   d'envoi, programme un envoi quotidien (timer systemd, sinon cron) et envoie tout de suite
 *   un premier inventaire. Relancé sans TRACKCVE_TOKEN, il garde le jeton déjà enregistré
 *   (mise à jour d'une installation existante) ;
 * - le script d'envoi (/usr/local/bin/trackcve-agent) : lit la liste des paquets installés
 *   (dpkg, rpm ou apk) et l'envoie à TrackCVE. `trackcve-agent --uninstall` retire tout.
 *
 * Moindre privilège : seule l'installation demande root. L'envoi quotidien tourne sous
 * l'utilisateur `trackcve`, car lire la liste des paquets (dpkg, rpm, apk) ne demande aucun
 * droit particulier ; un script modifié ou une faille de curl n'obtiendraient pas root.
 *
 * Shell POSIX seulement (sh, curl ou wget) : rien à installer. Le serveur pousse son
 * inventaire ; TrackCVE n'a aucun accès au serveur.
 *
 * Dans ces gabarits, `\${…}` et `\\n` produisent `${…}` et `\n` pour le shell.
 */

/** Script d'envoi installé sur le serveur. */
export function agentScript(baseUrl: string): string {
  return `#!/bin/sh
# TrackCVE : envoi quotidien de la liste des paquets installés sur ce serveur.
# Tourne sous l'utilisateur système trackcve (sans droits root).
# Envoi manuel : sudo -u trackcve trackcve-agent    Désinstallation : sudo trackcve-agent --uninstall
set -eu
URL='${baseUrl}/api/v1/agent/inventory'
TOKEN_FILE=/etc/trackcve/token

if [ "\${1:-}" = "--uninstall" ]; then
  if [ "$(id -u)" != "0" ]; then
    echo "TrackCVE : lancez la désinstallation avec sudo (ou en root)." >&2
    exit 1
  fi
  if command -v systemctl >/dev/null 2>&1; then
    systemctl disable --now trackcve-agent.timer >/dev/null 2>&1 || true
  fi
  rm -f /etc/systemd/system/trackcve-agent.service /etc/systemd/system/trackcve-agent.timer
  rm -f /etc/cron.d/trackcve /etc/crontabs/trackcve
  if [ -f /etc/crontabs/root ]; then sed -i '/trackcve-agent/d' /etc/crontabs/root; fi
  rm -rf /etc/trackcve
  rm -f /usr/local/bin/trackcve-agent
  if id trackcve >/dev/null 2>&1; then
    if command -v userdel >/dev/null 2>&1; then
      userdel trackcve
    else
      deluser trackcve
      delgroup trackcve 2>/dev/null || true # BusyBox
    fi
  fi
  echo "TrackCVE : envoi désinstallé. Supprimez aussi le serveur dans TrackCVE."
  exit 0
fi

inventory() {
  echo '#trackcve-inventory 1'
  echo "#hostname $(hostname 2>/dev/null || cat /etc/hostname 2>/dev/null || echo inconnu)"
  echo '#os-release'
  cat /etc/os-release
  if command -v dpkg-query >/dev/null 2>&1; then
    echo '#packages dpkg'
    dpkg-query -W -f='\${db:Status-Abbrev}\\t\${Package}\\t\${Version}\\t\${source:Package}\\t\${source:Version}\\n'
  elif command -v rpm >/dev/null 2>&1; then
    echo '#packages rpm'
    rpm -qa --qf '%{NAME}\\t%{EPOCHNUM}:%{VERSION}-%{RELEASE}\\t%{SOURCERPM}\\n'
  elif [ -f /lib/apk/db/installed ]; then
    echo '#packages apk'
    cat /lib/apk/db/installed
  else
    echo "TrackCVE : aucun gestionnaire de paquets reconnu (dpkg, rpm, apk)." >&2
    exit 1
  fi
}

TMP=$(mktemp)
trap 'rm -f "$TMP"' EXIT
inventory > "$TMP"
TOKEN=$(cat "$TOKEN_FILE")

send() {
  if command -v curl >/dev/null 2>&1; then
    # -L et --post30x : en cas de redirection (ex. HTTP vers HTTPS), l'envoi reste un POST.
    curl -sS --retry 3 -L --post301 --post302 --post303 -H "Authorization: Bearer $TOKEN" \\
      -H 'Content-Type: text/plain' --data-binary "@$TMP" "$URL"
  else
    wget -q -O - --header="Authorization: Bearer $TOKEN" \\
      --header='Content-Type: text/plain' --post-file="$TMP" "$URL"
  fi
}

# Le serveur confirme la réception par « TrackCVE : inventaire reçu » : toute autre réponse
# (redirection, page d'erreur d'un proxy, jeton refusé…) est un échec, signalé comme tel.
RESPONSE=$(send 2>&1) || true
case "$RESPONSE" in
  "TrackCVE : inventaire reçu"*)
    echo "$RESPONSE"
    ;;
  *)
    echo "TrackCVE : échec de l'envoi de l'inventaire à $URL" >&2
    printf '%s\n' "$RESPONSE" | head -n 8 >&2
    exit 1
    ;;
esac
`;
}

/** Script d'installation (lancé une fois, en root, avec TRACKCVE_TOKEN). */
export function installScript(baseUrl: string): string {
  return `#!/bin/sh
# TrackCVE : installation de l'envoi quotidien de l'inventaire des paquets.
# L'installation demande root ; l'envoi tourne ensuite sous l'utilisateur système trackcve.
set -eu
BASE='${baseUrl}'
AGENT_USER=trackcve

if [ "$(id -u)" != "0" ]; then
  echo "TrackCVE : lancez l'installation avec sudo (ou en root)." >&2
  exit 1
fi
# Sans TRACKCVE_TOKEN : mise à jour d'une installation existante, on garde son jeton.
if [ -z "\${TRACKCVE_TOKEN:-}" ] && [ -s /etc/trackcve/token ]; then
  TRACKCVE_TOKEN=$(cat /etc/trackcve/token)
fi
if [ -z "\${TRACKCVE_TOKEN:-}" ]; then
  echo "TrackCVE : TRACKCVE_TOKEN manquant. Copiez la commande complète depuis TrackCVE." >&2
  exit 1
fi

fetch() {
  if command -v curl >/dev/null 2>&1; then curl -fsSL "$1"; else wget -q -O - "$1"; fi
}

# 1. Utilisateur système dédié : sans mot de passe, sans shell, sans dossier personnel.
NOLOGIN=/bin/false
for candidate in /usr/sbin/nologin /sbin/nologin; do
  if [ -x "$candidate" ]; then NOLOGIN=$candidate; break; fi
done
if ! id "$AGENT_USER" >/dev/null 2>&1; then
  if command -v useradd >/dev/null 2>&1; then
    useradd --system --no-create-home --home-dir /nonexistent --shell "$NOLOGIN" "$AGENT_USER"
  else
    # Alpine (BusyBox) : groupe propre, sinon l'utilisateur irait dans « nogroup », partagé.
    addgroup -S "$AGENT_USER"
    adduser -S -D -H -h /nonexistent -s "$NOLOGIN" -G "$AGENT_USER" "$AGENT_USER"
  fi
fi
AGENT_GROUP=$(id -gn "$AGENT_USER")

# 2. Jeton du serveur : lisible par root et l'utilisateur trackcve seulement.
mkdir -p /etc/trackcve
umask 077
printf '%s\\n' "$TRACKCVE_TOKEN" > /etc/trackcve/token
umask 022
chown root:"$AGENT_GROUP" /etc/trackcve /etc/trackcve/token
chmod 750 /etc/trackcve
chmod 640 /etc/trackcve/token

# 3. Script d'envoi, appartenant à root : l'utilisateur trackcve ne peut pas le modifier.
fetch "$BASE/api/v1/agent/agent.sh" > /usr/local/bin/trackcve-agent
chown root:root /usr/local/bin/trackcve-agent
chmod 755 /usr/local/bin/trackcve-agent

# 4. Envoi quotidien sous l'utilisateur trackcve, à une heure tirée au hasard (pour étaler
#    les envois). Une ancienne installation (envoi en root) est remplacée.
set -- $(awk 'BEGIN { srand(); printf "%02d %02d", int(rand() * 60), 1 + int(rand() * 5) }')
MINUTE=$1
HOUR=$2
if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  cat > /etc/systemd/system/trackcve-agent.service <<'UNIT'
[Unit]
Description=TrackCVE : envoi de l'inventaire des paquets
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=trackcve
Group=trackcve
ExecStart=/usr/local/bin/trackcve-agent
# Durcissement : aucun gain de droits, système en lecture seule, /tmp privé.
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
UNIT
  cat > /etc/systemd/system/trackcve-agent.timer <<UNIT
[Unit]
Description=TrackCVE : envoi quotidien de l'inventaire des paquets

[Timer]
OnCalendar=*-*-* $HOUR:$MINUTE:00
RandomizedDelaySec=15m
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl enable --now trackcve-agent.timer >/dev/null
  echo "TrackCVE : envoi programmé chaque jour vers $HOUR h $MINUTE (timer systemd)."
elif [ -d /etc/cron.d ]; then
  echo "$MINUTE $HOUR * * * $AGENT_USER /usr/local/bin/trackcve-agent >/dev/null 2>&1" > /etc/cron.d/trackcve
  chmod 644 /etc/cron.d/trackcve
  echo "TrackCVE : envoi programmé chaque jour vers $HOUR h $MINUTE (cron)."
elif [ -d /etc/crontabs ]; then
  # BusyBox crond : une crontab par utilisateur (/etc/crontabs/<utilisateur>).
  sed -i '/trackcve-agent/d' /etc/crontabs/root 2>/dev/null || true
  echo "$MINUTE $HOUR * * * /usr/local/bin/trackcve-agent >/dev/null 2>&1" > /etc/crontabs/$AGENT_USER
  chmod 600 /etc/crontabs/$AGENT_USER
  echo "TrackCVE : envoi programmé chaque jour vers $HOUR h $MINUTE (crond). Vérifiez que crond est démarré."
else
  echo "TrackCVE : ni systemd ni cron trouvé. Programmez vous-même, sous l'utilisateur trackcve : /usr/local/bin/trackcve-agent" >&2
fi

# 5. Premier envoi, tout de suite, sous l'utilisateur trackcve.
# Il sert de test : s'il échoue, l'installation le dit au lieu d'annoncer un succès.
if command -v runuser >/dev/null 2>&1; then
  runuser -u "$AGENT_USER" -- /usr/local/bin/trackcve-agent && SENT=1 || SENT=0
else
  su -s /bin/sh -c /usr/local/bin/trackcve-agent "$AGENT_USER" && SENT=1 || SENT=0
fi
if [ "$SENT" = 1 ]; then
  echo "TrackCVE : installation terminée. Le serveur apparaît dans TrackCVE (analyse en cours)."
else
  echo "TrackCVE : installation faite, mais le premier envoi a échoué (voir ci-dessus)." >&2
  echo "TrackCVE : vérifiez l'adresse de TrackCVE (APP_PUBLIC_URL, en https derrière un proxy)," >&2
  echo "TrackCVE : puis relancez l'envoi : sudo -u trackcve trackcve-agent" >&2
  exit 1
fi
`;
}
