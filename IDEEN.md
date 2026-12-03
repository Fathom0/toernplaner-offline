# Ideenliste – mögliche Features

Sammlung von Ideen für künftige Versionen. Grobe Einschätzung: **Aufwand** (S/M/L) und **Nutzen** (★–★★★).

## Navigation & Berechnung
- [ ] **Missweisung** (WMM-Modell offline) → missweisende Kurse zusätzlich anzeigen – M, ★★★
- [ ] **Großkreis vs. Loxodrome** umschaltbar für lange Schläge – S, ★
- [ ] **Unterschiedliche Geschwindigkeit pro Etappe** (z. B. Motor vs. Segel) – S, ★★
- [ ] **Pausen/Badestopps** als Wegpunkt mit Aufenthaltsdauer (statt nur Übernachtung) – S, ★★★
- [ ] **Tageslicht-Check**: Sonnenauf-/-untergang pro Etappe, Warnung bei Ankunft nach Dunkelheit – S, ★★★
- [ ] **Tidenberechnung / Gezeitenströme** für Nord-/Ostsee-Reviere – L, ★★
- [ ] **Peilung & Distanz messen** (Lineal-Werkzeug unabhängig von der Route) – S, ★★

## Wetter
- [ ] **Windvorhersage entlang der Route** (z. B. Open-Meteo), offline zwischenspeichern – M, ★★★
- [ ] **Windpfeile/Overlay** auf der Karte, Zeitschieberegler – L, ★★
- [ ] **Am-Wind-Warnung**: Schläge markieren, die bei vorhergesagtem Wind gegenan gehen – M, ★★

## Karten & Offline
- [ ] **Tiefen/Bathymetrie-Overlay** (z. B. EMODnet, GEBCO) inkl. Offline-Download – M, ★★★
- [ ] **Import eigener Karten** (MBTiles, georeferenzierte Bilder) – M, ★★
- [ ] **Downloadbare Hafen-/Ankerplatz-Datensätze** aus OpenStreetMap (Overpass: `leisure=marina`, `seamark:type=anchorage`) – M, ★★★
- [ ] **Speichergröße pro Ebene genau berechnen** und Gebiete benannt verwalten/aktualisieren – M, ★★
- [ ] **Download im Hintergrund fortsetzen** nach Neuladen – M, ★
- [ ] **PWA / Service Worker** (installierbar auf Tablet/Handy, App-Icon) – M, ★★★

## Planung & Crew
- [ ] **Törn-Vorlagen** (z. B. „Kornaten 7 Tage“) und Teilen per Datei/Link – S, ★★
- [ ] **Kostenplanung**: Liegegebühren, Diesel, Bojen, Kasse pro Crewmitglied – M, ★★
- [ ] **Checklisten** (Übernahme Charteryacht, Sicherheitseinweisung, Proviant) – S, ★★
- [ ] **Logbuch-Modus**: GPS-Track aufzeichnen, Ist- vs. Plan-Vergleich – M, ★★★
- [ ] **Fotos & Bewertungen** zu eigenen Orten (lokal gespeichert) – M, ★
- [ ] **Alternative Etappen** / Schlechtwetter-Ausweichhäfen pro Tag – M, ★★

## Bedienung
- [ ] **Undo/Redo** für Routenänderungen – S, ★★★
- [ ] **Touch-Bedienung** für Rechteck-Auswahl und lange Tastendrücke auf Tablets – S, ★★
- [ ] **Englische Oberfläche** / Mehrsprachigkeit – M, ★
- [ ] **Dark Mode / Nachtmodus** (rotes Licht) für die Nutzung an Bord – S, ★★
- [ ] **Druckansicht mit Kartenausschnitt** pro Etappe – M, ★★

## Technik
- [ ] Code in Module aufteilen (Karte, Speicher, Planung, UI) – M
- [ ] Automatisierte Tests für Kurs-/Distanzberechnung und Koordinaten-Parser – S
- [ ] Datenmigration bei Schema-Änderungen (Versionsfeld in IndexedDB) – S
- [ ] Synchronisation zwischen Geräten (optional, z. B. über Datei in iCloud/Dropbox) – L
