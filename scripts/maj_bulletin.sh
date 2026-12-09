#!/bin/bash
# Lit le bulletin Météo Maurice depuis ce Mac (Météo Maurice refuse les serveurs de GitHub)
# puis publie mms.json sur le site en ligne s'il a changé.
# Lancé par launchd à 05h00 (bulletin du jour) et 17h00 (bulletin de 16h = prévisions du lendemain) (et au réveil du Mac si une heure a été manquée).
set -u
cd "$(dirname "$0")/.." || exit 1
export PATH="/usr/bin:/bin:/usr/sbin:/sbin:$HOME/.local/bin"
echo "=== $(date '+%d/%m %H:%M')"
git pull -q --rebase origin main || echo "pull impossible (hors ligne ?)"
/usr/bin/python3 scripts/bulletin_mms.py
if git diff --quiet -- mms.json; then
  echo "Pas de changement."
else
  git add mms.json
  git commit -q -m "Bulletin Météo Maurice $(date '+%d/%m %Hh%M')"
  git push -q origin main && echo "Publié." || echo "Envoi impossible, réessai au prochain passage."
fi
