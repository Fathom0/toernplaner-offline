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
| Ortsnamen (Overlay) | Esri World Boundaries and Places | ✅ |

Maßstab in Kilometern und Seemeilen, Cursor-Position in Grad/Minuten.

### Offline-Karten
- Tab **„Offline-Karten“**: Ebenen, Gebiet und Zoomstufen wählen → *Herunterladen*.
- Gebiet: **Korridor entlang der Route** (Breite in sm), **aktueller Kartenausschnitt** oder **selbst gezogenes Rechteck**.
- Vorab-Schätzung von Kachelanzahl und Größe, Fortschrittsanzeige, Abbrechen, bereits vorhandene Kacheln werden übersprungen (max. 60 000 Kacheln pro Download).
- Ohne Verbindung werden gespeicherte Kacheln angezeigt; fehlt eine Zoomstufe, wird die nächstgröbere hochskaliert.
- Optional: angesehene Karten automatisch speichern, **Offline-Modus** (nur Cache, keine Netzanfragen – spart Datenvolumen an Bord).
- Speicherübersicht pro Ebene, Löschen, „dauerhafte Speicherung“ anfordern.

### Törn- und Routenplanung
- Mehrere Törns anlegen, umbenennen, duplizieren, löschen.
- **Route planen**: Klick setzt Wegpunkt, Ziehen verschiebt, Klick auf eine Teilstrecke fügt einen Punkt ein, `Entf` löscht den letzten Punkt, `Esc` beendet den Modus.
- **Etappenziele (⚓)** markieren Übernachtungen → automatische Aufteilung in Tagesetappen, optional zusätzliche Liegetage.
- Pro Schlag: Distanz (sm), rechtweisender Kurs, Dauer. Pro Etappe: Datum, Abfahrt, ETA – berechnet aus Abfahrtszeit, täglicher Startzeit und Ø-Fahrt über Grund.
- Route umkehren, Wegpunkte umsortieren, Notizen pro Wegpunkt und Törn.

### Eigene Orte
- Häfen/Marinas, Ankerplätze, Bojenfelder, Tankstellen, Sonstiges – mit UKW-Kanal, Telefon, Wassertiefe, Notizen.
- Im Routenmodus übernimmt ein Klick auf einen Ort ihn als Etappenziel; Änderungen am Ort werden in verknüpfte Wegpunkte übernommen.
- GPX-Import (Wegpunkte) und GPX-Export.

### Suche
- Offline: eigene Orte, Wegpunkte aller Törns, Koordinaten in vielen Schreibweisen (`43°30,5' N 16°26,1' E`, `N 43 30.5 E 16 26.1`, `43.508 16.435`, `43,508 16,435`).
- Online: Ortsnamen über OpenStreetMap Nominatim.

### Export & Sicherung
- **GPX** (Route + Etappenziele als Wegpunkte) für Plotter, OpenCPN, Navionics & Co.
- **GPX-Import** von Routen, Tracks (automatisch ausgedünnt) und Wegpunkten.
- **Druckansicht** mit Etappen, Schlägen, Kursen und Wegpunktliste.
- **JSON-Sicherung** aller Törns und Orte (Import führt zusammen).

### GPS
Eigene Position (Browser-Geolocation) mit Genauigkeitskreis und Fahrt über Grund.

## Projektstruktur

```
index.html                  App-Gerüst und Toolbar
app.css                     Styles
app.js                      Gesamte App-Logik (Karte, Kachel-Cache, Planung, Export)
lib/leaflet.js|css          Leaflet 1.9.4 (BSD-2-Clause, siehe lib/LEAFLET-LICENSE.txt)
Törnplaner starten.command  Optionaler Start über lokalen Webserver (macOS)
CHANGELOG.md                Änderungshistorie
IDEEN.md                    Ideenliste für künftige Features
```

### Technische Notizen
- Kartenkacheln werden per `fetch` (CORS) geladen und als Blob in IndexedDB (Store `tiles`, Schlüssel `quelle/z/x/y`) gespeichert; Törns, Orte und Einstellungen im Store `kv`.
- Eigene `L.GridLayer`-Klasse: erst Cache, dann Netz, dann hochskalierte Eltern-Kachel.
- Distanzen/Kurse als Loxodrome (Erdradius 3440,065 sm).

## Datenquellen & Lizenzen
- Satellitenbilder: © Esri, Maxar, Earthstar Geographics – Nutzung gemäß Esri-Bedingungen, Attribution wird in der Karte angezeigt.
- Kartendaten: © OpenStreetMap-Mitwirkende (ODbL). Bitte die [Tile Usage Policy](https://operations.osmfoundation.org/policies/tiles/) beachten.
- Seezeichen: © OpenSeaMap (CC BY-SA).
- Leaflet: BSD-2-Clause.

Bitte Downloads auf das tatsächlich benötigte Revier beschränken, um die freien Kartendienste nicht zu überlasten.
