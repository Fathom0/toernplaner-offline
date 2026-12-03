# Changelog

Alle nennenswerten Änderungen an diesem Projekt werden hier dokumentiert.
Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [SemVer](https://semver.org/lang/de/).

## [Unreleased]

## [0.2.0] – 2026-12-03

### Hinzugefügt
- **Land-Umfahrung**: Führt eine Strecke über Land, wird automatisch eine Route auf dem Wasser vorgeschlagen – auch über Flüsse, Kanäle und Seen. Ist keine möglich, erscheint eine Fehlermeldung und die Strecke wird rot markiert. Funktioniert offline in heruntergeladenen Gebieten (Wasserflächen aus OpenFreeMap-Vektorkacheln).
- **Häfen, Ankerplätze, Bojenfelder, Tankstellen und Schleusen** aus OpenStreetMap direkt auf der Karte: auswählbar als Routenpunkt oder mit Infos (Bilder, Beschreibung, Kosten, Ausstattung, Kontakt; bei Schleusen Abmessungen, Betriebszeiten, UKW). Daten werden zwischengespeichert und wöchentlich aktualisiert.
- **Wetter**: Windvorhersage je Schlag, Windpfeile auf der Karte mit Zeitregler, Am-Wind-Warnung, Strömung, Gezeitenkurven (Open-Meteo, Modelldaten).
- **Tageslicht-Check** mit Warnung bei Abfahrt vor Sonnenaufgang / Ankunft nach Sonnenuntergang.
- **Etappen**: Geschwindigkeit und Motorfahrt pro Etappe, Pausen/Badestopps, Liegegebühren, Ausweichhäfen.
- **Planung**: Kosten (gesamt, pro Person, nach Kategorie, Dieselschätzung) und Checklisten mit Vorlagen.
- **Logbuch**: GPS-Track aufzeichnen, Einträge mit Position, Soll/Ist-Vergleich pro Tag, Track-GPX-Import/-Export.
- **Fotos & Bewertungen** für eigene Orte und OSM-Orte (lokal gespeichert, optional in der Sicherung).
- **Messwerkzeug** für Distanz und Peilung.
- **Wassertiefe-Overlay** (EMODnet Bathymetrie, Europa).
- **Rückgängig/Wiederholen** (⌘/Strg+Z).
- **Englische Oberfläche**, **Dunkel- und Nachtmodus** (rot).
- **Druckansicht mit Kartenbildern** (Übersicht und je Etappe).
- Offline-Download erweitert um Routing-Daten, Häfen/Schleusen und Wetter.
- Browser-Testseite `tests/index.html` (Navigation, Datenmodell, Routing, OSM, Wetter).

### Geändert
- Code in Module aufgeteilt (`js/`, `css/`); weiterhin ohne Build-Schritt und per `file://` lauffähig.
- Datenbank-Schema Version 2 mit automatischer Migration bestehender Törns und Orte.
- Deutsch ist die Standardsprache; Umschaltung in den Einstellungen.

## [0.1.0] – 2026-12-03

Erste Version.

### Hinzugefügt
- Kartenansicht mit Leaflet 1.9.4 (lokal eingebunden): Satellit (Esri World Imagery), Standard (OpenStreetMap), Overlays für Seezeichen (OpenSeaMap) und Ortsnamen.
- Offline-Kachel-Cache in IndexedDB mit Fallback auf hochskalierte gröbere Zoomstufen.
- Gebiets-Download für Offline-Nutzung: Korridor entlang der Route, Kartenausschnitt oder Rechteck; Kachelschätzung, Fortschritt, Abbruch, Speicherverwaltung.
- Offline-Modus und automatisches Speichern angesehener Kacheln.
- Törnverwaltung (anlegen, duplizieren, löschen) mit lokaler Speicherung.
- Routenplanung per Klick, Ziehen, Einfügen auf Teilstrecken, Umsortieren, Umkehren.
- Etappenziele/Übernachtungen mit Liegetagen; Tagesetappen mit Distanz, Kurs, Dauer, Abfahrt und ETA.
- Eigene Orte (Hafen, Ankerplatz, Bojenfeld, Tankstelle, Sonstiges) mit Details und Notizen.
- Suche nach Orten, Wegpunkten und Koordinaten (offline) sowie Ortsnamen (online via Nominatim).
- GPX-Import/-Export für Routen und Orte, Druckansicht, JSON-Sicherung.
- GPS-Position mit Fahrt über Grund.
- Maßstab in Seemeilen, Cursor-Koordinaten, Online-/Offline-Anzeige, Hilfe-Dialog.
- Startskript `Törnplaner starten.command` für macOS.
