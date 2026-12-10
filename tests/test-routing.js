/* Tests für js/mvt.js und js/routing.js */
'use strict';
(function () {
  if (!window.TP || !TP.routing || !TP.mvt) return;
  const T = window.TEST, RI = TP.routing._;

  /* ---- Mini-Protobuf-Encoder für handgebaute Kacheln ---- */
  const varint = (n, out) => { n = Number(n); if (n < 0) n += 2 ** 64; while (n >= 128) { out.push((n % 128) | 128); n = Math.floor(n / 128); } out.push(n); return out; };
  const zz = n => (n << 1) ^ (n >> 31);
  const field = (f, wt, out) => varint(f * 8 + wt, out);
  const lenDelim = (f, bytes, out) => { field(f, 2, out); varint(bytes.length, out); out.push(...bytes); return out; };
  const strB = s => [...new TextEncoder().encode(s)];
  const packedB = arr => { const o = []; arr.forEach(v => varint(v, o)); return o; };
  const fixed = (n, f64) => { const b = new ArrayBuffer(f64 ? 8 : 4), dv = new DataView(b); f64 ? dv.setFloat64(0, n, true) : dv.setFloat32(0, n, true); return [...new Uint8Array(b)]; };

  function buildTile() {
    // Layer "water": ein Polygon (Quadrat), Werte aller Typen
    const geomPoly = [9, zz(10), zz(10), 26, zz(100), zz(0), zz(0), zz(100), zz(-100), zz(0), 15];
    const feat = []; field(1, 0, feat); varint(7, feat);
    lenDelim(2, packedB([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6]), feat);
    field(3, 0, feat); varint(3, feat);
    lenDelim(4, packedB(geomPoly), feat);
    const vals = [
      lenDelim(1, strB('ocean'), []),
      (() => { const o = []; field(2, 5, o); o.push(...fixed(1.5, false)); return o; })(),
      (() => { const o = []; field(3, 1, o); o.push(...fixed(-2.25, true)); return o; })(),
      (() => { const o = []; field(4, 0, o); o.push(0xfd, 255, 255, 255, 255, 255, 255, 255, 255, 1); return o; })(),
      (() => { const o = []; field(5, 0, o); varint(300, o); return o; })(),
      (() => { const o = []; field(6, 0, o); varint(zz(-5), o); return o; })(),
      (() => { const o = []; field(7, 0, o); varint(1, o); return o; })(),
    ];
    const layer = []; field(15, 0, layer); varint(2, layer);
    lenDelim(1, strB('water'), layer);
    lenDelim(2, feat, layer);
    ['class', 'f', 'd', 'i', 'u', 's', 'b'].forEach(k => lenDelim(3, strB(k), layer));
    vals.forEach(v => lenDelim(4, v, layer));
    field(5, 0, layer); varint(4096, layer);
    // Layer "waterway": eine Linie
    const feat2 = []; field(3, 0, feat2); varint(2, feat2);
    lenDelim(2, packedB([0, 0]), feat2);
    lenDelim(4, packedB([9, zz(5), zz(6), 18, zz(10), zz(0), zz(0), zz(-3)]), feat2);
    const layer2 = []; field(15, 0, layer2); varint(2, layer2);
    lenDelim(1, strB('waterway'), layer2); lenDelim(2, feat2, layer2);
    lenDelim(3, strB('class'), layer2); lenDelim(4, lenDelim(1, strB('canal'), []), layer2);
    field(5, 0, layer2); varint(512, layer2);
    // Layer "building" (soll per Filter übersprungen werden)
    const layer3 = []; lenDelim(1, strB('building'), layer3); field(5, 0, layer3); varint(4096, layer3);
    const tile = []; lenDelim(3, layer, tile); lenDelim(3, layer2, tile); lenDelim(3, layer3, tile);
    return new Uint8Array(tile).buffer;
  }

  T.test('routing: MVT-Decoder (handgebaute Kachel)', async () => {
    const t = TP.mvt.decode(buildTile());
    T.ok(t.water && t.waterway && t.building, 'Layer fehlen');
    T.eq(t.water.extent, 4096, 'extent');
    const f = t.water.features[0];
    T.eq(f.type, 3, 'type');
    T.eq(JSON.stringify(f.geometry), JSON.stringify([[[10, 10], [110, 10], [110, 110], [10, 110], [10, 10]]]), 'Ring');
    const p = f.properties;
    T.eq(p.class, 'ocean'); T.close(p.f, 1.5); T.close(p.d, -2.25); T.eq(p.i, -3); T.eq(p.u, 300); T.eq(p.s, -5); T.eq(p.b, true);
    const l = t.waterway.features[0];
    T.eq(t.waterway.extent, 512); T.eq(l.type, 2); T.eq(l.properties.class, 'canal');
    T.eq(JSON.stringify(l.geometry), JSON.stringify([[[5, 6], [15, 6], [15, 3]]]), 'Linie');
    const only = TP.mvt.decode(buildTile(), { layers: ['water'] });
    T.ok(only.water && !only.waterway && !only.building, 'Layer-Filter');
    T.eq(Object.keys(TP.mvt.decode(new ArrayBuffer(0))).length, 0, 'leere Kachel');
    const fb = TP.mvt.filterLayers(buildTile(), ['water', 'waterway']);
    T.ok(fb.byteLength < buildTile().byteLength, 'gefiltert kleiner');
    const ft = TP.mvt.decode(fb);
    T.ok(ft.water && ft.waterway && !ft.building, 'filterLayers');
    T.eq(JSON.stringify(ft.water), JSON.stringify(t.water), 'unverändert');
  });

  T.test('routing: Rasterisierung (Polygon mit Loch, Kanal-Linie)', async () => {
    const E = 4096;
    const ring = (a, b, ccw) => { const r = [[a, a], [b, a], [b, b], [a, b], [a, a]]; return ccw ? r.reverse() : r; };
    const data = {
      water: { extent: E, features: [{ type: 3, properties: { class: 'lake' }, geometry: [ring(1024, 3072), ring(1536, 2560, true)] },
        { type: 3, properties: { class: 'swimming_pool' }, geometry: [ring(100, 400)] }] },
      waterway: { extent: E, features: [{ type: 2, properties: { class: 'canal' }, geometry: [[[0, 3800], [4096, 3800]]] },
        { type: 2, properties: { class: 'stream' }, geometry: [[[0, 3500], [4096, 3500]]] }] },
    };
    const G = { x0: 0, y0: 0, s: 512, W: 256, H: 256 };       // Kachel z1/0/0 = 256×256 Zellen
    RI.rasterize(G, [{ z: 1, x: 0, y: 0, data }]);
    const m = (x, y) => G.mask[y * G.W + x];
    T.eq(m(80, 80), 1, 'Wasser'); T.eq(m(128, 128), 0, 'Loch'); T.eq(m(20, 20), 0, 'Land');
    T.eq(m(15, 15), 0, 'Schwimmbad ignoriert');
    T.eq(m(128, 237), 1, 'Kanal'); T.eq(m(128, 218), 0, 'Bach ignoriert');
  });

  /** synthetische Maske: '#' Land, '.' Wasser */
  function gridFrom(W, H, landFn) {
    const mask = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) mask[y * W + x] = landFn(x, y) ? 0 : 1;
    return { W, H, mask, x0: 0, y0: 0, s: 1 };
  }
  function segClear(G, p, q) { return RI.los({ W: G.W, H: G.H, mask: G.mask }, p, q, 0); }

  T.test('routing: A* + Glättung umgeht Land und kreuzt es nie', async () => {
    // Mauer bei x=48..52 von oben bis y=49, Durchlass unten; Insel in der Mitte
    const G = gridFrom(120, 70, (x, y) => (x >= 48 && x <= 52 && y < 50) || ((x - 85) ** 2 + (y - 30) ** 2 < 64));
    const r = await RI.solveGrid(G, [10.5, 10.5], [100.2, 10.7], { clrU: 6, snapR: 3 });
    T.ok(r.ok, 'Pfad gefunden');
    T.ok(r.pts.length <= 10, 'wenige Punkte: ' + r.pts.length);
    T.eq(JSON.stringify(r.pts[0]), JSON.stringify([10.5, 10.5]), 'Start exakt');
    T.eq(JSON.stringify(r.pts[r.pts.length - 1]), JSON.stringify([100.2, 10.7]), 'Ziel exakt');
    for (let i = 1; i < r.pts.length; i++) T.ok(segClear(G, r.pts[i - 1], r.pts[i]), 'Segment kreuzt Land: ' + i);
    T.ok(r.pts.some(p => p[1] >= 50), 'durch den Durchlass');
  });

  T.test('routing: enger Kanal (2 Zellen) bleibt befahrbar, Abschluss → kein Pfad', async () => {
    const canal = gridFrom(100, 40, (x, y) => !((x < 20) || (x >= 80) || (y >= 19 && y <= 20)));
    const r = await RI.solveGrid(canal, [5, 5], [95, 35], { clrU: 9 });
    T.ok(r.ok, 'Kanal-Pfad');
    for (let i = 1; i < r.pts.length; i++) T.ok(segClear(canal, r.pts[i - 1], r.pts[i]), 'Segment kreuzt Land');
    const closed = gridFrom(100, 40, (x, y) => !((x < 20) || (x >= 80) || (y >= 19 && y <= 20 && x !== 50)));
    const r2 = await RI.solveGrid(closed, [5, 5], [95, 35], { clrU: 9 });
    T.ok(!r2.ok && r2.reason === 'nopath', 'gesperrt');
    const r3 = await RI.solveGrid(closed, [50, 5], [95, 35], { clrU: 9, snapR: 3 });
    T.ok(!r3.ok && r3.reason === 'snap', 'Start an Land');
    // Start auf Steg (Land, 2 Zellen vom Wasser) wird verschoben
    const r4 = await RI.solveGrid(canal, [21.5, 5.5], [95, 35], { clrU: 9, snapR: 3 });
    T.ok(r4.ok && r4.snappedStart, 'Start verschoben');
  });

  T.test('routing: Glättung hält Abstand zum Land, wo Platz ist', async () => {
    const G = gridFrom(200, 100, (x, y) => (x - 100) ** 2 + (y - 55) ** 2 < 400);
    const r = await RI.solveGrid(G, [10, 55], [190, 55], { clrU: 15 });
    T.ok(r.ok);
    RI.distanceTransform(G);
    for (let i = 1; i < r.pts.length; i++) T.ok(RI.los(G, r.pts[i - 1], r.pts[i], 6), 'zu nah am Land');
  });

  T.test('routing: Küstenabstand – Route löst sich von der Küste und fährt in Kanälen mittig', async () => {
    // Kanal zwischen zwei Küsten (Land y<10 und y>=70), Start und Ziel dicht an der oberen Küste
    const mk = () => gridFrom(300, 80, (x, y) => y < 10 || y >= 70);
    const midY = r => { let best = null; for (const p of r.pts) if (!best || Math.abs(p[0] - 150) < Math.abs(best[0] - 150)) best = p; return best[1]; };
    const near = await RI.solveGrid(mk(), [5, 12], [295, 12], { clrU: 6 });
    const wide = await RI.solveGrid(mk(), [5, 12], [295, 12], { clrU: 3 * 30 });
    T.ok(near.ok && wide.ok);
    T.ok(midY(near) < 16, 'kleiner Abstand: an der Küste (y=' + midY(near).toFixed(1) + ')');
    T.ok(midY(wide) > 28 && midY(wide) < 52, 'großer Abstand: Richtung Kanalmitte (y=' + midY(wide).toFixed(1) + ')');
    T.ok(TP.routing.DEFAULT_CLEARANCE_NM >= 0.3, 'Standard-Küstenabstand');
  });

  T.test('routing: Fahrwasser (G.fw) wird bevorzugt und beim Glätten nicht verlassen', async () => {
    if (!TP.fairways) return;
    // offenes Wasser, Fahrwasser als Bogen über y = 10 (Linie), Start/Ziel auf y = 40
    const mk = () => gridFrom(200, 60, () => false);
    const G0 = mk(), G1 = mk();
    const n = TP.fairways.rasterize(G1, [{ id: 'w1', kind: 'r', pts: [[40, 10], [10, 40], [10, 160], [40, 190]] }], ll => [ll.lng, ll.lat], 0.05);
    T.ok(n > 300 && G1.fw, 'markiert: ' + n);
    const r0 = await RI.solveGrid(G0, [10.5, 40.5], [190.5, 40.5], { clrU: 3, snapR: 3 });
    const r1 = await RI.solveGrid(G1, [10.5, 40.5], [190.5, 40.5], { clrU: 3, snapR: 3 });
    const minY = r => Math.min(...r.pts.map(p => p[1]));
    T.ok(minY(r0) > 35, 'ohne Fahrwasser gerade: ' + minY(r0).toFixed(1));
    T.ok(minY(r1) < 15, 'mit Fahrwasser über den Bogen: ' + minY(r1).toFixed(1));
    // Fläche: Scanline-Füllung
    const G2 = mk(); TP.fairways.rasterize(G2, [{ id: 'w2', kind: 'f', pts: [[20, 50], [20, 70], [30, 70], [30, 50], [20, 50]] }], ll => [ll.lng, ll.lat], 1);
    T.ok(G2.fw[25 * 200 + 60] === 1 && G2.fw[35 * 200 + 60] === 0, 'Fläche gefüllt, außen frei');
  });

  T.test('routing: too-far / Projektion / Kachelzählung', async () => {
    const r = await TP.routing.route({ lat: 43, lng: 5 }, { lat: 10, lng: -40 });
    T.eq(r.ok, false); T.eq(r.code, 'too-far'); T.ok(r.message && r.message.includes('1500'), r.message);
    T.close(RI.n2lat(RI.lat2n(43.5)), 43.5, 1e-9); T.close(RI.n2lng(RI.lng2n(16.4)), 16.4, 1e-9);
    T.eq(TP.routing.estimateTiles([[43, 16, 43.5, 16.5]], [10]), 2 * 3);
    T.ok(TP.routing.estimateTiles([[43, 16, 43.5, 16.5], [43, 16, 43.5, 16.5]]) === TP.routing.estimateTiles([[43, 16, 43.5, 16.5]]), 'Duplikate');
    T.ok(TP.routing.MAX_NM > 100);
  });

  T.test('routing: Sperrkreise (opts.avoid) wirken wie Land', async () => {
    // Raster ~10 m/Zelle bei Berlin; zwei Kanäle (oben kurz, unten länger) zwischen zwei Becken
    const lat0 = 52.51, lng0 = 13.39, s = (21638.8 * Math.cos(lat0 * Math.PI / 180)) / (10 / 1852);
    const mk = () => Object.assign(gridFrom(100, 44, (x, y) => !(x < 6 || x >= 94 || (y >= 5 && y <= 8) || (y >= 34 && y <= 37))),
      { x0: RI.lng2n(lng0), y0: RI.lat2n(lat0), s });
    const ll = (G, x, y) => RI.toLL(G, [x, y]);
    const G0 = mk();
    const r0 = await RI.solveGrid(G0, [3, 20], [97, 20], { clrU: 3 });
    T.ok(r0.ok && r0.pts.some(p => p[1] < 10), 'ohne Sperre: oberer Kanal');
    const G1 = mk(), c = ll(G1, 50, 6.5);
    T.eq(RI.applyAvoid(G1, [{ lat: c.lat, lng: c.lng, radiusM: 30 }], []), 1, 'ein Kreis');
    T.eq(G1.mask[6 * 100 + 50], 0, 'Mitte gesperrt'); T.eq(G1.mask[6 * 100 + 60], 1, 'außerhalb frei');
    const r1 = await RI.solveGrid(G1, [3, 20], [97, 20], { clrU: 3 });
    T.ok(r1.ok && r1.pts.some(p => p[1] > 30) && !r1.pts.some(p => p[1] < 10 && p[0] > 10 && p[0] < 90), 'Umweg über den unteren Kanal');
    const G2 = mk(), d = ll(G2, 50, 35.5);
    RI.applyAvoid(G2, [{ lat: c.lat, lng: c.lng, radiusM: 30 }, { lat: d.lat, lng: d.lng, radiusM: 30 }], []);
    const r2 = await RI.solveGrid(G2, [3, 20], [97, 20], { clrU: 3 });
    T.ok(!r2.ok && r2.reason === 'nopath', 'beide gesperrt → kein Pfad');
    // Kreis um den Startpunkt wird ignoriert; winziger Radius sperrt mindestens die Zelle
    const G3 = mk(), st = ll(G3, 3, 20), e = ll(G3, 70.5, 6.5);
    T.eq(RI.applyAvoid(G3, [{ lat: st.lat, lng: st.lng, radiusM: 100 }, { lat: e.lat, lng: e.lng, radiusM: 1 }], [st]), 1, 'Start-Kreis übergangen');
    T.eq(G3.mask[20 * 100 + 3], 1, 'Start frei'); T.eq(G3.mask[6 * 100 + 70], 0, 'Mittelpunktzelle gesperrt');
  });

  /* ---------------- Online ---------------- */
  const onWater = async path => {
    let bad = 0;
    for (let i = 1; i < path.length; i++) if (await TP.routing.legCrossesLand(path[i - 1], path[i])) bad++;
    return bad;
  };
  window.ROUTING_LOG = [];

  T.test('routing: online Fernroute Split → Piräus (um den Peloponnes, > 400 sm)', async () => {
    if (!window.TEST_ONLINE) return;
    const a = { lat: 43.50, lng: 16.44 }, b = { lat: 37.94, lng: 23.64 };
    const r = await TP.routing.route(a, b);
    T.ok(r.ok, r.message);
    T.ok(r.dist > 600 && r.dist < 800, 'Länge ' + Math.round(r.dist));
    let bad = 0; for (let i = 1; i < r.path.length; i++) if (await TP.routing.legCrossesLand(r.path[i - 1], r.path[i]) === true) bad++;
    T.eq(bad, 0, 'Abschnitte über Land');
  });

  T.test('routing: online Split → Hvar umfährt Brač', async () => {
    if (!window.TEST_ONLINE) return;
    const a = { lat: 43.5025, lng: 16.4365 }, b = { lat: 43.1717, lng: 16.4413 };
    T.eq(await TP.routing.legCrossesLand(a, b), true, 'gerade Linie über Land');
    const t0 = performance.now();
    const r = await TP.routing.route(a, b);
    const ms = performance.now() - t0;
    ROUTING_LOG.push({ name: 'split-hvar', ms, r });
    T.ok(r.ok, r.message);
    T.ok(r.path.length >= 3 && r.path.length < 40, 'Punkte: ' + r.path.length);
    T.ok(r.dist > TP.nav.rhumb(a, b).dist + 2, 'Umweg ' + r.dist);
    T.eq(await onWater(r.path), 0, 'Segmente über Land');
  });

  T.test('routing: online Frankfurt (Main) → Mainz (Rhein)', async () => {
    if (!window.TEST_ONLINE) return;
    const a = { lat: 50.1075, lng: 8.6850 }, b = { lat: 49.9990, lng: 8.2790 };
    const t0 = performance.now();
    const r = await TP.routing.route(a, b);
    ROUTING_LOG.push({ name: 'ffm-mainz', ms: performance.now() - t0, r });
    T.ok(r.ok, r.message);
    T.ok(r.dist > TP.nav.rhumb(a, b).dist, 'Umweg');
    T.ok(r.dist < 35, 'plausible Länge ' + r.dist);
  });

  T.test('routing: online Berlin Spree → Wannsee (Havel)', async () => {
    if (!window.TEST_ONLINE) return;
    const a = { lat: 52.5020, lng: 13.4455 }, b = { lat: 52.4350, lng: 13.1650 };
    const t0 = performance.now();
    const r = await TP.routing.route(a, b);
    ROUTING_LOG.push({ name: 'berlin', ms: performance.now() - t0, r });
    T.ok(r.ok, r.message);
    T.ok(r.dist > TP.nav.rhumb(a, b).dist && r.dist < 30, 'plausible Länge ' + r.dist);
  });

  T.test('routing: online Mittelmeer → Schwarzwald (Land) → Fehler', async () => {
    if (!window.TEST_ONLINE) return;
    const t0 = performance.now();
    const r = await TP.routing.route({ lat: 43.6, lng: 8.3 }, { lat: 48.0, lng: 8.1 });
    ROUTING_LOG.push({ name: 'med-blackforest', ms: performance.now() - t0, r });
    T.eq(r.ok, false); T.eq(r.code, 'no-path'); T.ok(r.message.length > 10);
  });

  T.test('routing: online legCrossesLand über freies Wasser / downloadArea / stats', async () => {
    if (!window.TEST_ONLINE) return;
    T.eq(await TP.routing.legCrossesLand({ lat: 43.15, lng: 16.30 }, { lat: 43.08, lng: 16.20 }), false, 'offenes Meer');
    T.eq(await TP.routing.legCrossesLand({ lat: 43.45, lng: 16.45 }, { lat: 43.42, lng: 16.60 }), false, 'Splitski kanal');
    const area = [[43.30, 16.30, 43.40, 16.45]], zooms = [8, 10];
    const n = TP.routing.estimateTiles(area, zooms);
    const r = await TP.routing.downloadArea(area, { zooms });
    T.eq(r.fetched + r.skipped, n, JSON.stringify(r)); T.eq(r.failed, 0);
    const r2 = await TP.routing.downloadArea(area, { zooms });
    T.eq(r2.skipped, n, 'zweites Mal alles im Cache');
    const st = await TP.routing.stats();
    T.ok(st.tiles >= n && st.bytes > 0, JSON.stringify(st));
  });

  T.test('routing: online Abbruch per AbortSignal', async () => {
    if (!window.TEST_ONLINE) return;
    const ctl = new AbortController(); ctl.abort();
    const r = await TP.routing.route({ lat: 43.5025, lng: 16.4365 }, { lat: 43.1717, lng: 16.4413 }, { signal: ctl.signal });
    T.eq(r.code, 'aborted');
  });
})();
