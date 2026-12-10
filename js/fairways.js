/* Törnplaner – betonnte Fahrwasser und empfohlene Kurse (OpenSeaMap/OSM: seamark:type=fairway, recommended_track,
 * navigation_line) als mitgelieferter Bestand (data/fairways, erzeugt von tools/build_places.py, monatlich).
 *
 *   data/fairways/index.js     window.TP_FAIRWAYS_META = {date, tile, count, complete, tiles:{"45_10": n, …}}
 *   data/fairways/f_45_10.js   window.TP_FAIRWAYS_TILE("45_10", [["w123", "f"|"r"|"n", [[lat,lng], …]], …])
 *                              f = Fahrwasser (Fläche, Außenring geschlossen), r = empfohlener Kurs, n = Leitlinie
 *
 * Das Routing (TP.routing) markiert diese Flächen/Linien im Raster und macht sie günstiger, sodass die Route
 * dem Fahrwasser folgt statt knapp an Untiefen/Küste entlang. Geladen per <script>, funktioniert über file://.
 */
'use strict';
(function (TP) {
  const F = TP.fairways = {};
  F.FACTOR = 0.7;          // Kostenfaktor im Fahrwasser (kleiner = stärker bevorzugt)
  F.LINE_NM = 0.1;         // halbe Breite eines empfohlenen Kurses / einer Leitlinie
  const BASE = (() => {
    const cs = document.currentScript, src = cs && cs.src || '';
    return /js\/fairways\.js(\?.*)?$/.test(src) ? src.replace(/js\/fairways\.js(\?.*)?$/, 'data/fairways/') : 'data/fairways/';
  })();
  const tiles = new Map(), loading = new Map();
  window.TP_FAIRWAYS_TILE = (tk, recs) => { tiles.set(tk, recs || []); };

  const meta = () => window.TP_FAIRWAYS_META || null;
  F.available = () => !!meta();
  F.info = () => { const m = meta(); return m ? { date: m.date, count: m.count, complete: !!m.complete, tiles: Object.keys(m.tiles || {}).length } : null; };

  function loadTile(tk) {
    if (tiles.has(tk)) return Promise.resolve(tiles.get(tk));
    if (loading.has(tk)) return loading.get(tk);
    const p = new Promise(res => {
      const el = document.createElement('script'); el.src = BASE + 'f_' + tk + '.js'; el.async = true;
      el.onload = () => { el.remove(); loading.delete(tk); res(tiles.get(tk) || []); };
      el.onerror = () => { el.remove(); loading.delete(tk); tiles.set(tk, []); res([]); };
      document.head.appendChild(el);
    });
    loading.set(tk, p);
    return p;
  }
  /** Kachelschlüssel im Gebiet {s,w,n,e} (nur vorhandene laut Index) */
  F.tileKeys = bb => {
    const m = meta(); if (!m) return [];
    const T = m.tile || 5, out = [];
    for (let la = Math.floor(bb.s / T) * T; la <= bb.n; la += T)
      for (let lo = Math.floor(bb.w / T) * T; lo <= bb.e; lo += T) { const k = la + '_' + lo; if (m.tiles && m.tiles[k]) out.push(k); }
    return out;
  };
  /** Objekte im Gebiet → [{id, kind, pts:[[lat,lng]…]}] (dedupliziert) */
  F.load = async bb => {
    const keys = F.tileKeys(bb);
    if (keys.length > 64) return [];   // sehr große Gebiete (Ozean) brauchen keine Fahrwasser
    const lists = await Promise.all(keys.map(loadTile));
    const seen = new Set(), out = [];
    for (const recs of lists) for (const r of recs) {
      if (seen.has(r[0])) continue; seen.add(r[0]);
      const pts = r[2]; let s = 90, n = -90, w = 180, e = -180;
      for (const p of pts) { if (p[0] < s) s = p[0]; if (p[0] > n) n = p[0]; if (p[1] < w) w = p[1]; if (p[1] > e) e = p[1]; }
      if (n < bb.s || s > bb.n || e < bb.w || w > bb.e) continue;
      out.push({ id: r[0], kind: r[1], pts });
    }
    return out;
  };

  /**
   * Fahrwasser ins Routing-Raster G eintragen → G.fw (Uint8Array, 1 = im Fahrwasser), Anzahl markierter Zellen.
   * toCell(ll) → [x, y] in Zellkoordinaten, cellNm = Zellgröße in sm.
   */
  F.rasterize = (G, feats, toCell, cellNm) => {
    const { W, H, mask } = G, fw = new Uint8Array(W * H);
    let n = 0;
    const mark = (x, y) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const i = y * W + x; if (mask[i] && !fw[i]) { fw[i] = 1; n++; } };
    const r = Math.max(0, Math.min(3, Math.round(F.LINE_NM / Math.max(1e-6, cellNm))));
    const line = (p, q) => {
      const dx = q[0] - p[0], dy = q[1] - p[1], k = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.5));
      for (let s = 0; s <= k; s++) {
        const x = Math.floor(p[0] + dx * s / k), y = Math.floor(p[1] + dy * s / k);
        for (let oy = -r; oy <= r; oy++) for (let ox = -r; ox <= r; ox++) if (ox * ox + oy * oy <= r * r + r) mark(x + ox, y + oy);
      }
    };
    for (const f of feats) {
      const c = f.pts.map(p => toCell({ lat: p[0], lng: p[1] }));
      if (f.kind === 'f' && c.length >= 4) {
        // Fläche: Scanline-Füllung (Zellmitten), dazu der Rand
        let y0 = Infinity, y1 = -Infinity;
        for (const p of c) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(H - 1, Math.floor(y1)); y++) {
          const yc = y + 0.5, xs = [];
          for (let i = 0, j = c.length - 1; i < c.length; j = i++) {
            const a = c[i], b = c[j];
            if ((a[1] > yc) !== (b[1] > yc)) xs.push(a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
          }
          xs.sort((p, q) => p - q);
          for (let k = 0; k + 1 < xs.length; k += 2)
            for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x <= Math.min(W - 1, Math.floor(xs[k + 1] - 0.5)); x++) mark(x, y);
        }
      }
      for (let i = 1; i < c.length; i++) line(c[i - 1], c[i]);
    }
    G.fw = n ? fw : null;
    return n;
  };
})(window.TP);
