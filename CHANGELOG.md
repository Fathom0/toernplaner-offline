# Changelog

Alle nennenswerten Änderungen an diesem Projekt werden hier dokumentiert.
Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [SemVer](https://semver.org/lang/de/).

## [Unreleased]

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
