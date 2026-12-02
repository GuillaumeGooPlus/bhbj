#!/usr/bin/env bash
#
# Installation (ou mise à jour) de la plateforme O'Crousti et de ses applications.
# Pour Ubuntu, Linux Mint ou Debian.
#
# Utilisation, depuis le dossier ocrousti-plateforme :
#     sudo bash installer.sh
#
# Le script peut être relancé sans risque : il met l'application à jour
# et conserve les données (applications, réglages, code PIN, historique).

set -euo pipefail

DESTINATION="/opt/ocrousti"
SAUVEGARDES="/var/backups/ocrousti"
UTILISATEUR="ocrousti"
SERVICE="ocrousti"
# Première version (application unique), migrée automatiquement si elle est présente.
ANCIENNE_DESTINATION="/opt/commande-cuisine"
ANCIEN_SERVICE="commande-cuisine"
PORT_PREFERE=80
PORT_SECOURS=3000
NODE_MINIMUM=18

SOURCE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

etape()  { printf '\n\033[1;33m==> %s\033[0m\n' "$1"; }
ok()     { printf '    \033[1;32mOK\033[0m %s\n' "$1"; }
alerte() { printf '    \033[1;31m!!\033[0m %s\n' "$1"; }
stop()   { printf '\n\033[1;31mERREUR : %s\033[0m\n' "$1" >&2; exit 1; }

# ---------------------------------------------------------------- Vérifications
etape "Vérifications"

[ "$(id -u)" -eq 0 ] || stop "lancez le script avec sudo : sudo bash installer.sh"
if [ ! -f "$SOURCE/server.js" ] || [ ! -d "$SOURCE/noyau" ] || [ ! -d "$SOURCE/apps" ]; then
  stop "lancez le script depuis le dossier ocrousti-plateforme (server.js introuvable)."
fi
command -v apt-get >/dev/null || stop "ce script est prévu pour Ubuntu, Linux Mint ou Debian (apt-get introuvable)."
[ -d /run/systemd/system ] || stop "systemd n'est pas actif sur ce système : démarrage automatique impossible."
ok "système compatible"

# ---------------------------------------------------------------- Node.js
etape "Node.js (version $NODE_MINIMUM ou plus)"

version_node() {
  local v
  v="$(node -v 2>/dev/null || true)"
  v="${v#v}"
  v="${v%%.*}"
  echo "${v:-0}"
}

if ! command -v curl >/dev/null; then
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates >/dev/null
fi

if command -v node >/dev/null && [ "$(version_node)" -ge "$NODE_MINIMUM" ]; then
  ok "déjà installé : $(node -v)"
else
  apt-get update -qq
  apt-get install -y -qq nodejs curl ca-certificates >/dev/null || true
  if ! command -v node >/dev/null || [ "$(version_node)" -lt "$NODE_MINIMUM" ]; then
    alerte "version fournie par le système trop ancienne, installation depuis NodeSource"
    curl -fsSL https://deb.nodesource.com/setup_lts.x | bash - >/dev/null
    apt-get install -y -qq nodejs >/dev/null
  fi
  [ "$(version_node)" -ge "$NODE_MINIMUM" ] || stop "impossible d'installer Node.js $NODE_MINIMUM ou plus (vérifiez la connexion Internet)."
  ok "installé : $(node -v)"
fi
NODE_BIN="$(command -v node)"

# ---------------------------------------------------------------- Polices
etape "Polices arabes et bengalies (noms des plats, écran TV)"

if apt-get install -y -qq fonts-noto-core >/dev/null 2>&1; then
  ok "polices Noto installées"
else
  alerte "polices non installées : les noms en arabe ou en bengali peuvent mal s'afficher sur l'écran TV"
fi

# ---------------------------------------------------------------- Utilisateur dédié
etape "Compte système dédié"

if id "$UTILISATEUR" >/dev/null 2>&1; then
  ok "compte « $UTILISATEUR » déjà présent"
else
  useradd --system --no-create-home --shell /usr/sbin/nologin "$UTILISATEUR"
  ok "compte « $UTILISATEUR » créé (sans mot de passe, sans connexion possible)"
fi

# ---------------------------------------------------------------- Ancienne version
if [ -d "$ANCIENNE_DESTINATION/data" ] && [ ! -e "$DESTINATION/data/plateforme.json" ]; then
  etape "Reprise des données de la première version"
  systemctl disable --now "$ANCIEN_SERVICE" >/dev/null 2>&1 || true
  rm -f "/etc/systemd/system/$ANCIEN_SERVICE.service" /etc/cron.d/commande-cuisine
  mkdir -p "$DESTINATION/data"
  cp -a "$ANCIENNE_DESTINATION/data/." "$DESTINATION/data/"
  ok "données reprises (elles seront converties au premier démarrage)"
  ok "ancien dossier conservé par sécurité : $ANCIENNE_DESTINATION"
fi

# ---------------------------------------------------------------- Copie de l'application
etape "Copie de la plateforme dans $DESTINATION"

DEJA_INSTALLE=0
[ -f "$DESTINATION/server.js" ] && DEJA_INSTALLE=1

mkdir -p "$DESTINATION/data"
for element in server.js package.json README.md installer.sh noyau apps public demo; do
  [ -e "$SOURCE/$element" ] || continue
  if [ "$SOURCE" != "$DESTINATION" ]; then
    rm -rf "${DESTINATION:?}/$element"
    cp -r "$SOURCE/$element" "$DESTINATION/"
  fi
done
chown -R root:root "$DESTINATION"
chmod -R a+rX "$DESTINATION"
# Seul le dossier des données est modifiable par l'application.
chown -R "$UTILISATEUR:$UTILISATEUR" "$DESTINATION/data"
chmod 750 "$DESTINATION/data"
VERSION="$(sed -nE 's/.*"version": *"([^"]+)".*/\1/p' "$DESTINATION/package.json")"
if [ "$DEJA_INSTALLE" -eq 1 ]; then ok "mise à jour vers la version $VERSION, données conservées"; else ok "version $VERSION copiée"; fi

# ---------------------------------------------------------------- Port
etape "Choix du port"

# On arrête d'abord l'application (si déjà installée) pour ne tester que les autres logiciels.
systemctl stop "$SERVICE" >/dev/null 2>&1 || true
port_occupe() { (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null; }

PORT="$PORT_PREFERE"
if port_occupe "$PORT_PREFERE"; then
  PORT="$PORT_SECOURS"
  alerte "le port $PORT_PREFERE est déjà utilisé par un autre logiciel : utilisation du port $PORT_SECOURS"
else
  ok "port $PORT (adresse sans « :3000 » à taper)"
fi

# ---------------------------------------------------------------- Service
etape "Service de démarrage automatique"

cat > "/etc/systemd/system/$SERVICE.service" <<EOF
[Unit]
Description=Plateforme O'Crousti (applications du restaurant)
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$UTILISATEUR
Group=$UTILISATEUR
WorkingDirectory=$DESTINATION
Environment=PORT=$PORT
Environment=NODE_ENV=production
ExecStart=$NODE_BIN $DESTINATION/server.js
Restart=always
RestartSec=3
# Autorise l'écoute sur le port 80 sans droits administrateur.
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DESTINATION/data

[Install]
WantedBy=multi-user.target
EOF

systemctl daemon-reload
systemctl enable "$SERVICE" >/dev/null 2>&1
systemctl restart "$SERVICE"
ok "service « $SERVICE » activé et démarré"

# ---------------------------------------------------------------- Pare-feu
etape "Pare-feu"

if command -v ufw >/dev/null && ufw status 2>/dev/null | grep -q "Status: active"; then
  ufw allow "$PORT/tcp" >/dev/null
  ok "port $PORT ouvert dans le pare-feu (ufw)"
else
  ok "pas de pare-feu actif à configurer"
fi

# ---------------------------------------------------------------- Sauvegarde quotidienne
etape "Sauvegarde automatique quotidienne"

mkdir -p "$SAUVEGARDES"
chmod 700 "$SAUVEGARDES"
cat > /usr/local/sbin/ocrousti-sauvegarde <<EOF
#!/bin/sh
# Sauvegarde des données, conservée 30 jours.
set -e
tar -czf "$SAUVEGARDES/donnees-\$(date +%Y-%m-%d).tar.gz" -C "$DESTINATION" data
find "$SAUVEGARDES" -name 'donnees-*.tar.gz' -mtime +30 -delete
EOF
chmod 755 /usr/local/sbin/ocrousti-sauvegarde
cat > /etc/cron.d/ocrousti <<'EOF'
# Sauvegarde des données de la plateforme, chaque nuit à 3 h 30.
30 3 * * * root /usr/local/sbin/ocrousti-sauvegarde
EOF
chmod 644 /etc/cron.d/ocrousti
/usr/local/sbin/ocrousti-sauvegarde
ok "chaque nuit à 3 h 30 dans $SAUVEGARDES (30 jours conservés)"

# ---------------------------------------------------------------- Code PIN oublié
etape "Commande de réinitialisation du code PIN"

cat > /usr/local/sbin/ocrousti-reinitialiser-pin <<EOF
#!/bin/sh
# Remet le code PIN des Réglages à 1234 (en cas d'oubli).
set -e
[ "\$(id -u)" -eq 0 ] || { echo "Lancez : sudo ocrousti-reinitialiser-pin"; exit 1; }
systemctl stop $SERVICE
runuser -u $UTILISATEUR -- $NODE_BIN -e '
  const fs = require("fs");
  const f = "$DESTINATION/data/plateforme.json";
  if (!fs.existsSync(f)) process.exit(0);
  const etat = JSON.parse(fs.readFileSync(f, "utf8"));
  delete etat.pin;
  fs.writeFileSync(f + ".tmp", JSON.stringify(etat, null, 2));
  fs.renameSync(f + ".tmp", f);
'
systemctl start $SERVICE
echo "Code PIN remis à 1234. Pensez à le changer dans les Réglages."
EOF
chmod 755 /usr/local/sbin/ocrousti-reinitialiser-pin
ok "en cas d'oubli : sudo ocrousti-reinitialiser-pin"

# ---------------------------------------------------------------- Pas de mise en veille
etape "Désactivation de la mise en veille"

systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1 || true
ok "le PC ne se mettra plus en veille"

# ---------------------------------------------------------------- Vérification finale
etape "Vérification"

REPONSE=""
for _ in $(seq 1 15); do
  if REPONSE="$(curl -fsS "http://127.0.0.1:$PORT/api/plateforme" 2>/dev/null)"; then break; fi
  sleep 1
done
[ -n "$REPONSE" ] || stop "le serveur ne répond pas. Voir les erreurs : journalctl -u $SERVICE -n 50"
ok "le serveur répond"

SUFFIXE=""
[ "$PORT" != "80" ] && SUFFIXE=":$PORT"
IPS="$(hostname -I 2>/dev/null | tr ' ' '\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)"

printf '\n\033[1;32m================ INSTALLATION TERMINÉE ================\033[0m\n\n'
if [ -n "$IPS" ]; then
  for ip in $IPS; do
    printf '  Accueil  : http://%s%s/\n' "$ip" "$SUFFIXE"
    printf '  Caisse   : http://%s%s/caisse\n' "$ip" "$SUFFIXE"
    printf '  Cuisine  : http://%s%s/cuisine\n' "$ip" "$SUFFIXE"
    printf '  Réglages : http://%s%s/reglages\n\n' "$ip" "$SUFFIXE"
  done
else
  alerte "aucune adresse réseau détectée : vérifiez le câble Ethernet."
fi
cat <<'EOF'
  À faire maintenant :
  1. Réserver cette adresse IP au PC dans l'interface de la box.
  2. Dans les Réglages, changer le code PIN (1234 par défaut).
  3. Dans le BIOS : redémarrage automatique après une coupure de courant.

EOF
