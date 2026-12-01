#!/usr/bin/env bash
#
# Écran TV des ruptures : ouverture automatique en plein écran au démarrage de la session,
# sur le PC serveur relié à la TV de la salle.
#
# À lancer SANS sudo, depuis la session de l'utilisateur qui sera connecté sur ce PC :
#     bash configurer-ecran-tv.sh            → configure
#     bash configurer-ecran-tv.sh --annuler  → retire l'ouverture automatique
#
# Pour quitter le plein écran sur place : Alt + F4.

set -euo pipefail

FICHIER_AUTOSTART="$HOME/.config/autostart/ocrousti-ecran-tv.desktop"
SERVICE_UNIT="/etc/systemd/system/ocrousti.service"

ok()     { printf '    \033[1;32mOK\033[0m %s\n' "$1"; }
alerte() { printf '    \033[1;31m!!\033[0m %s\n' "$1"; }
stop()   { printf '\n\033[1;31mERREUR : %s\033[0m\n' "$1" >&2; exit 1; }

[ "$(id -u)" -ne 0 ] || stop "lancez ce script SANS sudo : bash configurer-ecran-tv.sh"

if [ "${1:-}" = "--annuler" ]; then
  rm -f "$FICHIER_AUTOSTART"
  ok "ouverture automatique de l'écran TV retirée"
  exit 0
fi

# Port utilisé par la plateforme (80 par défaut, 3000 si le port 80 était occupé à l'installation).
PORT=80
if [ -f "$SERVICE_UNIT" ]; then
  PORT_LU="$(sed -nE 's/^Environment=PORT=([0-9]+)$/\1/p' "$SERVICE_UNIT")"
  PORT="${PORT_LU:-80}"
fi
URL="http://localhost/ecran"
[ "$PORT" != "80" ] && URL="http://localhost:$PORT/ecran"

# Navigateur : Chromium ou Chrome si présents (plein écran le plus fiable), sinon Firefox (installé d'office sur Ubuntu).
COMMANDE=""
for nav in chromium chromium-browser google-chrome google-chrome-stable; do
  if command -v "$nav" >/dev/null; then
    COMMANDE="$nav --kiosk --noerrdialogs --disable-session-crashed-bubble --disable-infobars --incognito $URL"
    break
  fi
done
if [ -z "$COMMANDE" ] && command -v firefox >/dev/null; then
  COMMANDE="firefox --kiosk $URL"
fi
[ -n "$COMMANDE" ] || stop "aucun navigateur trouvé (Firefox, Chromium ou Chrome)."
ok "navigateur : ${COMMANDE%% *}"

# Lancement automatique à l'ouverture de la session, après 15 s (le temps que le serveur démarre).
mkdir -p "$(dirname "$FICHIER_AUTOSTART")"
cat > "$FICHIER_AUTOSTART" <<EOF
[Desktop Entry]
Type=Application
Name=Écran TV O'Crousti
Comment=Écran des ruptures en plein écran
Exec=sh -c "sleep 15; $COMMANDE"
X-GNOME-Autostart-enabled=true
EOF
ok "ouverture automatique de $URL au démarrage de la session"

# L'écran ne doit jamais se mettre en veille ni se verrouiller (bureau GNOME d'Ubuntu).
if command -v gsettings >/dev/null; then
  if gsettings set org.gnome.desktop.session idle-delay 0 2>/dev/null; then
    ok "mise en veille de l'écran désactivée"
  else
    alerte "réglage de la veille impossible : Paramètres → Énergie → Écran noir : Jamais"
  fi
  if gsettings set org.gnome.desktop.screensaver lock-enabled false 2>/dev/null; then
    ok "verrouillage de l'écran désactivé"
  else
    alerte "réglage du verrouillage impossible : Paramètres → Confidentialité → Verrouillage de l'écran"
  fi
else
  alerte "réglez à la main : Paramètres → Énergie → Écran noir : Jamais"
fi

cat <<EOF

  À faire une seule fois, pour que tout redémarre seul après une coupure de courant :
  Paramètres → Système → Utilisateurs → activer la « Connexion automatique »
  pour l'utilisateur « $(id -un) ».

  Tester maintenant : $COMMANDE
  Quitter le plein écran : Alt + F4

EOF
