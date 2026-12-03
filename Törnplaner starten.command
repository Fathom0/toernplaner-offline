#!/bin/bash
# Startet den Törnplaner über einen kleinen lokalen Webserver (nur nötig, falls
# das direkte Öffnen von index.html im Browser Probleme macht, z. B. in Safari).
cd "$(dirname "$0")"
PORT=8417
( sleep 1; open "http://localhost:$PORT/index.html" ) &
echo "Törnplaner läuft auf http://localhost:$PORT  –  Fenster schließen zum Beenden."
python3 -m http.server $PORT --bind 127.0.0.1
