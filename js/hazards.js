/* Törnplaner – Gefahren & Einschränkungen entlang der Route:
 *  - Befahrbarkeit (OSM boat/ship/motorboat, CEMT, maxdraught/maxwidth/maxlength/maxheight; kleine Gewässer aus den Wasser-Vektorkacheln)
 *  - Brücken-Durchfahrtshöhen (OSM bridge=* über Wasser, seamark:bridge:*, maxheight der Wasserstraße), bewegliche Brücken
 *  - Schleusen (TP.osm) mit Passierdauer und Betriebszeiten (opening_hours-Auswertung)
 *  - Sperr-, Schutz- und militärische Gebiete (OpenSeaMap/OSM)
 *  - Mindestwassertiefe aus EMODnet Bathymetry (nur Europa, grob!)
 * Daten: Overpass API (Korridor-Zellen um die Route), EMODnet REST. Zwischenspeicher: TP.db 'osm'
 *   hz:c:<lat>:<lng>  Overpass-Zelle (0,1°)       14 Tage
 *   hz:g:<type>/<id>  Gebietsgeometrie (vereinfacht) 30 Tage
 *   depth:<a>,<b>     Tiefenprofil (1000 Werte)     30 Tage
 * Klassisches Skript → TP.hazards
 */
'use strict';
(function (TP) {
  const U = TP.util;
  const t = (k, p) => TP.t(k, p);

  TP.i18n.add({
    de: {
      'hz.type.navigability': 'Befahrbarkeit', 'hz.type.bridge': 'Brücke', 'hz.type.restricted': 'Sperrgebiet',
      'hz.type.protected': 'Schutzgebiet', 'hz.type.military': 'Militärisches Gebiet', 'hz.type.depth': 'Wassertiefe', 'hz.type.lock': 'Schleuse',
      'hz.sev.block': 'nicht passierbar', 'hz.sev.warn': 'Warnung', 'hz.sev.info': 'Hinweis',
      'hz.unnamed': 'ohne Namen', 'hz.unknown': 'unbekannt', 'hz.leg': 'Etappe {n}',
      'hz.m': '{v} m', 'hz.min': '{v} min',
      // Brücken
      'hz.bridge.title': 'Brücke {name}', 'hz.bridge.titleAnon': 'Brücke',
      'hz.bridge.fixedLow': 'Feste Brücke, Durchfahrtshöhe {clear} m – zu niedrig für {air} m Masthöhe.',
      'hz.bridge.fixedTight': 'Feste Brücke, Durchfahrtshöhe {clear} m bei {air} m Masthöhe – sehr knapp (Wasserstand beachten).',
      'hz.bridge.fixedOk': 'Feste Brücke, Durchfahrtshöhe {clear} m.',
      'hz.bridge.unknown': 'Durchfahrtshöhe in OSM nicht erfasst – bitte Karte/Revierführer prüfen.',
      'hz.bridge.movable': 'Bewegliche Brücke ({kind}). Geschlossen: {closed}. Muss für {air} m Masthöhe geöffnet werden.',
      'hz.bridge.movableOk': 'Bewegliche Brücke ({kind}), geschlossen {closed} m – passierbar ohne Öffnung.',
      'hz.bridge.movableLowOpen': 'Bewegliche Brücke ({kind}), auch geöffnet nur {open} m – zu niedrig für {air} m Masthöhe.',
      'hz.bridge.hours': 'Öffnungszeiten: {h}', 'hz.bridge.noHours': 'Öffnungszeiten nicht erfasst – Brückenwärter/Revierführer.',
      'hz.bridge.vhf': 'UKW-Kanal {ch}.', 'hz.bridge.noAir': 'Masthöhe nicht angegeben – Durchfahrtshöhe {clear}.',
      'hz.bridge.kind.movable': 'beweglich', 'hz.bridge.kind.bascule': 'Klappbrücke', 'hz.bridge.kind.swing': 'Drehbrücke',
      'hz.bridge.kind.lift': 'Hubbrücke', 'hz.bridge.kind.lifting': 'Hubbrücke', 'hz.bridge.kind.drawbridge': 'Zugbrücke', 'hz.bridge.kind.draw': 'Zugbrücke',
      'hz.bridge.kind.pontoon': 'Pontonbrücke', 'hz.bridge.kind.transporter': 'Schwebefähre', 'hz.bridge.kind.retractable': 'Schiebebrücke',
      'hz.bridge.kind.opening': 'Klappbrücke', 'hz.bridge.kind.submersible': 'Tauchbrücke', 'hz.bridge.kind.tilt': 'Kippbrücke',
      // Befahrbarkeit
      'hz.nav.title': 'Wasserstraße {name}', 'hz.nav.titleAnon': 'Wasserstraße',
      'hz.nav.boatNo': 'Für Boote gesperrt (boat=no).', 'hz.nav.motorboatNo': 'Für Motorboote gesperrt (motorboat=no) – unter Motor nicht erlaubt.',
      'hz.nav.shipNo': 'Für Schiffe gesperrt (ship=no) – gilt meist für Berufsschifffahrt, Sportboote prüfen.',
      'hz.nav.draft': 'Max. Tiefgang {max} m – Boot {v} m.', 'hz.nav.draftTight': 'Max. Tiefgang {max} m – Boot {v} m, sehr knapp.',
      'hz.nav.width': 'Max. Breite {max} m – Boot {v} m.', 'hz.nav.length': 'Max. Länge {max} m – Boot {v} m.',
      'hz.nav.height': 'Max. Durchfahrtshöhe {max} m – Masthöhe {v} m.',
      'hz.nav.cemt': 'Wasserstraßenklasse CEMT {c}: ausgelegt für ca. {d} m Tiefgang – Boot {v} m.',
      'hz.nav.cemtInfo': 'Wasserstraßenklasse CEMT {c}.',
      'hz.nav.small': 'Kleines Gewässer ({cls}) – vermutlich nicht schiffbar.',
      'hz.nav.cls.stream': 'Bach', 'hz.nav.cls.ditch': 'Graben', 'hz.nav.cls.drain': 'Entwässerungsgraben',
      // Gebiete
      'hz.area.titleRestricted': 'Sperrgebiet {name}', 'hz.area.titleProtected': 'Schutzgebiet {name}', 'hz.area.titleMilitary': 'Militärgebiet {name}',
      'hz.area.through': 'Route führt durch das Gebiet (ca. {len}).', 'hz.area.restriction': 'Beschränkung: {r}.', 'hz.area.category': 'Art: {c}.',
      'hz.area.period': 'Zeitraum: {p}.', 'hz.area.check': 'Befahrensregeln vor Ort / in der Seekarte prüfen.',
      'hz.restr.no_entry': 'Befahren verboten', 'hz.restr.restricted_entry': 'Befahren eingeschränkt', 'hz.restr.no_anchoring': 'Ankern verboten',
      'hz.restr.restricted_anchoring': 'Ankern eingeschränkt', 'hz.restr.no_fishing': 'Fischen verboten', 'hz.restr.restricted_fishing': 'Fischen eingeschränkt',
      'hz.restr.no_trawling': 'Schleppnetzfischerei verboten', 'hz.restr.no_wake': 'Kein Sog und Wellenschlag', 'hz.restr.restricted_wake': 'Sog/Wellenschlag eingeschränkt',
      'hz.restr.no_diving': 'Tauchen verboten', 'hz.restr.no_dredging': 'Baggern verboten', 'hz.restr.no_landing': 'Anlanden verboten',
      'hz.restr.no_waterskiing': 'Wasserski verboten', 'hz.restr.speed_restricted': 'Geschwindigkeitsbegrenzung', 'hz.restr.no_stopping': 'Anhalten verboten',
      'hz.restr.no_mooring': 'Festmachen verboten', 'hz.restr.no_navigation': 'Schifffahrt verboten', 'hz.restr.permit_required': 'Genehmigung erforderlich',
      'hz.cat.military': 'Militär', 'hz.cat.nature_reserve': 'Naturschutzgebiet', 'hz.cat.bird_sanctuary': 'Vogelschutzgebiet', 'hz.cat.seal_sanctuary': 'Robbenschutzgebiet',
      'hz.cat.game_reserve': 'Wildschutzgebiet', 'hz.cat.fish_sanctuary': 'Fischschutzgebiet', 'hz.cat.ecological_reserve': 'Ökologisches Schutzgebiet',
      'hz.cat.national_park': 'Nationalpark', 'hz.cat.swimming': 'Badegebiet', 'hz.cat.firing_danger_area': 'Schießgebiet', 'hz.cat.danger_area': 'Gefahrengebiet',
      'hz.cat.navigational_aid_safety': 'Schutzzone Seezeichen', 'hz.cat.cable': 'Kabelgebiet', 'hz.cat.pipeline': 'Rohrleitungsgebiet', 'hz.cat.harbour': 'Hafengebiet',
      'hz.cat.environmentally_sensitive': 'Ökologisch empfindlich', 'hz.cat.waterskiing': 'Wasserskigebiet', 'hz.cat.anchoring': 'Ankergebiet',
      'hz.cat.wind_farm': 'Windpark', 'hz.cat.offshore_wind_farm': 'Offshore-Windpark', 'hz.cat.marine_protected_area': 'Meeresschutzgebiet',
      'hz.prot.np': 'Nationalpark', 'hz.prot.nr': 'Naturschutzgebiet', 'hz.prot.class': 'Schutzkategorie {c}',
      // Tiefe
      'hz.depth.title': 'Geringe Wassertiefe ({d} m)', 'hz.depth.titleDry': 'Trockenfallende Stelle',
      'hz.depth.text': 'Laut Tiefenmodell ca. {d} m Wassertiefe auf ca. {len} – Tiefgang {draft} m + Sicherheitsabstand {margin} m = {need} m.',
      'hz.depth.textDry': 'Laut Tiefenmodell fällt die Stelle bei Niedrigwasser trocken (ca. {d} m über Kartennull), Länge ca. {len}.',
      'hz.depth.coarse': 'EMODnet-Tiefenmodell, Raster ca. 115 m, Bezug ca. LAT/MSL – sehr grob, ersetzt keine Seekarte. Gezeiten nicht berücksichtigt.',
      'hz.depth.noData': 'Keine Tiefendaten (außerhalb Europas oder Binnengewässer).',
      // Schleusen
      'hz.lock.title': 'Schleuse {name}', 'hz.lock.pass': 'Passierdauer ca. {min} min (Schätzung).',
      'hz.lock.hours': 'Betriebszeiten: {h}', 'hz.lock.noHours': 'Betriebszeiten nicht erfasst – als durchgehend geöffnet angenommen.',
      'hz.lock.hoursUnknown': 'Betriebszeiten nicht auswertbar: {h}',
      // Status / Fortschritt
      'hz.prog.cells': 'Brücken & Gebiete: {n}/{total}', 'hz.prog.areas': 'Gebietsgrenzen: {n}/{total}', 'hz.prog.locks': 'Schleusen …',
      'hz.prog.depth': 'Wassertiefe: {n}/{total}', 'hz.prog.small': 'Kleine Gewässer …', 'hz.prog.done': 'Prüfung abgeschlossen',
      'hz.err.overpass': 'OSM-Daten (Overpass) teilweise nicht verfügbar.', 'hz.err.depth': 'Tiefendaten (EMODnet) teilweise nicht verfügbar.',
      'hz.err.locks': 'Schleusendaten nicht verfügbar.', 'hz.err.tooLarge': 'Route zu lang für vollständige Prüfung – nur Zwischenspeicher verwendet.',
      'hz.err.offline': 'Offline – nur zwischengespeicherte Daten.', 'hz.err.missing': 'Für Teile der Route fehlen Daten.',
      'hz.pop.leg': 'Etappe {n}', 'hz.pop.coord': 'Position',
    },
    en: {
      'hz.type.navigability': 'Navigability', 'hz.type.bridge': 'Bridge', 'hz.type.restricted': 'Restricted area',
      'hz.type.protected': 'Protected area', 'hz.type.military': 'Military area', 'hz.type.depth': 'Water depth', 'hz.type.lock': 'Lock',
      'hz.sev.block': 'impassable', 'hz.sev.warn': 'Warning', 'hz.sev.info': 'Note',
      'hz.unnamed': 'unnamed', 'hz.unknown': 'unknown', 'hz.leg': 'Leg {n}',
      'hz.m': '{v} m', 'hz.min': '{v} min',
      'hz.bridge.title': 'Bridge {name}', 'hz.bridge.titleAnon': 'Bridge',
      'hz.bridge.fixedLow': 'Fixed bridge, clearance {clear} m – too low for {air} m air draft.',
      'hz.bridge.fixedTight': 'Fixed bridge, clearance {clear} m with {air} m air draft – very tight (mind the water level).',
      'hz.bridge.fixedOk': 'Fixed bridge, clearance {clear} m.',
      'hz.bridge.unknown': 'Clearance not mapped in OSM – please check the chart/pilot book.',
      'hz.bridge.movable': 'Movable bridge ({kind}). Closed: {closed}. Must open for {air} m air draft.',
      'hz.bridge.movableOk': 'Movable bridge ({kind}), closed clearance {closed} m – passable without opening.',
      'hz.bridge.movableLowOpen': 'Movable bridge ({kind}), only {open} m even when open – too low for {air} m air draft.',
      'hz.bridge.hours': 'Opening times: {h}', 'hz.bridge.noHours': 'Opening times not mapped – ask the bridge keeper/pilot book.',
      'hz.bridge.vhf': 'VHF channel {ch}.', 'hz.bridge.noAir': 'Air draft not set – clearance {clear}.',
      'hz.bridge.kind.movable': 'movable', 'hz.bridge.kind.bascule': 'bascule', 'hz.bridge.kind.swing': 'swing bridge',
      'hz.bridge.kind.lift': 'lift bridge', 'hz.bridge.kind.lifting': 'lift bridge', 'hz.bridge.kind.drawbridge': 'drawbridge', 'hz.bridge.kind.draw': 'drawbridge',
      'hz.bridge.kind.pontoon': 'pontoon bridge', 'hz.bridge.kind.transporter': 'transporter bridge', 'hz.bridge.kind.retractable': 'retractable bridge',
      'hz.bridge.kind.opening': 'bascule', 'hz.bridge.kind.submersible': 'submersible bridge', 'hz.bridge.kind.tilt': 'tilt bridge',
      'hz.nav.title': 'Waterway {name}', 'hz.nav.titleAnon': 'Waterway',
      'hz.nav.boatNo': 'Closed to boats (boat=no).', 'hz.nav.motorboatNo': 'Closed to motorboats (motorboat=no) – no motoring allowed.',
      'hz.nav.shipNo': 'Closed to ships (ship=no) – usually commercial vessels, check for pleasure craft.',
      'hz.nav.draft': 'Max. draught {max} m – boat {v} m.', 'hz.nav.draftTight': 'Max. draught {max} m – boat {v} m, very tight.',
      'hz.nav.width': 'Max. beam {max} m – boat {v} m.', 'hz.nav.length': 'Max. length {max} m – boat {v} m.',
      'hz.nav.height': 'Max. clearance {max} m – air draft {v} m.',
      'hz.nav.cemt': 'Waterway class CEMT {c}: designed for approx. {d} m draught – boat {v} m.',
      'hz.nav.cemtInfo': 'Waterway class CEMT {c}.',
      'hz.nav.small': 'Small waterway ({cls}) – probably not navigable.',
      'hz.nav.cls.stream': 'stream', 'hz.nav.cls.ditch': 'ditch', 'hz.nav.cls.drain': 'drain',
      'hz.area.titleRestricted': 'Restricted area {name}', 'hz.area.titleProtected': 'Protected area {name}', 'hz.area.titleMilitary': 'Military area {name}',
      'hz.area.through': 'Route passes through the area (approx. {len}).', 'hz.area.restriction': 'Restriction: {r}.', 'hz.area.category': 'Category: {c}.',
      'hz.area.period': 'Period: {p}.', 'hz.area.check': 'Check local regulations / the chart.',
      'hz.restr.no_entry': 'entry prohibited', 'hz.restr.restricted_entry': 'entry restricted', 'hz.restr.no_anchoring': 'anchoring prohibited',
      'hz.restr.restricted_anchoring': 'anchoring restricted', 'hz.restr.no_fishing': 'fishing prohibited', 'hz.restr.restricted_fishing': 'fishing restricted',
      'hz.restr.no_trawling': 'trawling prohibited', 'hz.restr.no_wake': 'no wake', 'hz.restr.restricted_wake': 'wake restricted',
      'hz.restr.no_diving': 'diving prohibited', 'hz.restr.no_dredging': 'dredging prohibited', 'hz.restr.no_landing': 'landing prohibited',
      'hz.restr.no_waterskiing': 'water-skiing prohibited', 'hz.restr.speed_restricted': 'speed restricted', 'hz.restr.no_stopping': 'stopping prohibited',
      'hz.restr.no_mooring': 'mooring prohibited', 'hz.restr.no_navigation': 'navigation prohibited', 'hz.restr.permit_required': 'permit required',
      'hz.cat.military': 'military', 'hz.cat.nature_reserve': 'nature reserve', 'hz.cat.bird_sanctuary': 'bird sanctuary', 'hz.cat.seal_sanctuary': 'seal sanctuary',
      'hz.cat.game_reserve': 'game reserve', 'hz.cat.fish_sanctuary': 'fish sanctuary', 'hz.cat.ecological_reserve': 'ecological reserve',
      'hz.cat.national_park': 'national park', 'hz.cat.swimming': 'swimming area', 'hz.cat.firing_danger_area': 'firing danger area', 'hz.cat.danger_area': 'danger area',
      'hz.cat.navigational_aid_safety': 'navigational aid safety zone', 'hz.cat.cable': 'cable area', 'hz.cat.pipeline': 'pipeline area', 'hz.cat.harbour': 'harbour area',
      'hz.cat.environmentally_sensitive': 'environmentally sensitive', 'hz.cat.waterskiing': 'water-skiing area', 'hz.cat.anchoring': 'anchoring area',
      'hz.cat.wind_farm': 'wind farm', 'hz.cat.offshore_wind_farm': 'offshore wind farm', 'hz.cat.marine_protected_area': 'marine protected area',
      'hz.prot.np': 'national park', 'hz.prot.nr': 'nature reserve', 'hz.prot.class': 'protection class {c}',
      'hz.depth.title': 'Shallow water ({d} m)', 'hz.depth.titleDry': 'Drying area',
      'hz.depth.text': 'Depth model shows approx. {d} m over approx. {len} – draught {draft} m + safety margin {margin} m = {need} m.',
      'hz.depth.textDry': 'Depth model shows this spot drying at low water (approx. {d} m above chart datum), length approx. {len}.',
      'hz.depth.coarse': 'EMODnet depth model, grid approx. 115 m, datum approx. LAT/MSL – very coarse, no substitute for a chart. Tides not included.',
      'hz.depth.noData': 'No depth data (outside Europe or inland water).',
      'hz.lock.title': 'Lock {name}', 'hz.lock.pass': 'Passage approx. {min} min (estimate).',
      'hz.lock.hours': 'Operating hours: {h}', 'hz.lock.noHours': 'Operating hours not mapped – assumed always open.',
      'hz.lock.hoursUnknown': 'Operating hours could not be evaluated: {h}',
      'hz.prog.cells': 'Bridges & areas: {n}/{total}', 'hz.prog.areas': 'Area boundaries: {n}/{total}', 'hz.prog.locks': 'Locks …',
      'hz.prog.depth': 'Water depth: {n}/{total}', 'hz.prog.small': 'Small waterways …', 'hz.prog.done': 'Check complete',
      'hz.err.overpass': 'OSM data (Overpass) partly unavailable.', 'hz.err.depth': 'Depth data (EMODnet) partly unavailable.',
      'hz.err.locks': 'Lock data unavailable.', 'hz.err.tooLarge': 'Route too long for a full check – only cached data used.',
      'hz.err.offline': 'Offline – cached data only.', 'hz.err.missing': 'Data missing for parts of the route.',
      'hz.pop.leg': 'Leg {n}', 'hz.pop.coord': 'Position',
    },
  });

  /* ======================= Konstanten ======================= */
  const CELL = 0.1;                            // Overpass-Zelle in Grad
  const DAY = 864e5;
  const CELL_AGE = 14 * DAY, GEOM_AGE = 30 * DAY, DEPTH_AGE = 30 * DAY;
  const MAX_FETCH_CELLS = 120;                 // mehr fehlende Zellen je analyze() → nur Cache
  const CORRIDOR_M = 300;                      // Korridor um die Route für Overpass-Zellen
  const LOCK_NEAR_M = 250;                     // Schleuse gilt als „auf der Route“
  const DEPTH_URL = 'https://rest.emodnet-bathymetry.eu/depth_profile?geom=';
  const DEPTH_CHUNK_NM = 20;                   // längere Strecken → mehrere Profile (je 1000 Werte)
  const OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];
  const DEF_PASS_MIN = 30;
  const BRIDGE_TIGHT_M = 0.5;                  // knapper als Masthöhe + 0,5 m → Warnung
  /** CEMT-Klassen: Auslegungs-Tiefgang / Durchfahrtshöhe (m, grob) */
  const CEMT = {
    0: null, I: { d: 2.5, h: 4.0 }, II: { d: 2.5, h: 4.0 }, III: { d: 2.5, h: 4.0 }, IV: { d: 2.5, h: 5.25 },
    VA: { d: 2.5, h: 5.25 }, VB: { d: 2.5, h: 5.25 }, VIA: { d: 2.5, h: 7.0 }, VIB: { d: 3.9, h: 7.0 }, VIC: { d: 3.9, h: 9.1 }, VII: { d: 3.9, h: 9.1 },
  };

  /* ======================= Geometrie ======================= */
  const RE = 6371000, D2R = Math.PI / 180;
  const distM = (a, b) => {
    const p1 = a.lat * D2R, p2 = b.lat * D2R, dp = p2 - p1, dl = (b.lng - a.lng) * D2R;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * RE * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  /** lokale ebene Koordinaten (m) um lat0 */
  const xy = (p, lat0) => [p.lng * 111320 * Math.cos(lat0 * D2R), p.lat * 110574];
  /** Schnittpunkt der Strecken p1p2 und q1q2 ({lat,lng}) → {lat,lng,t,u} | null */
  function segIntersect(p1, p2, q1, q2) {
    const lat0 = (p1.lat + p2.lat + q1.lat + q2.lat) / 4;
    const [ax, ay] = xy(p1, lat0), [bx, by] = xy(p2, lat0), [cx, cy] = xy(q1, lat0), [dx, dy] = xy(q2, lat0);
    const rx = bx - ax, ry = by - ay, sx = dx - cx, sy = dy - cy, den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    const tt = ((cx - ax) * sy - (cy - ay) * sx) / den, uu = ((cx - ax) * ry - (cy - ay) * rx) / den;
    if (tt < 0 || tt > 1 || uu < 0 || uu > 1) return null;
    return { lat: p1.lat + (p2.lat - p1.lat) * tt, lng: p1.lng + (p2.lng - p1.lng) * tt, t: tt, u: uu };
  }
  /** Abstand Punkt–Strecke (m) und Lotfußpunkt-Anteil */
  function pointSegDist(p, a, b) {
    const lat0 = p.lat, [px, py] = xy(p, lat0), [ax, ay] = xy(a, lat0), [bx, by] = xy(b, lat0);
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
    let f = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; f = Math.max(0, Math.min(1, f));
    return { d: Math.hypot(px - ax - f * dx, py - ay - f * dy), f };
  }
  /** Abstand Punkt–Linienzug [[lat,lng],…] */
  function pointLineDist(p, line) {
    if (line.length === 1) return distM(p, { lat: line[0][0], lng: line[0][1] });
    let best = Infinity;
    for (let i = 1; i < line.length; i++) {
      const r = pointSegDist(p, { lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
      if (r.d < best) best = r.d;
    }
    return best;
  }
  const lineLen = line => { let s = 0; for (let i = 1; i < line.length; i++) s += distM({ lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] }); return s; };
  /** Punkt in Ringen (gerade-ungerade über alle Ringe → Löcher funktionieren ohne Zuordnung) */
  function pointInRings(p, rings) {
    let inside = false; const x = p.lng, y = p.lat;
    for (const r of rings) {
      for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
        const yi = r[i][0], xi = r[i][1], yj = r[j][0], xj = r[j][1];
        if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  /** Douglas-Peucker (Grad-Toleranz) für [[lat,lng],…] */
  function simplify(pts, tol) {
    if (pts.length <= 4) return pts.slice();
    const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
    const stack = [[0, pts.length - 1]];
    while (stack.length) {
      const [i0, i1] = stack.pop(); let md = -1, mi = -1;
      const [ay, ax] = pts[i0], [by, bx] = pts[i1], dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      for (let i = i0 + 1; i < i1; i++) {
        const [py, px] = pts[i];
        let f = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; f = Math.max(0, Math.min(1, f));
        const d = Math.hypot(px - ax - f * dx, py - ay - f * dy);
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol && mi > 0) { keep[mi] = 1; stack.push([i0, mi], [mi, i1]); }
    }
    return pts.filter((_, i) => keep[i]);
  }
  /** Wege zu Ringen zusammensetzen (Enden verbinden); offene Reste bleiben als Linien */
  function assembleRings(lines) {
    const k = p => p[0].toFixed(7) + ',' + p[1].toFixed(7);
    const pool = lines.filter(l => l && l.length >= 2).map(l => l.slice());
    const rings = [], open = [];
    while (pool.length) {
      let cur = pool.shift(), guard = 0;
      while (k(cur[0]) !== k(cur[cur.length - 1]) && guard++ < 10000) {
        const end = k(cur[cur.length - 1]);
        let idx = pool.findIndex(l => k(l[0]) === end), rev = false;
        if (idx < 0) { idx = pool.findIndex(l => k(l[l.length - 1]) === end); rev = true; }
        if (idx < 0) break;
        const nx = pool.splice(idx, 1)[0]; if (rev) nx.reverse();
        cur = cur.concat(nx.slice(1));
      }
      (k(cur[0]) === k(cur[cur.length - 1]) && cur.length >= 4 ? rings : open).push(cur);
    }
    return { rings, open };
  }
  const bboxOf = lines => {
    let s = 90, w = 180, n = -90, e = -180;
    for (const l of lines) for (const p of l) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
    return [s, w, n, e];
  };
  const bbHit = (b, p, padDeg = 0) => p.lat >= b[0] - padDeg && p.lat <= b[2] + padDeg && p.lng >= b[1] - padDeg && p.lng <= b[3] + padDeg;
  const bbOverlap = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];

  /** Zahlen aus Tags: "4.5", "4,5 m", "13'" (Fuß), "13 ft" → m | null */
  function parseMeters(v) {
    if (v == null) return null;
    const s = String(v).trim().toLowerCase().replace(',', '.');
    let m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:m|meter|metre)?$/); if (m) return +m[1];
    m = s.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in))?$/); if (m) return +(m[1] * 0.3048 + (m[2] ? m[2] * 0.0254 : 0)).toFixed(2);
    m = s.match(/^(\d+(?:\.\d+)?)/); return m ? +m[1] : null;
  }
  const firstTag = (tg, keys) => { for (const k of keys) if (tg && tg[k] != null && tg[k] !== '') return tg[k]; return null; };
  const fmtM = v => v == null ? t('hz.unknown') : U.fmtNum(v, Math.round(v * 10) % 10 ? 1 : 0);
  const fmtLen = m => m >= 1852 ? `${U.fmtNum(m / 1852, 1)} sm` : `${Math.round(m / 10) * 10} m`;

  /* ======================= Pfad → Strecken & Proben ======================= */
  function normPath(path) {
    return (path || []).filter(p => p && isFinite(p.lat) && isFinite(p.lng)).map(p => ({ lat: +p.lat, lng: +p.lng }));
  }
  /** Proben entlang des Pfads (Abstand ~spacing m): {lat,lng,leg,d} – d = Distanz ab Pfadanfang */
  function samplePath(path, spacing) {
    const out = []; let D = 0;
    for (let k = 0; k < path.length - 1; k++) {
      const a = path[k], b = path[k + 1], L = distM(a, b), n = Math.max(1, Math.ceil(L / spacing));
      for (let i = 0; i < n; i++) { const f = i / n; out.push({ lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f, leg: k, d: D + L * f }); }
      D += L;
    }
    if (path.length) { const l = path[path.length - 1]; out.push({ lat: l.lat, lng: l.lng, leg: Math.max(0, path.length - 2), d: D }); }
    out.total = D;
    return out;
  }
  const pathTotal = path => { let s = 0; for (let i = 1; i < path.length; i++) s += distM(path[i - 1], path[i]); return s; };
  const spacingFor = total => Math.max(40, Math.min(250, total / 12000));

  /* ======================= Zellen ======================= */
  const cIdx = v => Math.floor(v / CELL + 1e-9);
  const cellKeyIJ = (i, j) => `hz:c:${(i * CELL).toFixed(1)}:${(j * CELL).toFixed(1)}`;
  const cellOf = (i, j) => ({ key: cellKeyIJ(i, j), i, j, s: +(i * CELL).toFixed(6), w: +(j * CELL).toFixed(6), n: +((i + 1) * CELL).toFixed(6), e: +((j + 1) * CELL).toFixed(6) });
  /** Zellen im Korridor um den Pfad */
  function corridorCells(path, bufM = CORRIDOR_M) {
    const map = new Map(); if (!path.length) return [];
    const samples = samplePath(path, Math.max(200, bufM));
    for (const p of samples) {
      const dLat = bufM / 110574, dLng = bufM / (111320 * Math.max(0.05, Math.cos(p.lat * D2R)));
      for (let i = cIdx(p.lat - dLat); i <= cIdx(p.lat + dLat); i++)
        for (let j = cIdx(p.lng - dLng); j <= cIdx(p.lng + dLng); j++) { const c = cellOf(i, j); map.set(c.key, c); }
    }
    return [...map.values()];
  }
  function cellsForBounds(b) {
    const s = Math.max(-90, +b[0]), w = Math.max(-180, +b[1]), n = Math.min(90, +b[2]), e = Math.min(180, +b[3]), out = [];
    if (!(n > s && e > w)) return out;
    for (let i = cIdx(s); i <= cIdx(n - 1e-9); i++) for (let j = cIdx(w); j <= cIdx(e - 1e-9); j++) out.push(cellOf(i, j));
    return out;
  }
  /** benachbarte Zellen in B×B-Blöcken (Standard 3 → max. 0,3°) zu einer Abfrage bündeln */
  function makeBatches(cells, B = 3) {
    const blocks = new Map();
    for (const c of cells) { const k = Math.floor(c.i / B) + ':' + Math.floor(c.j / B); (blocks.get(k) || blocks.set(k, []).get(k)).push(c); }
    return [...blocks.values()].map(cs => ({
      cells: cs, s: Math.min(...cs.map(c => c.s)), w: Math.min(...cs.map(c => c.w)), n: Math.max(...cs.map(c => c.n)), e: Math.max(...cs.map(c => c.e)),
    }));
  }

  /* ======================= Overpass ======================= */
  const abortErr = () => { const e = new Error('aborted'); e.name = 'AbortError'; return e; };
  const isAbort = e => e && e.name === 'AbortError';
  function makeQueue(gap) {
    let chain = Promise.resolve(), last = 0;
    return fn => {
      const p = chain.then(async () => { const w = last + gap - Date.now(); if (w > 0) await U.sleep(w); last = Date.now(); return fn(); });
      chain = p.catch(() => { }).then(() => { last = Date.now(); });
      return p;
    };
  }
  const overpassQ = makeQueue(1100);
  let goodEndpoint = 0;
  async function overpass(query, signal) {
    let lastErr;
    for (let k = 0; k < OVERPASS.length * 2; k++) {
      const idx = (goodEndpoint + k) % OVERPASS.length;
      if (k === OVERPASS.length) await U.sleep(4000);
      if (signal && signal.aborted) throw abortErr();
      try {
        const json = await overpassQ(() => {
          if (signal && signal.aborted) throw abortErr();
          return TP.net.fetchJSON(OVERPASS[idx], {
            method: 'POST', body: 'data=' + encodeURIComponent(query), timeout: 90000, signal,
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          });
        });
        if (!json || !Array.isArray(json.elements)) throw new Error('Overpass: ungültige Antwort');
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error('Overpass: ' + json.remark);
        goodEndpoint = idx; return json;
      } catch (e) { if (signal && signal.aborted) throw abortErr(); lastErr = e; }
    }
    throw lastErr || new Error('Overpass');
  }

  const WW_RE = '^(river|canal|fairway|tidal_channel|dock|lock|canal_section)$';
  const RESTR_KEYS = '^(boat|ship|motorboat|CEMT|maxdraught|maxdraft|draft|maxwidth|maxbeam|maxlength|maxheight|maxheight:physical)$';
  function cellQuery(b) {
    return `[out:json][timeout:120][bbox:${b.s},${b.w},${b.n},${b.e}];` +
      `way["waterway"~"${WW_RE}"]->.w;` +
      '(way["natural"="water"];rel["natural"="water"];way["waterway"="riverbank"];way["natural"="coastline"];)->.a;' +
      '(way["bridge"]["bridge"!="no"](around.w:0);way["bridge"]["bridge"!="no"](around.a:0);nwr["seamark:type"="bridge"];)->.br;' +
      '.br out tags geom qt;' +
      `way.w[~"${RESTR_KEYS}"~"."];out tags geom qt;` +
      '(nwr["boundary"~"^(protected_area|national_park)$"]["protect_class"!~"^(9[0-9]|1[1-9]|2[0-9])$"];nwr["leisure"="nature_reserve"];' +
      'nwr["seamark:type"~"^(restricted_area|military_area)$"];nwr["military"="danger_area"];);out tags bb qt;';
  }
  const KEEP_TAG = /^(name|name:(de|en)|ref|bridge|bridge:.*|seamark:.*|maxheight.*|maxdraught|maxdraft|draft|maxwidth|maxbeam|maxlength|CEMT|boat|ship|motorboat|waterway|opening_hours.*|boundary|protect_class|protection_title|leisure|military|description|note|access|seasonal|highway|railway|man_made|operator|vhf|VHF|phone|website|natural|layer)$/;
  const compactTags = tg => { const o = {}; for (const k in tg || {}) if (KEEP_TAG.test(k)) o[k] = String(tg[k]).slice(0, 300); return o; };
  const r6 = v => Math.round(v * 1e6) / 1e6;
  /** Overpass-Element → {id, c:'bridge'|'ww'|'area', t, g?:[[[lat,lng]…]…], b:[s,w,n,e]} | null */
  function compactElement(el) {
    const tg = el.tags || {}; const id = `${el.type}/${el.id}`;
    const isBridge = (tg.bridge && tg.bridge !== 'no') || tg['seamark:type'] === 'bridge';
    const isArea = /^(protected_area|national_park)$/.test(tg.boundary || '') || tg.leisure === 'nature_reserve' ||
      /^(restricted_area|military_area)$/.test(tg['seamark:type'] || '') || tg.military === 'danger_area';
    const c = isBridge ? 'bridge' : isArea && !el.geometry ? 'area' : tg.waterway ? 'ww' : isArea ? 'area' : null;
    if (!c) return null;
    const out = { id, c, t: compactTags(tg) };
    if (c === 'area') {
      if (el.bounds) out.b = [el.bounds.minlat, el.bounds.minlon, el.bounds.maxlat, el.bounds.maxlon];
      else if (el.lat != null) out.b = [el.lat, el.lon, el.lat, el.lon];
      else return null;
      return out;
    }
    let lines = [];
    if (el.geometry) lines = [el.geometry.filter(Boolean).map(p => [r6(p.lat), r6(p.lon)])];
    else if (el.members) lines = el.members.filter(m => m.geometry).map(m => m.geometry.filter(Boolean).map(p => [r6(p.lat), r6(p.lon)]));
    else if (el.lat != null) lines = [[[r6(el.lat), r6(el.lon)]]];
    else if (el.center) lines = [[[r6(el.center.lat), r6(el.center.lon)]]];
    lines = lines.filter(l => l.length);
    if (!lines.length) return null;
    out.g = lines; out.b = bboxOf(lines);
    return out;
  }
  function distributeToCells(elements, cells) {
    const by = {}; cells.forEach(c => (by[c.key] = []));
    const seen = new Set();
    for (const el of elements) {
      const e = compactElement(el); if (!e || seen.has(e.id)) continue; seen.add(e.id);
      for (const c of cells) if (bbOverlap(e.b, [c.s, c.w, c.n, c.e])) by[c.key].push(e);
    }
    return by;
  }

  /* ======================= Cache ======================= */
  const mem = new Map();
  async function dbGet(key) {
    if (mem.has(key)) return mem.get(key);
    let e = null; try { e = await TP.db.get('osm', key); } catch { }
    if (e) { mem.set(key, e); if (mem.size > 600) mem.delete(mem.keys().next().value); }
    return e;
  }
  async function dbPut(key, data) {
    const e = { ts: Date.now(), data }; mem.set(key, e);
    try { await TP.db.put('osm', key, e); } catch { }
    return e;
  }
  /** Overpass-Zellen laden → {entries:{key:{ts,data}}, errors, fetched, tooLarge} */
  async function loadCells(cells, { force = false, signal, cacheOnly = false, maxFetch = MAX_FETCH_CELLS, onBatch } = {}) {
    const entries = {}, need = [];
    for (const c of cells) {
      const e = await dbGet(c.key);
      if (e) entries[c.key] = e;
      if (!e || force || Date.now() - e.ts >= CELL_AGE) need.push(c);
    }
    const res = { entries, errors: [], fetched: 0, tooLarge: false };
    if (!need.length || cacheOnly || !TP.net.isOnline()) return res;
    if (maxFetch && need.length > maxFetch) { res.tooLarge = true; return res; }
    const batches = makeBatches(need); let done = 0;
    if (onBatch) onBatch(0, batches.length);
    for (const b of batches) {
      if (signal && signal.aborted) throw abortErr();
      try {
        const json = await overpass(cellQuery(b), signal);
        const by = distributeToCells(json.elements, b.cells);
        for (const c of b.cells) entries[c.key] = await dbPut(c.key, by[c.key] || []);
        res.fetched += b.cells.length;
      } catch (e) { if (signal && signal.aborted) throw abortErr(); res.errors.push(e); console.warn('hazards overpass', e); }
      done++; if (onBatch) onBatch(done, batches.length);
    }
    return res;
  }

  /** Gebietsgeometrien laden (vereinfacht) → {map:{id:{rings,open,b}}, errors} */
  async function loadGeoms(ids, { force = false, signal, cacheOnly = false, onProg } = {}) {
    const map = {}, need = [], errors = []; let oldest = Infinity;
    for (const id of ids) {
      const e = await dbGet('hz:g:' + id);
      if (e) { map[id] = e.data; oldest = Math.min(oldest, e.ts); }
      if (!e || force || Date.now() - e.ts >= GEOM_AGE) need.push(id);
    }
    if (need.length && !cacheOnly && TP.net.isOnline()) {
      const groups = []; for (let i = 0; i < need.length; i += 12) groups.push(need.slice(i, i + 12));
      let done = 0;
      for (const g of groups) {
        if (signal && signal.aborted) throw abortErr();
        const ways = g.filter(i => i.startsWith('way/')).map(i => i.slice(4)), rels = g.filter(i => i.startsWith('relation/')).map(i => i.slice(9));
        const q = '[out:json][timeout:120];(' + (ways.length ? `way(id:${ways.join(',')});` : '') + (rels.length ? `rel(id:${rels.join(',')});` : '') + ');out geom qt;';
        try {
          const json = await overpass(q, signal);
          for (const el of json.elements) {
            const id = `${el.type}/${el.id}`; let lines = [];
            if (el.geometry) lines = [el.geometry.filter(Boolean).map(p => [p.lat, p.lon])];
            else if (el.members) lines = el.members.filter(m => m.type === 'way' && m.geometry && m.role !== 'subarea' && m.role !== 'label')
              .map(m => m.geometry.filter(Boolean).map(p => [p.lat, p.lon]));
            const asm = assembleRings(lines);
            const rings = asm.rings.map(r => simplify(r, 0.00008).map(p => [r6(p[0]), r6(p[1])])).filter(r => r.length >= 4);
            const data = { rings, open: asm.open.map(l => simplify(l, 0.00008).map(p => [r6(p[0]), r6(p[1])])), b: lines.length ? bboxOf(lines) : null };
            map[id] = data; await dbPut('hz:g:' + id, data);
          }
          for (const id of g) if (!map[id]) { map[id] = { rings: [], open: [], b: null }; await dbPut('hz:g:' + id, map[id]); }
        } catch (e) { if (signal && signal.aborted) throw abortErr(); errors.push(e); console.warn('hazards geom', e); }
        done++; if (onProg) onProg(done, groups.length);
      }
    }
    return { map, errors, oldest };
  }

  /** EMODnet-Tiefenprofil a→b (1000 Werte; negativ = unter Kartennull) → {values, ts, stale} | null */
  async function depthProfile(a, b, { force = false, signal, cacheOnly = false } = {}) {
    const f = v => v.toFixed(5);
    const key = `depth:${f(a.lat)},${f(a.lng)},${f(b.lat)},${f(b.lng)}`;
    const loader = async () => {
      if (signal && signal.aborted) throw abortErr();
      const url = DEPTH_URL + encodeURIComponent(`LINESTRING(${f(a.lng)} ${f(a.lat)},${f(b.lng)} ${f(b.lat)})`);
      const j = await TP.net.fetchJSON(url, { timeout: 45000, signal });
      if (!Array.isArray(j)) throw new Error('EMODnet: ungültige Antwort');
      return j.map(v => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100));
    };
    if (cacheOnly) { const e = await dbGet(key); return e ? { values: e.data, ts: e.ts, stale: Date.now() - e.ts >= DEPTH_AGE } : null; }
    let r;
    try {
      // TP.net.cached nutzt TP.db direkt (Store 'osm')
      r = await TP.net.cached('osm', key, DEPTH_AGE, loader, { force });
    } catch (e) { if (signal && signal.aborted) throw abortErr(); throw e; }
    return r ? { values: r.data, ts: r.ts, stale: r.stale } : null;
  }

  /* ======================= opening_hours ======================= */
  const WD = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };
  const MON = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };
  const MON_RE = '(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)';
  const WD_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)';
  const EV_RE = '(?:sunrise|sunset|dawn|dusk)';
  /** Zeitausdruck → (day, loc) → Minuten ab Mitternacht | null */
  function parseTime(s) {
    s = s.trim();
    let m = s.match(/^(\d{1,2}):(\d{2})$/); if (m) { const v = +m[1] * 60 + +m[2]; return v <= 48 * 60 ? () => v : null; }
    m = s.match(new RegExp(`^\\(?(${EV_RE})(?:([+-])(\\d{1,2}):(\\d{2}))?\\)?$`));
    if (m) {
      const ev = m[1], off = m[2] ? (m[2] === '-' ? -1 : 1) * (+m[3] * 60 + +m[4]) : 0;
      return (day, loc) => {
        let d = null;
        try { const st = TP.nav.sunTimes(day, loc.lat, loc.lng); d = ev === 'sunrise' ? st.sunrise : ev === 'sunset' ? st.sunset : ev === 'dawn' ? st.dawn : st.dusk; } catch { }
        const base = d && !isNaN(d) ? d.getHours() * 60 + d.getMinutes() : (ev === 'sunrise' || ev === 'dawn' ? 360 : 1080);
        return base + off;
      };
    }
    return null;
  }
  function parseDaySel(sel) {      // "Mo-Fr,Su" → Set | 'PH' (nur Feiertage) | null (Fehler)
    const days = new Set(); let onlyHol = true;
    for (let part of sel.split(',')) {
      part = part.trim().replace(/\[[^\]]*\]/g, '');
      if (!part) continue;
      if (part === 'PH' || part === 'SH') continue;
      onlyHol = false;
      const m = part.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:\s*-\s*(Mo|Tu|We|Th|Fr|Sa|Su))?$/);
      if (!m) return null;
      const a = WD[m[1]], b = m[2] ? WD[m[2]] : a;
      for (let d = a; ; d = (d + 1) % 7) { days.add(d); if (d === b) break; }
    }
    return onlyHol ? 'PH' : days;
  }
  function parseMonthSel(sel) {     // "Apr-Oct", "Apr 15-Oct 15", "Nov-Mar,Jul" → [{a,b}] in Tag-des-Jahres-Näherung (m*31+d)
    const out = [];
    for (let part of sel.split(',')) {
      part = part.trim(); if (!part) continue;
      const m = part.match(new RegExp(`^(${MON_RE})(?:\\s*(\\d{1,2}))?(?:\\s*-\\s*(${MON_RE})?(?:\\s*(\\d{1,2}))?)?$`));
      if (!m) return null;
      const m1 = MON[m[1]], d1 = m[2] ? +m[2] : 1;
      let m2, d2;
      if (m[3] || m[4]) { m2 = m[3] ? MON[m[3]] : m1; d2 = m[4] ? +m[4] : 31; }
      else { m2 = m1; d2 = m[2] ? d1 : 31; }
      out.push({ a: m1 * 31 + d1, b: m2 * 31 + d2 });
    }
    return out;
  }
  /** Eine Regel → {months, days, times:[[startFn,endFn]], off} | 'skip' | null (Fehler) */
  function parseRule(r) {
    r = r.replace(/"[^"]*"/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r) return 'skip';
    if (/^24\/7$/i.test(r)) return { months: null, days: null, times: [[() => 0, () => 1440]], off: false };
    r = r.replace(/^\d{4}(?:\s*-\s*\d{4})?(?:\/\d+)?\s*/, '');          // Jahresangaben ignorieren
    let months = null, days = null;
    let m = r.match(new RegExp(`^(${MON_RE}(?:\\s*\\d{1,2})?(?:\\s*-\\s*${MON_RE}?(?:\\s*\\d{1,2})?)?(?:\\s*,\\s*${MON_RE}(?:\\s*\\d{1,2})?(?:\\s*-\\s*${MON_RE}?(?:\\s*\\d{1,2})?)?)*)\\s*:?\\s*`));
    if (m) { months = parseMonthSel(m[1]); if (!months) return null; r = r.slice(m[0].length); }
    m = r.match(new RegExp(`^(${WD_RE}(?:\\[[^\\]]*\\])?(?:\\s*-\\s*${WD_RE})?(?:\\s*,\\s*${WD_RE}(?:\\[[^\\]]*\\])?(?:\\s*-\\s*${WD_RE})?)*)\\s*:?\\s*`));
    if (m) { days = parseDaySel(m[1]); if (!days) return null; if (days === 'PH') return 'skip'; r = r.slice(m[0].length); }
    r = r.trim();
    let off = false;
    if (/^(off|closed)$/i.test(r)) return { months, days, times: [], off: true };
    r = r.replace(/\s+(open|unknown)$/i, '').trim();
    if (/\s+(off|closed)$/i.test(r)) { off = true; r = r.replace(/\s+(off|closed)$/i, '').trim(); }
    if (!r || /^open$/i.test(r)) return (months || days) ? { months, days, times: [[() => 0, () => 1440]], off } : null;
    const times = [];
    for (let span of r.split(',')) {
      span = span.trim(); if (!span) continue;
      const plus = /\+$/.test(span); if (plus) span = span.slice(0, -1);
      const TK = `\\(${EV_RE}[+-]\\d{1,2}:\\d{2}\\)|${EV_RE}|\\d{1,2}:\\d{2}`;   // Versatz nur in Klammern: (sunrise+00:30)
      const mm = span.match(new RegExp(`^(${TK})(?:\\s*-\\s*(${TK}))?$`));
      if (!mm) return null;
      const a = parseTime(mm[1]), b = mm[2] ? parseTime(mm[2]) : (plus ? () => 1440 : null);
      if (!a || !b) return null;
      times.push([a, b]);
    }
    return { months, days, times, off };
  }

  /**
   * opening_hours-Auswerter (gängige Formen): "24/7", "Mo-Fr 06:00-22:00; Sa,Su 08:00-20:00", "sunrise-sunset",
   * "Apr-Oct: Mo-Su 08:00-20:00; Nov-Mar off", "22:00-02:00", "PH off" (Feiertage werden ignoriert).
   * → { ok, isOpen(date) → true|false|null, nextOpen(date) → Date|null, intervals(day) }
   * loc {lat,lng} für Sonnenzeiten (Standard: Mitteleuropa).
   */
  function openingHours(str, loc) {
    loc = loc && isFinite(loc.lat) ? loc : { lat: 52, lng: 10 };
    const unknown = { ok: false, raw: str, isOpen: () => null, nextOpen: () => null, intervals: () => null };
    if (str == null || !String(str).trim()) return unknown;
    let s = String(str).trim().replace(/\s*\|\|\s*/g, ';');
    // ", " vor einem neuen Tages-/Monatsselektor nach einer Zeit → Zusatzregel
    s = s.replace(new RegExp(`(\\d|off|closed|sunset|sunrise|dusk|dawn|\\))\\s*,\\s*(?=(?:${WD_RE}|${MON_RE})\\b)`, 'g'), '$1;+');
    const rules = [];
    for (let part of s.split(';')) {
      let additional = false; part = part.trim();
      if (part.startsWith('+')) { additional = true; part = part.slice(1).trim(); }
      if (!part) continue;
      const r = parseRule(part);
      if (r === null) return unknown;
      if (r === 'skip') continue;
      r.additional = additional; rules.push(r);
    }
    if (!rules.length) return unknown;
    const matches = (r, day) => {
      if (r.days && !r.days.has(day.getDay())) return false;
      if (r.months) {
        const v = day.getMonth() * 31 + day.getDate();
        if (!r.months.some(({ a, b }) => (a <= b ? v >= a && v <= b : v >= a || v <= b))) return false;
      }
      return true;
    };
    /** Öffnungsintervalle [start,end] in Minuten für den Kalendertag (end > 1440 = über Mitternacht) */
    const intervals = day => {
      let cur = null;
      for (const r of rules) {
        if (!matches(r, day)) continue;
        const iv = r.off ? [] : r.times.map(([a, b]) => { const x = a(day, loc), y = b(day, loc); return [x, y <= x ? y + 1440 : y]; });
        cur = r.additional && cur ? cur.concat(iv) : iv;
      }
      return cur || [];
    };
    const dayStart = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
    const isOpen = date => {
      if (!(date instanceof Date) || isNaN(date)) return null;
      const d0 = dayStart(date), mins = (date - d0) / 60000;
      if (intervals(d0).some(([a, b]) => mins >= a && mins < b)) return true;
      return intervals(addDays(d0, -1)).some(([a, b]) => b > 1440 && mins + 1440 >= a && mins + 1440 < b);
    };
    const nextOpen = date => {
      if (!(date instanceof Date) || isNaN(date)) return null;
      if (isOpen(date)) return date;
      const d0 = dayStart(date); let best = null;
      for (let k = 0; k <= 8 && !best; k++) {
        const day = addDays(d0, k);
        const cand = intervals(day).map(([a]) => new Date(day.getTime() + a * 60000)).filter(c => c > date).sort((x, y) => x - y);
        for (const c of cand) if (isOpen(c)) { best = c; break; }
      }
      return best;
    };
    return { ok: true, raw: str, isOpen, nextOpen, intervals };
  }

  /* ======================= Schleusen ======================= */
  const lockHoursOf = tg => firstTag(tg || {}, ['opening_hours', 'lock:opening_hours', 'seamark:gate:opening_hours', 'opening_hours:lock', 'service_times', 'operating_times', 'seamark:lock_basin:opening_hours']);
  /** geschätzte Passierdauer (min) */
  function estimatePassMin(place) {
    const tg = (place && place.tags) || {};
    const dur = firstTag(tg, ['lock:duration', 'duration']);
    if (dur) {
      const m = String(dur).match(/^(\d{1,2}):(\d{2})$/); if (m) return +m[1] * 60 + +m[2];
      if (/^\d+$/.test(String(dur))) return +dur;
    }
    const lens = [parseMeters(firstTag(tg, ['maxlength', 'seamark:lock_basin:length']))]
      .concat(((place && place.chambers) || []).map(c => parseMeters(c.maxlength))).filter(v => v != null);
    const len = lens.length ? Math.max(...lens) : null;
    const cemt = String(tg.CEMT || '').toUpperCase();
    const lift = parseMeters(firstTag(tg, ['lock:height', 'lock:lift', 'lift', 'height_difference']));
    let m = DEF_PASS_MIN;
    if ((len != null && len >= 180) || /^(V|VI|VII)/.test(cemt)) m = 45;
    else if (len != null && len < 45) m = 20;
    if (lift != null && lift >= 10) m += 10;
    return m;
  }
  /** Wartezeit an der Schleuse bei Ankunft → {waitMin, opensAt, closed, unknown}; geöffnet → waitMin 0, opensAt null; geschlossen ohne Öffnung in 8 Tagen → closed, waitMin Infinity */
  function lockWait(lock, arrivalDate) {
    const raw = lock && (lock.openingHours != null ? lock.openingHours : lockHoursOf(lock.place && lock.place.tags));
    if (!raw) return { waitMin: 0, opensAt: null, closed: false, unknown: true };
    const ev = openingHours(raw, lock);
    const o = ev.isOpen(arrivalDate);
    if (o === null) return { waitMin: 0, opensAt: null, closed: false, unknown: true };
    if (o) return { waitMin: 0, opensAt: null, closed: false, unknown: false };
    const nx = ev.nextOpen(arrivalDate);
    if (!nx) return { waitMin: Infinity, opensAt: null, closed: true, unknown: false };
    return { waitMin: Math.max(0, Math.round((nx - arrivalDate) / 60000)), opensAt: nx, closed: false, unknown: false };
  }

  /* ======================= Bewegliche Brücken ======================= */
  const BRIDGE_PASS_MIN = 10;   // Öffnen, Durchfahrt, Schließen (Schätzung)
  /**
   * Zeitbedarf an einer beweglichen Brücke, die für den Mast geöffnet werden muss (Issue aus analyze):
   * → {passMin, waitMin, opensAt, closed, unknown} | null (keine Öffnung nötig)
   */
  function bridgeWait(issue, arrivalDate) {
    const d = issue && issue.data; if (!d || !d.movable || !d.mustOpen) return null;
    const w = lockWait({ openingHours: d.openingHours || '' }, arrivalDate);
    return Object.assign({ passMin: BRIDGE_PASS_MIN }, w);
  }

  /* ======================= Bewertung (rein, testbar) ======================= */
  const nameOf = tg => tg && (tg[`name:${TP.i18n.lang}`] || tg.name || tg['seamark:name'] || tg.ref) || null;
  const BRIDGE_MOV = /bascule|swing|lift|draw|pontoon|transporter|retractable|opening|submersible|tilt|movable|rolling|vertical/;
  /** Brücken-Eigenschaften aus Tags (mehrere Elemente einer Brücke + Wasserstraßen-maxheight) */
  function bridgeProps(tagsList, wwHeights = []) {
    let movable = null, clear = null, closed = null, open = null, hours = null, vhf = null, name = null;
    const minv = (a, b) => (b == null ? a : a == null ? b : Math.min(a, b));
    for (const tg of tagsList) {
      const bm = tg['bridge:movable'], cat = tg['seamark:bridge:category'] || '';
      if (bm && bm !== 'no') movable = movable || bm;
      else if (tg.bridge === 'movable') movable = movable || 'movable';
      else if (BRIDGE_MOV.test(cat)) movable = movable || cat.split(/[;,]/).find(c => BRIDGE_MOV.test(c)) || 'movable';
      clear = minv(clear, parseMeters(tg['seamark:bridge:clearance_height']));
      closed = minv(closed, parseMeters(tg['seamark:bridge:clearance_height_closed']));
      const o = parseMeters(tg['seamark:bridge:clearance_height_open']); if (o != null) open = open == null ? o : Math.min(open, o);
      hours = hours || firstTag(tg, ['opening_hours', 'bridge:opening_hours', 'seamark:bridge:opening_hours', 'opening_hours:bridge', 'seamark:bridge:operating_times']);
      vhf = vhf || firstTag(tg, ['seamark:radio_station:channel', 'vhf', 'VHF', 'seamark:bridge:vhf_channel']);
      name = name || nameOf(tg);
    }
    for (const h of wwHeights) clear = minv(clear, h);
    if (movable && closed == null) closed = clear;
    return { movable, clearance: movable ? closed : clear, clearanceClosed: closed, clearanceOpen: open, hours, vhf, name };
  }
  /** Brücke bewerten → {severity, key, params} | null (kein Hinweis nötig) */
  function classifyBridge(bp, airDraft) {
    const air = airDraft > 0 ? airDraft : null;
    const kind = bp.movable ? (TP.i18n.has('hz.bridge.kind.' + bp.movable) ? t('hz.bridge.kind.' + bp.movable) : bp.movable) : null;
    if (!bp.movable) {
      if (bp.clearance == null) return { severity: 'info', key: 'hz.bridge.unknown', params: {} };
      if (!air) return { severity: 'info', key: 'hz.bridge.noAir', params: { clear: fmtM(bp.clearance) + ' m' } };
      if (bp.clearance < air) return { severity: 'block', key: 'hz.bridge.fixedLow', params: { clear: fmtM(bp.clearance), air: fmtM(air) } };
      if (bp.clearance < air + BRIDGE_TIGHT_M) return { severity: 'warn', key: 'hz.bridge.fixedTight', params: { clear: fmtM(bp.clearance), air: fmtM(air) } };
      return null;
    }
    if (air && bp.clearanceClosed != null && bp.clearanceClosed >= air + BRIDGE_TIGHT_M) return { severity: 'info', key: 'hz.bridge.movableOk', params: { kind, closed: fmtM(bp.clearanceClosed) } };
    if (air && bp.clearanceOpen != null && bp.clearanceOpen < air) return { severity: 'block', key: 'hz.bridge.movableLowOpen', params: { kind, open: fmtM(bp.clearanceOpen), air: fmtM(air) } };
    return { severity: air ? 'warn' : 'info', key: 'hz.bridge.movable', params: { kind, closed: bp.clearanceClosed != null ? fmtM(bp.clearanceClosed) + ' m' : t('hz.unknown'), air: air ? fmtM(air) : '?' } };
  }

  /** Brückenquerungen: Elemente (c='bridge') × Pfadstrecken → [{leg, lat, lng, el, along}] */
  function findCrossings(path, bridges) {
    const out = [];
    const cum = [0]; for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + distM(path[k - 1], path[k]));
    for (let k = 0; k < path.length - 1; k++) {
      const a = path[k], b = path[k + 1];
      const lb = [Math.min(a.lat, b.lat) - 0.001, Math.min(a.lng, b.lng) - 0.001, Math.max(a.lat, b.lat) + 0.001, Math.max(a.lng, b.lng) + 0.001];
      for (const el of bridges) {
        if (!bbOverlap(lb, el.b)) continue;
        for (const line of el.g) {
          if (line.length === 1) {          // Seezeichen-Knoten „Brücke“
            const p = { lat: line[0][0], lng: line[0][1] }, r = pointSegDist(p, a, b);
            if (r.d < 60) out.push({ leg: k, lat: a.lat + (b.lat - a.lat) * r.f, lng: a.lng + (b.lng - a.lng) * r.f, el, along: cum[k] + r.f * (cum[k + 1] - cum[k]) });
            continue;
          }
          for (let i = 1; i < line.length; i++) {
            const x = segIntersect(a, b, { lat: line[i - 1][0], lng: line[i - 1][1] }, { lat: line[i][0], lng: line[i][1] });
            if (x) out.push({ leg: k, lat: x.lat, lng: x.lng, el, along: cum[k] + x.t * (cum[k + 1] - cum[k]) });
          }
        }
      }
    }
    out.sort((p, q) => p.along - q.along);
    // Querungen derselben Brücke (Fahrbahnen, Gleise, Seezeichen) zusammenfassen
    const groups = [];
    for (const c of out) {
      const g = groups[groups.length - 1];
      if (g && c.along - g.last <= 60) { g.items.push(c); g.last = c.along; } else groups.push({ items: [c], last: c.along });
    }
    return groups.map(g => g.items);
  }

  /** Brücken bewerten → issues + avoid */
  function evalBridges(path, elements, boat, used) {
    const bridges = elements.filter(e => e.c === 'bridge');
    const wws = elements.filter(e => e.c === 'ww' && parseMeters(firstTag(e.t, ['maxheight', 'maxheight:physical'])) != null);
    const issues = [], avoid = [];
    for (const items of findCrossings(path, bridges)) {
      const first = items[0], seenEl = new Set(), tagsList = [];
      items.forEach(c => { if (!seenEl.has(c.el.id)) { seenEl.add(c.el.id); tagsList.push(c.el.t); } });
      const hs = [];
      for (const w of wws) {
        if (!bbHit(w.b, first, 0.001)) continue;
        if (w.g.some(l => pointLineDist(first, l) < 30)) { hs.push(parseMeters(firstTag(w.t, ['maxheight', 'maxheight:physical']))); used.add(w.id); }
      }
      const bp = bridgeProps(tagsList, hs);
      const cl = classifyBridge(bp, boat.airDraft);
      if (!cl) continue;
      const main = items.find(c => c.el.g.some(l => l.length > 1)) || first;
      let text = t(cl.key, cl.params);
      if (bp.movable && cl.severity !== 'block') text += ' ' + (bp.hours ? t('hz.bridge.hours', { h: bp.hours }) : t('hz.bridge.noHours'));
      if (bp.vhf) text += ' ' + t('hz.bridge.vhf', { ch: bp.vhf });
      const issue = {
        id: 'bridge:' + main.el.id, type: 'bridge', severity: cl.severity, legIndex: first.leg, lat: r6(first.lat), lng: r6(first.lng),
        title: bp.name ? t('hz.bridge.title', { name: bp.name }) : t('hz.bridge.titleAnon'), text,
        data: { clearance: bp.clearance, clearanceClosed: bp.clearanceClosed, clearanceOpen: bp.clearanceOpen, movable: bp.movable, mustOpen: cl.key === 'hz.bridge.movable', openingHours: bp.hours, vhf: bp.vhf, osm: [...seenEl], airDraft: boat.airDraft || null },
      };
      issues.push(issue);
      if (cl.severity === 'block') {
        // Kreis über die ganze Brücke (breite Flüsse), mind. 60 m, höchstens 1,5 km
        const line = main.el.g.find(l => l.length > 1);
        let c = { lat: first.lat, lng: first.lng }, r = 60;
        if (line) {
          const mid = line[Math.floor(line.length / 2)], L = lineLen(line);
          if (L > 120) { c = { lat: (line[0][0] + line[line.length - 1][0] + 2 * mid[0]) / 4, lng: (line[0][1] + line[line.length - 1][1] + 2 * mid[1]) / 4 }; r = Math.min(1500, Math.max(60, L / 2 + 30, distM(c, first) + 60)); }
        }
        issue.avoid = { lat: r6(c.lat), lng: r6(c.lng), radiusM: Math.round(r) };
        avoid.push(issue.avoid);
      }
    }
    return { issues, avoid };
  }

  /** Wasserstraßen, denen die Route folgt → Befahrbarkeits-Einschränkungen */
  function evalNavigability(samples, elements, boat, used, spacing) {
    const issues = [], avoid = [];
    const wws = elements.filter(e => e.c === 'ww');
    for (const w of wws) {
      const tg = w.t;
      const hit = [];
      for (const s of samples) { if (!bbHit(w.b, s, 0.0006)) continue; if (w.g.some(l => pointLineDist(s, l) < 40)) hit.push(s); }
      if (hit.length < 3) continue;
      const wl = w.g.reduce((a, l) => a + lineLen(l), 0), along = hit.length * spacing;
      if (along < Math.min(150, 0.6 * wl)) continue;
      const probs = [];   // [severity, key, params]
      const lv = v => String(v || '').toLowerCase();
      if (lv(tg.boat) === 'no' || lv(tg.boat) === 'private') probs.push(['block', 'hz.nav.boatNo', {}]);
      if (lv(tg.motorboat) === 'no') probs.push(['warn', 'hz.nav.motorboatNo', {}]);
      if (lv(tg.ship) === 'no') probs.push([boat.length > 20 ? 'warn' : 'info', 'hz.nav.shipNo', {}]);
      const md = parseMeters(firstTag(tg, ['maxdraught', 'maxdraft', 'draft']));
      if (md != null && boat.draft > 0) {
        if (boat.draft > md) probs.push(['block', 'hz.nav.draft', { max: fmtM(md), v: fmtM(boat.draft) }]);
        else if (boat.draft > md - 0.2) probs.push(['warn', 'hz.nav.draftTight', { max: fmtM(md), v: fmtM(boat.draft) }]);
      }
      const mw = parseMeters(firstTag(tg, ['maxwidth', 'maxbeam']));
      if (mw != null && boat.beam > 0 && boat.beam > mw) probs.push(['block', 'hz.nav.width', { max: fmtM(mw), v: fmtM(boat.beam) }]);
      const ml = parseMeters(tg.maxlength);
      if (ml != null && boat.length > 0 && boat.length > ml) probs.push(['block', 'hz.nav.length', { max: fmtM(ml), v: fmtM(boat.length) }]);
      const mh = parseMeters(firstTag(tg, ['maxheight', 'maxheight:physical']));
      if (mh != null && boat.airDraft > 0 && boat.airDraft > mh && !used.has(w.id)) probs.push(['block', 'hz.nav.height', { max: fmtM(mh), v: fmtM(boat.airDraft) }]);
      if (tg.CEMT != null) {
        const c = String(tg.CEMT).toUpperCase().replace(/\s/g, ''), spec = CEMT[c];
        if (spec && boat.draft > spec.d) probs.push(['warn', 'hz.nav.cemt', { c: tg.CEMT, d: fmtM(spec.d), v: fmtM(boat.draft) }]);
      }
      if (!probs.length) continue;
      const rank = { block: 3, warn: 2, info: 1 };
      probs.sort((a, b) => rank[b[0]] - rank[a[0]]);
      const mid = hit[Math.floor(hit.length / 2)], name = nameOf(tg);
      const issue = {
        id: 'nav:' + w.id, type: 'navigability', severity: probs[0][0], legIndex: hit[0].leg, lat: r6(mid.lat), lng: r6(mid.lng),
        title: name ? t('hz.nav.title', { name }) : t('hz.nav.titleAnon'),
        text: probs.map(p => t(p[1], p[2])).join(' '),
        data: { osm: w.id, waterway: tg.waterway, tags: tg, lengthM: Math.round(along), problems: probs.map(p => ({ severity: p[0], key: p[1] })) },
        geometry: { type: 'lines', coords: w.g },
      };
      if (issue.severity === 'block') { issue.avoid = { lat: r6(mid.lat), lng: r6(mid.lng), radiusM: 80 }; avoid.push(issue.avoid); }
      issues.push(issue);
    }
    return { issues, avoid };
  }

  /** Gebietsart → {type, severity} | null */
  function areaKind(tg) {
    const st = tg['seamark:type'] || '', cat = tg['seamark:restricted_area:category'] || '';
    if (st === 'military_area' || tg.military === 'danger_area' || /military|firing/.test(cat)) return { type: 'military', severity: 'warn' };
    if (st === 'restricted_area') return { type: 'restricted', severity: 'warn' };
    if (tg.boundary === 'national_park' || tg.leisure === 'nature_reserve') return { type: 'protected', severity: 'warn' };
    if (tg.boundary === 'protected_area') {
      const pc = String(tg.protect_class || '').toLowerCase();
      if (/^(9\d|1[1-9]|2\d)$/.test(pc)) return null;
      return { type: 'protected', severity: /^(1a|1b|1|2|3|4)$/.test(pc) ? 'warn' : 'info' };
    }
    return null;
  }
  function areaText(tg, insideM) {
    const parts = [t('hz.area.through', { len: fmtLen(insideM) })];
    const tr = (pfx, v) => String(v).split(/[;,]/).map(x => x.trim()).filter(Boolean).map(x => (TP.i18n.has(pfx + x) ? t(pfx + x) : x.replace(/_/g, ' '))).join(', ');
    if (tg['seamark:restricted_area:restriction']) parts.push(t('hz.area.restriction', { r: tr('hz.restr.', tg['seamark:restricted_area:restriction']) }));
    const cat = tg['seamark:restricted_area:category'] || tg['seamark:military_area:category'];
    if (cat) parts.push(t('hz.area.category', { c: tr('hz.cat.', cat) }));
    else if (tg.boundary === 'national_park') parts.push(t('hz.area.category', { c: t('hz.prot.np') }));
    else if (tg.leisure === 'nature_reserve') parts.push(t('hz.area.category', { c: t('hz.prot.nr') }));
    else if (tg.protection_title) parts.push(t('hz.area.category', { c: tg.protection_title }));
    else if (tg.protect_class) parts.push(t('hz.area.category', { c: t('hz.prot.class', { c: tg.protect_class }) }));
    const per = firstTag(tg, ['seamark:restricted_area:period', 'seasonal', 'opening_hours', 'seamark:period']);
    if (per) parts.push(t('hz.area.period', { p: per }));
    const info = firstTag(tg, ['seamark:information', 'seamark:restricted_area:information', 'description', 'note']);
    if (info) parts.push(info);
    parts.push(t('hz.area.check'));
    return parts.join(' ');
  }
  /** Gebiete: Proben in Polygonen */
  function evalAreas(samples, areas, geoms, spacing) {
    const issues = [];
    for (const a of areas) {
      const kind = areaKind(a.t); if (!kind) continue;
      const g = geoms[a.id]; if (!g || !g.rings || !g.rings.length) continue;
      const bb = g.b || a.b;
      const inside = samples.filter(s => bbHit(bb, s) && pointInRings(s, g.rings));
      if (!inside.length) continue;
      const legs = [...new Set(inside.map(s => s.leg))];
      const insideM = inside.length * spacing, name = nameOf(a.t);
      const tkey = kind.type === 'military' ? 'hz.area.titleMilitary' : kind.type === 'restricted' ? 'hz.area.titleRestricted' : 'hz.area.titleProtected';
      const ringsDraw = g.rings.map(r => simplify(r, 0.0004)).filter(r => r.length >= 4);
      issues.push({
        id: 'area:' + a.id, type: kind.type, severity: kind.severity, legIndex: inside[0].leg, lat: r6(inside[0].lat), lng: r6(inside[0].lng),
        title: t(tkey, { name: name || '' }).trim(), text: areaText(a.t, insideM),
        data: { osm: a.id, legs, insideM: Math.round(insideM), tags: a.t },
        geometry: { type: 'polygon', rings: ringsDraw },
      });
    }
    return issues;
  }

  /**
   * Tiefenprofile bewerten. profiles: [{leg, a, b, values:[…]|null, skipA, skipB}] (values: Höhe, negativ = Wassertiefe).
   * Werte > +2 m gelten als Land; nur Abschnitte mit „Meeresumgebung“ (≥ 50 % Werte < 0 im 1-km-Fenster) werden bewertet.
   * → {issues, minDepth, any}
   */
  /**
   * Binnengewässer erkennen: Punkt nahe einer Kanal-/Fluss-Linie aus OSM (≤ 250 m). Dort gibt es keine brauchbare
   * Bathymetrie (EMODnet deckt nur das Meer ab; in Kanälen liefert das Modell Geländehöhen oder Phantasietiefen).
   */
  function inlandTester(elements) {
    const ww = (elements || []).filter(e => e.c === 'ww' && e.g && /^(canal|river|dock|lock)$/.test((e.t && e.t.waterway) || ''));
    if (!ww.length) return null;
    return p => ww.some(e => bbHit(e.b, p, 0.004) && e.g.some(line => pointLineDist(p, line) <= 250));
  }
  function evalDepth(profiles, boat, inland) {
    const need = (boat.draft > 0 ? boat.draft : 0) + (boat.depthMargin != null && isFinite(boat.depthMargin) ? +boat.depthMargin : 1.0);
    const pts = []; let any = false;
    for (const pr of profiles) {
      const v = pr.values; if (!v || !v.length) continue;
      const L = distM(pr.a, pr.b), n = v.length, step = n > 1 ? L / (n - 1) : 0;
      const win = Math.max(2, Math.round(500 / Math.max(1, step)));
      const sea = v.map(x => (x != null && x < 0 ? 1 : 0)), valid = v.map(x => (x != null ? 1 : 0));
      const cs = [0], cv = [0]; for (let i = 0; i < n; i++) { cs.push(cs[i] + sea[i]); cv.push(cv[i] + valid[i]); }
      for (let i = 0; i < n; i++) {
        const x = v[i]; if (x == null) continue;
        const along = i * step; if (along < (pr.skipA || 0) || L - along < (pr.skipB || 0)) continue;
        if (inland) { const f0 = n > 1 ? i / (n - 1) : 0; if (inland({ lat: pr.a.lat + (pr.b.lat - pr.a.lat) * f0, lng: pr.a.lng + (pr.b.lng - pr.a.lng) * f0 })) { pts.push(null); continue; } }
        const lo = Math.max(0, i - win), hi = Math.min(n, i + win + 1), nv = cv[hi] - cv[lo];
        if (!nv || (cs[hi] - cs[lo]) / nv < 0.5 || x > 2) { pts.push(null); continue; }
        any = true;
        const f = n > 1 ? i / (n - 1) : 0;
        pts.push({ leg: pr.leg, lat: pr.a.lat + (pr.b.lat - pr.a.lat) * f, lng: pr.a.lng + (pr.b.lng - pr.a.lng) * f, depth: -x, step });
      }
      pts.push(null);   // Profilgrenze
    }
    let minDepth = null;
    for (const p of pts) if (p && (!minDepth || p.depth < minDepth.depth)) minDepth = { legIndex: p.leg, depth: +p.depth.toFixed(1), lat: r6(p.lat), lng: r6(p.lng) };
    // flache Strecken (≥ 2 aufeinanderfolgende Proben), Lücken < 1 km zusammenfassen
    const stretches = []; let cur = null, gap = 0;
    for (const p of pts) {
      const shallow = p && p.depth < need;
      if (shallow) {
        if (cur && gap < 1000) { cur.pts.push(p); gap = 0; } else { cur = { pts: [p] }; stretches.push(cur); gap = 0; }
      } else if (cur) { gap += p ? p.step : 1e9; if (gap >= 1000) cur = null; }
    }
    const issues = [];
    for (const s of stretches) {
      if (s.pts.length < 2) continue;
      const m = s.pts.reduce((a, b) => (b.depth < a.depth ? b : a));
      const len = s.pts.reduce((a, b) => a + b.step, 0);
      const dry = m.depth <= 0;
      issues.push({
        id: `depth:${m.leg}:${m.lat.toFixed(4)},${m.lng.toFixed(4)}`, type: 'depth', severity: 'warn', legIndex: m.leg, lat: r6(m.lat), lng: r6(m.lng),
        title: dry ? t('hz.depth.titleDry') : t('hz.depth.title', { d: U.fmtNum(m.depth, 1) }),
        text: (dry ? t('hz.depth.textDry', { d: U.fmtNum(-m.depth, 1), len: fmtLen(len) })
          : t('hz.depth.text', { d: U.fmtNum(m.depth, 1), len: fmtLen(len), draft: U.fmtNum(boat.draft || 0, 1), margin: U.fmtNum(need - (boat.draft || 0), 1), need: U.fmtNum(need, 1) }))
          + ' ' + t('hz.depth.coarse'),
        data: { depth: +m.depth.toFixed(1), required: +need.toFixed(2), lengthM: Math.round(len), source: 'EMODnet Bathymetry DTM' },
      });
    }
    issues.sort((a, b) => a.data.depth - b.data.depth);
    return { issues: issues.slice(0, 25), minDepth, any };
  }

  /** Schleusen nahe der Route → locks[] und Info-Issues */
  function evalLocks(path, places) {
    const locks = [], issues = [], seen = new Set();
    for (const p of places || []) {
      if (p.kind !== 'lock' || seen.has(p.id)) continue;
      let best = Infinity, leg = -1;
      for (let k = 0; k < path.length - 1; k++) {
        const a = path[k], b = path[k + 1];
        const lb = [Math.min(a.lat, b.lat) - 0.005, Math.min(a.lng, b.lng) - 0.008, Math.max(a.lat, b.lat) + 0.005, Math.max(a.lng, b.lng) + 0.008];
        if (!bbHit(lb, p)) continue;
        const d = pointSegDist(p, a, b).d; if (d < best) { best = d; leg = k; }
      }
      if (best > LOCK_NEAR_M) continue;
      seen.add(p.id);
      const name = (TP.osm && TP.osm.displayName) ? TP.osm.displayName(p) : p.name;
      const hours = lockHoursOf(p.tags);
      const passMin = estimatePassMin(p);
      const lock = { legIndex: leg, lat: p.lat, lng: p.lng, name: name || null, place: p, passMin, openingHours: hours || null, distM: Math.round(best) };
      locks.push(lock);
      let txt = t('hz.lock.pass', { min: passMin }) + ' ';
      if (!hours) txt += t('hz.lock.noHours');
      else txt += openingHours(hours, p).ok ? t('hz.lock.hours', { h: hours }) : t('hz.lock.hoursUnknown', { h: hours });
      issues.push({
        id: 'lock:' + p.id, type: 'lock', severity: 'info', legIndex: leg, lat: p.lat, lng: p.lng,
        title: t('hz.lock.title', { name: name || t('hz.unnamed') }), text: txt, data: { passMin, openingHours: hours || null, osm: p.id },
      });
    }
    // in Fahrtrichtung sortieren
    const order = l => l.legIndex * 1e6 + distM(path[l.legIndex], l);
    locks.sort((a, b) => order(a) - order(b));
    return { locks, issues };
  }

  /** Kleine Gewässer (Bach/Graben) aus zwischengespeicherten Wasser-Vektorkacheln (nur Cache, z14/z13) */
  async function evalSmallWaterways(samples, spacing, signal) {
    if (!TP.routing || !TP.routing.getTile) return [];
    const RI = TP.routing._ || {}, lng2n = RI.lng2n, lat2n = RI.lat2n; if (!lng2n) return [];
    const tileCache = new Map(); const flags = [];
    for (let i = 0; i < samples.length; i++) {
      if (signal && signal.aborted) throw abortErr();
      const s = samples[i]; let res = null;
      for (const z of [14, 13]) {
        const n = 2 ** z, fx = lng2n(s.lng) * n, fy = lat2n(s.lat) * n, x = Math.floor(fx), y = Math.floor(fy), key = `${z}/${x}/${y}`;
        let d = tileCache.get(key);
        if (d === undefined) { try { d = await TP.routing.getTile(z, x, y, { noNet: true }); } catch { d = null; } tileCache.set(key, d); }
        if (!d) continue;
        const L = d.waterway; if (!L) { res = null; break; }
        const ext = L.extent || 4096, mPerU = 40075016.686 * Math.cos(s.lat * D2R) / n / ext;
        const px = (fx - x) * ext, py = (fy - y) * ext;
        let small = Infinity, big = Infinity, cls = null;
        for (const f of L.features) {
          if (f.type !== 2) continue;
          const c = f.properties && f.properties.class; const isSmall = /^(stream|ditch|drain)$/.test(c), isBig = /^(river|canal)$/.test(c);
          if (!isSmall && !isBig) continue;
          for (const line of f.geometry) for (let k = 1; k < line.length; k++) {
            const ax = line[k - 1][0], ay = line[k - 1][1], dx = line[k][0] - ax, dy = line[k][1] - ay, L2 = dx * dx + dy * dy;
            let q = L2 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0; q = Math.max(0, Math.min(1, q));
            const dd = Math.hypot(px - ax - q * dx, py - ay - q * dy) * mPerU;
            if (isSmall && dd < small) { small = dd; cls = c; } if (isBig && dd < big) big = dd;
          }
        }
        res = small < 20 && big > 60 ? cls : null; break;
      }
      flags.push(res);
      if (i % 500 === 499) await U.sleep(0);
    }
    const issues = []; let run = [];
    const flush = () => {
      if (run.length * spacing >= 300) {
        const mid = samples[run[Math.floor(run.length / 2)]], cls = flags[run[0]];
        issues.push({
          id: `small:${mid.lat.toFixed(4)},${mid.lng.toFixed(4)}`, type: 'navigability', severity: 'warn', legIndex: samples[run[0]].leg, lat: r6(mid.lat), lng: r6(mid.lng),
          title: t('hz.nav.titleAnon'), text: t('hz.nav.small', { cls: t('hz.nav.cls.' + cls) }), data: { class: cls, lengthM: Math.round(run.length * spacing), source: 'OpenMapTiles' },
        });
      }
      run = [];
    };
    flags.forEach((f, i) => { if (f) run.push(i); else flush(); }); flush();
    return issues;
  }

  /* ======================= Hauptfunktion ======================= */
  const normBoat = b => {
    b = b || {}; const n = v => (isFinite(+v) && +v > 0 ? +v : 0);
    return { draft: n(b.draft), airDraft: n(b.airDraft), beam: n(b.beam), length: n(b.length), depthMargin: b.depthMargin != null && isFinite(+b.depthMargin) && +b.depthMargin >= 0 ? +b.depthMargin : 1.0 };
  };
  const SEV = { block: 0, warn: 1, info: 2 };

  /**
   * Route prüfen. path: [{lat,lng}…] (Strecke k = path[k]→path[k+1]); boat: {draft, airDraft, beam, length, depthMargin}
   * opts: {signal, onProgress(fraction, text), force}
   */
  async function analyze(path, boat, { signal, onProgress, force = false } = {}) {
    path = normPath(path); boat = normBoat(boat);
    const prog = (f, txt) => { try { onProgress && onProgress(Math.max(0, Math.min(1, f)), txt); } catch { } };
    const online = TP.net.isOnline(), errors = [];
    const result = { issues: [], locks: [], minDepth: null, avoid: [], ts: Date.now(), stale: false, offline: !online, errors };
    if (path.length < 2) { prog(1, t('hz.prog.done')); return result; }
    if (!online) errors.push(t('hz.err.offline'));
    let oldest = Infinity;
    const total = pathTotal(path), spacing = spacingFor(total), samples = samplePath(path, spacing);

    // 1) Overpass-Korridorzellen: Brücken, Wasserstraßen, Gebiete
    const cells = corridorCells(path);
    prog(0.01, t('hz.prog.cells', { n: 0, total: cells.length }));
    let cr = await loadCells(cells, { force, signal, onBatch: (d, n) => prog(0.45 * (n ? d / n : 1), t('hz.prog.cells', { n: d, total: n })) });
    if (cr.tooLarge) { errors.push(t('hz.err.tooLarge')); }
    if (cr.errors.length) errors.push(t('hz.err.overpass'));
    const byId = new Map(); let missing = 0;
    for (const c of cells) {
      const e = cr.entries[c.key];
      if (!e) { missing++; continue; }
      oldest = Math.min(oldest, e.ts); if (Date.now() - e.ts >= CELL_AGE) result.stale = true;
      for (const el of e.data) if (!byId.has(el.id)) byId.set(el.id, el);
    }
    if (missing) { result.stale = true; if (!cr.errors.length && !cr.tooLarge) errors.push(t('hz.err.missing')); }
    const elements = [...byId.values()];
    if (signal && signal.aborted) throw abortErr();

    const used = new Set();
    const br = evalBridges(path, elements, boat, used);
    const nv = evalNavigability(samples, elements, boat, used, spacing);

    // 2) Gebietsgeometrien (nur Gebiete, deren Rahmen die Route berührt)
    const areas = elements.filter(e => e.c === 'area' && !e.id.startsWith('node/') && areaKind(e.t) && samples.some(s => bbHit(e.b, s)));
    prog(0.47, t('hz.prog.areas', { n: 0, total: areas.length }));
    const gr = await loadGeoms(areas.map(a => a.id), { force, signal, onProg: (d, n) => prog(0.47 + 0.13 * d / n, t('hz.prog.areas', { n: d, total: n })) });
    if (gr.errors.length && !cr.errors.length) errors.push(t('hz.err.overpass'));
    if (areas.some(a => !gr.map[a.id])) result.stale = true;
    oldest = Math.min(oldest, gr.oldest);
    const ar = evalAreas(samples, areas, gr.map, spacing);

    // 3) Schleusen (TP.osm)
    prog(0.6, t('hz.prog.locks'));
    let lk = { locks: [], issues: [] };
    if (TP.osm && TP.osm.loadBounds) {
      try {
        const oc = new Map();
        for (const s of samplePath(path, 2000)) {
          for (const dl of [-0.003, 0.003]) for (const dg of [-0.005, 0.005]) {
            const c = TP.osm.cellsForBounds([s.lat + dl, s.lng + dg, s.lat + dl + 1e-6, s.lng + dg + 1e-6])[0];
            if (c) oc.set(c.key, c);
          }
        }
        const places = [];
        for (const b of TP.osm.makeBatches([...oc.values()])) {
          if (signal && signal.aborted) throw abortErr();
          const r = await TP.osm.loadBounds([b.s, b.w, b.n, b.e], { force, signal });
          places.push(...r);
          if (r.errors && r.errors.length && !errors.includes(t('hz.err.locks'))) errors.push(t('hz.err.locks'));
          if (r.oldest) oldest = Math.min(oldest, r.oldest);
          if (r.stale || (r.stale == null && r.oldest && Date.now() - r.oldest >= (TP.osm.MAX_AGE || 7 * DAY))) result.stale = true;
          if (r.missing) result.stale = true;
        }
        lk = evalLocks(path, places);
      } catch (e) { if (isAbort(e) || (signal && signal.aborted)) throw abortErr(); console.warn('hazards locks', e); errors.push(t('hz.err.locks')); }
    }

    // 4) Kleine Gewässer (Cache der Routing-Kacheln)
    prog(0.68, t('hz.prog.small'));
    let sm = [];
    try { sm = await evalSmallWaterways(samples, spacing, signal); } catch (e) { if (signal && signal.aborted) throw abortErr(); console.warn('hazards small', e); }

    // 5) Wassertiefe (EMODnet)
    const chunks = [];
    for (let k = 0; k < path.length - 1; k++) {
      const a = path[k], b = path[k + 1], nm = distM(a, b) / 1852, n = Math.max(1, Math.ceil(nm / DEPTH_CHUNK_NM));
      for (let i = 0; i < n; i++) {
        const p = { lat: a.lat + (b.lat - a.lat) * i / n, lng: a.lng + (b.lng - a.lng) * i / n }, q = { lat: a.lat + (b.lat - a.lat) * (i + 1) / n, lng: a.lng + (b.lng - a.lng) * (i + 1) / n };
        if (distM(p, q) < 5) continue;
        chunks.push({ leg: k, a: p, b: q, skipA: k === 0 && i === 0 ? 300 : 0, skipB: k === path.length - 2 && i === n - 1 ? 300 : 0 });
      }
    }
    let dn = 0, depthErr = false; prog(0.7, t('hz.prog.depth', { n: 0, total: chunks.length }));
    let ci = 0;
    const worker = async () => {
      while (ci < chunks.length) {
        const c = chunks[ci++];
        if (signal && signal.aborted) throw abortErr();
        try {
          const r = await depthProfile(c.a, c.b, { force, signal, cacheOnly: !online });
          if (r) { c.values = r.values; oldest = Math.min(oldest, r.ts); if (r.stale) result.stale = true; } else result.stale = true;
        } catch (e) { if (signal && signal.aborted) throw abortErr(); depthErr = true; }
        dn++; prog(0.7 + 0.29 * dn / chunks.length, t('hz.prog.depth', { n: dn, total: chunks.length }));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (depthErr) errors.push(t('hz.err.depth'));
    const dr = evalDepth(chunks, boat, inlandTester(elements));
    result.minDepth = dr.minDepth;
    result.depthAvailable = dr.any;

    // Zusammenführen
    const issues = [].concat(br.issues, nv.issues, ar, lk.issues, sm, dr.issues);
    issues.sort((a, b) => a.legIndex - b.legIndex || SEV[a.severity] - SEV[b.severity]);
    result.issues = issues;
    result.locks = lk.locks;
    result.avoid = br.avoid.concat(nv.avoid);
    result.ts = isFinite(oldest) ? oldest : Date.now();
    prog(1, t('hz.prog.done'));
    return result;
  }

  /* ======================= Kartenebene ======================= */
  const GLYPH = {
    bridge: '<path d="M2 9h20M4 9v9M20 9v9M4 13a8 6 0 0 1 16 0"/>',
    depth: '<path d="M12 3v14M7 12l5 5 5-5M4 21h16"/>',
    lock: '<path d="M7 3v18M17 3v18"/><path d="M2 8.5h5M7 13.5h10M17 17.5h5" stroke-width="2.6"/>',
    navigability: '<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>',
    restricted: '<circle cx="12" cy="12" r="9"/><path d="M7 12h10"/>',
    protected: '<path d="M12 21c-5-3-8-7-8-12a8 8 0 0 1 16 0c0 5-3 9-8 12z"/><path d="M12 8v8M9 11l3-3 3 3"/>',
    military: '<path d="M12 3l9 16H3z"/><path d="M12 10v4M12 17v.5"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[k] || GLYPH.navigability}</svg>`;
  const AREA_STYLE = {
    restricted: { color: '#c62828', fillColor: '#c62828' }, military: { color: '#8e24aa', fillColor: '#8e24aa' }, protected: { color: '#2e7d32', fillColor: '#43a047' },
  };
  function markerIcon(issue) {
    let label = '';
    if (issue.type === 'bridge') { const c = issue.data && (issue.data.movable ? issue.data.clearanceClosed : issue.data.clearance); label = c != null ? `${fmtM(c)} m` : (issue.data && issue.data.movable ? '⇅' : '?'); }
    if (issue.type === 'depth') label = `${fmtM(issue.data.depth)} m`;
    const html = `<div class="hz-ic hz-ic-${issue.type} hz-sev-${issue.severity}">${svg(issue.type)}</div>` + (label ? `<span class="hz-lbl hz-sev-${issue.severity}">${U.esc(label)}</span>` : '');
    return L.divIcon({ className: 'hz-marker', iconSize: [24, 24], iconAnchor: [12, 12], popupAnchor: [0, -10], html });
  }
  function popupHtml(issue) {
    return `<div class="hz-popup"><div class="hz-pop-kind"><span class="hz-ic hz-ic-${issue.type} hz-sev-${issue.severity} hz-ic-sm">${svg(issue.type)}</span>` +
      `${U.esc(t('hz.type.' + issue.type))} · <span class="hz-sev-txt hz-sev-${issue.severity}">${U.esc(t('hz.sev.' + issue.severity))}</span></div>` +
      `<b class="hz-pop-title">${U.esc(issue.title)}</b><p class="hz-pop-text">${U.esc(issue.text)}</p>` +
      `<div class="hz-pop-meta">${U.esc(t('hz.pop.leg', { n: issue.legIndex + 1 }))} · ${U.esc(TP.nav.fmtLatLng(issue))}</div></div>`;
  }
  /** Kartenebene: Marker für Probleme, Flächen für Gebiete → {layer, set(result|null), destroy()} */
  function createLayer(map) {
    const layer = L.layerGroup();
    const pane = map.getPane && map.getPane('osmPane') ? 'osmPane' : 'markerPane';
    let cur = null, dead = false;
    const render = () => {
      if (dead) return;
      layer.clearLayers(); if (!cur) return;
      for (const is of cur.issues || []) {
        if (is.geometry && is.geometry.type === 'polygon' && is.geometry.rings && is.geometry.rings.length) {
          const st = AREA_STYLE[is.type] || AREA_STYLE.restricted;
          const poly = L.polygon(is.geometry.rings, Object.assign({ weight: 1.5, opacity: 0.8, fillOpacity: 0.08, dashArray: '6 4', interactive: true, className: 'hz-area' }, st));
          poly.bindPopup(() => popupHtml(is), { className: 'hz-leaflet-popup', maxWidth: 320 });
          layer.addLayer(poly);
        } else if (is.geometry && is.geometry.type === 'lines' && is.severity !== 'info') {
          layer.addLayer(L.polyline(is.geometry.coords, { color: is.severity === 'block' ? '#c62828' : '#ef6c00', weight: 5, opacity: 0.45, interactive: false }));
        }
        const m = L.marker([is.lat, is.lng], { icon: markerIcon(is), pane, title: is.title, keyboard: true, zIndexOffset: (3 - SEV[is.severity]) * 100 + 50 });
        m.bindPopup(() => popupHtml(is), { className: 'hz-leaflet-popup', maxWidth: 320 });
        m.issue = is; layer.addLayer(m);
      }
    };
    const onLang = () => render();
    TP.on('lang', onLang);
    return {
      layer,
      set(result) { cur = result || null; render(); },
      destroy() { dead = true; layer.clearLayers(); if (map.hasLayer(layer)) map.removeLayer(layer); },
    };
  }

  /* ======================= Offline-Vorrat, Statistik ======================= */
  function estimateCells(boundsList) {
    const s = new Set(); (boundsList || []).forEach(b => cellsForBounds(Array.isArray(b) ? b : [b.south, b.west, b.north, b.east]).forEach(c => s.add(c.key))); return s.size;
  }
  /** Overpass-Zellen (+ Gebietsgrenzen) für Gebiete vorab laden → {cells, fetched, areas, errors} (Tiefen werden je Route bei analyze() gespeichert) */
  async function downloadArea(boundsList, { onProgress, signal, force = false } = {}) {
    const map = new Map();
    (boundsList || []).forEach(b => cellsForBounds(Array.isArray(b) ? b : [b.south, b.west, b.north, b.east]).forEach(c => map.set(c.key, c)));
    const cells = [...map.values()];
    const prog = (f, txt) => { try { onProgress && onProgress(Math.max(0, Math.min(1, f)), txt); } catch { } };
    prog(0, t('hz.prog.cells', { n: 0, total: cells.length }));
    let r;
    try { r = await loadCells(cells, { force, signal, maxFetch: 0, onBatch: (d, n) => prog(0.8 * (n ? d / n : 1), t('hz.prog.cells', { n: d, total: n })) }); }
    catch (e) { if (isAbort(e)) return { cells: 0, fetched: 0, areas: 0, errors: 1, aborted: true }; throw e; }
    const ids = new Set();
    Object.values(r.entries).forEach(e => e.data.forEach(el => { if (el.c === 'area' && !el.id.startsWith('node/') && areaKind(el.t)) ids.add(el.id); }));
    let g = { errors: [] };
    try { g = await loadGeoms([...ids].slice(0, 300), { force, signal, onProg: (d, n) => prog(0.8 + 0.2 * d / n, t('hz.prog.areas', { n: d, total: n })) }); }
    catch (e) { if (!isAbort(e)) throw e; }
    prog(1, t('hz.prog.done'));
    return { cells: Object.keys(r.entries).length, fetched: r.fetched, areas: ids.size, errors: r.errors.length + g.errors.length };
  }
  async function stats() {
    const c = p => TP.db.countPrefix('osm', p).catch(() => 0);
    return { cells: await c('hz:c:'), areas: await c('hz:g:'), depth: await c('depth:') };
  }
  async function clear() {
    mem.clear();
    await Promise.all(['hz:', 'depth:'].map(p => TP.db.deletePrefix('osm', p).catch(() => { })));
  }

  TP.hazards = {
    CELL, CELL_AGE, GEOM_AGE, DEPTH_AGE, DEF_PASS_MIN,
    analyze, lockWait, bridgeWait, BRIDGE_PASS_MIN, openingHours, createLayer, downloadArea, estimateCells, stats, clear,
    // intern / für Tests
    _: {
      parseMeters, segIntersect, pointSegDist, pointInRings, simplify, assembleRings, samplePath, corridorCells, cellsForBounds, makeBatches,
      compactElement, distributeToCells, cellQuery, bridgeProps, classifyBridge, findCrossings, evalBridges, evalNavigability, areaKind,
      evalAreas, evalDepth, inlandTester, evalLocks, estimatePassMin, normBoat, depthProfile, loadCells, loadGeoms, distM,
    },
  };
})(window.TP);
