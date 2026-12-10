# Törnplaner Offline

Ein Segeltörn-Planer, der komplett lokal im Browser läuft – inspiriert vom Online-Törnplaner auf ocean.guide, aber **offline-fähig** und mit **funktionierenden Satellitenbildern**.

Keine Anmeldung, kein Server, keine Cloud: Törns, eigene Orte und heruntergeladene Kartenkacheln liegen im lokalen Speicher des Browsers (IndexedDB).

> ⚠️ **Nicht zur Navigation geeignet.** Kurse sind rechtweisend (Loxodrome) ohne Missweisung, Strom und Abdrift. Immer amtliche Seekarten und Handbücher verwenden.

## Schnellstart

1. Repository klonen oder als ZIP herunterladen.
2. **`index.html` im Browser öffnen** (Chrome, Edge oder Firefox empfohlen).
3. Alternativ unter macOS – z. B. wenn Safari beim direkten Öffnen Probleme macht: **`Törnplaner starten.command`** doppelklicken. Das startet einen lokalen Mini-Webserver (`python3`) auf `http://localhost:8417` und öffnet die App.

Es wird nichts installiert und kein Build-Schritt benötigt. Die Bibliothek [Leaflet](https://leafletjs.com) liegt in `lib/`.

> Daten werden **pro Browser und pro Startweg** getrennt gespeichert (`file://` vs. `localhost`). Zum Übertragen zwischen Geräten/Browsern die JSON-Sicherung im Tab „Meine Törns“ verwenden.

## Funktionen

### Karten
| Ebene | Quelle | Offline-Download |
|---|---|---|
| Satellit | Esri World Imagery | ✅ |
| Standard | OpenStreetMap | ❌ nur Cache beim Ansehen (OSM-Nutzungsrichtlinie) |
| Seezeichen (Overlay) | OpenSeaMap | ✅ |
| Wassertiefe (Overlay, Europa) | EMODnet Bathymetry | ✅ |
| Ortsnamen (Overlay) | Esri World Boundaries and Places | ✅ |
| Häfen, Ankerplätze, Bojenfelder, Tankstellen, Schleusen | OpenStreetMap (weltweit mitgeliefert, online per Overpass ergänzt) | ✅ immer |
| Windpfeile mit Zeitregler | Open-Meteo | ✅ (Vorhersage zwischengespeichert) |

Maßstab in Kilometern und Seemeilen, Cursor-Position in Grad/Minuten, **Messwerkzeug** (Lineal) für Distanz und Peilung.

### Törn- und Routenplanung
- Mehrere Törns anlegen, duplizieren, löschen; **Rückgängig/Wiederholen** mit ⌘/Strg+Z.
- **Route planen**: Klick setzt Wegpunkt, Ziehen verschiebt, Klick auf eine Teilstrecke fügt einen Punkt ein, `Entf` löscht den letzten Punkt, `Esc` beendet den Modus.
- **Land-Umfahrung**: Führt eine Strecke über Land, schlägt der Planer automatisch eine Route auf dem Wasser vor (kleine weiße Umfahrungspunkte) – auch über **Flüsse, Kanäle und Seen**. Ist keine möglich, erscheint eine Fehlermeldung und die Strecke wird rot markiert. Grundlage sind Wasserflächen aus OpenFreeMap-Vektorkacheln (Rasterung + A*-Suche im Browser). Die Route hält einen **Wunschabstand zur Küste** (Bootsdaten, Standard 0,5 sm) und fährt in Kanälen, Sunden und Hafeneinfahrten möglichst **mittig**; wo es enger ist, geht sie trotzdem durch. Automatisch geroutet werden Strecken bis **1500 sm** (z. B. Hamburg → Lissabon, Split → Piräus); längere bitte mit Zwischenpunkten. **Betonnte Fahrwasser und empfohlene Kurse** (OpenSeaMap, mitgeliefert) werden bevorzugt: die Route folgt ihnen, statt knapp an Untiefen entlang abzukürzen.
- **Passat-/Klimaroute für lange Überfahrten** (Schläge ab 250 sm, Button „🌬 Passatroute“; Strecken über 1500 sm automatisch): sucht die **schnellste** Route nach dem mittleren Wind des Reisemonats (Klimanormal 1991–2020) mit Polaren und Kreuzen – z. B. Kanaren → Karibik im Dezember erst nach Südwesten in den beständigen Passat, Karibik → Azoren im Mai nördlich um das Azorenhoch. Beständigkeit des Windes wird berücksichtigt (wechselhafte Zonen zählen schwächer). Mittlere **Meeresströmungen** (Golfstrom, Kanarenstrom, Äquatorialströme; NOAA GODAS) fließen ein. Anzeige: geschätzte Dauer im Vergleich zur direkten Linie, mittlerer Wind, Am-Wind-Anteil. **Klimamittel, keine Vorhersage.**
- **Wetterroute** (Schläge ab 30 sm, Abfahrt in den nächsten ~15 Tagen, Button „⛅ Wetterroute“): dieselbe Suche mit der **aktuellen Wind- und Strömungsvorhersage** (Open-Meteo, Wind bis 16 Tage, Strömung ~10 Tage); danach Klimamittel. Angezeigt wird, welcher Anteil der Strecke aus der Vorhersage stammt.
- **Etappenziele (⚓)** = Übernachtungen → Tagesetappen, optional Liegetage. **Pausen (☕)** verlängern eine Etappe, ohne sie zu beenden.
- Pro Etappe: eigene Ø-Fahrt, Motorfahrt, Liegegebühr, **Ausweichhäfen**.
- Pro Schlag: Distanz (sm), rechtweisender Kurs, Dauer, **Wind** (Richtung/Stärke), **Strom** (mitlaufend/gegenan) und **Am-Wind-Warnung**.
- **Strom in den Fahrzeiten**: Fahrt über Grund = Fahrt durchs Wasser + Stromkomponente längs Kurs (Vorhersage zur Schlagmitte); die Zeitänderung steht am Schlag (≋) und in der Etappe. Abschaltbar in den Einstellungen.
- **Tageslicht-Check**: Warnung bei Abfahrt vor Sonnenaufgang oder Ankunft nach Sonnenuntergang.
- **Kreuzschläge**: Am-Wind-Schläge werden um den Mehrweg beim Kreuzen verlängert (Wendewinkel aus den Bootsdaten).
- **Beste Abfahrt**: je Etappe die besten Abfahrtszeiten der nächsten 48 h nach Wind, Böen, Am-Wind-Anteil und Tageslicht – per Klick übernehmen.
- **Gezeiten**: Wasserstandskurve mit Hoch-/Niedrigwasser für Abfahrt und Ziel jeder Etappe (Modelldaten, keine amtlichen Tafeln).

### Revierprüfung (Binnen & See)
„Route prüfen“ (oder automatisch nach Änderungen) sucht entlang der Route:
- **Brücken** mit Durchfahrtshöhe unter der Masthöhe (feste sperren, bewegliche mit Öffnungszeiten) – muss eine bewegliche Brücke öffnen, fließen **Wartezeit bis zur nächsten Öffnung** und Öffnungsdauer in die Etappenzeit ein,
- **nicht schiffbare Wasserstraßen** bzw. zu wenig Tiefgang/Breite/Länge laut OSM,
- **Schleusen** – Durchfahrt und Wartezeit laut Öffnungszeiten fließen in die Etappenzeit ein,
- **Sperr-, Natur- und militärische Schutzgebiete**,
- **Mindesttiefe** aus Bathymetrie (Europa, grob) gegen Tiefgang + Sicherheit – **tidenabhängig**: an flachen Stellen zählt der modellierte Wasserstand zur geplanten Durchfahrtszeit; reicht das Wasser erst später, wird die Wartezeit (bis 12 h) in die Etappenzeit eingerechnet.
Sperrende Hindernisse lassen sich per Klick umfahren. Hinweise erscheinen je Etappe, auf der Karte und im Ausdruck. Daten aus OSM/OpenSeaMap/EMODnet – **ohne Gewähr**, amtliche Karten und Bekanntmachungen haben Vorrang.

### Häfen, Ankerplätze & Schleusen
- Erscheinen ab Zoomstufe 9 auf der Karte. Klick → **„Zur Route“** oder **„Infos“**.
- Infos: Bilder (Wikimedia Commons/Wikidata), Beschreibung (Wikipedia/OSM), **Kosten** (soweit in OSM erfasst), Ausstattung (Strom, Wasser, Duschen, Tankstelle …), Kontakt, UKW-Kanal; bei **Schleusen** Kammerabmessungen, max. Tiefgang/Durchfahrtshöhe, Betriebszeiten.
- **Weltweit mitgeliefert** (Ordner `data/places`): sofort und ohne Internet auswählbar, ohne vorheriges Laden. Der Bestand wird monatlich automatisch aus OpenStreetMap neu erzeugt (GitHub-Workflow) und kommt mit `git pull`.
- Online werden Gebiete, deren Bestand älter als 45 Tage ist, über Overpass aufgefrischt; „Aktualisieren“ lädt sofort neu. Bilder und Wikipedia-Beschreibungen werden beim Öffnen der Infos geladen (vorab: Offline-Tab).
- Eigene Notizen, **Bewertung und Fotos** zu jedem Ort.

### Eigene Orte
- Häfen, Ankerplätze, Bojenfelder, Tankstellen, Schleusen, Sonstiges – mit UKW, Telefon, Tiefe, Preis, Notizen, Bewertung und Fotos.
- GPX-Import/-Export.

### Planung
- **Boot**: Länge, Breite, Tiefgang, Masthöhe, Sicherheit unter dem Kiel, Wendewinkel.
- **Crew & Kassenbuch**: wer hat was bezahlt, Saldo je Person, Ausgleichszahlungen.
- **Wachplan** für Nachtfahrten (oder rund um die Uhr) mit rotierenden Wachen.
- **Kosten**: Liegegebühren je Etappenziel, weitere Ausgaben nach Kategorie, Summe und **Betrag pro Person**, Dieselschätzung für Motoretappen.
- **Checklisten** mit Vorlagen (Charterübernahme, Sicherheitseinweisung, Proviant, Vor dem Ablegen) oder eigene Listen.

### Logbuch
- **GPS-Track aufzeichnen** (Bildschirm bleibt nach Möglichkeit an), Einträge mit Zeit und Position.
- **Soll/Ist-Vergleich** pro Tag, Track-GPX-Export und -Import.

### Offline
- Tab **„Offline“**: Gebiet (**Korridor entlang der Route**, Kartenausschnitt oder Rechteck) und Daten wählen: Karten (Zoombereich), **Routing-Daten**, **Häfen/Schleusen** (optional mit Details & Bildern), **Wind/Strom/Gezeiten**.
- Ohne Verbindung werden gespeicherte Daten genutzt; fehlende Kartenzoomstufen werden hochskaliert.
- **Offline-Modus** (keine Netzanfragen), Speicherübersicht, Löschen pro Datenart.

### Suche
- Offline: eigene Orte, Häfen/Schleusen weltweit (mitgelieferter Bestand), Wegpunkte, Koordinaten (`43°30,5' N 16°26,1' E`, `N 43 30.5 E 16 26.1`, `43.508 16.435` …).
- Online: Ortsnamen über OpenStreetMap Nominatim.

### Export & Sicherung
- **GPX** (Route inkl. Umfahrungspunkte + Etappenziele), **GPX-Import** (Routen, Tracks, Wegpunkte).
- **Druckansicht mit Kartenbildern** (Übersicht + je Etappe), Schlägen, Kursen, Wind, Wegpunktliste.
- **JSON-Sicherung** (optional inkl. Fotos).

### Bedienung
- Deutsch, Englisch, Kroatisch, Italienisch, Niederländisch, Französisch, Spanisch, Polnisch, Hell/Dunkel/**Nachtmodus (rot)** – in den Einstellungen (Zahnrad).
- GPS-Position mit Fahrt über Grund.

## Projektstruktur

```
index.html                  App-Gerüst, Toolbar, Panels
css/app.css                 Grundlayout, Themes
css/osm.css, weather.css    Styles der Module
js/core.js                  Namespace TP, Helfer, Übersetzung, IndexedDB, Netz-Cache
js/nav.js                   Navigationsmathe (Loxodrome, Koordinaten, Sonnenzeiten)
js/state.js                 Datenmodell, Migration, Etappenberechnung, Undo/Redo
js/tiles.js                 Rasterkacheln, Offline-Cache, Gebiets-Download, Kartenbild für Druck
js/mvt.js, js/routing.js    Vektorkachel-Decoder, Wasser-Routing (Land-Umfahrung)
js/osm.js                   Häfen/Ankerplätze/Schleusen aus OSM, Details, Bilder
data/places/                mitgelieferter Orte-Bestand (5°-Kacheln, Namensindex) – wird erzeugt
js/fairways.js              Fahrwasser/empfohlene Kurse laden und ins Routing-Raster eintragen
data/fairways/              mitgelieferte Fahrwasser (5°-Kacheln) – wird erzeugt
tools/build_places.py       erzeugt data/places und data/fairways aus Geofabrik-Extrakten (osmium)
.github/workflows/places.yml  monatliche Aktualisierung des Orte-Bestands
js/weather.js               Wind, Strom, Gezeiten, Kreuzen, beste Abfahrt, Windlayer
js/climate.js               Klimawind (Monatsmittel) und Passat-/Klimarouting für Überfahrten
js/wxroute.js               Wetterrouting mit aktueller Vorhersage (Felder für die Klimarouting-Suche)
data/climate/wind.js        mittlerer Wind je Monat weltweit (tools/build_climate.py, einmalig erzeugt)
data/climate/currents.js    mittlere Oberflächenströmung je Monat (tools/build_currents.py, einmalig erzeugt)
js/hazards.js               Revierprüfung: Brücken, Schleusen, Schiffbarkeit, Sperrgebiete, Tiefe
js/i18n-more.js             Kroatisch, Italienisch, Niederländisch, Französisch, Spanisch, Polnisch
js/app.js                   Karte, Ebenen, Modi, Dialoge, Suche, GPS, Start
js/ui-trip.js               Törn-Tab, Route, Etappen, Druck, GPX
js/ui-plan.js               Boot, Crew, Kosten, Kassenbuch, Wachplan, Checklisten
js/ui-hazards.js            Revierprüfung in Törn-Tab und Karte
js/ui-log.js                Logbuch
js/ui-places.js             Eigene Orte, Info-Ansicht, Fotos & Bewertungen
js/ui-data.js               Törn-Liste, Import/Export, Offline-Downloads
tests/index.html            Browser-Tests (?online=1 inkl. Netztests)
lib/                        Leaflet 1.9.4 (BSD-2-Clause)
```

### Tests
`tests/index.html` im Browser öffnen (am besten über `Törnplaner starten.command` bzw. einen lokalen Webserver). Mit `?online=1` laufen zusätzlich Tests gegen die echten Datendienste, mit `?filter=routing` nur ein Teil.

### Orte-Bestand selbst erzeugen
Benötigt `osmium-tool` (macOS: `brew install osmium-tool`). Weltweit lädt das Skript alle Geofabrik-Kontinente (~85 GB, nacheinander, werden wieder gelöscht):

```bash
python3 tools/build_places.py --work /pfad/mit/viel/platz
```

Zum Ausprobieren mit einer Region: `python3 tools/build_places.py --region europe/croatia --partial`. Normalerweise erledigt das der Workflow „Orte-Bestand aktualisieren“ (monatlich oder manuell unter *Actions*).

### Technische Notizen
- Klassische Skripte ohne Build-Schritt, alles am globalen Objekt `TP`; daher auch per `file://` lauffähig.
- IndexedDB-Stores: `tiles` (Rasterkacheln), `kv` (Törns, Orte, Einstellungen, Schema-Version), `vt` (Wasser-Vektorkacheln), `osm`, `wx`, `media` (Fotos, Ortsbilder).
- Distanzen/Kurse als Loxodrome (Erdradius 3440,065 sm).

## Datenquellen & Lizenzen
- Satellitenbilder: © Esri, Maxar, Earthstar Geographics – Nutzung gemäß Esri-Bedingungen, Attribution wird in der Karte angezeigt.
- Kartendaten: © OpenStreetMap-Mitwirkende (ODbL). Bitte die [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) beachten.
- Seezeichen: © OpenSeaMap (CC BY-SA).
- Klimawind (Passatrouting): NCEP/NCAR Reanalysis 1, Monatsmittel 1991–2020 – NOAA PSL, Boulder, Colorado, USA, [psl.noaa.gov](https://psl.noaa.gov) (frei nutzbar).
- Klima-Meeresströmung: NCEP GODAS, Monatsmittel 2016–2025 (5 m Tiefe) – NOAA PSL, [psl.noaa.gov](https://psl.noaa.gov) (frei nutzbar).
- Fahrwasser/empfohlene Kurse: © OpenStreetMap-Mitwirkende / OpenSeaMap (ODbL 1.0), mitgeliefert aus Geofabrik-Extrakten.
- Wasserflächen fürs Routing: © OpenStreetMap-Mitwirkende über [OpenFreeMap](https://openfreemap.org) (OpenMapTiles-Schema).
- Häfen/Schleusen: © OpenStreetMap-Mitwirkende (ODbL 1.0) – mitgelieferter Bestand aus [Geofabrik](https://download.geofabrik.de)-Extrakten, Ergänzung über die Overpass API; Bilder: Wikimedia Commons (Lizenz/Autor werden je Bild angezeigt); Beschreibungen: Wikipedia (CC BY-SA).
- Wetter, Strömung, Gezeiten: [Open-Meteo](https://open-meteo.com) (CC BY 4.0) – Modelldaten, keine amtlichen Gezeitentafeln.
- Wassertiefe: © EMODnet Bathymetry Consortium.
- Leaflet: BSD-2-Clause.

Bitte Downloads auf das tatsächlich benötigte Revier beschränken, um die freien Kartendienste nicht zu überlasten.
