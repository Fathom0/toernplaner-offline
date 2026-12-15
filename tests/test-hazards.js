/* Tests für js/hazards.js (Brücken, Befahrbarkeit, Gebiete, Tiefe, Schleusen, opening_hours) */
'use strict';
(function () {
  if (!window.TP || !TP.hazards) return;
  const T = window.TEST, H = TP.hazards, HI = H._;
  const withLang = (l, fn) => { const o = TP.i18n.lang; TP.i18n.lang = l; try { return fn(); } finally { TP.i18n.lang = o; } };
  const D = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);
  // 2026-12-07 ist ein Montag
  const MON = (h, m = 0) => D(2026, 12, 7, h, m), SAT = (h, m = 0) => D(2026, 12, 12, h, m), SUN = (h, m = 0) => D(2026, 12, 13, h, m);

  T.test('hazards: opening_hours – Grundformen', () => {
    T.eq(H.openingHours('24/7').isOpen(MON(3)), true, '24/7');
    const oh = H.openingHours('Mo-Fr 06:00-22:00; Sa,Su 08:00-20:00');
    T.ok(oh.ok, 'ok');
    T.eq(oh.isOpen(MON(5, 59)), false, 'Mo 5:59'); T.eq(oh.isOpen(MON(6)), true, 'Mo 6:00'); T.eq(oh.isOpen(MON(22)), false, 'Mo 22:00');
    T.eq(oh.isOpen(SAT(7)), false, 'Sa 7:00'); T.eq(oh.isOpen(SUN(19, 59)), true, 'So 19:59');
    T.eq(oh.nextOpen(MON(23)).getTime(), D(2026, 12, 8, 6).getTime(), 'nächste Öffnung Di 6:00');
    T.eq(oh.nextOpen(D(2026, 12, 11, 23)).getTime(), SAT(8).getTime(), 'Fr 23 → Sa 8:00');
    T.eq(oh.nextOpen(MON(10)).getTime(), MON(10).getTime(), 'offen → selbe Zeit');
    // Zusatzregel mit Komma, Mittagspause, PH ignoriert
    const o2 = H.openingHours('Mo-Fr 08:00-12:00,13:00-17:00, Sa 09:00-12:00; PH off');
    T.eq(o2.isOpen(MON(12, 30)), false, 'Pause'); T.eq(o2.isOpen(MON(13, 30)), true, 'Nachmittag'); T.eq(o2.isOpen(SAT(10)), true, 'Sa'); T.eq(o2.isOpen(SUN(10)), false, 'So');
    T.eq(o2.nextOpen(MON(12, 10)).getTime(), MON(13).getTime(), 'nach Pause');
    // Mo-Fr,PH
    T.eq(H.openingHours('Mo-Fr,PH 07:00-19:00').isOpen(MON(8)), true, 'Mo-Fr,PH');
  });

  T.test('hazards: opening_hours – off, über Mitternacht, Saison, Sonne, unbekannt', () => {
    T.eq(H.openingHours('off').isOpen(MON(12)), false, 'off'); T.eq(H.openingHours('off').nextOpen(MON(12)), null, 'nie');
    const n = H.openingHours('Fr-Sa 22:00-02:00');
    T.eq(n.isOpen(SAT(1)), true, 'Sa 1:00 (von Fr)'); T.eq(n.isOpen(SUN(1)), true, 'So 1:00 (von Sa)'); T.eq(n.isOpen(MON(1)), false, 'Mo 1:00');
    const s = H.openingHours('Apr-Oct: Mo-Su 08:00-20:00; Nov-Mar off');
    T.eq(s.isOpen(D(2026, 7, 1, 12)), true, 'Juli'); T.eq(s.isOpen(D(2026, 12, 1, 12)), false, 'Dezember');
    T.eq(s.nextOpen(D(2026, 3, 30, 12)).getTime(), D(2026, 4, 1, 8).getTime(), 'Saisonbeginn');
    const s2 = H.openingHours('May 15-Sep 15 09:00-18:00');
    T.eq(s2.isOpen(D(2026, 5, 20, 10)), true, 'Mai 20'); T.eq(s2.isOpen(D(2026, 5, 10, 10)), false, 'Mai 10');
    const sun = H.openingHours('sunrise-sunset', { lat: 54.3, lng: 10.1 });
    T.eq(sun.isOpen(D(2026, 6, 21, 12)), true, 'Mittag'); T.eq(sun.isOpen(D(2026, 6, 21, 1)), false, 'Nacht');
    const nx = sun.nextOpen(D(2026, 12, 21, 2));
    T.ok(nx && nx.getHours() >= 7 && nx.getHours() <= 9, 'Sonnenaufgang Dez. Kiel ~8:30: ' + nx);
    T.eq(H.openingHours('sunrise-20:00', { lat: 54.3, lng: 10.1 }).isOpen(D(2026, 6, 21, 19)), true, 'sunrise-20:00');
    const off = H.openingHours('(sunrise+01:00)-(sunset-01:00)', { lat: 54.3, lng: 10.1 });
    T.ok(off.ok, 'Versatz'); T.eq(off.isOpen(D(2026, 12, 21, 12)), true); T.eq(off.isOpen(D(2026, 12, 21, 16, 0)), false, 'Dez. 16:00 nach sunset-1h');
    const u = H.openingHours('nach Absprache');
    T.eq(u.ok, false); T.eq(u.isOpen(MON(10)), null); T.eq(u.nextOpen(MON(10)), null);
    T.eq(H.openingHours('').ok, false); T.eq(H.openingHours(null).isOpen(MON(1)), null);
    T.eq(H.openingHours('Mo-Fr').isOpen(MON(3)), true, 'nur Tage = ganztägig');
    T.eq(H.openingHours('Mo-Su 06:00-22:00 "nur nach Anmeldung"').isOpen(MON(7)), true, 'Kommentar');
  });

  T.test('hazards: bridgeWait – Öffnungszeiten beweglicher Brücken', () => {
    const br = { type: 'bridge', data: { movable: 'bascule', mustOpen: true, openingHours: 'Mo-Fr 06:00-22:00; Sa,Su 08:00-20:00' } };
    let w = H.bridgeWait(br, MON(10)); T.eq(w.waitMin, 0); T.eq(w.passMin, H.BRIDGE_PASS_MIN);
    w = H.bridgeWait(br, SAT(7, 30)); T.eq(w.waitMin, 30, 'Sa 7:30 → 30 min');
    T.eq(H.bridgeWait({ data: { movable: 'swing', mustOpen: false } }, MON(3)), null, 'passierbar ohne Öffnung');
    T.eq(H.bridgeWait({ data: { clearance: 5 } }, MON(3)), null, 'feste Brücke');
    w = H.bridgeWait({ data: { movable: 'lift', mustOpen: true } }, MON(3)); T.eq(w.unknown, true); T.eq(w.waitMin, 0);
  });

  T.test('hazards: lockWait', () => {
    const lock = { lat: 54.36, lng: 10.13, openingHours: 'Mo-Fr 06:00-22:00; Sa,Su 08:00-20:00' };
    let w = H.lockWait(lock, MON(10)); T.eq(w.waitMin, 0); T.eq(w.closed, false); T.eq(w.unknown, false); T.eq(w.opensAt, null);
    w = H.lockWait(lock, SAT(7, 15)); T.eq(w.waitMin, 45, 'Sa 7:15 → 45 min'); T.eq(w.opensAt.getTime(), SAT(8).getTime());
    w = H.lockWait({ openingHours: null }, MON(3)); T.eq(w.unknown, true); T.eq(w.waitMin, 0);
    w = H.lockWait({ openingHours: 'bei Bedarf' }, MON(3)); T.eq(w.unknown, true);
    w = H.lockWait({ openingHours: 'off' }, MON(3)); T.eq(w.closed, true); T.eq(w.waitMin, Infinity);
    w = H.lockWait({ place: { tags: { 'lock:opening_hours': 'Mo-Su 07:00-19:00' } } }, MON(6)); T.eq(w.waitMin, 60, 'aus place.tags');
  });

  T.test('hazards: Maße parsen, Passierdauer', () => {
    T.eq(HI.parseMeters('4.5'), 4.5); T.eq(HI.parseMeters('4,40 m'), 4.4); T.eq(HI.parseMeters('42'), 42); T.close(HI.parseMeters("13'"), 3.96, 0.01);
    T.eq(HI.parseMeters(null), null); T.eq(HI.parseMeters('default'), null);
    T.eq(HI.estimatePassMin({ tags: {} }), 30);
    T.eq(HI.estimatePassMin({ tags: { CEMT: 'Vb' } }), 45);
    T.eq(HI.estimatePassMin({ tags: {}, chambers: [{ maxlength: '310' }] }), 45);
    T.eq(HI.estimatePassMin({ tags: { maxlength: '30' } }), 20);
    T.eq(HI.estimatePassMin({ tags: { 'lock:duration': '00:50' } }), 50);
  });

  T.test('hazards: Geometrie – Schnitt, Abstand, Polygon mit Loch, Ringe', () => {
    const x = HI.segIntersect({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: -1, lng: 0.5 }, { lat: 1, lng: 0.5 });
    T.ok(x, 'Schnitt'); T.close(x.lng, 0.5, 1e-9); T.close(x.lat, 0, 1e-9);
    T.eq(HI.segIntersect({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }, { lat: 0.1, lng: 0.5 }, { lat: 1, lng: 0.5 }), null, 'kein Schnitt');
    T.close(HI.pointSegDist({ lat: 0.001, lng: 0.5 }, { lat: 0, lng: 0 }, { lat: 0, lng: 1 }).d, 110.6, 0.5, 'Abstand');
    const outer = [[0, 0], [0, 1], [1, 1], [1, 0], [0, 0]], hole = [[0.4, 0.4], [0.4, 0.6], [0.6, 0.6], [0.6, 0.4], [0.4, 0.4]];
    T.eq(HI.pointInRings({ lat: 0.2, lng: 0.2 }, [outer, hole]), true); T.eq(HI.pointInRings({ lat: 0.5, lng: 0.5 }, [outer, hole]), false, 'Loch');
    T.eq(HI.pointInRings({ lat: 1.5, lng: 0.5 }, [outer]), false);
    const asm = HI.assembleRings([[[0, 0], [0, 1]], [[1, 1], [0, 1]], [[1, 1], [1, 0], [0, 0]], [[5, 5], [6, 6]]]);
    T.eq(asm.rings.length, 1, 'ein Ring'); T.eq(asm.rings[0].length, 5); T.eq(asm.open.length, 1, 'offener Rest');
    T.eq(HI.simplify([[0, 0], [0, 0.5], [0, 1], [0.000001, 1.5], [0, 2]], 0.0001).length, 2, 'vereinfacht');
  });

  T.test('hazards: Brückenbewertung (fest/beweglich, Masthöhe)', () => withLang('de', () => {
    const fixed = c => HI.bridgeProps([{ bridge: 'yes', 'seamark:bridge:clearance_height': String(c) }]);
    T.eq(HI.classifyBridge(fixed(42), 45).severity, 'block', '42 < 45');
    T.eq(HI.classifyBridge(fixed(45.3), 45).severity, 'warn', 'knapp');
    T.eq(HI.classifyBridge(fixed(50), 45), null, 'passt');
    T.eq(HI.classifyBridge(fixed(50), 0).severity, 'info', 'Masthöhe unbekannt');
    T.eq(HI.classifyBridge(HI.bridgeProps([{ bridge: 'yes' }]), 12).severity, 'info', 'Höhe unbekannt');
    const ww = HI.bridgeProps([{ bridge: 'yes', name: 'Weidendammer Brücke' }], [4.2]);
    T.eq(ww.clearance, 4.2, 'Höhe aus Wasserstraße'); T.eq(ww.name, 'Weidendammer Brücke');
    const cl = HI.classifyBridge(ww, 12); T.eq(cl.severity, 'block'); T.ok(TP.t(cl.key, cl.params).includes('4,2'), TP.t(cl.key, cl.params));
    const mov = HI.bridgeProps([{ bridge: 'yes', 'bridge:movable': 'bascule', 'seamark:bridge:clearance_height_closed': '3.1', opening_hours: 'Mo-Su 06:00-21:00' }]);
    T.eq(mov.movable, 'bascule'); T.eq(mov.clearanceClosed, 3.1); T.eq(mov.hours, 'Mo-Su 06:00-21:00');
    const mc = HI.classifyBridge(mov, 12); T.eq(mc.severity, 'warn', 'beweglich → Warnung');
    T.ok(TP.t(mc.key, mc.params).includes('Klappbrücke'), TP.t(mc.key, mc.params));
    T.eq(HI.classifyBridge(HI.bridgeProps([{ 'seamark:type': 'bridge', 'seamark:bridge:category': 'swing', 'seamark:bridge:clearance_height_closed': '20' }]), 12).severity, 'info', 'geschlossen hoch genug');
    T.eq(HI.classifyBridge(HI.bridgeProps([{ 'seamark:bridge:category': 'lifting', 'seamark:bridge:clearance_height_closed': '2', 'seamark:bridge:clearance_height_open': '9' }]), 12).severity, 'block', 'auch offen zu niedrig');
  }));

  // synthetische Szene: Kanal von West nach Ost bei 52.5° N, zwei Brücken
  const path = [{ lat: 52.5, lng: 13.30 }, { lat: 52.5, lng: 13.32 }, { lat: 52.5, lng: 13.34 }];
  const el = (id, c, t, g) => { const e = HI.compactElement(Object.assign({ type: 'way', id, tags: t }, g ? { geometry: g.map(([lat, lon]) => ({ lat, lon })) } : {})); if (c) T.eq(e.c, c, 'Klasse ' + id); return e; };

  T.test('hazards: Brücken entlang des Pfads → block + avoid, Zusammenfassen', () => withLang('de', () => {
    const els = [
      el(1, 'bridge', { bridge: 'yes', highway: 'primary', name: 'Niedrige Brücke' }, [[52.4995, 13.31], [52.5005, 13.31]]),
      el(2, 'bridge', { bridge: 'yes', railway: 'rail' }, [[52.4995, 13.3102], [52.5005, 13.3102]]),   // gleiche Brücke (14 m daneben)
      el(3, 'ww', { waterway: 'canal', name: 'Testkanal', maxheight: '4.0' }, [[52.5, 13.305], [52.5, 13.315]]),
      el(4, 'bridge', { bridge: 'yes', 'seamark:bridge:clearance_height': '20' }, [[52.499, 13.33], [52.501, 13.33]]),
      el(5, 'bridge', { bridge: 'yes' }, [[52.51, 13.33], [52.52, 13.33]]),   // weit weg
    ];
    const used = new Set();
    const r = HI.evalBridges(path, els, HI.normBoat({ airDraft: 12 }), used);
    T.eq(r.issues.length, 1, 'eine Meldung (hohe Brücke passt): ' + JSON.stringify(r.issues.map(i => i.title)));
    const is = r.issues[0];
    T.eq(is.type, 'bridge'); T.eq(is.severity, 'block'); T.eq(is.legIndex, 0); T.eq(is.data.clearance, 4);
    T.eq(is.data.osm.length, 2, 'zwei Wege einer Brücke'); T.eq(is.title, 'Brücke Niedrige Brücke');
    T.close(is.lng, 13.31, 0.0003);
    T.eq(r.avoid.length, 1); T.ok(r.avoid[0].radiusM >= 60, 'Radius'); T.ok(used.has('way/3'), 'maxheight genutzt');
    const r2 = HI.evalBridges(path, els, HI.normBoat({ airDraft: 3 }), new Set());
    T.eq(r2.issues.length, 0, '3 m Mast passt');
    const r3 = HI.evalBridges(path, els, HI.normBoat({}), new Set());
    T.eq(r3.issues.length, 2, 'ohne Masthöhe: Hinweise'); T.ok(r3.issues.every(i => i.severity === 'info'));
  }));

  T.test('hazards: Befahrbarkeit (boat=no, Tiefgang, Querung zählt nicht)', () => withLang('de', () => {
    const samples = HI.samplePath(path, 40);
    const els = [
      el(10, 'ww', { waterway: 'canal', name: 'Sperrkanal', boat: 'no' }, [[52.5, 13.322], [52.5, 13.338]]),
      el(11, 'ww', { waterway: 'river', maxdraught: '1.5', CEMT: 'IV' }, [[52.5, 13.301], [52.5, 13.318]]),
      el(12, 'ww', { waterway: 'canal', boat: 'no' }, [[52.49, 13.305], [52.51, 13.305]]),   // quert nur
    ];
    const r = HI.evalNavigability(samples, els, HI.normBoat({ draft: 1.9, beam: 4, length: 12 }), new Set(), 40);
    T.eq(r.issues.length, 2, JSON.stringify(r.issues.map(i => i.id)));
    const a = r.issues.find(i => i.id === 'nav:way/10'), b = r.issues.find(i => i.id === 'nav:way/11');
    T.eq(a.severity, 'block'); T.eq(a.legIndex, 1); T.ok(a.text.includes('gesperrt'), a.text); T.eq(a.geometry.type, 'lines');
    T.eq(b.severity, 'block', 'Tiefgang 1,9 > 1,5'); T.ok(b.text.includes('1,5'), b.text);
    T.eq(r.avoid.length, 2);
    const ok = HI.evalNavigability(samples, [els[1]], HI.normBoat({ draft: 1.2 }), new Set(), 40);
    T.eq(ok.issues.length, 0, 'flach genug');
  }));

  T.test('hazards: Gebiete (Art, Punkt im Polygon, Text)', () => withLang('de', () => {
    T.eq(HI.areaKind({ 'seamark:type': 'restricted_area' }).type, 'restricted');
    T.eq(HI.areaKind({ 'seamark:type': 'restricted_area', 'seamark:restricted_area:category': 'military' }).type, 'military');
    T.eq(HI.areaKind({ military: 'danger_area' }).type, 'military');
    T.eq(HI.areaKind({ boundary: 'national_park' }).severity, 'warn');
    T.eq(HI.areaKind({ boundary: 'protected_area', protect_class: '5' }).severity, 'info');
    T.eq(HI.areaKind({ boundary: 'protected_area', protect_class: '98' }), null, 'Welterbe ignoriert');
    const samples = HI.samplePath(path, 40);
    const area = { id: 'way/20', c: 'area', t: { 'seamark:type': 'restricted_area', name: 'Robbenbank', 'seamark:restricted_area:restriction': 'no_entry', 'seamark:restricted_area:category': 'seal_sanctuary' }, b: [52.49, 13.31, 52.51, 13.315] };
    const far = { id: 'way/21', c: 'area', t: { leisure: 'nature_reserve' }, b: [52.6, 13.31, 52.61, 13.315] };
    const geoms = { 'way/20': { rings: [[[52.49, 13.31], [52.49, 13.315], [52.51, 13.315], [52.51, 13.31], [52.49, 13.31]]] }, 'way/21': { rings: [[[52.6, 13.31], [52.6, 13.315], [52.61, 13.315], [52.61, 13.31], [52.6, 13.31]]] } };
    const r = HI.evalAreas(samples, [area, far], geoms, 40);
    T.eq(r.length, 1); const i = r[0];
    T.eq(i.type, 'restricted'); T.eq(i.severity, 'warn'); T.eq(i.title, 'Sperrgebiet Robbenbank');
    T.ok(i.text.includes('Befahren verboten') && i.text.includes('Robbenschutzgebiet'), i.text);
    T.ok(i.data.insideM > 250 && i.data.insideM < 450, 'Länge ' + i.data.insideM);
    T.eq(i.geometry.type, 'polygon'); T.eq(i.geometry.rings.length, 1);
  }));

  T.test('hazards: Tiefe – Schwelle, Landwerte, Trockenfallen', () => withLang('de', () => {
    const a = { lat: 54, lng: 8 }, b = { lat: 54, lng: 8.1 };   // ~6,5 km, 101 Werte → ~65 m
    const vals = Array.from({ length: 101 }, (_, i) => (i >= 40 && i <= 44 ? -1.8 : i >= 70 && i <= 72 ? 0.6 : -8));
    const boat = HI.normBoat({ draft: 1.5 });     // + 1,0 m Marge = 2,5 m
    const r = HI.evalDepth([{ leg: 0, a, b, values: vals }], boat);
    T.eq(r.issues.length, 2, JSON.stringify(r.issues.map(i => i.title)));
    T.eq(r.issues[0].data.depth, -0.6, 'trockenfallend zuerst'); T.eq(r.issues[0].title, 'Trockenfallende Stelle');
    T.eq(r.issues[1].data.depth, 1.8); T.ok(r.issues[1].text.includes('EMODnet'), 'Hinweis grob');
    T.eq(r.minDepth.depth, -0.6); T.eq(r.minDepth.legIndex, 0); T.ok(r.any);
    const ok = HI.evalDepth([{ leg: 0, a, b, values: vals }], HI.normBoat({ draft: 0.5, depthMargin: 0.5 }));
    T.eq(ok.issues.length, 1, 'nur noch die trockenfallende Stelle');
    // Binnenland: überwiegend Landhöhen → nicht bewertet
    const land = Array.from({ length: 101 }, (_, i) => (i % 5 ? 12 : -1));
    const rl = HI.evalDepth([{ leg: 0, a, b, values: land }], boat);
    T.eq(rl.issues.length, 0); T.eq(rl.minDepth, null); T.eq(rl.any, false);
    const none = HI.evalDepth([{ leg: 0, a, b, values: Array(101).fill(null) }], boat);
    T.eq(none.minDepth, null, 'außerhalb Europas');
    // Endbereich wird übersprungen
    const end = Array.from({ length: 101 }, (_, i) => (i < 3 ? -0.5 : -10));
    T.eq(HI.evalDepth([{ leg: 0, a, b, values: end, skipA: 300 }], boat).issues.length, 0, 'Hafeneinfahrt übersprungen');
    // Kanal: Bathymetrie ignorieren (Fehlalarme im Nord-Ostsee-Kanal)
    const canal = [{ id: 'way/1', c: 'ww', t: { waterway: 'canal' }, g: [[[a.lat, a.lng], [b.lat, b.lng]]], b: [Math.min(a.lat, b.lat), Math.min(a.lng, b.lng), Math.max(a.lat, b.lat), Math.max(a.lng, b.lng)] }];
    T.eq(HI.evalDepth([{ leg: 0, a, b, values: vals }], boat, HI.inlandTester(canal)).issues.length, 0, 'im Kanal keine Tiefenwarnung');
    T.eq(HI.inlandTester([]), null);
  }));

  T.test('hazards: Schleusen nahe der Route', () => withLang('de', () => {
    const places = [
      { id: 'way/1', kind: 'lock', name: 'Testschleuse', lat: 52.5008, lng: 13.325, tags: { lock_name: 'Testschleuse', opening_hours: 'Mo-Su 06:00-22:00', CEMT: 'Vb' } },
      { id: 'way/2', kind: 'lock', name: 'Fern', lat: 52.52, lng: 13.31, tags: {} },
      { id: 'node/3', kind: 'marina', name: 'Hafen', lat: 52.5, lng: 13.31, tags: {} },
      { id: 'way/4', kind: 'lock', name: null, lat: 52.4999, lng: 13.305, tags: {} },
    ];
    const r = HI.evalLocks(path, places);
    T.eq(r.locks.length, 2); T.eq(r.locks[0].place.id, 'way/4', 'Reihenfolge entlang der Route');
    const l = r.locks[1];
    T.eq(l.legIndex, 1); T.eq(l.passMin, 45); T.eq(l.openingHours, 'Mo-Su 06:00-22:00'); T.eq(l.name, 'Testschleuse');
    T.eq(r.issues.length, 2); T.ok(r.issues.every(i => i.type === 'lock' && i.severity === 'info'));
    T.ok(r.issues.find(i => i.id === 'lock:way/4').text.includes('nicht erfasst'));
  }));

  T.test('hazards: Zellen, Overpass-Abfrage, Elemente verteilen', () => {
    const cells = HI.corridorCells([{ lat: 54.36, lng: 10.12 }, { lat: 54.36, lng: 10.32 }]);
    T.ok(cells.length >= 3 && cells.length <= 9, 'Korridor: ' + cells.length);
    T.ok(cells.every(c => c.key.startsWith('hz:c:')), 'Präfix');
    T.eq(H.estimateCells([[54.0, 10.0, 54.2, 10.2]]), 4);
    T.eq(HI.makeBatches(HI.cellsForBounds([54.0, 10.0, 54.4, 10.4])).length, 4); T.eq(HI.makeBatches(HI.cellsForBounds([54.0, 10.0, 54.4, 10.4]), 2).length, 4); T.eq(HI.makeBatches(HI.cellsForBounds([54.0, 10.2, 54.3, 10.5])).length, 1, 'an 0,3°-Raster ausgerichtet');
    const q = HI.cellQuery({ s: 54, w: 10, n: 54.2, e: 10.2 });
    T.ok(q.includes('[bbox:54,10,54.2,10.2]') && q.includes('bridge') && q.includes('restricted_area') && q.includes('out tags bb'), q);
    const by = HI.distributeToCells([
      { type: 'way', id: 7, tags: { bridge: 'yes', highway: 'x', surface: 'asphalt' }, geometry: [{ lat: 54.05, lon: 10.05 }, { lat: 54.15, lon: 10.05 }] },
      { type: 'relation', id: 8, tags: { boundary: 'protected_area', protect_class: '4' }, bounds: { minlat: 53, minlon: 9, maxlat: 55, maxlon: 11 } },
      { type: 'node', id: 9, tags: { amenity: 'bench' }, lat: 54.05, lon: 10.05 },
    ], HI.cellsForBounds([54.0, 10.0, 54.2, 10.1]));
    T.eq(by['hz:c:54.0:10.0'].length, 2); T.eq(by['hz:c:54.1:10.0'].length, 2);
    const br = by['hz:c:54.0:10.0'].find(e => e.c === 'bridge');
    T.eq(br.t.surface, undefined, 'unnötige Tags entfernt'); T.eq(br.g[0].length, 2);
  });

  T.test('hazards: analyze() offline ohne Daten', async () => {
    const old = TP.settings; TP.settings = Object.assign({}, old || {}, { offlineMode: true });
    try {
      const prog = [];
      const r = await H.analyze([{ lat: -40.1, lng: -170.1 }, { lat: -40.2, lng: -170.2 }], { draft: 2 }, { onProgress: (f, t) => prog.push(f) });
      T.eq(r.offline, true); T.eq(r.issues.length, 0); T.eq(r.minDepth, null); T.eq(r.avoid.length, 0); T.ok(r.stale, 'stale (keine Daten)');
      T.ok(r.errors.length >= 1, 'Offline-Hinweis'); T.eq(prog[prog.length - 1], 1, 'Fortschritt 1');
      const e = await H.analyze([], {}); T.eq(e.issues.length, 0);
    } finally { TP.settings = old; }
  });

  T.test('hazards: i18n vollständig (de/en)', () => {
    const de = TP.i18n.keys('de').filter(k => k.startsWith('hz.')), en = TP.i18n.keys('en').filter(k => k.startsWith('hz.'));
    T.ok(de.length > 80, 'Schlüssel: ' + de.length);
    T.eq(de.filter(k => !en.includes(k)).join(','), '', 'fehlt in en'); T.eq(en.filter(k => !de.includes(k)).join(','), '', 'fehlt in de');
  });

  T.test('hazards: Kartenebene', () => {
    if (!window.L) return;
    const div = document.createElement('div'); div.style.cssText = 'width:300px;height:200px;position:absolute;left:-9999px'; document.body.appendChild(div);
    const map = L.map(div).setView([52.5, 13.32], 13);
    try {
      const lay = H.createLayer(map); lay.layer.addTo(map);
      lay.set({
        issues: [
          { id: 'b', type: 'bridge', severity: 'block', legIndex: 0, lat: 52.5, lng: 13.31, title: 'Brücke X', text: 'zu niedrig', data: { clearance: 4 } },
          { id: 'a', type: 'restricted', severity: 'warn', legIndex: 0, lat: 52.5, lng: 13.312, title: 'Sperrgebiet', text: '…', data: {}, geometry: { type: 'polygon', rings: [[[52.49, 13.31], [52.49, 13.315], [52.51, 13.315], [52.49, 13.31]]] } },
        ],
      });
      T.eq(lay.layer.getLayers().length, 3, 'Marker + Fläche');
      const m = lay.layer.getLayers().find(l => l.issue && l.issue.id === 'b');
      T.ok(m.getElement().innerHTML.includes('4 m'), 'Höhenbeschriftung');
      lay.set(null); T.eq(lay.layer.getLayers().length, 0);
      lay.destroy();
    } finally { map.remove(); div.remove(); }
  });

  /* ---------------- Online ---------------- */
  window.HAZARD_LOG = [];
  const routePath = async (pts) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const r = await TP.routing.route(pts[i - 1], pts[i]);
      if (!r.ok) throw new Error('Routing: ' + r.message);
      out.push(...r.path.slice(1));
    }
    return out;
  };

  T.test('hazards (online): EMODnet Tiefenprofil – CORS & Format', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await HI.depthProfile({ lat: 43.3, lng: 16.0 }, { lat: 43.0, lng: 15.5 }, { force: true });
    T.ok(r && Array.isArray(r.values) && r.values.length >= 500, 'Werte');
    T.ok(Math.min(...r.values.filter(v => v != null)) < -100, 'Adria tief');
    const o = await HI.depthProfile({ lat: 40, lng: -70 }, { lat: 41, lng: -69 }, { force: true });
    T.ok(o.values.every(v => v == null), 'außerhalb Europas null');
  });

  T.test('hazards (online): Tiefe Wattenmeer flach vs. Adria tief', async () => {
    if (!window.TEST_ONLINE) return;
    const boat = { draft: 1.9, depthMargin: 1.0 };
    const wad = await H.analyze([{ lat: 53.705, lng: 8.05 }, { lat: 53.73, lng: 8.25 }, { lat: 53.70, lng: 8.40 }], boat);
    HAZARD_LOG.push({ name: 'wadden', r: wad });
    T.ok(wad.minDepth && wad.minDepth.depth < 2.9, 'flach: ' + JSON.stringify(wad.minDepth));
    T.ok(wad.issues.some(i => i.type === 'depth'), 'Tiefenwarnung');
    const adr = await H.analyze([{ lat: 43.30, lng: 15.80 }, { lat: 43.0, lng: 15.4 }], boat);
    HAZARD_LOG.push({ name: 'adria', r: adr });
    T.ok(adr.minDepth && adr.minDepth.depth > 50, 'tief: ' + JSON.stringify(adr.minDepth));
    T.eq(adr.issues.filter(i => i.type === 'depth').length, 0);
    const us = await H.analyze([{ lat: 40.5, lng: -69.5 }, { lat: 40.6, lng: -69.3 }], boat);
    T.eq(us.minDepth, null, 'außerhalb Europas: keine Daten, kein Fehler'); T.eq(us.issues.filter(i => i.type === 'depth').length, 0);
  });

  T.test('hazards (online): Sperr-/Schutzgebiete vor Amrum', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await H.analyze([{ lat: 54.47, lng: 8.42 }, { lat: 54.50, lng: 8.62 }], { draft: 1.5 });
    HAZARD_LOG.push({ name: 'amrum', r });
    const areas = r.issues.filter(i => ['restricted', 'protected', 'military'].includes(i.type));
    T.ok(areas.length >= 1, 'Gebiete: ' + r.issues.map(i => i.type + ':' + i.title).join(' | ') + ' ' + r.errors.join(';'));
    T.ok(areas.every(a => a.geometry && a.geometry.rings.length), 'Geometrie');
  });

  T.test('hazards (online): Nord-Ostsee-Kanal Kiel-Holtenau → Rendsburg (45 m Mast)', async () => {
    if (!window.TEST_ONLINE) return;
    const p = await routePath([{ lat: 54.3672, lng: 10.1600 }, { lat: 54.3160, lng: 9.6950 }]);
    const r = await H.analyze(p, { draft: 2, airDraft: 45, beam: 4, length: 12 });
    HAZARD_LOG.push({ name: 'nok', p, r });
    T.ok(r.locks.some(l => /holtenau/i.test((l.name || '') + ' ' + JSON.stringify(l.place.tags))), 'Schleuse Kiel-Holtenau: ' + r.locks.map(l => l.name).join(','));
    const br = r.issues.filter(i => i.type === 'bridge' && i.data.clearance != null);
    T.ok(br.length >= 2, 'Brücken mit Höhe: ' + r.issues.filter(i => i.type === 'bridge').map(i => i.title + ' ' + i.data.clearance).join(' | '));
    T.ok(br.every(b => b.data.clearance > 38 && b.data.clearance < 44 && (b.severity === 'block' || b.severity === 'warn')), 'Höhe ~42 m → gesperrt/Warnung');
    T.ok(r.avoid.length >= 1, 'avoid');
  });

  T.test('hazards (online): Berlin Spree – niedrige Brücken für 12 m Mast', async () => {
    if (!window.TEST_ONLINE) return;
    const p = await routePath([{ lat: 52.5020, lng: 13.4455 }, { lat: 52.5205, lng: 13.3900 }]);
    const r = await H.analyze(p, { draft: 1.2, airDraft: 12 });
    HAZARD_LOG.push({ name: 'berlin', p, r });
    const blocks = r.issues.filter(i => i.type === 'bridge' && i.severity === 'block');
    T.ok(blocks.length >= 1, 'gesperrte Brücken: ' + r.issues.filter(i => i.type === 'bridge').map(i => `${i.title} ${i.data.clearance}/${i.severity}`).join(' | '));
    T.ok(blocks.some(b => b.data.clearance < 6), 'niedrige Brücke');
    T.ok(r.avoid.length >= 1);
    // Abfrage aus dem Zwischenspeicher offline wiederholbar
    const old = TP.settings; TP.settings = Object.assign({}, old || {}, { offlineMode: true });
    try {
      const r2 = await H.analyze(p, { draft: 1.2, airDraft: 12 });
      T.eq(r2.offline, true); T.eq(r2.issues.filter(i => i.type === 'bridge' && i.severity === 'block').length, blocks.length, 'offline gleich');
    } finally { TP.settings = old; }
    const st = await H.stats(); T.ok(st.cells > 0 && st.depth > 0, JSON.stringify(st));
  });
})();
