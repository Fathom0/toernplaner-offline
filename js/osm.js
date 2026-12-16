/* Törnplaner – Häfen, Ankerplätze, Bojenfelder, Tankstellen und Schleusen aus OpenStreetMap.
 * Daten: Overpass API (Orte), Wikimedia Commons / Wikidata / Wikipedia (Bilder, Beschreibungen).
 * Zwischenspeicher: TP.db 'osm' ({ts, data}) und 'media' (Bild-Blobs). Klassisches Skript → TP.osm
 */
'use strict';
(function (TP) {
  const U = TP.util;
  const t = (k, p) => TP.t(k, p);

  /* ======================= Konstanten ======================= */
  const CELL = 0.25;                         // Rasterzelle in Grad
  const MAX_AGE = 7 * 24 * 3600 * 1000;      // 7 Tage → danach automatische Aktualisierung (wenn online)
  const MAX_FETCH_CELLS = 64;                // mehr fehlende Zellen pro Aufruf → nur Cache + tooLarge
  const MAX_IMAGES = 6;
  const GEO_RADIUS = 300;                    // m, Commons-Umkreissuche
  const OVERPASS = [
    'https://overpass-api.de/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  ];
  const KINDS = ['marina', 'anchorage', 'mooring', 'fuel', 'lock'];

  /* ======================= Texte ======================= */
  TP.i18n.add({
    de: {
      'osm.kind.marina': 'Hafen / Marina', 'osm.kind.anchorage': 'Ankerplatz', 'osm.kind.mooring': 'Bojenfeld',
      'osm.kind.fuel': 'Bootstankstelle', 'osm.kind.lock': 'Schleuse',
      'osm.addRoute': 'Als Routenpunkt', 'osm.info': 'Infos', 'osm.refresh': 'Aktualisieren', 'osm.refreshing': 'Wird aktualisiert …',
      'osm.updated': 'Zuletzt aktualisiert: {date}', 'osm.notUpdated': 'Noch nicht online abgerufen', 'osm.staleOffline': '(offline – gespeicherter Stand)',
      'osm.description': 'Beschreibung', 'osm.facts': 'Infos', 'osm.costs': 'Kosten', 'osm.links': 'Links', 'osm.photos': 'Bilder',
      'osm.noImages': 'Keine Bilder gefunden.', 'osm.noDescription': 'Keine Beschreibung vorhanden.', 'osm.noFacts': 'Keine weiteren Angaben in OpenStreetMap.',
      'osm.costUnknown': 'Kosten unbekannt – nicht in OpenStreetMap erfasst, bitte vor Ort / beim Betreiber erfragen.',
      'osm.free': 'kostenlos', 'osm.feeYes': 'gebührenpflichtig (Höhe unbekannt)', 'osm.fee': 'Gebühr', 'osm.charge': 'Preis',
      'osm.chargeOf': 'Preis ({what})',
      'osm.yes': 'ja', 'osm.no': 'nein', 'osm.limited': 'eingeschränkt',
      'osm.f.vhf': 'UKW-Kanal', 'osm.f.phone': 'Telefon', 'osm.f.email': 'E-Mail', 'osm.f.website': 'Webseite', 'osm.f.hours': 'Öffnungszeiten',
      'osm.f.seasonal': 'Saison', 'osm.f.operator': 'Betreiber', 'osm.f.address': 'Adresse', 'osm.f.capacity': 'Liegeplätze', 'osm.f.visitors': 'Gastliegeplätze',
      'osm.f.maxlength': 'Max. Länge', 'osm.f.maxwidth': 'Max. Breite', 'osm.f.maxdraught': 'Max. Tiefgang', 'osm.f.maxheight': 'Max. Durchfahrtshöhe',
      'osm.f.depth': 'Wassertiefe', 'osm.f.power': 'Landstrom', 'osm.f.water': 'Trinkwasser', 'osm.f.fuel': 'Treibstoff', 'osm.f.toilets': 'Toiletten',
      'osm.f.showers': 'Duschen', 'osm.f.wifi': 'WLAN', 'osm.f.laundry': 'Waschmaschine', 'osm.f.slipway': 'Slipanlage', 'osm.f.crane': 'Kran',
      'osm.f.repair': 'Bootsreparatur', 'osm.f.pumpout': 'Fäkalienabsaugung', 'osm.f.waste': 'Müllentsorgung', 'osm.f.chandler': 'Bootszubehör',
      'osm.f.restaurant': 'Restaurant', 'osm.f.supermarket': 'Einkauf', 'osm.f.facilities': 'Einrichtungen', 'osm.f.category': 'Kategorie',
      'osm.f.lockName': 'Schleusenname', 'osm.f.lockRef': 'Schleusen-Nr.', 'osm.f.ref': 'Referenz', 'osm.f.waterway': 'Wasserstraße', 'osm.f.cemt': 'CEMT-Klasse',
      'osm.f.chambers': 'Schleusenkammern', 'osm.f.chamber': 'Kammer', 'osm.f.gates': 'Tore (in OSM)', 'osm.f.lift': 'Hubhöhe', 'osm.f.waiting': 'Wartebereich',
      'osm.f.lockOther': 'Schleuse: {key}', 'osm.f.mooring': 'Festmachen', 'osm.f.buoys': 'Bojen (in OSM)', 'osm.f.holding': 'Ankergrund',
      'osm.f.boat': 'Für Boote', 'osm.f.fuelTypes': 'Kraftstoffe', 'osm.f.note': 'Hinweis', 'osm.f.access': 'Zugang', 'osm.f.position': 'Position',
      'osm.l.osm': 'Objekt auf OpenStreetMap', 'osm.l.website': 'Webseite', 'osm.l.wikipedia': 'Wikipedia', 'osm.l.wikidata': 'Wikidata',
      'osm.l.search': 'Websuche', 'osm.l.commons': 'Wikimedia Commons', 'osm.l.edit': 'In OSM ergänzen',
      'osm.imgBy': 'Foto: {author} · {license}', 'osm.imgSource': 'Quelle', 'osm.close': 'Schließen',
      'osm.tooLarge': 'Bereich zu groß – nur gespeicherte Orte angezeigt. Bitte hineinzoomen.',
      'osm.zoomIn': 'Zum Anzeigen von Häfen hineinzoomen',
      'osm.loadError': 'Hafendaten konnten nicht geladen werden',
      'osm.attrib': 'Daten © OpenStreetMap-Mitwirkende (ODbL); Bilder: Wikimedia Commons; Texte: Wikipedia (CC BY-SA).',
      'osm.unnamed': 'ohne Namen', 'osm.lockOn': 'Schleuse ({name})',
      'osm.dataFrom': 'Ortsdaten: OpenStreetMap · Stand der Kachel: {date}',
      'osm.progCells': 'Häfen/Schleusen: Gebiete', 'osm.progDetails': 'Häfen/Schleusen: Details & Bilder',
    },
    en: {
      'osm.kind.marina': 'Harbour / marina', 'osm.kind.anchorage': 'Anchorage', 'osm.kind.mooring': 'Mooring buoys',
      'osm.kind.fuel': 'Fuel dock', 'osm.kind.lock': 'Lock',
      'osm.addRoute': 'Add as waypoint', 'osm.info': 'Info', 'osm.refresh': 'Refresh', 'osm.refreshing': 'Refreshing …',
      'osm.updated': 'Last updated: {date}', 'osm.notUpdated': 'Not fetched online yet', 'osm.staleOffline': '(offline – stored data)',
      'osm.description': 'Description', 'osm.facts': 'Info', 'osm.costs': 'Costs', 'osm.links': 'Links', 'osm.photos': 'Photos',
      'osm.noImages': 'No photos found.', 'osm.noDescription': 'No description available.', 'osm.noFacts': 'No further details in OpenStreetMap.',
      'osm.costUnknown': 'Costs unknown – not recorded in OpenStreetMap, please ask locally / the operator.',
      'osm.free': 'free of charge', 'osm.feeYes': 'fee charged (amount unknown)', 'osm.fee': 'Fee', 'osm.charge': 'Price',
      'osm.chargeOf': 'Price ({what})',
      'osm.yes': 'yes', 'osm.no': 'no', 'osm.limited': 'limited',
      'osm.f.vhf': 'VHF channel', 'osm.f.phone': 'Phone', 'osm.f.email': 'Email', 'osm.f.website': 'Website', 'osm.f.hours': 'Opening hours',
      'osm.f.seasonal': 'Season', 'osm.f.operator': 'Operator', 'osm.f.address': 'Address', 'osm.f.capacity': 'Berths', 'osm.f.visitors': 'Visitor berths',
      'osm.f.maxlength': 'Max. length', 'osm.f.maxwidth': 'Max. width', 'osm.f.maxdraught': 'Max. draught', 'osm.f.maxheight': 'Max. air draught',
      'osm.f.depth': 'Depth', 'osm.f.power': 'Shore power', 'osm.f.water': 'Drinking water', 'osm.f.fuel': 'Fuel', 'osm.f.toilets': 'Toilets',
      'osm.f.showers': 'Showers', 'osm.f.wifi': 'Wi-Fi', 'osm.f.laundry': 'Laundry', 'osm.f.slipway': 'Slipway', 'osm.f.crane': 'Crane',
      'osm.f.repair': 'Boat repair', 'osm.f.pumpout': 'Pump-out', 'osm.f.waste': 'Waste disposal', 'osm.f.chandler': 'Chandlery',
      'osm.f.restaurant': 'Restaurant', 'osm.f.supermarket': 'Shopping', 'osm.f.facilities': 'Facilities', 'osm.f.category': 'Category',
      'osm.f.lockName': 'Lock name', 'osm.f.lockRef': 'Lock no.', 'osm.f.ref': 'Reference', 'osm.f.waterway': 'Waterway', 'osm.f.cemt': 'CEMT class',
      'osm.f.chambers': 'Lock chambers', 'osm.f.chamber': 'Chamber', 'osm.f.gates': 'Gates (in OSM)', 'osm.f.lift': 'Lift height', 'osm.f.waiting': 'Waiting area',
      'osm.f.lockOther': 'Lock: {key}', 'osm.f.mooring': 'Mooring', 'osm.f.buoys': 'Buoys (in OSM)', 'osm.f.holding': 'Holding ground',
      'osm.f.boat': 'For boats', 'osm.f.fuelTypes': 'Fuel types', 'osm.f.note': 'Note', 'osm.f.access': 'Access', 'osm.f.position': 'Position',
      'osm.l.osm': 'Object on OpenStreetMap', 'osm.l.website': 'Website', 'osm.l.wikipedia': 'Wikipedia', 'osm.l.wikidata': 'Wikidata',
      'osm.l.search': 'Web search', 'osm.l.commons': 'Wikimedia Commons', 'osm.l.edit': 'Improve in OSM',
      'osm.imgBy': 'Photo: {author} · {license}', 'osm.imgSource': 'Source', 'osm.close': 'Close',
      'osm.tooLarge': 'Area too large – showing stored places only. Please zoom in.',
      'osm.zoomIn': 'Zoom in to show harbours',
      'osm.loadError': 'Could not load harbour data',
      'osm.attrib': 'Data © OpenStreetMap contributors (ODbL); photos: Wikimedia Commons; texts: Wikipedia (CC BY-SA).',
      'osm.unnamed': 'unnamed', 'osm.lockOn': 'Lock ({name})',
      'osm.dataFrom': 'Place data: OpenStreetMap · tile date: {date}',
      'osm.progCells': 'Harbours/locks: areas', 'osm.progDetails': 'Harbours/locks: details & photos',
    },
  });

  /* ======================= Hilfen ======================= */
  const lang = () => (TP.i18n && TP.i18n.lang) || 'de';
  const R = 6371000;
  const distM = (a, b) => {
    const p1 = a.lat * Math.PI / 180, p2 = b.lat * Math.PI / 180, dp = p2 - p1, dl = (b.lng - a.lng) * Math.PI / 180;
    const h = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  const hash = s => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/ß/g, 'ss').replace(/\s+/g, ' ').trim();
  const splitList = v => String(v || '').split(';').map(s => s.trim()).filter(Boolean);
  const abortErr = () => { const e = new Error('aborted'); e.name = 'AbortError'; return e; };
  const isAbort = e => e && (e.name === 'AbortError');

  /** Einfache Warteschlange: max. `conc` gleichzeitig, mind. `gap` ms zwischen Starts */
  function makeQueue(conc, gap) {
    let active = 0, last = 0; const q = [];
    const next = () => {
      if (active >= conc || !q.length) return;
      const wait = Math.max(0, last + gap - Date.now());
      if (wait) return setTimeout(next, wait);
      const { fn, res, rej } = q.shift(); active++; last = Date.now();
      Promise.resolve().then(fn).then(res, rej).finally(() => { active--; next(); });
      next();
    };
    return fn => new Promise((res, rej) => { q.push({ fn, res, rej }); next(); });
  }
  const overpassQ = makeQueue(1, 1000);
  const wikiQ = makeQueue(2, 120);

  /* ======================= Zellen ======================= */
  const cellIdx = v => Math.floor(v / CELL + 1e-9);
  const cellKey = (lat, lng) => `cell:${(cellIdx(lat) * CELL).toFixed(2)}:${(cellIdx(lng) * CELL).toFixed(2)}`;
  /** Bounds normalisieren: {south,west,north,east} | [s,w,n,e] | L.LatLngBounds */
  function normBounds(b) {
    if (!b) return null;
    if (Array.isArray(b)) return { south: +b[0], west: +b[1], north: +b[2], east: +b[3] };
    if (typeof b.getSouth === 'function') return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
    return { south: +b.south, west: +b.west, north: +b.north, east: +b.east };
  }
  /** Zellen, die die Bounds überdecken → [{key, i, j, s, w, n, e}] */
  function cellsForBounds(b) {
    b = normBounds(b); const out = [];
    const s = Math.max(-90, b.south), n = Math.min(90, b.north), w = Math.max(-180, b.west), e = Math.min(180, b.east);
    if (!(n > s && e > w)) return out;
    for (let i = cellIdx(s); i <= cellIdx(n - 1e-9); i++) {
      for (let j = cellIdx(w); j <= cellIdx(e - 1e-9); j++) {
        const la = i * CELL, lo = j * CELL;
        out.push({ key: `cell:${la.toFixed(2)}:${lo.toFixed(2)}`, i, j, s: la, w: lo, n: la + CELL, e: lo + CELL });
      }
    }
    return out;
  }
  /** benachbarte Zellen in 2×2-Blöcken zu einer Abfrage bündeln */
  function makeBatches(cells) {
    const blocks = new Map();
    for (const c of cells) { const k = Math.floor(c.i / 2) + ':' + Math.floor(c.j / 2); (blocks.get(k) || blocks.set(k, []).get(k)).push(c); }
    return [...blocks.values()].map(cs => ({
      cells: cs,
      s: Math.min(...cs.map(c => c.s)), w: Math.min(...cs.map(c => c.w)), n: Math.max(...cs.map(c => c.n)), e: Math.max(...cs.map(c => c.e)),
    }));
  }

  /* ======================= Klassifikation ======================= */
  const has = (tags, k, re) => tags[k] != null && (re ? re.test(tags[k]) : true);
  /** Tags → 'marina'|'anchorage'|'mooring'|'fuel'|'lock'|null */
  function classify(tags) {
    if (!tags) return null;
    const st = tags['seamark:type'];
    // Schleusen
    if (tags.waterway === 'lock_gate') return 'lock';
    if (st === 'lock_basin' || st === 'lock_basin_part') return 'lock';
    if (st === 'gate' && /lock/.test(tags['seamark:gate:category'] || '')) return 'lock';
    if (tags.lock === 'yes' && /^(canal|river|lock|fairway|stream|tidal_channel)$/.test(tags.waterway || '')) return 'lock';
    // Häfen
    if (tags.leisure === 'marina' || st === 'harbour' || has(tags, 'seamark:harbour:category')) return 'marina';
    // Tankstellen
    if (tags.waterway === 'fuel') return 'fuel';
    if (tags.amenity === 'fuel' && (tags.boat === 'yes' || tags.ship === 'yes' || tags['fuel:marine'] === 'yes')) return 'fuel';
    if (/fuel_station/.test(tags['seamark:small_craft_facility:category'] || '')) return 'fuel';
    if (tags.harbour === 'yes' && tags.name && !tags.landuse && tags.industrial == null) return 'marina';
    // Ankerplätze
    if (st === 'anchorage' || st === 'anchor_berth' || tags.anchorage === 'yes' || tags.leisure === 'anchorage') return 'anchorage';
    // Bojen
    if (st === 'mooring' && /buoy/.test(tags['seamark:mooring:category'] || '')) return 'mooring';
    if (tags.mooring === 'buoy' || tags.leisure === 'mooring' || (tags.mooring === 'yes' && /^(water|bay)$/.test(tags.natural || ''))) return 'mooring';
    return null;
  }

  function overpassQuery(b) {
    return `[out:json][timeout:60][bbox:${b.s},${b.w},${b.n},${b.e}];(` +
      'nwr["leisure"="marina"];nwr["seamark:type"="harbour"];nwr["harbour"="yes"]["name"];' +
      'nwr["seamark:type"~"^(anchorage|anchor_berth)$"];nwr["anchorage"="yes"];nwr["leisure"="anchorage"];' +
      'nwr["seamark:type"="mooring"]["seamark:mooring:category"~"buoy"];nwr["mooring"="buoy"];nwr["leisure"="mooring"];' +
      'nwr["waterway"="fuel"];nwr["amenity"="fuel"]["boat"="yes"];nwr["seamark:small_craft_facility:category"~"fuel_station"];' +
      'nwr["waterway"="lock_gate"];way["lock"="yes"]["waterway"];nwr["seamark:type"~"^lock_basin"];nwr["seamark:gate:category"~"lock"];' +
      ');out center tags;';
  }
  /** Overpass-Element → Rohort {id, kind, name, lat, lng, tags} | null */
  function fromElement(el) {
    const tags = el.tags || {}; const kind = classify(tags); if (!kind) return null;
    const lat = el.lat ?? (el.center && el.center.lat), lng = el.lon ?? (el.center && el.center.lon);
    if (lat == null || lng == null) return null;
    return { id: `${el.type}/${el.id}`, kind, name: tags.name || null, lat: +(+lat).toFixed(6), lng: +(+lng).toFixed(6), tags };
  }

  let goodEndpoint = 0;
  async function overpass(query, signal) {
    let lastErr;
    for (let k = 0; k < OVERPASS.length * 2; k++) {
      const idx = (goodEndpoint + k) % OVERPASS.length;
      if (k === OVERPASS.length) await U.sleep(4000);   // alle Server ausgelastet → kurz warten, zweite Runde
      if (signal && signal.aborted) throw abortErr();
      try {
        const json = await overpassQ(() => TP.net.fetchJSON(OVERPASS[idx], {
          method: 'POST', body: 'data=' + encodeURIComponent(query), timeout: 60000, signal,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }));
        if (!json || !Array.isArray(json.elements)) throw new Error('Overpass: ungültige Antwort');
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error('Overpass: ' + json.remark);
        goodEndpoint = idx; return json;
      } catch (e) { if (isAbort(e) && signal && signal.aborted) throw e; lastErr = e; }
    }
    throw lastErr || new Error('Overpass');
  }
  async function fetchBatch(batch, signal) {
    const json = await overpass(overpassQuery(batch), signal);
    const byCell = {}; batch.cells.forEach(c => (byCell[c.key] = []));
    const seen = new Set();
    for (const el of json.elements) {
      const p = fromElement(el); if (!p || seen.has(p.id)) continue; seen.add(p.id);
      const k = cellKey(p.lat, p.lng); if (byCell[k]) byCell[k].push(p);
    }
    return byCell;
  }

  /* ======================= Gruppieren / Dubletten ======================= */
  const lockKey = tg => tg.lock_name ? 'n:' + norm(tg.lock_name) : tg.lock_ref ? 'r:' + norm(tg.lock_ref) : null;
  const isChamber = tg => tg.lock === 'yes' || /^lock_basin/.test(tg['seamark:type'] || '');
  const mergeTags = (into, from) => { for (const k in from) if (into[k] == null) into[k] = from[k]; return into; };

  /** Kammerbeschreibung ohne wiederholten Schleusennamen ("neue Schleuse X Südkammer" → "Südkammer") */
  const chamberDesc = (tg, lockName) => {
    let d = tg.description || (tg.name && tg.name !== tg.lock_name && !tg.waterway ? tg.name : null) || null;
    if (d && lockName && norm(d).startsWith(norm(lockName))) d = d.slice(lockName.length).trim() || null;
    return d;
  };
  /** Schleusen: Tore und Kammern zu einer Schleuse zusammenfassen (lock_name/lock_ref + Nähe) */
  function groupLocks(items) {
    const groups = [];
    const named = items.filter(p => lockKey(p.tags)), anon = items.filter(p => !lockKey(p.tags));
    // Kammern zuerst, damit sie den Gruppenmittelpunkt prägen
    anon.sort((a, b) => isChamber(b.tags) - isChamber(a.tags));
    const centre = g => ({ lat: g.m.reduce((s, p) => s + p.lat, 0) / g.m.length, lng: g.m.reduce((s, p) => s + p.lng, 0) / g.m.length });
    for (const p of named) {
      const k = lockKey(p.tags);
      const g = groups.find(g => g.key === k && distM(centre(g), p) < 1500);
      g ? g.m.push(p) : groups.push({ key: k, m: [p] });
    }
    for (const p of anon) {
      let best = null, bd = Infinity;
      for (const g of groups) { const d = distM(centre(g), p); if (d < bd) { bd = d; best = g; } }
      if (best && bd < (best.key ? 350 : 250)) best.m.push(p); else groups.push({ key: null, m: [p] });
    }
    return groups.map(g => {
      const m = g.m.slice().sort((a, b) => isChamber(b.tags) - isChamber(a.tags) || Object.keys(b.tags).length - Object.keys(a.tags).length);
      const tags = {}; m.forEach(p => mergeTags(tags, p.tags));
      const chambers = m.filter(p => isChamber(p.tags));
      const gates = m.filter(p => p.tags.waterway === 'lock_gate' || p.tags['seamark:type'] === 'gate');
      const c = centre(g);
      // Name: lock_name, sonst ein Name, der nicht nur die Wasserstraße bezeichnet
      let name = tags.lock_name || null;
      if (!name) { const own = m.find(p => p.tags.name && !(p.tags.waterway && p.tags.waterway !== 'lock_gate')); if (own) name = own.tags.name; }
      return {
        id: m[0].id, kind: 'lock', name, lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), tags,
        members: m.map(p => p.id), chambers: chambers.map(p => ({ id: p.id, description: chamberDesc(p.tags, tags.lock_name), maxlength: p.tags.maxlength, maxwidth: p.tags.maxwidth })),
        gates: gates.length,
        waterwayName: (m.find(p => p.tags.waterway && p.tags.waterway !== 'lock_gate' && p.tags.name) || {}).tags?.name || null,
      };
    });
  }

  /** Dubletten (gleiche Art & Name nah beieinander; unbenannt nahe benanntem) zusammenführen; Bojen zu Feldern bündeln */
  function dedupe(items) {
    const out = [];
    const sorted = items.slice().sort((a, b) => (!!b.name - !!a.name) || Object.keys(b.tags).length - Object.keys(a.tags).length);
    for (const p of sorted) {
      const lim = p.kind === 'mooring' ? 200 : p.name ? 500 : 150;
      const hit = out.find(o => o.kind === p.kind && (
        (p.name && o.name && norm(o.name) === norm(p.name) && distM(o, p) < 800) ||
        (!p.name && distM(o, p) < lim)));
      if (hit) {
        mergeTags(hit.tags = Object.assign({}, hit.tags), p.tags);
        (hit.members = hit.members || [hit.id]).push(p.id);
        if (p.kind === 'mooring') {
          hit.count = (hit.count || 1) + 1;
          hit.lat = +((hit.lat * (hit.count - 1) + p.lat) / hit.count).toFixed(6);
          hit.lng = +((hit.lng * (hit.count - 1) + p.lng) / hit.count).toFixed(6);
        }
      } else out.push(Object.assign({}, p, p.kind === 'mooring' ? { count: 1 } : {}));
    }
    return out;
  }
  /** Rohorte (aus allen Zellen) → angezeigte Orte */
  function groupPlaces(items) {
    const uniq = new Map(); items.forEach(p => uniq.has(p.id) || uniq.set(p.id, p));
    const all = [...uniq.values()];
    const locks = groupLocks(all.filter(p => p.kind === 'lock'));
    const others = dedupe(all.filter(p => p.kind !== 'lock'));
    // unbenannte harbour=yes ohne leisure=marina unterdrücken (meist Industrie-/Fischereihäfen-Flächen)
    return locks.concat(others.filter(p => p.name || p.kind !== 'marina' || p.tags.leisure === 'marina' || p.tags['seamark:type'] === 'harbour'));
  }

  /* ======================= Mitgelieferter Bestand (data/places, tools/build_places.py) ======================= */
  const BUNDLE_MAX_AGE = 45 * 24 * 3600 * 1000;   // monatlich neu erzeugt → so lange ohne Online-Abruf gültig
  const BASE = (() => {
    const cs = document.currentScript, src = cs && cs.src || '';
    return /js\/osm\.js(\?.*)?$/.test(src) ? src.replace(/js\/osm\.js(\?.*)?$/, 'data/places/') : 'data/places/';
  })();
  const TYPES = { n: 'node', w: 'way', r: 'relation' };
  const bundle = { tiles: new Map(), raw: new Map(), cells: new Map(), byTile: new Map(), names: null };
  const bundleMeta = () => { const m = window.TP_PLACES_META; return m && m.tiles && m.tile ? m : null; };
  // Kachel-Dateien rufen diese Funktion beim Laden auf
  window.TP_PLACES_TILE = (tk, recs) => { bundle.raw.set(tk, recs); };
  function loadScript(src) {
    return new Promise((res, rej) => {
      const el = document.createElement('script'); el.src = src; el.async = true;
      el.onload = () => { el.remove(); res(); }; el.onerror = () => { el.remove(); rej(new Error('nicht gefunden: ' + src)); };
      document.head.appendChild(el);
    });
  }
  const tileOfCell = (i, j, m) => { const per = Math.round(m.tile / CELL); return `${Math.floor(i / per) * m.tile}_${Math.floor(j / per) * m.tile}`; };
  const parseCellKey = key => { const p = key.split(':'); return { i: cellIdx(+p[1]), j: cellIdx(+p[2]) }; };
  /** Kachel laden → Zellen füllen. Rückgabe true, wenn die Kachel abgedeckt ist (auch leer) */
  function loadTile(tk, m) {
    if (bundle.tiles.has(tk)) return bundle.tiles.get(tk);
    const pr = (async () => {
      if (!m.tiles[tk]) return !!m.complete;   // vollständiger Weltbestand: fehlende Kachel = keine Orte
      try { await loadScript(`${BASE}p_${tk}.js`); } catch (e) { console.warn('osm bundle', e); return false; }
      const recs = bundle.raw.get(tk) || []; bundle.raw.delete(tk);
      const own = []; bundle.byTile.set(tk, own);
      for (const r of recs) {
        const p = fromElement({ type: TYPES[r[0][0]], id: r[0].slice(1), lat: r[1], lon: r[2], tags: r[3] || {} });
        if (!p) continue;
        const k = cellKey(p.lat, p.lng); (bundle.cells.get(k) || bundle.cells.set(k, []).get(k)).push(p); own.push(p);
      }
      return true;
    })();
    bundle.tiles.set(tk, pr); return pr;
  }
  /** Zelle aus dem mitgelieferten Bestand → {ts, data, bundle:true} | null */
  async function bundleCell(key) {
    const m = bundleMeta(); if (!m) return null;
    const { i, j } = parseCellKey(key);
    if (!(await loadTile(tileOfCell(i, j, m), m))) return null;
    return { ts: Date.parse(m.date) || 0, data: bundle.cells.get(key) || [], bundle: true };
  }
  /** Kacheln, deren Namen den Suchbegriff enthalten (Namensindex names.js) */
  /** near {lat,lng}: passende Kacheln nach Entfernung der Kachelmitte sortiert, sonst nach Zahl passender Namen */
  async function bundleSearchTiles(q, near) {
    const m = bundleMeta(); if (!m) return [];
    if (!bundle.names) bundle.names = loadScript(BASE + 'names.js').then(() => window.TP_PLACES_NAMES || {}, () => ({}));
    const idx = await bundle.names; const out = [];
    const T = m.tile;
    for (const tk in idx) {
      const names = norm(idx[tk]); if (!names.includes(q)) continue;
      const [la, lo] = tk.split('_').map(Number);
      const d = near ? TP.nav.rhumb(near, { lat: la + T / 2, lng: lo + T / 2 }).dist : -names.split(q).length;
      out.push([tk, d]);
    }
    return out.sort((a, b) => a[1] - b[1]).map(x => x[0]);
  }
  function bundleInfo() { const m = bundleMeta(); return m ? { date: m.date, count: m.count, tiles: Object.keys(m.tiles).length, complete: !!m.complete } : null; }

  /* ======================= Laden ======================= */
  const mem = new Map();  // Zellen-Schlüssel → {ts, data}
  async function getCell(key) {
    let e = mem.get(key) || null;
    if (!e) { try { e = await TP.db.get('osm', key); } catch { } if (e) mem.set(key, e); }
    // mitgelieferter Bestand, wenn kein (neuerer) eigener Abruf vorliegt
    const b = await bundleCell(key);
    return b && (!e || e.ts < b.ts) ? b : e;
  }
  const maxAgeOf = e => e && e.bundle ? BUNDLE_MAX_AGE : MAX_AGE;
  const isStale = e => !!e && Date.now() - e.ts >= maxAgeOf(e);
  async function putCell(key, data) {
    const e = { ts: Date.now(), data }; mem.set(key, e);
    try { await TP.db.put('osm', key, e); } catch { }
    return e;
  }
  /** Zellen laden: Cache, veraltete/fehlende online nachladen (gebündelt) */
  async function loadCells(cells, { force = false, signal, maxFetch = MAX_FETCH_CELLS, onBatch, cacheOnly = false } = {}) {
    const entries = {}, need = [];
    for (const c of cells) {
      const e = await getCell(c.key);
      if (e) entries[c.key] = e;
      if (!e || force || isStale(e)) need.push(c);
    }
    const res = { entries, tooLarge: false, errors: [], fetched: 0, stale: 0 };
    if (need.length && !cacheOnly && TP.net.isOnline()) {
      if (maxFetch && need.length > maxFetch) res.tooLarge = true;
      else {
        const batches = makeBatches(need); let done = 0;
        for (const b of batches) {
          if (signal && signal.aborted) throw abortErr();
          try {
            const byCell = await fetchBatch(b, signal);
            for (const c of b.cells) entries[c.key] = await putCell(c.key, byCell[c.key] || []);
            res.fetched += b.cells.length;
          } catch (e) { if (isAbort(e) && signal && signal.aborted) throw e; res.errors.push(e); console.warn('osm', e); }
          done++; if (onBatch) onBatch(done, batches.length);
        }
      }
    }
    res.stale = cells.filter(c => isStale(entries[c.key])).length;
    return res;
  }
  const inBounds = (p, b) => p.lat >= b.south && p.lat <= b.north && p.lng >= b.west && p.lng <= b.east;

  /**
   * Orte im Bereich. Rückgabe: Array der Orte mit Zusatzfeldern
   *   .tooLarge (zu viele fehlende Zellen → nur Cache), .errors (Netzfehler), .missing (Zellen ohne Daten), .oldest (ältester Zellen-Zeitstempel)
   */
  async function loadBounds(bounds, opts = {}) {
    const b = normBounds(bounds); const cells = cellsForBounds(b);
    const r = await loadCells(cells, opts);
    const raw = []; let oldest = Infinity, missing = 0;
    for (const c of cells) { const e = r.entries[c.key]; if (!e) { missing++; continue; } oldest = Math.min(oldest, e.ts); raw.push(...e.data); }
    // Nachbarn für Gruppierung über Zellgrenzen: alle Rohorte der Zellen, Filter erst nach dem Gruppieren
    const out = groupPlaces(raw).filter(p => inBounds(p, b));
    out.tooLarge = r.tooLarge; out.errors = r.errors; out.missing = missing; out.oldest = isFinite(oldest) ? oldest : null; out.cells = cells.length; out.stale = r.stale;
    return out;
  }

  /* ======================= Details: Fakten, Kosten, Links ======================= */
  const yn = v => {
    if (v == null) return null; const s = String(v).toLowerCase();
    if (s === 'yes' || s === 'true') return t('osm.yes'); if (s === 'no' || s === 'false') return t('osm.no');
    if (s === 'limited') return t('osm.limited'); return String(v);
  };
  const unit = (v, u) => v == null ? null : /^[\d.,]+$/.test(String(v).trim()) ? `${String(v).trim().replace('.', lang() === 'en' ? '.' : ',')} ${u}` : String(v);
  const first = (tags, keys) => { for (const k of keys) if (tags[k] != null && tags[k] !== '') return tags[k]; return null; };
  const SCF = {      // seamark:small_craft_facility:category → Fakt
    visitor_berth: 'osm.f.visitors', fuel_station: 'osm.f.fuel', toilets: 'osm.f.toilets', showers: 'osm.f.showers', laundrette: 'osm.f.laundry',
    slipway: 'osm.f.slipway', boat_hoist: 'osm.f.crane', chandler: 'osm.f.chandler', electricity: 'osm.f.power', water_tap: 'osm.f.water',
    pump_out: 'osm.f.pumpout', refuse_bin: 'osm.f.waste', restaurant: 'osm.f.restaurant', grocery: 'osm.f.supermarket', post_box: null,
    nautical_club: null, boatyard: 'osm.f.repair', sailmaker: 'osm.f.repair', visitors_mooring: 'osm.f.visitors', telephone: null,
  };

  /** Fakten aus Tags (Beschriftungen in aktueller Sprache) */
  function extractFacts(place) {
    const tg = place.tags || {}; const f = []; const add = (key, v) => { if (v != null && v !== '') f.push({ label: t(key), value: String(v) }); };
    const L = place.kind === 'lock';
    if (L) {
      add('osm.f.lockName', tg.lock_name); add('osm.f.lockRef', tg.lock_ref);
      add('osm.f.waterway', place.waterwayName || (tg.waterway && tg.waterway !== 'lock_gate' ? tg.name : null));
      add('osm.f.ref', tg.ref); add('osm.f.cemt', tg.CEMT || tg.cemt);
      if (place.chambers && place.chambers.length) add('osm.f.chambers', place.chambers.length > 1 || place.chambers[0].description
        ? place.chambers.length + (place.chambers.some(c => c.description) ? ' – ' + place.chambers.map(c => [c.description, c.maxlength && c.maxwidth ? `${c.maxlength} × ${c.maxwidth} m` : null].filter(Boolean).join(' ')).join('; ') : '')
        : '1');
      if (place.gates) add('osm.f.gates', place.gates);
    }
    add('osm.f.vhf', first(tg, ['vhf', 'communication:vhf', 'seamark:radio_station:channel', 'vhf_channel', 'seamark:harbour:vhf', 'seamark:communication:channel']));
    add('osm.f.phone', first(tg, ['phone', 'contact:phone', 'contact:mobile', 'mobile']));
    add('osm.f.email', first(tg, ['email', 'contact:email']));
    add('osm.f.website', first(tg, ['website', 'contact:website', 'url']));
    add('osm.f.hours', first(tg, ['opening_hours', 'lock:opening_hours', 'seamark:gate:opening_hours', 'service_times']));
    add('osm.f.seasonal', tg.seasonal);
    add('osm.f.operator', tg.operator);
    const addr = [[tg['addr:street'], tg['addr:housenumber']].filter(Boolean).join(' '), [tg['addr:postcode'], tg['addr:city']].filter(Boolean).join(' ')].filter(Boolean).join(', ');
    add('osm.f.address', addr || null);
    add('osm.f.capacity', first(tg, ['capacity', 'capacity:berths', 'seamark:harbour:berths', 'berths']));
    add('osm.f.visitors', first(tg, ['capacity:visitors', 'capacity:guest', 'visitor_berths', 'guest_berths']));
    add('osm.f.maxlength', unit(first(tg, ['maxlength', 'maxlength:physical', 'seamark:lock_basin:length', 'seamark:harbour:maximum_length']), 'm'));
    add('osm.f.maxwidth', unit(first(tg, ['maxwidth', 'maxbeam', 'maxwidth:physical', 'seamark:lock_basin:width', 'seamark:gate:clearance_width']), 'm'));
    add('osm.f.maxdraught', unit(first(tg, ['maxdraught', 'maxdraft', 'seamark:harbour:maximum_draught']), 'm'));
    add('osm.f.maxheight', unit(first(tg, ['maxheight', 'maxheight:physical', 'seamark:gate:clearance_height', 'seamark:bridge:clearance_height']), 'm'));
    add('osm.f.depth', unit(first(tg, ['depth', 'seamark:harbour:depth', 'seamark:anchorage:depth', 'seamark:lock_basin:depth']), 'm'));
    if (L) {
      add('osm.f.lift', unit(first(tg, ['lock:height', 'lift', 'lock:lift', 'height_difference']), 'm'));
      add('osm.f.waiting', first(tg, ['waiting_area', 'lock:waiting_area', 'waiting_position']));
      const known = new Set(['lock:height', 'lock:opening_hours', 'lock:lift', 'lock:waiting_area']);
      Object.keys(tg).filter(k => /^lock:/.test(k) && !known.has(k)).forEach(k => f.push({ label: t('osm.f.lockOther', { key: k.slice(5) }), value: yn(tg[k]) }));
    }
    add('osm.f.power', yn(first(tg, ['power_supply', 'electricity', 'shore_power', 'power'])));
    add('osm.f.water', yn(first(tg, ['drinking_water', 'water_point', 'water'])));
    const fuels = Object.keys(tg).filter(k => /^fuel:/.test(k) && tg[k] === 'yes').map(k => k.slice(5));
    if (place.kind === 'fuel') add('osm.f.fuelTypes', fuels.join(', ') || null);
    else add('osm.f.fuel', yn(tg.fuel) || (fuels.length ? fuels.join(', ') : null));
    add('osm.f.toilets', yn(tg.toilets));
    add('osm.f.showers', yn(first(tg, ['shower', 'showers'])));
    add('osm.f.wifi', yn(first(tg, ['internet_access', 'wifi'])));
    add('osm.f.laundry', yn(first(tg, ['laundry', 'washing_machine'])));
    add('osm.f.slipway', yn(tg.slipway));
    add('osm.f.crane', yn(first(tg, ['crane', 'boat_hoist', 'travel_lift'])));
    add('osm.f.repair', yn(first(tg, ['boat:repair', 'repair', 'boatyard'])));
    add('osm.f.pumpout', yn(first(tg, ['sanitary_dump_station', 'pump_out', 'pumpout'])));
    add('osm.f.waste', yn(first(tg, ['waste_disposal', 'waste'])));
    add('osm.f.mooring', tg.mooring && tg.mooring !== 'buoy' ? yn(tg.mooring) : null);
    if (place.kind === 'mooring' && place.count > 1) add('osm.f.buoys', place.count);
    add('osm.f.holding', first(tg, ['seamark:anchorage:holding_ground', 'holding_ground', 'seabed_surface', 'seamark:seabed_area:surface']));
    add('osm.f.category', first(tg, ['seamark:harbour:category', 'seamark:anchorage:category', 'seamark:mooring:category']));
    const scf = splitList(tg['seamark:small_craft_facility:category']);
    if (scf.length) {
      const have = new Set(f.map(x => x.label));
      const labels = [...new Set(scf.map(c => SCF[c] ? t(SCF[c]) : SCF[c] === null ? null : c.replace(/_/g, ' ')).filter(Boolean))].filter(l => !have.has(l));
      add('osm.f.facilities', labels.join(', ') || null);
    }
    add('osm.f.access', tg.access && tg.access !== 'yes' ? tg.access : null);
    add('osm.f.note', tg[`note:${lang()}`] || tg.note);
    add('osm.f.position', TP.nav && TP.nav.fmtLatLng ? TP.nav.fmtLatLng({ lat: place.lat, lng: place.lng }) : `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`);
    return f;
  }

  /** Kosten aus fee, charge, charge:*, *:fee … – mit klarem Hinweis, wenn unbekannt */
  function extractCosts(place) {
    const tg = place.tags || {}; const c = [];
    for (const k of Object.keys(tg).sort()) {
      const v = tg[k]; if (v == null || v === '') continue;
      if (k === 'fee' || /(^|:)fee$/.test(k)) {
        const s = String(v).toLowerCase();
        const what = k === 'fee' ? null : k.replace(/:?fee$/, '').replace(/^seamark:/, '').replace(/[:_]/g, ' ');
        const label = what ? `${t('osm.fee')} (${what})` : t('osm.fee');
        c.push({ label, value: s === 'no' ? t('osm.free') : s === 'yes' ? t('osm.feeYes') : String(v) });
      } else if (k === 'charge' || /^charge:/.test(k) || /(^|:)charge$/.test(k) || /^seamark:.*:(charge|price)/.test(k)) {
        const what = k === 'charge' ? null : k.replace(/^charge:/, '').replace(/:charge$/, '').replace(/^seamark:/, '').replace(/[:_]/g, ' ');
        c.push({ label: what ? t('osm.chargeOf', { what }) : t('osm.charge'), value: String(v) });
      } else if (/^fee:/.test(k) || /^price/.test(k)) {
        c.push({ label: `${t('osm.fee')} (${k.replace(/^(fee|price):?/, '').replace(/[:_]/g, ' ') || '–'})`, value: String(v) });
      }
    }
    const hasAmount = c.some(x => /\d/.test(x.value));
    if (!c.length || !hasAmount && !c.some(x => x.value === t('osm.free'))) c.push({ label: t('osm.costs'), value: t('osm.costUnknown'), unknown: true });
    return c;
  }

  function displayName(place) {
    const tg = place.tags || {}; const l = lang();
    if (place.kind === 'lock') {
      if (place.name) return tg[`lock_name:${l}`] || place.name;
      const ww = place.waterwayName || tg[`name:${l}`] || tg.name;
      return ww ? t('osm.lockOn', { name: ww }) : t('osm.kind.lock');
    }
    return tg[`name:${l}`] || place.name || `${t('osm.kind.' + place.kind)} (${t('osm.unnamed')})`;
  }

  function buildLinks(place, remote) {
    const tg = place.tags || {}; const L = [];
    const [type, id] = String(place.id).split('/');
    L.push({ label: t('osm.l.osm'), url: `https://www.openstreetmap.org/${type}/${id}` });
    const web = first(tg, ['website', 'contact:website', 'url']);
    if (web) L.push({ label: t('osm.l.website'), url: /^https?:\/\//.test(web) ? web : 'https://' + web });
    if (remote && remote.wikipedia && remote.wikipedia.url) L.push({ label: t('osm.l.wikipedia'), url: remote.wikipedia.url });
    else if (tg.wikipedia) { const m = tg.wikipedia.match(/^(\w{2,3}):(.+)$/); if (m) L.push({ label: t('osm.l.wikipedia'), url: `https://${m[1]}.wikipedia.org/wiki/${encodeURIComponent(m[2].replace(/ /g, '_'))}` }); }
    if (tg.wikidata) L.push({ label: t('osm.l.wikidata'), url: `https://www.wikidata.org/wiki/${encodeURIComponent(tg.wikidata)}` });
    if (tg.wikimedia_commons) L.push({ label: t('osm.l.commons'), url: `https://commons.wikimedia.org/wiki/${encodeURIComponent(tg.wikimedia_commons.replace(/ /g, '_'))}` });
    const q = [displayName(place), place.kind === 'lock' ? t('osm.kind.lock') : place.kind === 'marina' ? 'Marina' : t('osm.kind.' + place.kind), tg['addr:city'] || ''].filter(Boolean).join(' ');
    L.push({ label: t('osm.l.search'), url: 'https://duckduckgo.com/?q=' + encodeURIComponent(q) });
    L.push({ label: t('osm.l.edit'), url: `https://www.openstreetmap.org/edit?${type}=${id}` });
    return L;
  }

  /* ======================= Details: Remote (Wikidata, Wikipedia, Commons) ======================= */
  const COMMONS = 'https://commons.wikimedia.org/w/api.php?format=json&formatversion=2&origin=*&';
  const wget = (url, signal) => wikiQ(() => TP.net.fetchJSON(url, { timeout: 20000, signal }));
  const stripHtml = s => { if (!s) return ''; const d = document.createElement('div'); d.innerHTML = s; return (d.textContent || '').replace(/\s+/g, ' ').trim(); };
  const imgKey = s => 'osmimg:' + hash(s) + ':' + String(s).replace(/^File:/, '').replace(/[^\w.-]+/g, '_').slice(0, 60);
  const fileTitle = s => { s = String(s || '').trim(); if (!s) return null; s = s.replace(/^(file|image|datei):/i, ''); return 'File:' + s.replace(/_/g, ' '); };
  /** OSM image=… → Commons-Dateititel oder externe URL */
  function parseImageTag(v) {
    if (!v) return null; v = String(v).trim();
    let m = v.match(/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)/i); if (m) return { title: fileTitle(decodeURIComponent(m[1])) };
    m = v.match(/upload\.wikimedia\.org\/wikipedia\/commons\/(?:thumb\/)?[0-9a-f]\/[0-9a-f]{2}\/([^/?#]+)/i); if (m) return { title: fileTitle(decodeURIComponent(m[1])) };
    if (/^(file|image):/i.test(v)) return { title: fileTitle(v) };
    if (/^https?:\/\//.test(v) && /\.(jpe?g|png|webp|gif)(\?|$)/i.test(v)) return { url: v };
    return null;
  }
  const okImg = title => /\.(jpe?g|png|webp|gif|tiff?)$/i.test(title);

  async function storeBlob(key, url, signal) {
    try { if (await TP.db.has('media', key)) return true; } catch { }
    try {
      const r = await wikiQ(() => fetch(url, { mode: 'cors', credentials: 'omit', signal }));
      if (!r.ok) return false; const b = await r.blob(); if (!/^image\//.test(b.type) || b.size > 3e6) return false;
      await TP.db.put('media', key, b); return true;
    } catch (e) { if (isAbort(e) && signal && signal.aborted) throw e; return false; }
  }

  async function loadRemote(place, signal) {
    const tg = place.tags || {}; const l = lang();
    const out = { lang: l, wikipedia: null, wdDescription: null, images: [] };
    // Netzfehler → als unvollständig markieren (späterer Neuversuch); 4xx (z. B. fehlender Artikel) ist endgültig
    const fail = e => { if (isAbort(e)) throw e; if (!(e.status >= 400 && e.status < 500 && e.status !== 429)) out.partial = true; };
    const titles = []; const external = [];
    const addTitle = x => { if (x && okImg(x) && !titles.includes(x)) titles.push(x); };
    for (const k of ['image', 'image:0', 'image:1', 'image:2']) { const p = parseImageTag(tg[k]); if (p) p.title ? addTitle(p.title) : external.push(p.url); }
    // Commons-Datei / -Kategorie
    const wc = tg.wikimedia_commons;
    if (wc && /^file:/i.test(wc)) addTitle(fileTitle(wc));
    // Wikidata
    let wikiTitle = null, wikiLang = null;
    if (tg.wikipedia) { const m = tg.wikipedia.match(/^(\w{2,3}):(.+)$/); if (m) { wikiLang = m[1]; wikiTitle = m[2]; } }
    if (tg[`wikipedia:${l}`]) { wikiLang = l; wikiTitle = tg[`wikipedia:${l}`]; }
    if (/^Q\d+$/.test(tg.wikidata || '')) {
      try {
        const j = await wget(`https://www.wikidata.org/wiki/Special:EntityData/${tg.wikidata}.json`, signal);
        const ent = j.entities && (j.entities[tg.wikidata] || Object.values(j.entities)[0]);
        if (ent) {
          ((ent.claims && ent.claims.P18) || []).slice(0, 2).forEach(c => { const v = c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value; if (v) addTitle(fileTitle(v)); });
          const sl = ent.sitelinks || {};
          if (sl[l + 'wiki']) { wikiLang = l; wikiTitle = sl[l + 'wiki'].title; }
          else if (!wikiTitle) { const o = ['de', 'en'].find(x => sl[x + 'wiki']); if (o) { wikiLang = o; wikiTitle = sl[o + 'wiki'].title; } }
          const d = ent.descriptions && (ent.descriptions[l] || ent.descriptions.en || ent.descriptions.de); if (d) out.wdDescription = d.value;
        }
      } catch (e) { fail(e); }
    }
    if (wc && /^category:/i.test(wc) && titles.length < MAX_IMAGES) {
      try {
        const j = await wget(COMMONS + `action=query&list=categorymembers&cmtype=file&cmlimit=10&cmtitle=${encodeURIComponent(wc)}`, signal);
        ((j.query && j.query.categorymembers) || []).forEach(m => addTitle(m.title));
      } catch (e) { fail(e); }
    }
    // Wikipedia-Zusammenfassung
    if (wikiTitle && wikiLang) {
      try {
        const j = await wget(`https://${wikiLang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(wikiTitle.replace(/ /g, '_'))}`, signal);
        if (j && j.extract) out.wikipedia = { title: j.title || wikiTitle, extract: j.extract, url: (j.content_urls && j.content_urls.desktop && j.content_urls.desktop.page) || `https://${wikiLang}.wikipedia.org/wiki/${encodeURIComponent(wikiTitle)}`, lang: wikiLang };
      } catch (e) { fail(e); }
    }
    // Commons-Umkreissuche
    if (titles.length < MAX_IMAGES) {
      try {
        const j = await wget(COMMONS + `action=query&list=geosearch&gsnamespace=6&gsradius=${GEO_RADIUS}&gslimit=20&gscoord=${place.lat}|${place.lng}`, signal);
        // Treffer mit Namensbezug bzw. Hafen-Stichwort zuerst, dann nach Entfernung
        const words = norm([place.name, tg.lock_name, place.waterwayName].filter(Boolean).join(' ')).split(/[^a-z0-9]+/).filter(w => w.length >= 4);
        const kw = /marina|harbou?r|hafen|port|luka|lucica|porto|puerto|haven|havn|hamn|anchor|anker|schleuse|lock|sluis|ecluse|kanal|canal|boat|boot|yacht|sail|segel/;
        const score = g => { const n = norm(g.title); return (words.some(w => n.includes(w)) ? 2 : 0) + (kw.test(n) ? 1 : 0); };
        ((j.query && j.query.geosearch) || []).sort((a, b) => score(b) - score(a) || a.dist - b.dist).forEach(g => addTitle(g.title));
      } catch (e) { fail(e); }
    }
    // Bildinfos (Thumbnail ≤ 640 px, Autor, Lizenz)
    const pick = titles.slice(0, MAX_IMAGES);
    if (pick.length) {
      try {
        const j = await wget(COMMONS + `action=query&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=500&iiextmetadatafilter=Artist|LicenseShortName|ImageDescription&titles=${encodeURIComponent(pick.join('|'))}`, signal);
        const pages = (j.query && j.query.pages) || [];
        for (const title of pick) {
          const pg = pages.find(p => p.title === title) || pages.find(p => norm(p.title) === norm(title));
          const ii = pg && pg.imageinfo && pg.imageinfo[0]; if (!ii) continue;
          const md = ii.extmetadata || {};
          const src = ii.thumburl || ii.url; const key = imgKey(title);
          const img = { key, title: title.replace(/^File:/, '').replace(/\.[a-z]+$/i, ''), author: stripHtml(md.Artist && md.Artist.value) || '?', license: stripHtml(md.LicenseShortName && md.LicenseShortName.value) || '?', pageUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(title)}`, src };
          img.cached = await storeBlob(key, src, signal);
          out.images.push(img);
        }
      } catch (e) { fail(e); }
    }
    for (const url of external.slice(0, Math.max(0, MAX_IMAGES - out.images.length))) {
      const key = imgKey(url);
      out.images.push({ key, title: url.split('/').pop(), author: '?', license: '?', pageUrl: url, src: url, cached: await storeBlob(key, url, signal) });
    }
    return out;
  }

  /**
   * Details zu einem Ort. Fakten/Kosten/Links werden aus den Tags in der aktuellen Sprache berechnet,
   * Bilder/Wikipedia werden 7 Tage im Cache ('osm' det:<id>) gehalten, Bild-Blobs in 'media' osmimg:…
   */
  async function details(place, { force = false, signal } = {}) {
    let r = null;
    // unvollständige Abrufe (Netzfehler bei Wikimedia) nach 30 min erneut versuchen
    if (!force) { try { const c = await TP.db.get('osm', 'det:' + place.id); if (c && c.data && c.data.partial && Date.now() - c.ts > 30 * 60000) force = true; } catch { } }
    try { r = await TP.net.cached('osm', 'det:' + place.id, MAX_AGE, () => loadRemote(place, signal), { force }); }
    catch (e) { if (isAbort(e)) throw e; console.warn('osm details', e); }
    const remote = r && r.data;
    const tg = place.tags || {};
    const multi = place.kind === 'lock' && place.chambers && place.chambers.length > 1;  // Kammerbeschreibungen stehen dann in den Fakten
    const description = (!multi && (tg[`description:${lang()}`] || tg.description)) || (remote && remote.wikipedia && remote.wikipedia.extract) || (remote && remote.wdDescription) || null;
    return {
      updated: r ? r.ts : null, stale: !!(r && r.stale),
      description,
      wikipedia: remote && remote.wikipedia ? { title: remote.wikipedia.title, extract: remote.wikipedia.extract, url: remote.wikipedia.url } : null,
      images: remote ? remote.images.map(i => ({ key: i.key, title: i.title, author: i.author, license: i.license, pageUrl: i.pageUrl, src: i.src })) : [],
      facts: extractFacts(place), costs: extractCosts(place), links: buildLinks(place, remote),
    };
  }

  const urlCache = new Map();
  /** Bild aus 'media' als objectURL (offline verfügbar) oder null */
  async function imageUrl(key) {
    if (urlCache.has(key)) return urlCache.get(key);
    let b = null; try { b = await TP.db.get('media', key); } catch { }
    if (!b) return null;
    const u = URL.createObjectURL(b); urlCache.set(key, u); return u;
  }

  /* ======================= Symbole ======================= */
  const GLYPH = {
    marina: '<path d="M12 3v14M12 4.5l6 10.5h-6M10.5 7L6 15h4.5"/><path d="M4 18h16l-2.5 3h-11z"/>',
    anchorage: '<circle cx="12" cy="5" r="2"/><path d="M12 7v14M8 10.5h8M5 14a7 7 0 0 0 14 0"/>',
    mooring: '<circle cx="12" cy="13" r="6"/><path d="M12 7V3M9.5 3h5M6 13h12"/>',
    fuel: '<path d="M5 21V5a1 1 0 0 1 1-1h7a1 1 0 0 1 1 1v16M4 21h11M7 8h5M14 11h2a1 1 0 0 1 1 1v4.5a1.5 1.5 0 0 0 3 0V9l-3-3"/>',
    lock: '<path d="M7 3v18M17 3v18"/><path d="M2 8.5h5M7 13.5h10M17 17.5h5" stroke-width="2.6"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${GLYPH[k]}</svg>`;
  const iconCache = {};
  const icon = (kind, small) => iconCache[kind + small] || (iconCache[kind + small] = L.divIcon({
    className: 'osm-marker', iconSize: small ? [18, 18] : [24, 24], iconAnchor: small ? [9, 9] : [12, 12], popupAnchor: [0, -10],
    html: `<div class="osm-ic osm-ic-${kind}${small ? ' osm-ic-sm' : ''}">${svg(kind)}</div>`,
  }));
  const PRIO = { lock: 5, marina: 4, fuel: 3, anchorage: 3, mooring: 2 };
  const prio = p => PRIO[p.kind] + (p.name ? 2 : 0) + (p.kind === 'marina' && p.tags.leisure === 'marina' ? 1 : 0);

  /* ======================= Kartenebene ======================= */
  function createLayer(map, { onAddToRoute, onShowInfo, onStatus, minZoom = 9, kinds, pane } = {}) {
    const layer = L.layerGroup();
    pane = pane || (map.getPane('osmPane') ? 'osmPane' : 'markerPane');
    let active = new Set(kinds || KINDS), places = [], ctl = null, dead = false, lastKey = '';
    const status = s => { if (onStatus) try { onStatus(s); } catch (e) { console.error(e); } };

    function popup(p) {
      const el = document.createElement('div'); el.className = 'osm-popup';
      el.innerHTML = `<div class="osm-pop-kind"><span class="osm-ic osm-ic-${p.kind} osm-ic-sm">${svg(p.kind)}</span>${U.esc(t('osm.kind.' + p.kind))}</div>` +
        `<b class="osm-pop-name">${U.esc(displayName(p))}</b>` +
        `<div class="btns"><button class="btn sm primary" data-a="route">${U.esc(t('osm.addRoute'))}</button><button class="btn sm" data-a="info">${U.esc(t('osm.info'))}</button></div>`;
      el.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        map.closePopup();
        if (b.dataset.a === 'route' && onAddToRoute) onAddToRoute(p);
        if (b.dataset.a === 'info' && onShowInfo) onShowInfo(p);
      });
      return el;
    }

    function render() {
      if (dead) return;
      layer.clearLayers();
      if (map.getZoom() < minZoom) return;
      const z = map.getZoom(), vb = map.getBounds().pad(0.15);
      const vis = places.filter(p => active.has(p.kind) && vb.contains([p.lat, p.lng])).sort((a, b) => prio(b) - prio(a));
      const grid = z >= 14 ? 0 : z >= 12 ? 22 : z >= 10 ? 30 : 40; const max = z >= 13 ? 600 : 250;
      const used = new Set(); let n = 0; const small = z < 11;
      for (const p of vis) {
        if (n >= max) break;
        if (grid) {
          const pt = map.project([p.lat, p.lng], z); const k = Math.floor(pt.x / grid) + ':' + Math.floor(pt.y / grid);
          if (used.has(k)) continue; used.add(k);
        }
        const m = L.marker([p.lat, p.lng], { icon: icon(p.kind, small && p.kind !== 'lock'), title: displayName(p), riseOnHover: true, pane, zIndexOffset: PRIO[p.kind] * 100, keyboard: true });
        m.bindPopup(() => popup(p), { className: 'osm-leaflet-popup', minWidth: 180 });
        m.place = p; layer.addLayer(m); n++;
      }
    }

    async function load(force, again) {
      if (dead) return;
      if (map.getZoom() < minZoom) { places = []; render(); status({ zoomIn: true, message: t('osm.zoomIn') }); return; }
      const b = map.getBounds(); const key = [b.toBBoxString(), force].join('|');
      if (!force && !again && key === lastKey) return render(); lastKey = key;
      if (ctl) ctl.abort(); ctl = new AbortController(); const my = ctl;
      status({ loading: true });
      try {
        // erst sofort aus dem Cache zeichnen, dann (falls nötig) online nachladen
        const pre = await loadBounds(b.pad(0.1), { cacheOnly: true });
        if (my.signal.aborted || dead) return;
        if (pre.length) { places = pre; render(); }
        const res = await loadBounds(b.pad(0.1), { force: !!force, signal: my.signal });
        if (my.signal.aborted || dead) return;
        places = res; render();
        status({ loading: false, count: res.length, tooLarge: res.tooLarge, errors: res.errors.length, message: res.tooLarge ? t('osm.tooLarge') : res.errors.length ? t('osm.loadError') : '' });
      } catch (e) {
        if (isAbort(e)) return; console.warn('osm layer', e);
        status({ loading: false, error: e, message: t('osm.loadError') });
      }
    }
    const onMove = U.debounce(() => load(false), 400);
    const onZoom = () => render();
    map.on('moveend', onMove); map.on('zoomend', onZoom);
    TP.on('lang', () => { if (!dead) { render(); } });
    layer.on('add', () => load(false));
    return {
      layer,
      refresh: force => load(!!force, true),
      setKinds(k) { active = new Set(k && k.length ? k : []); render(); },
      get places() { return places.slice(); },
      destroy() { dead = true; if (ctl) ctl.abort(); map.off('moveend', onMove); map.off('zoomend', onZoom); layer.clearLayers(); if (map.hasLayer(layer)) map.removeLayer(layer); },
    };
  }

  /* ======================= Info-Panel ======================= */
  const panels = new Set();
  TP.on('lang', () => {
    for (const p of [...panels]) {
      if (!p.el.isConnected) { panels.delete(p); continue; }
      const fresh = renderInfo(p.place, Object.assign({}, p.det, { facts: extractFacts(p.place), costs: extractCosts(p.place), links: buildLinks(p.place, p.det && p.det.wikipedia ? { wikipedia: p.det.wikipedia } : null) }), p.extras);
      p.el.replaceWith(fresh); panels.delete(p);
    }
  });

  function lightbox(images, idx) {
    const ov = document.createElement('div'); ov.className = 'osm-lightbox'; ov.tabIndex = -1;
    const show = async i => {
      idx = (i + images.length) % images.length; const im = images[idx];
      const u = (await imageUrl(im.key)) || im.src;
      ov.innerHTML = `<button class="osm-lb-close" aria-label="${U.esc(t('osm.close'))}">×</button>` +
        (images.length > 1 ? '<button class="osm-lb-prev" aria-label="‹">‹</button><button class="osm-lb-next" aria-label="›">›</button>' : '') +
        `<figure><img src="${U.esc(u)}" alt="${U.esc(im.title)}"><figcaption>${U.esc(im.title)} – ${U.esc(t('osm.imgBy', { author: im.author, license: im.license }))} · <a href="${U.esc(im.pageUrl)}" target="_blank" rel="noopener">${U.esc(t('osm.imgSource'))}</a></figcaption></figure>`;
    };
    const close = () => { ov.remove(); document.removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); else if (e.key === 'ArrowRight') show(idx + 1); else if (e.key === 'ArrowLeft') show(idx - 1); };
    ov.addEventListener('click', e => {
      if (e.target.closest('.osm-lb-next')) return show(idx + 1);
      if (e.target.closest('.osm-lb-prev')) return show(idx - 1);
      if (e.target === ov || e.target.closest('.osm-lb-close')) close();
    });
    document.addEventListener('keydown', key);
    document.body.appendChild(ov); show(idx); ov.focus();
  }

  /** Seitenleisten-Panel zu einem Ort */
  function renderInfo(place, det, _extras) {
    det = det || { images: [], facts: extractFacts(place), costs: extractCosts(place), links: buildLinks(place, null) };
    const el = document.createElement('div'); el.className = 'osm-info';
    const row = x => `<tr><th>${U.esc(x.label)}</th><td>${linkify(x)}</td></tr>`;
    const linkify = x => {
      const v = U.esc(x.value);
      if (/^https?:\/\//.test(x.value) || /^www\./.test(x.value)) return `<a href="${U.esc(/^www\./.test(x.value) ? 'https://' + x.value : x.value)}" target="_blank" rel="noopener">${v}</a>`;
      if (x.label === t('osm.f.phone')) return splitList(x.value).map(p => `<a href="tel:${U.esc(p.replace(/[^\d+]/g, ''))}">${U.esc(p)}</a>`).join(', ');
      if (x.label === t('osm.f.email')) return `<a href="mailto:${v}">${v}</a>`;
      return v;
    };
    const upd = det.updated ? t('osm.updated', { date: U.fmtDateTime(new Date(det.updated)) }) + (det.stale ? ' ' + t('osm.staleOffline') : '') : t('osm.notUpdated');
    el.innerHTML =
      `<header class="osm-info-head"><span class="osm-ic osm-ic-${place.kind}">${svg(place.kind)}</span><div><h3>${U.esc(displayName(place))}</h3><div class="muted small">${U.esc(t('osm.kind.' + place.kind))}</div></div></header>` +
      `<div class="osm-user-extras" data-place-id="${U.esc(place.id)}"></div>` +
      `<section class="osm-gallery-wrap">${det.images && det.images.length ? `<div class="osm-gallery">${det.images.map((im, i) => `<button class="osm-thumb" data-i="${i}" title="${U.esc(im.title)}"><img alt="${U.esc(im.title)}" loading="lazy"></button>`).join('')}</div>` : `<p class="muted small">${U.esc(t('osm.noImages'))}</p>`}</section>` +
      `<section><h4>${U.esc(t('osm.description'))}</h4>${det.description ? `<p class="osm-desc">${U.esc(det.description)}</p>` : `<p class="muted small">${U.esc(t('osm.noDescription'))}</p>`}` +
      (det.wikipedia && det.wikipedia.url ? `<p class="small"><a href="${U.esc(det.wikipedia.url)}" target="_blank" rel="noopener">Wikipedia: ${U.esc(det.wikipedia.title)}</a></p>` : '') + '</section>' +
      `<section><h4>${U.esc(t('osm.facts'))}</h4>${det.facts.length ? `<table class="osm-facts">${det.facts.map(row).join('')}</table>` : `<p class="muted small">${U.esc(t('osm.noFacts'))}</p>`}</section>` +
      `<section><h4>${U.esc(t('osm.costs'))}</h4><table class="osm-facts osm-costs">${det.costs.map(c => c.unknown ? `<tr><td colspan="2" class="muted small">${U.esc(c.value)}</td></tr>` : row(c)).join('')}</table></section>` +
      `<section><h4>${U.esc(t('osm.links'))}</h4><ul class="osm-links">${det.links.map(l => `<li><a href="${U.esc(l.url)}" target="_blank" rel="noopener">${U.esc(l.label)}</a></li>`).join('')}</ul></section>` +
      (det.images && det.images.length ? `<section class="osm-credits small muted">${det.images.map(im => `<div><a href="${U.esc(im.pageUrl)}" target="_blank" rel="noopener">${U.esc(im.title)}</a> – ${U.esc(t('osm.imgBy', { author: im.author, license: im.license }))}</div>`).join('')}</section>` : '') +
      `<footer class="osm-info-foot"><span class="small muted osm-upd">${U.esc(upd)}</span><button class="btn sm osm-refresh">${U.esc(t('osm.refresh'))}</button></footer>` +
      `<p class="small muted osm-attrib">${U.esc(t('osm.attrib'))}</p>`;
    // vorhandenen Nutzer-Container (von der App befüllt) übernehmen
    if (_extras) el.querySelector('.osm-user-extras').replaceWith(_extras);
    const extras = el.querySelector('.osm-user-extras');
    // Bilder laden (offline aus 'media', sonst Fallback-URL wenn online)
    U.$$('.osm-thumb', el).forEach(async b => {
      const im = det.images[+b.dataset.i]; const img = b.querySelector('img');
      const u = await imageUrl(im.key);
      if (u) img.src = u; else if (TP.net.isOnline() && im.src) img.src = im.src; else b.remove();
      img.onerror = () => b.remove();
    });
    el.addEventListener('click', async e => {
      const th = e.target.closest('.osm-thumb'); if (th) return lightbox(det.images, +th.dataset.i);
      const rf = e.target.closest('.osm-refresh'); if (!rf) return;
      rf.disabled = true; rf.textContent = t('osm.refreshing');
      try {
        const d2 = await details(place, { force: true });
        const fresh = renderInfo(place, d2, extras); el.replaceWith(fresh);
        for (const p of panels) if (p.el === el) panels.delete(p);
      } catch (err) { console.warn(err); U.toast(t('osm.loadError')); rf.disabled = false; rf.textContent = t('osm.refresh'); }
    });
    panels.add({ el, place, det, extras });
    return el;
  }

  /* ======================= Offline-Vorabladen, Suche, Statistik ======================= */
  function estimateCells(boundsList) {
    const s = new Set(); (boundsList || []).forEach(b => cellsForBounds(b).forEach(c => s.add(c.key))); return s.size;
  }
  async function downloadArea(boundsList, { withDetails = false, onProgress, signal, force = false } = {}) {
    const map = new Map(); (boundsList || []).forEach(b => cellsForBounds(b).forEach(c => map.set(c.key, c)));
    const cells = [...map.values()];
    // onProgress(anteil 0…1, text, {phase, done, total})
    const split = withDetails ? 0.4 : 1;
    const prog = (phase, done, total) => {
      if (!onProgress) return;
      const f = total ? done / total : 1, frac = phase === 'cells' ? f * split : split + f * (1 - split);
      const text = `${t(phase === 'cells' ? 'osm.progCells' : 'osm.progDetails')} ${done}/${total}`;
      try { onProgress(Math.min(1, frac), text, { phase, done, total }); } catch { }
    };
    prog('cells', 0, cells.length);
    const r = await loadCells(cells, { force, signal, maxFetch: 0, onBatch: (d, n) => prog('cells', Math.round(cells.length * d / n), cells.length) });
    const raw = []; Object.values(r.entries).forEach(e => raw.push(...e.data));
    const places = groupPlaces(raw);
    if (withDetails && TP.net.isOnline()) {
      for (let i = 0; i < places.length; i++) {
        if (signal && signal.aborted) throw abortErr();
        prog('details', i, places.length);
        try { await details(places[i], { signal }); } catch (e) { if (isAbort(e)) throw e; }
      }
      prog('details', places.length, places.length);
    }
    return { cells: Object.keys(r.entries).length, places: places.length, errors: r.errors.length };
  }
  /** Offline-Suche nach Namen in allen gespeicherten Zellen */
  /** near {lat,lng} (z. B. Kartenmitte): nahe Treffer zuerst, mitgelieferte Kacheln in der Nähe bevorzugt */
  async function search(query, { limit = 50, near = null } = {}) {
    const q = norm(query); if (!q) return [];
    let all = []; try { all = await TP.db.getAll('osm', 'cell:'); } catch { }
    const raw = []; all.forEach(e => e && e.data && raw.push(...e.data));
    // mitgelieferter Bestand: nur Kacheln laden, deren Namensindex passt
    const m = bundleMeta();
    if (m) {
      // nur die passenden Kacheln durchsuchen (nicht alles, was beim Kartenansehen geladen wurde)
      for (const tk of (await bundleSearchTiles(q, near)).slice(0, 12)) { await loadTile(tk, m); const own = bundle.byTile.get(tk); if (own) raw.push(...own); }
    }
    const hit = p => [p.name, p.tags && p.tags.lock_name, p.tags && p.tags['name:en'], p.tags && p.tags['name:de'], p.waterwayName].some(n => n && norm(n).includes(q));
    // Schleusen: Treffer plus nahe Tore/Kammern (für die Gruppierung), nicht alle geladenen Schleusen
    const hits = raw.filter(hit), hitLocks = hits.filter(p => p.kind === 'lock');
    const nearLocks = hitLocks.length ? raw.filter(p => p.kind === 'lock' && !hit(p) && hitLocks.some(h => Math.abs(h.lat - p.lat) < 0.02 && Math.abs(h.lng - p.lng) < 0.03)) : [];
    return groupPlaces(hits.concat(nearLocks)).filter(hit)
      .map(p => [p, near ? TP.nav.rhumb(near, p).dist : 0])
      .sort(([a, da], [b, db]) => (norm(a.name).startsWith(q) ? 0 : 1) - (norm(b.name).startsWith(q) ? 0 : 1) || prio(b) - prio(a) || da - db)
      .slice(0, limit).map(x => x[0]);
  }
  async function stats() {
    const c = p => TP.db.countPrefix('osm', p).catch(() => 0);
    return { cells: await c('cell:'), details: await c('det:'), images: await TP.db.countPrefix('media', 'osmimg:').catch(() => 0), bundle: bundleInfo() };
  }
  async function clear() {
    mem.clear(); urlCache.forEach(u => URL.revokeObjectURL(u)); urlCache.clear();
    await Promise.all([TP.db.deletePrefix('osm', 'cell:'), TP.db.deletePrefix('osm', 'det:'), TP.db.deletePrefix('media', 'osmimg:')].map(p => p.catch(() => { })));
  }

  TP.osm = {
    KINDS, CELL, MAX_AGE, BUNDLE_MAX_AGE, bundleInfo,
    loadBounds, details, imageUrl, createLayer, renderInfo, downloadArea, estimateCells, search, stats, clear,
    displayName, icon: kind => svg(kind),
    // intern / für Tests
    classify, cellKey, cellsForBounds, makeBatches, groupPlaces, groupLocks, extractFacts, extractCosts, buildLinks, overpassQuery, fromElement, parseImageTag, bundleCell, _bundle: bundle,
  };
})(window.TP);
