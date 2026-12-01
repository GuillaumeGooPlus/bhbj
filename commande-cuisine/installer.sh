#!/usr/bin/env bash
#
# Installation (ou mise à jour) du serveur « Demandes caisse → cuisine ».
# Pour Ubuntu, Linux Mint ou Debian.
#
# Utilisation, depuis le dossier commande-cuisine :
#     sudo bash installer.sh
#
# Le script peut être relancé sans risque : il met l'application à jour
# et conserve les données (demandes, plats, options, code PIN, historique).

set -euo pipefail

DESTINATION="/opt/commande-cuisine"
SAUVEGARDES="/var/backups/commande-cuisine"
UTILISATEUR="ocrousti"
SERVICE="commande-cuisine"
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
if [ ! -f "$SOURCE/server.js" ] || [ ! -d "$SOURCE/public" ]; then
  stop "lancez le script depuis le dossier commande-cuisine (server.js introuvable)."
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

# ---------------------------------------------------------------- Utilisateur dédié
etape "Compte système dédié"

if id "$UTILISATEUR" >/dev/null 2>&1; then
  ok "compte « $UTILISATEUR » déjà présent"
else
  useradd --system --no-create-home --shell /usr/sbin/nologin "$UTILISATEUR"
  ok "compte « $UTILISATEUR » créé (sans mot de passe, sans connexion possible)"
fi

# ---------------------------------------------------------------- Copie de l'application
etape "Copie de l'application dans $DESTINATION"

DEJA_INSTALLE=0
[ -f "$DESTINATION/server.js" ] && DEJA_INSTALLE=1

mkdir -p "$DESTINATION/data"
for element in server.js package.json plats.json README.md installer.sh public; do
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
if [ "$DEJA_INSTALLE" -eq 1 ]; then ok "mise à jour effectuée, données conservées"; else ok "application copiée"; fi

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
Description=Demandes caisse vers cuisine (O'Crousti Poulet)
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
cat > /usr/local/sbin/commande-cuisine-sauvegarde <<EOF
#!/bin/sh
# Sauvegarde des données, conservée 30 jours.
set -e
tar -czf "$SAUVEGARDES/donnees-\$(date +%Y-%m-%d).tar.gz" -C "$DESTINATION" data
find "$SAUVEGARDES" -name 'donnees-*.tar.gz' -mtime +30 -delete
EOF
chmod 755 /usr/local/sbin/commande-cuisine-sauvegarde
cat > /etc/cron.d/commande-cuisine <<'EOF'
# Sauvegarde des données de l'application, chaque nuit à 3 h 30.
30 3 * * * root /usr/local/sbin/commande-cuisine-sauvegarde
EOF
chmod 644 /etc/cron.d/commande-cuisine
/usr/local/sbin/commande-cuisine-sauvegarde
ok "chaque nuit à 3 h 30 dans $SAUVEGARDES (30 jours conservés)"

# ---------------------------------------------------------------- Code PIN oublié
etape "Commande de réinitialisation du code PIN"

cat > /usr/local/sbin/commande-cuisine-reinitialiser-pin <<EOF
#!/bin/sh
# Remet le code PIN des Réglages à 1234 (en cas d'oubli).
set -e
[ "\$(id -u)" -eq 0 ] || { echo "Lancez : sudo commande-cuisine-reinitialiser-pin"; exit 1; }
systemctl stop $SERVICE
runuser -u $UTILISATEUR -- $NODE_BIN -e '
  const fs = require("fs");
  const f = "$DESTINATION/data/etat.json";
  if (!fs.existsSync(f)) process.exit(0);
  const etat = JSON.parse(fs.readFileSync(f, "utf8"));
  delete etat.pin;
  fs.writeFileSync(f + ".tmp", JSON.stringify(etat, null, 2));
  fs.renameSync(f + ".tmp", f);
'
systemctl start $SERVICE
echo "Code PIN remis à 1234. Pensez à le changer dans les Réglages."
EOF
chmod 755 /usr/local/sbin/commande-cuisine-reinitialiser-pin
ok "en cas d'oubli : sudo commande-cuisine-reinitialiser-pin"

# ---------------------------------------------------------------- Pas de mise en veille
etape "Désactivation de la mise en veille"

systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target >/dev/null 2>&1 || true
ok "le PC ne se mettra plus en veille"

# ---------------------------------------------------------------- Vérification finale
etape "Vérification"

REPONSE=""
for _ in $(seq 1 15); do
  if REPONSE="$(curl -fsS "http://127.0.0.1:$PORT/api/etat" 2>/dev/null)"; then break; fi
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
