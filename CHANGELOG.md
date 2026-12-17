# Changelog

Alle nennenswerten Änderungen an diesem Projekt werden hier dokumentiert.
Format angelehnt an [Keep a Changelog](https://keepachangelog.com/de/1.1.0/), Versionierung nach [SemVer](https://semver.org/lang/de/).

## [Unreleased]

### Hinzugefügt
- Bootstypen im Planungstab: Im Feld „Name/Typ“ einen Typ aus der Liste wählen oder eintippen (z. B. „Bavaria 41“, „Lagoon 42“, „Katamaran ~45 ft“), dann werden Länge, Breite, Tiefgang, Masthöhe und Wendewinkel als Richtwerte ausgefüllt. Enthalten sind 64 gängige Charter- und Fahrtenmodelle und 16 allgemeine Typen (vom Jollenkreuzer bis zur Penichette), offline. Die Modellwerte sind mit Herstellerangaben abgeglichen (Quellen in `docs/bootstypen-quellen.md`); nicht vom Hersteller bestätigte Werte werden beim Übernehmen genannt, bei Ovni zusätzlich der Tiefgang mit aufgeholtem Schwert. Sicherheit unter dem Kiel und Küstenabstand bleiben unverändert; eine bloße Namenskorrektur überschreibt keine angepassten Werte.

### Behoben
- Strom wurde in den Fahrzeiten doppelt gerechnet, weil die Törn-Geschwindigkeit als „Fahrt über Grund“ beschriftet war. Mit eingeschalteter Strömung heißt das Feld jetzt „Ø Fahrt durchs Wasser“, ohne bleibt es „über Grund“.
- Wetter-/Klimaroute: in starkem mitlaufendem Strom (z. B. Golfstrom über 2,5 kn) konnte die Suche den schnelleren Weg übersehen. Mitlaufender Strom zählt in der Suche jetzt bis 4 kn, die Fahrzeit danach mit vollem Strom. Außerdem schätzt die Suche die Restzeit über den Großkreisabstand, sodass Wege, die polwärts ausholen, nicht mehr verworfen werden.
- Offline-Suche im mitgelieferten Bestand: passende Kacheln in der Nähe der Kartenmitte zuerst, nahe Treffer weiter oben; durchsucht werden nur die passenden Kacheln statt allem bisher Geladenen.
- Gezeitenhinweise berechnen den Törn nur noch einmal je Darstellung statt einmal je Etappe.
- Orte-Workflow startet bei Pushes auf `main` nicht mehr (dort nur monatlich oder von Hand).

## [0.4.0] – 2026-12-15

### Hinzugefügt
- **Häfen, Ankerplätze, Bojenfelder, Tankstellen und Schleusen weltweit mitgeliefert** (`data/places`): sofort und ohne Internet auswählbar, auch in der Offline-Suche und der Schleusenprüfung. Geladen werden nur die 5°-Kacheln des sichtbaren Bereichs.
- Generator `tools/build_places.py` (Geofabrik-Extrakte + osmium) und GitHub-Workflow, der den Bestand monatlich neu erzeugt und committet.
- Offline-Tab zeigt Umfang und Stand des mitgelieferten Bestands.
- **Tidenabhängige Tiefe**: flache Stellen der Revierprüfung werden mit dem Wasserstand (Open-Meteo-Gezeitenmodell) zur Durchfahrtszeit bewertet; „ausreichend bei Durchfahrt“, „genug Wasser erst ab …“ (Wartezeit fließt in die Etappenzeit ein) oder „auch mit Gezeit zu flach“.
- **Weitere Sprachen**: Französisch, Spanisch, Polnisch.
- **Passat-/Klimarouting für lange Überfahrten**: schnellste Route nach mittlerem Monatswind (NCEP/NOAA-Klimanormal 1991–2020, mitgeliefert) mit Polaren, Kreuzen und Windbeständigkeit; Button „🌬 Passatroute“ an Schlägen ab 250 sm, über 1500 sm automatisch. Anzeige der geschätzten Dauer gegenüber der direkten Linie.
- Lange Fahrzeiten werden in Tagen angezeigt (z. B. „18 d 19:44 h“).
- **Fernrouten bis 1500 sm** automatisch über Wasser (vorher 400 sm): Grobsuche auf groben Wasserdaten, danach Feinprüfung aller Abschnitte gegen Land (mit Fortschrittsanzeige). Offline-Download der Routing-Daten enthält dafür zusätzlich die groben Zoomstufen 5–6.
- **Wunschabstand zur Küste** in den Bootsdaten (Standard 0,5 sm) für die automatische Routenfindung.
- **Wetterrouting mit aktueller Vorhersage** (Button „⛅ Wetterroute“ an Schlägen ab 30 sm): schnellste Route nach Wind- und Strömungsvorhersage von Open-Meteo (Wind bis 16 Tage, Strömung ~10 Tage, danach Klimamittel); Anzeige des Vorhersageanteils. Vorhersagedaten werden zwischengespeichert.
- **Meeresströmungen im Klimarouting**: mittlere Oberflächenströmung je Monat (NOAA GODAS 2016–2025, mitgeliefert, `tools/build_currents.py`) – Golfstrom, Kanarenstrom, Äquatorialströme.
- **Strom in den Fahrzeiten**: Fahrt über Grund aus Fahrt durchs Wasser und Stromkomponente längs Kurs; Zeitgewinn/-verlust am Schlag und in der Etappe, abschaltbar in den Einstellungen.
- **Brücken-Öffnungszeiten** in der Zeitplanung: muss eine bewegliche Brücke für den Mast öffnen, werden Wartezeit bis zur nächsten Öffnung und Öffnungsdauer eingerechnet (wie bei Schleusen).
- **Betonnte Fahrwasser und empfohlene Kurse bevorzugen**: OpenSeaMap-Fahrwasser, empfohlene Kurse und Leitlinien werden mitgeliefert (`data/fairways`, gleicher Workflow wie die Orte) und im Routing günstiger bewertet; Abkürzungen beim Glätten verlassen das Fahrwasser nicht.

### Geändert
- **Routenfindung hält Abstand zur Küste**: statt ~0,05 sm jetzt 0,5 sm Wunschabstand mit stärkerem Aufschlag in Landnähe; in Engstellen fährt die Route mittig. Die Glättung zieht die Route nicht mehr an die Küste zurück, nur weil Start oder Ziel im Hafen liegen (Testrouten: Anteil < 0,2 sm vor Land z. B. Trogir–Split 63 % → 15 %, Split–Hvar 19 % → 4 %).
- Online-Auffrischung über Overpass erst, wenn der mitgelieferte Bestand eines Gebiets älter als 45 Tage ist (vorher bei jedem neuen Gebiet).

### Bekannte Grenzen
- Passatrouting nutzt Klimamittel (Wind ~1,9°, Strömung 1°-Raster): einzelne Flauten und Stürme sind nicht abgebildet, schmale Ströme (Floridastrom) erscheinen abgeschwächt; die Fahrzeit im Etappenplan bleibt die mit der Planungsgeschwindigkeit, die Klima-/Wetterdauer steht am Schlag.
- Wetterroute: Vorhersage auf grobem Raster (0,5°–3°, höchstens ~420 Punkte), Wind ohne Böen-/Wellenbegrenzung; Planungshilfe, kein Ersatz für Wetterberichte unterwegs.
- Strom in den Fahrzeiten: ein Vorhersagewert je Schlag (Schlagmitte zur mittleren Zeit) – bei langen Schlägen mit Gezeitenstrom nur grob.
- Gezeiten-Tiefe ist eine Schätzung: Wasserstand über dem niedrigsten modellierten Wert der Vorhersage (≈ Seekartennull), nur im Vorhersagezeitraum (etwa 7 Tage) und nur wo das Modell nennenswerte Tide zeigt.

## [0.3.0] – 2026-12-03

### Hinzugefügt
- **Revierprüfung entlang der Route** (Button „Route prüfen“ bzw. automatisch nach Änderungen):
  - **Schiffbarkeit** von Wasserstraßen (OSM `boat`/`ship`, CEMT-Klasse, max. Tiefgang/Breite/Länge) im Vergleich zu den Bootsdaten.
  - **Brückendurchfahrtshöhen** (OSM/OpenSeaMap) gegen die Masthöhe; zu niedrige feste Brücken sperren den Abschnitt, bewegliche Brücken werden mit Öffnungszeiten angezeigt.
  - **Schleusen** mit Durchfahrts- und Wartezeit laut Öffnungszeiten – fließen in die Etappenzeiten ein.
  - **Sperr-, Schutz- und militärische Gebiete** als Warnung mit Flächen auf der Karte.
  - **Mindesttiefe** aus Bathymetrie (EMODnet, Europa) gegen Tiefgang + Sicherheit unter dem Kiel.
  - Blockierende Hindernisse lassen sich per Klick **umfahren** (Routing mit Meidepunkten).
  - Daten offline herunterladbar (Offline-Tab).
- **Bootsdaten** (Länge, Breite, Tiefgang, Masthöhe, Sicherheit unter dem Kiel, Wendewinkel) im Tab „Planung“.
- **Kreuzschläge**: Am-Wind-Schläge werden um den Mehrweg beim Kreuzen verlängert (Wendewinkel aus den Bootsdaten), sichtbar je Schlag und Etappe.
- **Beste Abfahrtszeit** je Etappe: Bewertung der nächsten 48 Stunden nach Wind, Böen, Am-Wind-Anteil, Kreuzen und Tageslicht; Abfahrt per Klick übernehmen (feste Abfahrt pro Etappe).
- **Crew & Kassenbuch**: Crew-Mitglieder, „bezahlt von“ je Ausgabe, Saldo je Person und Ausgleichszahlungen.
- **Wachplan** für Nachtfahrten (oder rund um die Uhr) mit rotierenden Wachen; auch in der Druckansicht.
- **Weitere Sprachen**: Kroatisch, Italienisch, Niederländisch.
- Druckansicht zeigt zusätzlich Kreuz-Mehrweg, Schleusen, Revierhinweise, Wachplan und Kassenbuch.

### Geändert
- Datenformat Version 3 (Bootsdaten, Crew, Zahler, Wachplan, feste Abfahrten) – ältere Daten werden automatisch übernommen.

### Bekannte Grenzen
- Die Revierprüfung lädt Daten über die öffentliche Overpass-API; neue Gebiete können 1–3 Minuten dauern (danach aus dem Speicher in Sekunden).
- Wassertiefen nur auf See (EMODnet, Europa, grob); auf Kanälen und Flüssen wird keine Tiefe geprüft.
- Kreuzen wird auch auf Binnenstrecken berechnet, auf denen meist ohnehin motort wird.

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
