# Ideenliste – mögliche Features

Sammlung von Ideen für künftige Versionen. Grobe Einschätzung: **Aufwand** (S/M/L) und **Nutzen** (★–★★★).
Zum Umsetzen markieren: `[x]`. Erledigte Punkte stehen unten unter „Umgesetzt“.

## Navigation & Berechnung
- [ ] **Missweisung** (WMM-Modell offline) → missweisende Kurse zusätzlich anzeigen – M, ★★★
- [ ] **Großkreis vs. Loxodrome** umschaltbar für lange Schläge – S, ★
- [ ] **Strom in die ETA-Berechnung einbeziehen** (Fahrt über Grund aus Strömungsvorhersage) – M, ★★

## Wasser-Routing & Binnen
- [ ] **Wetterrouting mit aktueller Vorhersage** (Isochronen über 7–16 Tage, Open-Meteo) zusätzlich zum Klimarouting – L, ★★★
- [ ] **Meeresströmungen im Klimarouting** (Golfstrom, Kanarenstrom, Äquatorialstrom) – M, ★★
- [ ] **Betonnte Fahrwasser und empfohlene Kurse bevorzugen** (OpenSeaMap `fairway`, `recommended_track`, `navigation_line` – als mitgelieferter Bestand wie die Häfen) – M, ★★★
- [ ] **Brücken-Öffnungszeiten** in die Zeitplanung einrechnen (wie Schleusen) – S, ★★

## Wetter
- [ ] **Wellenhöhe & Böen-Warnung** pro Etappe mit Grenzwerten der Crew – S, ★★

## Karten & Offline
- [ ] **Import eigener Karten** (MBTiles, georeferenzierte Bilder) – M, ★★
- [ ] **Speichergröße pro Ebene genau berechnen** und Gebiete benannt verwalten/aktualisieren – M, ★★
- [ ] **Download im Hintergrund fortsetzen** nach Neuladen – M, ★
- [ ] **PWA / Service Worker** (installierbar auf Tablet/Handy, App-Icon) – M, ★★★

## Planung & Crew
- [ ] **Törn-Vorlagen** (z. B. „Kornaten 7 Tage“) und Teilen per Datei/Link – S, ★★

## Bedienung
- [ ] **Weitere Sprachen** (Portugiesisch, Schwedisch, Dänisch, Griechisch …) – S je Sprache, ★
- [ ] **Touch-Bedienung** für Rechteck-Auswahl und lange Tastendrücke auf Tablets – S, ★★

## Technik
- [ ] Synchronisation zwischen Geräten (optional, z. B. über Datei in iCloud/Dropbox) – L
- [ ] Tests im CI automatisch ausführen (Headless-Browser) – S

---

## Umgesetzt

### Version 0.4.0 (in Arbeit)
- [x] Häfen, Ankerplätze, Schleusen weltweit mitgeliefert (ohne vorheriges Laden)
- [x] Tidenabhängige Tiefe (Wasserstand zur Durchfahrtszeit, Wartezeit auf Wasser)
- [x] Weitere Sprachen: Französisch, Spanisch, Polnisch
- [x] Routenfindung mit Wunschabstand zur Küste, mittig in Engstellen
- [x] Fernrouten bis 1500 sm, Passat-/Klimarouting für Überfahrten

### Version 0.3.0
- [x] Kreuzschläge abschätzen (Mehrweg und Zeit bei Am-Wind-Kursen)
- [x] Schiffbarkeit von Wasserstraßen prüfen (Tiefgang, Breite, Länge, CEMT, boat=no)
- [x] Brückendurchfahrtshöhen gegen Masthöhe
- [x] Schleusenzeiten in der Etappenplanung
- [x] Sperr-, Schutz- und militärische Gebiete als Warnung
- [x] Mindesttiefe entlang der Route (Bathymetrie)
- [x] Beste Abfahrtszeit je Etappe
- [x] Kassenbuch mit Ausgleichsrechnung
- [x] Wachplan für Nachtfahrten
- [x] Kroatisch, Italienisch, Niederländisch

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
