/* Tests für TP.osm (Häfen, Ankerplätze, Schleusen aus OpenStreetMap) */
(function () {
  if (!window.TP || !TP.osm) return;
  const O = TP.osm;
  const withLang = async (l, fn) => { const old = TP.i18n.lang; TP.i18n.lang = l; try { return await fn(); } finally { TP.i18n.lang = old; } };

  TEST.test('osm: Klassifikation der Tags', () => {
    TEST.eq(O.classify({ leisure: 'marina' }), 'marina');
    TEST.eq(O.classify({ 'seamark:type': 'harbour', 'seamark:harbour:category': 'marina' }), 'marina');
    TEST.eq(O.classify({ harbour: 'yes', name: 'Stadthafen' }), 'marina');
    TEST.eq(O.classify({ 'seamark:type': 'anchorage' }), 'anchorage');
    TEST.eq(O.classify({ anchorage: 'yes' }), 'anchorage');
    TEST.eq(O.classify({ 'seamark:type': 'mooring', 'seamark:mooring:category': 'buoy' }), 'mooring');
    TEST.eq(O.classify({ 'seamark:type': 'mooring', 'seamark:mooring:category': 'dolphin' }), null, 'Dalben sind kein Bojenfeld');
    TEST.eq(O.classify({ waterway: 'fuel' }), 'fuel');
    TEST.eq(O.classify({ amenity: 'fuel', boat: 'yes' }), 'fuel');
    TEST.eq(O.classify({ amenity: 'fuel' }), null, 'Autotankstelle');
    TEST.eq(O.classify({ 'seamark:type': 'small_craft_facility', 'seamark:small_craft_facility:category': 'toilets;fuel_station' }), 'fuel');
    TEST.eq(O.classify({ waterway: 'lock_gate' }), 'lock');
    TEST.eq(O.classify({ waterway: 'canal', lock: 'yes' }), 'lock');
    TEST.eq(O.classify({ 'seamark:type': 'gate', 'seamark:gate:category': 'lock' }), 'lock');
    TEST.eq(O.classify({ 'seamark:type': 'gate', 'seamark:gate:category': 'flood_barrage' }), null);
    TEST.eq(O.classify({ highway: 'residential' }), null);
  });

  TEST.test('osm: Zellschlüssel und Zellen', () => {
    TEST.eq(O.cellKey(43.51, 16.44), 'cell:43.50:16.25');
    TEST.eq(O.cellKey(-0.1, -0.1), 'cell:-0.25:-0.25');
    TEST.eq(O.cellKey(54.25, 10.0), 'cell:54.25:10.00');
    const c = O.cellsForBounds({ south: 43.49, west: 16.40, north: 43.52, east: 16.46 });
    TEST.eq(c.length, 2); TEST.eq(c[0].key, 'cell:43.25:16.25'); TEST.eq(c[1].key, 'cell:43.50:16.25');
    TEST.eq(O.cellsForBounds({ south: 43.26, west: 16.30, north: 43.49, east: 16.46 }).length, 1);
    TEST.eq(O.cellsForBounds([43.1, 16.1, 43.6, 16.6]).length, 9);
    TEST.eq(O.estimateCells([[43.1, 16.1, 43.6, 16.6], [43.3, 16.3, 43.4, 16.4]]), 9, 'Duplikate zählen einmal');
    const b = O.makeBatches(O.cellsForBounds([43.0, 16.0, 43.9, 16.9]));
    TEST.eq(b.reduce((s, x) => s + x.cells.length, 0), 16); TEST.ok(b.every(x => x.cells.length <= 4), 'max 2×2 pro Abfrage');
    TEST.ok(/\[bbox:43,16,43\.5,16\.5\]/.test(O.overpassQuery({ s: 43, w: 16, n: 43.5, e: 16.5 })), 'bbox in Abfrage');
  });

  TEST.test('osm: mitgelieferter Bestand (Kacheln, Weltbestand, Alter)', async () => {
    const B = O._bundle, saved = window.TP_PLACES_META;
    const reset = () => { B.tiles.clear(); B.cells.clear(); };
    try {
      // vollständiger Weltbestand ohne Kachel → Gebiet gilt als „keine Orte“, kein Online-Abruf nötig
      window.TP_PLACES_META = { date: new Date().toISOString().slice(0, 10), tile: 5, cell: 0.25, count: 0, complete: true, tiles: {} }; reset();
      const e = await O.bundleCell('cell:-60.00:-120.00');
      TEST.ok(e && e.bundle && Array.isArray(e.data) && e.data.length === 0, 'leere Zelle aus dem Bestand');
      // unvollständiger Bestand ohne Kachel → nicht abgedeckt
      window.TP_PLACES_META = Object.assign({}, window.TP_PLACES_META, { complete: false }); reset();
      TEST.eq(await O.bundleCell('cell:-60.00:-120.00'), null, 'nicht abgedeckt');
      TEST.ok(O.BUNDLE_MAX_AGE > O.MAX_AGE, 'Bestand gilt länger als Online-Cache');
    } finally { window.TP_PLACES_META = saved; reset(); }
    // echter Bestand (falls vorhanden): Split
    if (saved && saved.tiles && saved.tiles['40_15']) {
      const r = await O.loadBounds([43.49, 16.40, 43.52, 16.46], { cacheOnly: true });
      TEST.ok(r.some(p => p.kind === 'marina'), 'Marina in Split aus dem Bestand');
      TEST.eq(r.missing, 0, 'keine fehlenden Zellen');
      const s = await O.search('split');
      TEST.ok(s.length >= 1, 'Suche findet Orte im Bestand');
    }
  });

  TEST.test('osm: Overpass-Element → Ort', () => {
    const p = O.fromElement({ type: 'way', id: 5, center: { lat: 43.5, lon: 16.4 }, tags: { leisure: 'marina', name: 'ACI Split' } });
    TEST.eq(p.id, 'way/5'); TEST.eq(p.kind, 'marina'); TEST.eq(p.name, 'ACI Split'); TEST.close(p.lng, 16.4);
    TEST.eq(O.fromElement({ type: 'node', id: 1, lat: 1, lon: 1, tags: { shop: 'bakery' } }), null);
  });

  TEST.test('osm: Schleusen gruppieren (Kiel-Holtenau-Muster)', () => {
    const items = [
      { id: 'way/1', kind: 'lock', lat: 54.36554, lng: 10.14188, tags: { lock: 'yes', waterway: 'canal', name: 'Nord-Ostsee-Kanal', lock_name: 'neue Schleuse Kiel-Holtenau', description: 'Südkammer', maxlength: '310', maxwidth: '42', vhf: '12' } },
      { id: 'way/2', kind: 'lock', lat: 54.36609, lng: 10.14210, tags: { lock: 'yes', waterway: 'canal', name: 'Nord-Ostsee-Kanal', lock_name: 'neue Schleuse Kiel-Holtenau', description: 'Nordkammer' } },
      { id: 'node/3', kind: 'lock', lat: 54.36595, lng: 10.14302, tags: { waterway: 'lock_gate', 'seamark:type': 'gate' } },
      { id: 'node/4', kind: 'lock', lat: 54.36542, lng: 10.14276, tags: { waterway: 'lock_gate' } },
      { id: 'way/5', kind: 'lock', lat: 54.36647, lng: 10.13957, tags: { waterway: 'lock_gate' } },
      // weit entfernte, unbenannte Tore einer anderen Schleuse
      { id: 'node/10', kind: 'lock', lat: 50.0, lng: 7.0, tags: { waterway: 'lock_gate' } },
      { id: 'node/11', kind: 'lock', lat: 50.0008, lng: 7.0005, tags: { waterway: 'lock_gate' } },
    ];
    const g = O.groupPlaces(items);
    TEST.eq(g.length, 2, 'zwei Schleusen');
    const kiel = g.find(p => p.name === 'neue Schleuse Kiel-Holtenau');
    TEST.ok(kiel, 'Kiel gefunden'); TEST.eq(kiel.kind, 'lock'); TEST.eq(kiel.members.length, 5); TEST.eq(kiel.chambers.length, 2); TEST.eq(kiel.gates, 3);
    TEST.eq(kiel.waterwayName, 'Nord-Ostsee-Kanal'); TEST.eq(kiel.id, 'way/1');
    const other = g.find(p => p !== kiel); TEST.eq(other.members.length, 2); TEST.eq(other.name, null);
    TEST.ok(/Schleuse|Lock/.test(O.displayName(other)));
  });

  TEST.test('osm: Dubletten und Bojenfelder', () => {
    const g = O.groupPlaces([
      { id: 'way/1', kind: 'marina', name: 'ACI Split', lat: 43.5, lng: 16.43, tags: { leisure: 'marina', name: 'ACI Split', phone: '1' } },
      { id: 'node/2', kind: 'marina', name: 'ACI Split', lat: 43.501, lng: 16.431, tags: { 'seamark:type': 'harbour', name: 'ACI Split', vhf: '17' } },
      { id: 'node/3', kind: 'mooring', lat: 43.6, lng: 16.6, tags: { 'seamark:type': 'mooring', 'seamark:mooring:category': 'buoy' } },
      { id: 'node/4', kind: 'mooring', lat: 43.6005, lng: 16.6005, tags: { 'seamark:type': 'mooring', 'seamark:mooring:category': 'buoy' } },
      { id: 'node/5', kind: 'mooring', lat: 43.601, lng: 16.6, tags: { 'seamark:type': 'mooring', 'seamark:mooring:category': 'buoy' } },
      { id: 'way/6', kind: 'marina', lat: 44, lng: 15, tags: { harbour: 'yes' } },
    ]);
    const m = g.filter(p => p.kind === 'marina'); TEST.eq(m.length, 1, 'eine Marina'); TEST.eq(m[0].tags.vhf, '17', 'Tags zusammengeführt');
    const b = g.filter(p => p.kind === 'mooring'); TEST.eq(b.length, 1, 'ein Bojenfeld'); TEST.eq(b[0].count, 3);
  });

  TEST.test('osm: Fakten aus Tags', () => withLang('de', () => {
    const place = { id: 'way/1', kind: 'marina', name: 'M', lat: 43.5, lng: 16.4, tags: {
      leisure: 'marina', 'communication:vhf': '17', phone: '+385 21 398 548', website: 'https://www.aci-marinas.com', capacity: '355', maxlength: '60',
      power_supply: 'yes', drinking_water: 'yes', toilets: 'yes', shower: 'yes', internet_access: 'wlan', 'seamark:small_craft_facility:category': 'laundrette;chandler;slipway',
      opening_hours: '24/7' } };
    const f = O.extractFacts(place); const get = l => (f.find(x => x.label === l) || {}).value;
    TEST.eq(get('UKW-Kanal'), '17'); TEST.eq(get('Telefon'), '+385 21 398 548'); TEST.eq(get('Liegeplätze'), '355'); TEST.eq(get('Max. Länge'), '60 m');
    TEST.eq(get('Landstrom'), 'ja'); TEST.eq(get('Trinkwasser'), 'ja'); TEST.eq(get('Öffnungszeiten'), '24/7'); TEST.eq(get('WLAN'), 'wlan');
    TEST.ok(/Waschmaschine/.test(get('Einrichtungen')) && /Slipanlage/.test(get('Einrichtungen')), 'Einrichtungen');
    return withLang('en', () => { const e = O.extractFacts(place); TEST.ok(e.some(x => x.label === 'VHF channel' && x.value === '17'), 'englisch'); TEST.ok(e.some(x => x.label === 'Shore power' && x.value === 'yes')); });
  }));

  TEST.test('osm: Schleusen-Fakten', () => withLang('de', () => {
    const g = O.groupPlaces([
      { id: 'way/1', kind: 'lock', lat: 50.35, lng: 7.6, tags: { lock: 'yes', waterway: 'river', name: 'Mosel', lock_name: 'Koblenz', maxlength: '170', maxwidth: '12', maxdraught: '3.5', vhf: '78', operator: 'WSA', 'lock:height': '6.5', opening_hours: 'Mo-Su 06:00-22:00' } },
      { id: 'node/2', kind: 'lock', lat: 50.3505, lng: 7.6004, tags: { waterway: 'lock_gate' } },
    ]);
    TEST.eq(g.length, 1);
    const f = O.extractFacts(g[0]); const get = l => (f.find(x => x.label === l) || {}).value;
    TEST.eq(get('Schleusenname'), 'Koblenz'); TEST.eq(get('Wasserstraße'), 'Mosel'); TEST.eq(get('UKW-Kanal'), '78'); TEST.eq(get('Max. Tiefgang'), '3,5 m');
    TEST.eq(get('Max. Breite'), '12 m'); TEST.eq(get('Hubhöhe'), '6,5 m'); TEST.eq(get('Betreiber'), 'WSA'); TEST.eq(get('Öffnungszeiten'), 'Mo-Su 06:00-22:00');
    TEST.eq(get('Tore (in OSM)'), '1');
  }));

  TEST.test('osm: Kosten aus fee/charge', () => withLang('de', () => {
    const c1 = O.extractCosts({ kind: 'marina', tags: { fee: 'yes', charge: '4 EUR/m/night', 'charge:electricity': '5 EUR' } });
    TEST.ok(c1.some(x => x.label === 'Preis' && x.value === '4 EUR/m/night'));
    TEST.ok(c1.some(x => /electricity/.test(x.label) && x.value === '5 EUR'));
    TEST.ok(c1.some(x => x.value === 'gebührenpflichtig (Höhe unbekannt)'));
    TEST.ok(!c1.some(x => x.unknown));
    const c2 = O.extractCosts({ kind: 'anchorage', tags: {} }); TEST.eq(c2.length, 1); TEST.ok(c2[0].unknown && /unbekannt/.test(c2[0].value));
    const c3 = O.extractCosts({ kind: 'anchorage', tags: { fee: 'no' } }); TEST.eq(c3[0].value, 'kostenlos'); TEST.ok(!c3.some(x => x.unknown));
    const c4 = O.extractCosts({ kind: 'marina', tags: { fee: 'yes' } }); TEST.ok(c4.some(x => x.unknown), 'Höhe unbekannt → Hinweis');
  }));

  TEST.test('osm: Bild-Tags & Links', () => {
    TEST.eq(O.parseImageTag('https://commons.wikimedia.org/wiki/File:Split_marina.jpg').title, 'File:Split marina.jpg');
    TEST.eq(O.parseImageTag('File:A b.jpg').title, 'File:A b.jpg');
    TEST.eq(O.parseImageTag('https://upload.wikimedia.org/wikipedia/commons/a/ab/Foo_bar.jpg').title, 'File:Foo bar.jpg');
    TEST.eq(O.parseImageTag('https://example.com/x.jpg').url, 'https://example.com/x.jpg');
    TEST.eq(O.parseImageTag('hello'), null);
    const l = O.buildLinks({ id: 'node/42', kind: 'marina', name: 'X', lat: 1, lng: 2, tags: { website: 'example.org', wikipedia: 'de:Split' } }, null);
    TEST.ok(l.some(x => x.url === 'https://www.openstreetmap.org/node/42'));
    TEST.ok(l.some(x => x.url === 'https://example.org'));
    TEST.ok(l.some(x => /de\.wikipedia\.org\/wiki\/Split/.test(x.url)));
    TEST.ok(l.some(x => /duckduckgo/.test(x.url)));
  });

  TEST.test('osm: renderInfo ohne Netz', () => {
    const place = { id: 'node/1', kind: 'lock', name: 'Test', lat: 1, lng: 2, tags: { lock_name: 'Test', waterway: 'lock_gate' } };
    const el = O.renderInfo(place, { updated: null, description: null, wikipedia: null, images: [], facts: O.extractFacts(place), costs: O.extractCosts(place), links: O.buildLinks(place) });
    TEST.ok(el.querySelector('.osm-user-extras[data-place-id="node/1"]'), 'extras-Container');
    TEST.ok(el.querySelector('.osm-refresh'), 'Aktualisieren-Knopf');
    TEST.ok(el.textContent.includes('Test'));
  });

  /* ---------- Online ---------- */
  TEST.test('osm (online): Marinas bei Split', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await O.loadBounds({ south: 43.49, west: 16.40, north: 43.52, east: 16.46 });
    TEST.ok(r.filter(p => p.kind === 'marina').length >= 1, 'mind. 1 Marina, gefunden: ' + r.length + ' Fehler: ' + r.errors.map(e => e.message).join());
    const again = await O.loadBounds({ south: 43.49, west: 16.40, north: 43.52, east: 16.46 });
    TEST.eq(again.length, r.length, 'aus Cache gleich');
    const s = await O.search('split'); TEST.ok(s.length >= 1, 'Offline-Suche');
  });

  TEST.test('osm (online): Schleusen Kiel-Holtenau', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await O.loadBounds({ south: 54.355, west: 10.12, north: 54.375, east: 10.16 });
    const locks = r.filter(p => p.kind === 'lock');
    TEST.ok(locks.length >= 1, 'Schleuse gefunden');
    TEST.ok(locks.length <= 6, 'Tore gruppiert (' + locks.length + ')');
    TEST.ok(locks.some(p => /Holtenau/.test(p.name || '')), 'Name Holtenau: ' + locks.map(p => p.name).join('|'));
  });

  TEST.test('osm (online): Schleuse Koblenz/Mosel', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await O.loadBounds({ south: 50.34, west: 7.56, north: 50.37, east: 7.61 });
    TEST.ok(r.some(p => p.kind === 'lock'), 'Schleuse an der Mosel: ' + r.length + ' Fehler: ' + r.errors.map(e => e.message).join());
  });

  TEST.test('osm (online): details() einer Marina', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await O.loadBounds({ south: 43.49, west: 16.40, north: 43.52, east: 16.46 });
    const m = r.filter(p => p.kind === 'marina').sort((a, b) => Object.keys(b.tags).length - Object.keys(a.tags).length)[0];
    TEST.ok(m, 'Marina');
    const d = await O.details(m, { force: true });
    TEST.ok(d.updated > 0, 'aktualisiert'); TEST.ok(d.facts.length >= 1, 'Fakten'); TEST.ok(d.costs.length >= 1, 'Kosten'); TEST.ok(d.links.length >= 2, 'Links');
    TEST.ok(Array.isArray(d.images), 'Bilder-Array');
    if (d.images.length) { const u = await O.imageUrl(d.images[0].key); TEST.ok(u === null || /^blob:/.test(u), 'objectURL'); }
    const st = await O.stats(); TEST.ok(st.cells >= 1 && st.details >= 1, 'stats');
  });
})();
