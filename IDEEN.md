# Ideenliste – mögliche Features

Sammlung von Ideen für künftige Versionen. Grobe Einschätzung: **Aufwand** (S/M/L) und **Nutzen** (★–★★★).
Zum Umsetzen markieren: `[x]`. Erledigte Punkte stehen unten unter „Umgesetzt“.

## Navigation & Berechnung
- [ ] **Missweisung** (WMM-Modell offline) → missweisende Kurse zusätzlich anzeigen – M, ★★★
- [ ] **Großkreis vs. Loxodrome** umschaltbar für lange Schläge – S, ★
- [ ] **Strom in die ETA-Berechnung einbeziehen** (Fahrt über Grund aus Strömungsvorhersage) – M, ★★
- [ ] **Kreuzschläge abschätzen**: bei Am-Wind-Kursen zusätzliche Distanz/Zeit einrechnen (Polardaten) – M, ★★

## Wasser-Routing & Binnen
- [ ] **Schiffbarkeit prüfen**: nur Wasserstraßen mit CEMT-Klasse/`boat=yes` nutzen, Tiefgang des Boots berücksichtigen – M, ★★★
- [ ] **Brückendurchfahrtshöhen** aus OSM prüfen (Masthöhe als Bootsparameter) – M, ★★★
- [ ] **Schleusenzeiten** in die Etappenplanung einrechnen (Wartezeit, Betriebszeiten) – M, ★★
- [ ] **Sperrgebiete/Naturschutzgebiete** als Warnung entlang der Route (OSM/OpenSeaMap) – M, ★★
- [ ] **Mindesttiefe entlang der Route** aus Bathymetrie warnen – L, ★★

## Wetter
- [ ] **Wellenhöhe & Böen-Warnung** pro Etappe mit Grenzwerten der Crew – S, ★★
- [ ] **Wetter-Szenarien**: beste Abfahrtszeit für eine Etappe vorschlagen – M, ★★

## Karten & Offline
- [ ] **Import eigener Karten** (MBTiles, georeferenzierte Bilder) – M, ★★
- [ ] **Speichergröße pro Ebene genau berechnen** und Gebiete benannt verwalten/aktualisieren – M, ★★
- [ ] **Download im Hintergrund fortsetzen** nach Neuladen – M, ★
- [ ] **PWA / Service Worker** (installierbar auf Tablet/Handy, App-Icon) – M, ★★★

## Planung & Crew
- [ ] **Törn-Vorlagen** (z. B. „Kornaten 7 Tage“) und Teilen per Datei/Link – S, ★★
- [ ] **Kassenbuch** mit „wer hat bezahlt“ und Ausgleichsrechnung – M, ★★
- [ ] **Wachplan** für Nachtfahrten – S, ★

## Bedienung
- [ ] **Touch-Bedienung** für Rechteck-Auswahl und lange Tastendrücke auf Tablets – S, ★★
- [ ] **Weitere Sprachen** (Kroatisch, Italienisch, Niederländisch …) – S je Sprache, ★

## Technik
- [ ] Synchronisation zwischen Geräten (optional, z. B. über Datei in iCloud/Dropbox) – L
- [ ] Tests im CI automatisch ausführen (Headless-Browser) – S

---

## Umgesetzt

### Version 0.2.0
- [x] Unterschiedliche Geschwindigkeit pro Etappe (inkl. Motorfahrt)
- [x] Pausen/Badestopps als Wegpunkt mit Aufenthaltsdauer
- [x] Tageslicht-Check (Sonnenauf-/-untergang, Warnung bei Dunkelheit)
- [x] Gezeiten und Strömung (Modelldaten Open-Meteo)
- [x] Peilung & Distanz messen (Lineal)
- [x] Windvorhersage entlang der Route, offline zwischengespeichert
- [x] Windpfeile auf der Karte mit Zeitregler
- [x] Am-Wind-Warnung
- [x] Tiefen-Overlay (EMODnet) inkl. Offline-Download
- [x] Häfen, Ankerplätze, Bojenfelder, Tankstellen und Schleusen aus OpenStreetMap
- [x] Kostenplanung (Liegegebühren, Ausgaben, pro Person, Dieselschätzung)
- [x] Checklisten mit Vorlagen
- [x] Logbuch: GPS-Track, Einträge, Soll/Ist-Vergleich
- [x] Fotos & Bewertungen zu eigenen Orten und OSM-Orten
- [x] Ausweichhäfen pro Etappe
- [x] Rückgängig/Wiederholen
- [x] Englische Oberfläche
- [x] Dunkel- und Nachtmodus (rot)
- [x] Druckansicht mit Kartenausschnitt pro Etappe
- [x] Code in Module aufgeteilt
- [x] Automatisierte Tests (Browser-Testseite)
- [x] Datenmigration bei Schema-Änderungen
- [x] Land-Umfahrung inkl. Binnenwasserstraßen (Routenvorschlag oder Fehlermeldung)
