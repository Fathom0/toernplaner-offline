/* Törnplaner – Rasterkarten: Quellen, Offline-Cache-Layer, Gebiets-Download, statisches Kartenbild (Druck). */
'use strict';
(function (TP) {
  const T = TP.tiles = {};
  T.SOURCES = {
    sat: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', maxNative: 18, attr: 'Satellite © Esri, Maxar, Earthstar Geographics', avgKB: 22, bulk: true },
    osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxNative: 19, attr: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>', avgKB: 12, bulk: false },
    labels: { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', maxNative: 18, attr: 'Labels © Esri', avgKB: 4, bulk: true, overlay: true },
    sea: { url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png', maxNative: 18, attr: 'Seamarks © <a href="https://www.openseamap.org">OpenSeaMap</a>', avgKB: 3, bulk: true, overlay: true },
    depth: { url: 'https://tiles.emodnet-bathymetry.eu/2020/baselayer/web_mercator/{z}/{x}/{y}.png', maxNative: 14, attr: 'Bathymetry © <a href="https://emodnet.ec.europa.eu/en/bathymetry">EMODnet</a>', avgKB: 60, bulk: true, overlay: true },
  };
  T.name = k => TP.t('src.' + k);
  T.url = (src, z, x, y) => T.SOURCES[src].url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
  T.key = (src, z, x, y) => `${src}/${z}/${x}/${y}`;

  /** null = Kachel gibt es nicht (404); wirft bei Netzwerkfehler */
  T.fetchTile = async (src, z, x, y) => {
    const r = await fetch(T.url(src, z, x, y), { mode: 'cors', credentials: 'omit' });
    if (!r.ok) return null;
    return await r.blob();
  };

  /** Cache → Netz → hochskalierte gröbere Kachel (nur Basiskarten) */
  T.load = async (src, z, x, y) => {
    const key = T.key(src, z, x, y);
    let blob = await TP.db.get('tiles', key).catch(() => null);
    if (blob) return { blob };
    let netFailed = !TP.net.isOnline();
    if (!netFailed) {
      try {
        blob = await T.fetchTile(src, z, x, y);
        if (blob) { if (TP.settings.autoCache) TP.db.put('tiles', key, blob).catch(() => { }); return { blob }; }
        return null;
      } catch { netFailed = true; }
    }
    if (netFailed && !T.SOURCES[src].overlay) {
      for (let dz = 1; dz <= 10 && z - dz >= 0; dz++) {
        const px = x >> dz, py = y >> dz;
        const b = await TP.db.get('tiles', T.key(src, z - dz, px, py)).catch(() => null);
        if (b) return { blob: b, dz, ox: x - (px << dz), oy: y - (py << dz) };
      }
    }
    return null;
  };

  T.CachedLayer = L.GridLayer.extend({
    initialize(src, opts) {
      this._src = src;
      L.GridLayer.prototype.initialize.call(this, Object.assign({ maxNativeZoom: T.SOURCES[src].maxNative, maxZoom: 20, attribution: T.SOURCES[src].attr, keepBuffer: 3 }, opts));
      this.on('tileunload', e => { if (e.tile._obj) URL.revokeObjectURL(e.tile._obj); });
    },
    createTile(c, done) {
      const tile = document.createElement('div'); tile.className = 'ctile';
      T.load(this._src, c.z, c.x, c.y).then(res => {
        if (!res) return done(null, tile);
        const img = document.createElement('img'); img.alt = ''; img.draggable = false;
        tile._obj = img.src = URL.createObjectURL(res.blob);
        if (res.dz) { const s = 256 * 2 ** res.dz; Object.assign(img.style, { width: s + 'px', height: s + 'px', left: -res.ox * 256 + 'px', top: -res.oy * 256 + 'px' }); }
        img.onload = img.onerror = () => done(null, tile);
        tile.appendChild(img);
      }, () => done(null, tile));
      return tile;
    },
  });

  /* ---------- Kachel-Mathematik ---------- */
  const lng2x = (lng, z) => (lng + 180) / 360 * 2 ** z;
  const lat2y = (lat, z) => { const r = lat * Math.PI / 180; return (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z; };
  T.lng2x = lng2x; T.lat2y = lat2y;
  /** Kachelschlüssel "z/x/y" für Bounds [s,w,n,e] in Set eintragen */
  T.tilesForBounds = (b, z, set) => {
    const n = 2 ** z, cl = v => Math.max(0, Math.min(n - 1, Math.floor(v)));
    const s = Math.max(-85, b[0]), nn = Math.min(85, b[2]);
    for (let x = cl(lng2x(b[1], z)); x <= cl(lng2x(b[3], z)); x++) for (let y = cl(lat2y(nn, z)); y <= cl(lat2y(s, z)); y++) set.add(`${z}/${x}/${y}`);
    return set;
  };
  /** Bounds-Liste für einen Korridor entlang Punkten (Breite bufNm je Seite) */
  T.corridor = (pts, bufNm) => {
    const out = [], buf = bufNm / 60;
    const add = p => { const dl = buf / Math.max(0.2, Math.cos(p.lat * Math.PI / 180)); out.push([p.lat - buf, p.lng - dl, p.lat + buf, p.lng + dl]); };
    for (let i = 0; i < pts.length; i++) {
      add(pts[i]);
      if (i < pts.length - 1) {
        const steps = Math.ceil(TP.nav.rhumb(pts[i], pts[i + 1]).dist / Math.max(0.5, bufNm / 2));
        for (let k = 1; k < steps; k++) add({ lat: pts[i].lat + (pts[i + 1].lat - pts[i].lat) * k / steps, lng: pts[i].lng + (pts[i + 1].lng - pts[i].lng) * k / steps });
      }
    }
    return out;
  };
  /** Alle Kacheln (z/x/y) für Bounds-Liste und Zoombereich */
  T.tileList = (boundsList, z0, z1) => { const set = new Set(); for (let z = z0; z <= z1; z++) boundsList.forEach(b => T.tilesForBounds(b, z, set)); return [...set]; };

  /** Rasterkacheln herunterladen. jobs: ["src/z/x/y", …] */
  T.download = async (jobs, { onProgress, signal, concurrency = 6 } = {}) => {
    let idx = 0, done = 0; const st = { got: 0, skipped: 0, failed: 0, bytes: 0, total: jobs.length };
    const worker = async () => {
      while (!(signal && signal.aborted) && idx < jobs.length) {
        const key = jobs[idx++]; const [src, z, x, y] = key.split('/');
        try {
          if (await TP.db.has('tiles', key)) st.skipped++;
          else {
            let blob = null;
            for (let a = 0; a < 2; a++) { try { blob = await T.fetchTile(src, z, x, y); break; } catch (e) { if (a) throw e; await TP.util.sleep(800); } }
            if (blob) { await TP.db.put('tiles', key, blob); st.got++; st.bytes += blob.size; }
          }
        } catch { st.failed++; }
        done++; if (onProgress && (done % 10 === 0 || done === jobs.length)) onProgress(done / jobs.length, st);
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    return st;
  };

  /* ---------- Statisches Kartenbild (für Druck) ---------- */
  /**
   * Zeichnet einen Kartenausschnitt aus (gecachten oder geladenen) Kacheln in ein Canvas.
   * opts: {bounds:[[s,w],[n,e]], width, height, layers:['sat','sea'], draw(ctx, project)} → Promise<canvas>
   */
  T.renderStatic = async ({ bounds, width = 800, height = 500, layers = ['sat'], draw }) => {
    const [[s, w], [n, e]] = bounds;
    let z = 18;
    for (; z > 1; z--) { const pw = (lng2x(e, z) - lng2x(w, z)) * 256, ph = (lat2y(s, z) - lat2y(n, z)) * 256; if (pw <= width && ph <= height) break; }
    const cx = (lng2x(w, z) + lng2x(e, z)) / 2 * 256, cy = (lat2y(n, z) + lat2y(s, z)) / 2 * 256;
    const ox = cx - width / 2, oy = cy - height / 2;
    const c = document.createElement('canvas'); c.width = width; c.height = height;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#aac8e4'; ctx.fillRect(0, 0, width, height);
    for (const src of layers) {
      const zz = Math.min(z, T.SOURCES[src].maxNative), f = 2 ** (z - zz);
      const x0 = Math.floor(ox / 256 / f), x1 = Math.floor((ox + width) / 256 / f), y0 = Math.floor(oy / 256 / f), y1 = Math.floor((oy + height) / 256 / f);
      const jobs = [];
      for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
        if (y < 0 || y >= 2 ** zz) continue;
        const xx = ((x % 2 ** zz) + 2 ** zz) % 2 ** zz;
        jobs.push(T.load(src, zz, xx, y).then(async r => {
          if (!r) return;
          const bmp = await createImageBitmap(r.blob).catch(() => null); if (!bmp) return;
          const size = 256 * f * (r.dz ? 2 ** r.dz : 1);
          const px = (r.dz ? (x - r.ox) : x) * 256 * f - ox, py = (r.dz ? (y - r.oy) : y) * 256 * f - oy;
          if (r.dz) ctx.drawImage(bmp, (x - r.ox) * 256 * f - ox, (y - r.oy) * 256 * f - oy, size, size);
          else ctx.drawImage(bmp, px, py, 256 * f, 256 * f);
        }));
      }
      await Promise.all(jobs);
    }
    const project = ll => [lng2x(ll.lng, z) * 256 - ox, lat2y(ll.lat, z) * 256 - oy];
    if (draw) draw(ctx, project);
    return c;
  };

  TP.i18n.add({
    de: { 'src.sat': 'Satellit', 'src.osm': 'Standard (OSM)', 'src.labels': 'Ortsnamen', 'src.sea': 'Seezeichen (OpenSeaMap)', 'src.depth': 'Wassertiefe (EMODnet, Europa)' },
    en: { 'src.sat': 'Satellite', 'src.osm': 'Standard (OSM)', 'src.labels': 'Place names', 'src.sea': 'Seamarks (OpenSeaMap)', 'src.depth': 'Water depth (EMODnet, Europe)' },
  });
})(window.TP);
