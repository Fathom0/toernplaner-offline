/* Törnplaner – Wasser-Routing: Strecken, die über Land führen, werden über Wasser umgeleitet
 * (Meer, Seen, Flüsse, Kanäle). Datenquelle: OpenFreeMap-Vektorkacheln (OpenMapTiles-Schema),
 * Ebenen `water` (Polygone) und `waterway` (Linien). Rohkacheln werden in TP.db 'vt' gespeichert
 * und sind danach offline nutzbar.
 *
 * Verfahren: Wassermaske als Raster (Canvas) über das gepolsterte Rechteck um a→b, Abstand zum Land
 * (Chamfer-Distanz), A* (8 Nachbarn) mit Aufschlag in Landnähe, danach Sichtlinien-Glättung,
 * die nie Land kreuzt. Schrittweise: erst grob, dann feiner (Binnengewässer brauchen z12–14).
 */
'use strict';
(function (TP) {
  const R = TP.routing = {};
  const MAX_NM = R.MAX_NM = 1500;           // Grobsuche bis ~1,5 sm/Zelle, danach Feinprüfung je Abschnitt; länger bitte mit Zwischenpunkten
  const MAXZ = 14, MINZ = 5;
  const MAX_CELLS = 2500000;                // Rastergröße je Versuch
  const NM_PER_WORLD = 40075016.686 / 1852; // Erdumfang in sm (Äquator)
  const TEMPLATE_URL = 'https://tiles.openfreemap.org/planet';
  const LAYERS = ['water', 'waterway'];
  R.DEFAULT_ZOOMS = [5, 6, 8, 10, 12, 13];  // Vorab-Download für offline (route() nutzt sonst Eltern-Kacheln; 5–6 für lange Strecken)
  // Abstand zur Küste: Zellen näher als der Wunschabstand kosten bis zu (1+COAST_K)-fach – die Route hält sich
  // dadurch auf offener See frei und in Engstellen/Kanälen in der Mitte (Fahrwasser), statt an der Küste zu kleben.
  R.DEFAULT_CLEARANCE_NM = 0.5; R.COAST_K = 4; R.MAX_CLR_CELLS = 60;

  TP.i18n.add({
    de: {
      'routing.noPath': 'Keine Wasserverbindung gefunden, die das Land umgeht. Bitte Zwischenpunkte setzen.',
      'routing.notOnWater': 'Start- oder Zielpunkt liegt nicht am Wasser – keine Route möglich.',
      'routing.noData': 'Keine Kartendaten für das Routing verfügbar (offline und Gebiet nicht heruntergeladen).',
      'routing.tooFar': 'Strecke zu lang für automatisches Routing (max. {max} sm). Bitte Zwischenpunkte setzen.',
      'routing.aborted': 'Routing abgebrochen.',
      'routing.progTiles': 'Lade Wasserdaten … {n}/{total}',
      'routing.progRaster': 'Erzeuge Wassermaske …',
      'routing.progSearch': 'Suche Route über Wasser …',
      'routing.progRefine': 'Verfeinere (Zoom {z}) …',
      'routing.progDone': 'Route gefunden', 'routing.progCheck': 'Prüfe Abschnitte {n}/{total} …',
      'routing.dlProgress': 'Wasserdaten: {n}/{total} Kacheln',
    },
    en: {
      'routing.noPath': 'No water connection around the land was found. Please add intermediate points.',
      'routing.notOnWater': 'Start or end point is not near water – no route possible.',
      'routing.noData': 'No map data available for routing (offline and area not downloaded).',
      'routing.tooFar': 'Leg too long for automatic routing (max. {max} nm). Please add intermediate points.',
      'routing.aborted': 'Routing cancelled.',
      'routing.progTiles': 'Loading water data … {n}/{total}',
      'routing.progRaster': 'Building water mask …',
      'routing.progSearch': 'Searching route over water …',
      'routing.progRefine': 'Refining (zoom {z}) …',
      'routing.progDone': 'Route found', 'routing.progCheck': 'Checking sections {n}/{total} …',
      'routing.dlProgress': 'Water data: {n}/{total} tiles',
    },
  });

  /* ---------------- Projektion (Web-Mercator, normiert 0…1) ---------------- */
  const lng2n = lng => (lng + 180) / 360;
  const lat2n = lat => { const s = Math.sin(Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
  const n2lng = x => x * 360 - 180;
  const n2lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180 / Math.PI;
  /** sm je normierter Einheit bei Breite lat */
  const nmPerUnit = lat => NM_PER_WORLD * Math.cos(lat * Math.PI / 180);

  class Aborted extends Error { }
  const checkAbort = signal => { if (signal && signal.aborted) throw new Aborted('aborted'); };
  const yieldUI = () => new Promise(r => setTimeout(r, 0));

  /* ---------------- Kacheln ---------------- */
  const lru = new Map(); const LRU_MAX = 300;
  const lruGet = k => { if (!lru.has(k)) return undefined; const v = lru.get(k); lru.delete(k); lru.set(k, v); return v; };
  const lruSet = (k, v) => { lru.set(k, v); if (lru.size > LRU_MAX) lru.delete(lru.keys().next().value); };
  const dbGet = async k => { try { return await TP.db.get('vt', k); } catch { return undefined; } };
  const dbPut = async (k, v) => { try { await TP.db.put('vt', k, v); } catch { } };
  const online = () => (TP.net && TP.net.isOnline ? TP.net.isOnline() : navigator.onLine !== false);

  let templateP = null;
  /** URL-Vorlage aus der TileJSON (wöchentlich aktualisiert, offline aus dem Cache) */
  async function template() {
    if (!templateP) {
      templateP = (async () => {
        const r = await TP.net.cached('kv', 'vt-template', 7 * 864e5, async () => {
          const j = await TP.net.fetchJSON(TEMPLATE_URL, { timeout: 15000 });
          if (!j || !j.tiles || !j.tiles[0]) throw new Error('TileJSON ohne tiles');
          return j.tiles[0];
        });
        return r ? r.data : null;
      })().catch(e => { templateP = null; throw e; });
    }
    const t = await templateP; if (!t) templateP = null; return t;
  }

  /** Rohkachel holen: Cache, sonst Netz. Liefert ArrayBuffer (leer = keine Daten / alles Land) oder null (nicht verfügbar). */
  async function rawTile(z, x, y, signal, { noNet = false } = {}) {
    const key = `${z}/${x}/${y}`;
    const c = await dbGet(key);
    if (c instanceof ArrayBuffer) return c;
    if (c && c.buffer instanceof ArrayBuffer) return c.buffer;
    if (noNet || !online()) return null;
    let tpl; try { tpl = await template(); } catch { return null; }
    if (!tpl) return null;
    const url = tpl.replace('{z}', z).replace('{x}', x).replace('{y}', y);
    for (let attempt = 0; attempt < 3; attempt++) {
      checkAbort(signal);
      try {
        const r = await fetch(url, { mode: 'cors', credentials: 'omit', signal });
        if (r.status === 404 || r.status === 204) { const e = new ArrayBuffer(0); await dbPut(key, e); return e; }
        if (!r.ok) throw new Error('HTTP ' + r.status);
        let buf = await r.arrayBuffer();
        try { buf = TP.mvt.filterLayers(buf, LAYERS); } catch (e) { console.warn('MVT', e); }   // nur Wasser speichern
        await dbPut(key, buf);
        return buf;
      } catch (e) {
        if (signal && signal.aborted) throw new Aborted('aborted');
        if (attempt === 2) return null;
        await TP.util.sleep(400 * (attempt + 1));
      }
    }
    return null;
  }

  function decodeTile(buf) {
    if (!buf || !buf.byteLength) return {};
    try { return TP.mvt.decode(buf, { layers: LAYERS }); } catch (e) { console.warn('MVT', e); return {}; }
  }

  /** Dekodierte Kachel (nur water + waterway) oder null, wenn keine Daten verfügbar sind. */
  R.getTile = async (z, x, y, opts = {}) => {
    const key = `${z}/${x}/${y}`;
    const m = lruGet(key); if (m) return m;
    const buf = await rawTile(z, x, y, opts.signal, opts);
    if (!buf) return null;
    const d = decodeTile(buf); lruSet(key, d); return d;
  };

  /** Kachel für das Raster: exakt, sonst (offline/Fehler) nächstgrößere Eltern-Kachel aus dem Cache. */
  async function coverTile(z, x, y, signal) {
    const d = await R.getTile(z, x, y, { signal });
    if (d) return { z, x, y, data: d };
    for (let pz = z - 1; pz >= Math.max(0, z - 6); pz--) {
      const s = z - pz, px = x >> s, py = y >> s;
      const p = await R.getTile(pz, px, py, { signal, noNet: true });
      if (p) return { z: pz, x: px, y: py, data: p };
    }
    return null;
  }

  /** Kachelbereich für normiertes Rechteck */
  function tileRange(bb, z) {
    const n = 2 ** z, cl = v => Math.max(0, Math.min(n - 1, v));
    return { x0: cl(Math.floor(bb.x0 * n)), x1: cl(Math.floor(bb.x1 * n)), y0: cl(Math.floor(bb.y0 * n)), y1: cl(Math.floor(bb.y1 * n)) };
  }
  const rangeCount = r => (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
  /** höchster Zoom in [minZ,maxZ] mit höchstens maxTiles Kacheln, sonst -1 */
  function pickZoom(bb, maxTiles, minZ = MINZ, maxZ = MAXZ) {
    for (let z = maxZ; z >= minZ; z--) if (rangeCount(tileRange(bb, z)) <= maxTiles) return z;
    return -1;
  }
  const boundsToBB = b => ({ x0: lng2n(Math.min(b[1], b[3])), x1: lng2n(Math.max(b[1], b[3])), y0: lat2n(Math.max(b[0], b[2])), y1: lat2n(Math.min(b[0], b[2])) });

  async function pool(items, n, fn) {
    let i = 0;
    const worker = async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } };
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  }

  /* ---------------- Raster ---------------- */
  function makeCanvas(W, H) {
    if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(W, H);
    const c = document.createElement('canvas'); c.width = W; c.height = H; return c;
  }
  const isWaterPoly = p => p.class !== 'swimming_pool' && p.brunnel !== 'tunnel' && !(+p.intermittent);
  const isWaterLine = p => (p.class === 'river' || p.class === 'canal') && p.brunnel !== 'tunnel' && !(+p.intermittent);

  /**
   * Rasterisiert Kacheln in G (G: {x0,y0,s,W,H}) → setzt G.mask (Uint8Array, 1 = Wasser).
   * tiles: [{z,x,y,data:{water,waterway}}]; lineCells = Mindestbreite der Fluss-/Kanallinien in Zellen.
   */
  function rasterize(G, tiles, lineCells = 2.2) {
    const { W, H } = G;
    const cv = makeCanvas(W, H), ctx = cv.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = '#fff'; ctx.strokeStyle = '#fff';
    for (const t of tiles) {
      const n = 2 ** t.z;
      for (const lname of ['water', 'waterway']) {
        const L = t.data[lname]; if (!L) continue;
        const k = G.s / (n * L.extent), ox = (t.x / n - G.x0) * G.s, oy = (t.y / n - G.y0) * G.s;
        if (lname === 'water') {
          const path = new Path2D(); let any = false;
          for (const f of L.features) {
            if (f.type !== 3 || !isWaterPoly(f.properties)) continue;
            for (const ring of f.geometry) {
              if (ring.length < 3) continue;
              path.moveTo(ox + ring[0][0] * k, oy + ring[0][1] * k);
              for (let i = 1; i < ring.length; i++) path.lineTo(ox + ring[i][0] * k, oy + ring[i][1] * k);
              path.closePath(); any = true;
            }
          }
          if (any) ctx.fill(path, 'nonzero');
        } else {
          ctx.lineWidth = lineCells; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          const path = new Path2D(); let any = false;
          for (const f of L.features) {
            if (f.type !== 2 || !isWaterLine(f.properties)) continue;
            for (const line of f.geometry) {
              if (line.length < 2) continue;
              path.moveTo(ox + line[0][0] * k, oy + line[0][1] * k);
              for (let i = 1; i < line.length; i++) path.lineTo(ox + line[i][0] * k, oy + line[i][1] * k);
              any = true;
            }
          }
          if (any) ctx.stroke(path);
        }
      }
    }
    const img = ctx.getImageData(0, 0, W, H).data;
    const mask = new Uint8Array(W * H);
    for (let i = 0, j = 0; i < mask.length; i++, j += 4) mask[i] = img[j] > 127 ? 1 : 0;
    // Bereiche ohne Daten (fehlende Kacheln) als Land markieren (bleiben so, sind aber gezählt)
    G.mask = mask;
    return G;
  }

  /** Chamfer-Distanz (3-4) zum nächsten Land in 1/3 Zellen; Rand zählt nicht als Land. */
  function distanceTransform(G) {
    const { W, H, mask } = G, d = new Uint16Array(W * H), INF = 65000;
    for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let v = d[i]; if (!v) continue;
      if (x > 0 && d[i - 1] + 3 < v) v = d[i - 1] + 3;
      if (y > 0) {
        if (d[i - W] + 3 < v) v = d[i - W] + 3;
        if (x > 0 && d[i - W - 1] + 4 < v) v = d[i - W - 1] + 4;
        if (x < W - 1 && d[i - W + 1] + 4 < v) v = d[i - W + 1] + 4;
      }
      d[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; let v = d[i]; if (!v) continue;
      if (x < W - 1 && d[i + 1] + 3 < v) v = d[i + 1] + 3;
      if (y < H - 1) {
        if (d[i + W] + 3 < v) v = d[i + W] + 3;
        if (x < W - 1 && d[i + W + 1] + 4 < v) v = d[i + W + 1] + 4;
        if (x > 0 && d[i + W - 1] + 4 < v) v = d[i + W - 1] + 4;
      }
      d[i] = v;
    }
    G.dist = d; return G;
  }

  /** nächste Wasserzelle zu (fx,fy) (Zellkoordinaten, float) im Radius r → Index oder -1 */
  function snap(G, fx, fy, r) {
    const { W, H, mask } = G, cx = Math.floor(fx), cy = Math.floor(fy);
    if (cx >= 0 && cy >= 0 && cx < W && cy < H && mask[cy * W + cx]) return cy * W + cx;
    let best = -1, bd = Infinity;
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= W || y >= H || !mask[y * W + x]) continue;
      const dd = (x + 0.5 - fx) ** 2 + (y + 0.5 - fy) ** 2;
      if (dd < bd && dd <= (r + 0.5) ** 2) { bd = dd; best = y * W + x; }
    }
    return best;
  }

  /** A* über das Raster (gewichtete Heuristik HW: schneller, Glättung gleicht den kleinen Umweg aus). clrU = Wunschabstand zum Land in 1/3 Zellen. Liefert Zellindex-Pfad oder null. */
  async function astar(G, start, goal, clrU, signal, onProg, HW = 1.5) {
    const { W, H, mask, dist } = G, N = W * H;
    const g = new Float32Array(N).fill(Infinity), par = new Int32Array(N), closed = new Uint8Array(N);
    let hi = new Int32Array(1 << 16), hk = new Float64Array(1 << 16), hn = 0;
    const push = (i, k) => {
      if (hn === hi.length) { const a = new Int32Array(hn * 2); a.set(hi); hi = a; const b = new Float64Array(hn * 2); b.set(hk); hk = b; }
      let p = hn++;
      while (p > 0) { const q = (p - 1) >> 1; if (hk[q] <= k) break; hi[p] = hi[q]; hk[p] = hk[q]; p = q; }
      hi[p] = i; hk[p] = k;
    };
    const pop = () => {
      const top = hi[0], li = hi[--hn], lk = hk[hn]; let p = 0;
      for (; ;) {
        let c = 2 * p + 1; if (c >= hn) break;
        if (c + 1 < hn && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= lk) break;
        hi[p] = hi[c]; hk[p] = hk[c]; p = c;
      }
      hi[p] = li; hk[p] = lk; return top;
    };
    const gx = goal % W, gy = (goal / W) | 0, S2 = Math.SQRT2, K = R.COAST_K;
    // mit Fahrwasser sind Schritte günstiger als 1 → Heuristik entsprechend skalieren (sonst wird der günstigere Weg übersehen)
    // (zulässig ist FACTOR·Oktil); Gewicht höchstens 1,15, damit Umwege übers Fahrwasser bis ~15 % gefunden werden
    if (G.fw) HW = Math.min(HW, 1.15) * ((TP.fairways && TP.fairways.FACTOR) || 0.7);
    const h = i => { const dx = Math.abs(i % W - gx), dy = Math.abs(((i / W) | 0) - gy); return HW * (dx > dy ? dx + (S2 - 1) * dy : dy + (S2 - 1) * dx); };
    // Fahrwasser (G.fw): günstiger, Küstenaufschlag nur zu einem Viertel (dort ist sicheres Wasser ausgewiesen)
    const fw = G.fw, FF = (TP.fairways && TP.fairways.FACTOR) || 0.7;
    const mul = i => {
      const d = dist[i], inFw = fw && fw[i];
      if (d >= clrU) return inFw ? FF : 1;
      const t = (clrU - d) / clrU;
      return inFw ? FF * (1 + 0.25 * K * t * t) : 1 + K * t * t;
    };
    g[start] = 0; par[start] = -1; push(start, h(start));
    const h0 = h(start) || 1; let it = 0, bestH = h0;
    const DX = [1, -1, 0, 0, 1, 1, -1, -1], DY = [0, 0, 1, -1, 1, -1, 1, -1];
    while (hn) {
      const cur = pop();
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === goal) {
        G.expanded = it;
        const out = []; for (let i = cur; i !== -1; i = par[i]) out.push(i);
        return out.reverse();
      }
      if (++it % 60000 === 0) {
        checkAbort(signal);
        const hc = h(cur); if (hc < bestH) bestH = hc;
        if (onProg) onProg(1 - bestH / h0);
        await yieldUI();
      }
      const cx = cur % W, cy = (cur / W) | 0, gc = g[cur];
      for (let k = 0; k < 8; k++) {
        const nx = cx + DX[k], ny = cy + DY[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (!mask[ni] || closed[ni]) continue;
        if (k >= 4 && !mask[cy * W + nx] && !mask[ny * W + cx]) continue;   // keine Diagonale durch Landecke
        const ng = gc + (k >= 4 ? S2 : 1) * mul(ni);
        if (ng < g[ni]) { g[ni] = ng; par[ni] = cur; push(ni, ng + h(ni)); }
      }
    }
    return null;
  }

  /** Sichtlinie p→q (Zellkoordinaten): alle Proben Wasser und Abstand ≥ thr */
  function los(G, p, q, thr) {
    const { W, H, mask, dist } = G;
    const dx = q[0] - p[0], dy = q[1] - p[1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.35));
    for (let s = 0; s <= n; s++) {
      const x = Math.floor(p[0] + dx * s / n), y = Math.floor(p[1] + dy * s / n);
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const i = y * W + x;
      if (!mask[i] || (dist && dist[i] < thr)) return false;
    }
    return true;
  }

  /**
   * Sichtlinie pts[i]→pts[j], die dem Landabstand des A*-Pfads folgt: jede Probe muss über Wasser liegen und
   * mindestens so weit vom Land entfernt sein wie der Pfad an der entsprechenden Stelle (höchstens 1 Zelle weniger,
   * gedeckelt beim Wunschabstand). So zieht die Glättung die Route nicht wieder an die Küste, nur weil Start
   * oder Ziel (Hafen) nah am Land liegen.
   */
  function losFollow(G, cells, pts, i, j, clrU) {
    const { W, H, mask, dist } = G, p = pts[i], q = pts[j];
    const dx = q[0] - p[0], dy = q[1] - p[1], n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.35));
    for (let s = 0; s <= n; s++) {
      const x = Math.floor(p[0] + dx * s / n), y = Math.floor(p[1] + dy * s / n);
      if (x < 0 || y < 0 || x >= W || y >= H) return false;
      const c = y * W + x; if (!mask[c]) return false;
      const pc = cells[i + Math.round((j - i) * s / n)];
      if (G.fw && G.fw[pc] && !G.fw[c]) return false;   // Abkürzung darf das Fahrwasser nicht verlassen
      const d = dist[c]; if (d >= clrU) continue;
      const ref = Math.min(clrU, dist[pc]);
      if (d < Math.max(1, ref - 3)) return false;
    }
    return true;
  }

  /** Glättung: Zellpfad → wenige Punkte (Zellkoordinaten); Abkürzungen nur über Wasser und ohne näher ans Land zu rücken als der Pfad */
  function smooth(G, cells, clrU, first, last) {
    const W = G.W, dist = G.dist;
    const pts = cells.map(i => [i % W + 0.5, ((i / W) | 0) + 0.5]);
    if (first) pts[0] = first; if (last) pts[pts.length - 1] = last;
    const out = [pts[0]]; let i = 0;
    while (i < pts.length - 1) {
      let best = i + 1;
      for (let j = i + 1; j < pts.length; j++) {
        if (dist ? losFollow(G, cells, pts, i, j, clrU) : los(G, pts[i], pts[j], 0)) best = j;
        else if (j - best > 60) break;
      }
      out.push(pts[best]); i = best;
    }
    return out;
  }

  /** Kern auf einem fertigen Raster (auch für Tests): Zellkoordinaten rein, Punktliste (Zellkoordinaten) raus. */
  async function solveGrid(G, s, e, { clrU = 6, snapR = 4, signal, onProg, hw } = {}) {
    if (!G.dist) distanceTransform(G);
    const si = snap(G, s[0], s[1], snapR), ei = snap(G, e[0], e[1], snapR);
    if (si < 0 || ei < 0) return { ok: false, reason: 'snap' };
    const cells = await astar(G, si, ei, clrU, signal, onProg, hw);
    if (!cells) return { ok: false, reason: 'nopath' };
    const inCell = (p, i) => Math.floor(p[0]) + Math.floor(p[1]) * G.W === i;
    const sIn = inCell(s, si), eIn = inCell(e, ei);
    const pts = smooth(G, cells, clrU, sIn ? s : null, eIn ? e : null);
    return { ok: true, pts, snappedStart: !sIn, snappedEnd: !eIn, cells };
  }

  /**
   * Sperrkreise (opts.avoid) als Land ins Raster eintragen: [{lat,lng,radiusM}].
   * Kreise, die einen der Punkte in `keep` (Start/Ziel) enthalten, werden übergangen, damit Start/Ziel erreichbar bleiben.
   * Mindestens die Zelle mit dem Mittelpunkt wird gesperrt. → Anzahl gesperrter Kreise
   */
  function applyAvoid(G, avoid, keep) {
    if (!avoid || !avoid.length || !G.mask) return 0;
    const { W, H, mask } = G; let n = 0;
    for (const c of avoid) {
      if (!c || !isFinite(c.lat) || !isFinite(c.lng)) continue;
      const r = Math.max(1, +c.radiusM || 50);
      if (keep && keep.some(p => p && TP.nav.gcDist(p, c) * 1852 < r)) continue;
      const rc = (r / 1852) / (nmPerUnit(c.lat) / G.s);   // Radius in Zellen
      const [cx, cy] = toCell(G, c);
      if (cx + rc < 0 || cy + rc < 0 || cx - rc >= W || cy - rc >= H) continue;
      for (let y = Math.max(0, Math.floor(cy - rc)); y <= Math.min(H - 1, Math.floor(cy + rc)); y++)
        for (let x = Math.max(0, Math.floor(cx - rc)); x <= Math.min(W - 1, Math.floor(cx + rc)); x++)
          if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= rc * rc) mask[y * W + x] = 0;
      const ix = Math.floor(cx), iy = Math.floor(cy);
      if (ix >= 0 && iy >= 0 && ix < W && iy < H) mask[iy * W + ix] = 0;
      n++;
    }
    G.avoided = n;
    return n;
  }

  /* ---------------- Rasteraufbau aus Kacheln ---------------- */
  async function buildGrid(bb, dz, maxCells, { signal, onProg, avoid, keep } = {}) {
    const wn = bb.x1 - bb.x0, hn = bb.y1 - bb.y0;
    const s = Math.min(256 * 2 ** (dz + 2), Math.sqrt(maxCells / (wn * hn)));
    const G = { x0: bb.x0, y0: bb.y0, s, W: Math.max(4, Math.ceil(wn * s)), H: Math.max(4, Math.ceil(hn * s)), dz };
    const r = tileRange(bb, dz), list = [];
    for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) list.push([x, y]);
    const tiles = [], seen = new Set(); let done = 0, missing = 0;
    await pool(list, 8, async ([x, y]) => {
      checkAbort(signal);
      const t = await coverTile(dz, x, y, signal);
      if (!t) missing++;
      else { const k = `${t.z}/${t.x}/${t.y}`; if (!seen.has(k)) { seen.add(k); tiles.push(t); } }
      done++; if (onProg) onProg(done / list.length, done, list.length);
    });
    checkAbort(signal);
    G.missing = missing; G.total = list.length;
    rasterize(G, tiles, 2.2);
    if (avoid && avoid.length) applyAvoid(G, avoid, keep);
    distanceTransform(G);
    return G;
  }
  const toCell = (G, ll) => [(lng2n(ll.lng) - G.x0) * G.s, (lat2n(ll.lat) - G.y0) * G.s];
  const toLL = (G, p) => ({ lat: n2lat(G.y0 + p[1] / G.s), lng: n2lng(G.x0 + p[0] / G.s) });
  /** Rechteck um a,b mit Rand padNm (normiert) */
  function padBB(a, b, padNm) {
    const lat = (a.lat + b.lat) / 2, p = padNm / nmPerUnit(lat);
    const xs = [lng2n(a.lng), lng2n(b.lng)], ys = [lat2n(a.lat), lat2n(b.lat)];
    return { x0: Math.max(0, Math.min(...xs) - p), x1: Math.min(1, Math.max(...xs) + p), y0: Math.max(0, Math.min(...ys) - p), y1: Math.min(1, Math.max(...ys) + p) };
  }

  const fail = (code, key, p) => ({ ok: false, code, message: TP.t(key, p) });

  /** Kern von route() ohne Feinprüfung (opts.minZ: kleinster Datenzoom) */
  async function routeCore(a, b, opts) {
    const { onProgress, signal } = opts, clearanceNm = +opts.clearanceNm > 0 ? +opts.clearanceNm : R.DEFAULT_CLEARANCE_NM;
    const D = TP.nav.rhumb(a, b).dist;
    if (D > MAX_NM) return fail('too-far', 'routing.tooFar', { max: MAX_NM });
    if (D < 1e-4) return { ok: true, path: [{ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }], dist: D };
    const prog = (f, txt) => { try { onProgress && onProgress(Math.max(0, Math.min(1, f)), txt); } catch { } };
    const attempts = [];
    const add = (padNm, maxTiles, minZ, maxZ = MAXZ) => {
      const bb = padBB(a, b, padNm), z = pickZoom(bb, maxTiles, minZ, maxZ);
      if (z >= 0) attempts.push({ bb, z, padNm });
      return z;
    };
    const z1 = add(Math.max(0.35 * D, 2), opts.minZ ? 120 : 40, Math.min(MAXZ, opts.minZ || MINZ));
    let anySnap = false, anyMissing = false, nopathCoarse = false;
    const lat = (a.lat + b.lat) / 2;
    /** ein Versuch: Raster bauen und suchen → {res, G} | null (keine Daten) */
    const run = async (A, base, span) => {
      const G = await buildGrid(A.bb, A.z, MAX_CELLS, {
        signal, avoid: opts.avoid, keep: [a, b], onProg: (f, n, total) => prog(base + span * 0.5 * f, TP.t('routing.progTiles', { n, total })),
      });
      if (G.missing === G.total) { anyMissing = true; return null; }
      if (G.missing) anyMissing = true;
      const cellNm = nmPerUnit(lat) / G.s;
      if (TP.fairways && TP.fairways.available() && opts.fairways !== false) {
        const sw = toLL(G, [0, G.H]), ne = toLL(G, [G.W, 0]);
        try {
          const feats = await TP.fairways.load({ s: sw.lat, w: sw.lng, n: ne.lat, e: ne.lng });
          if (feats.length) G.fwCount = TP.fairways.rasterize(G, feats, ll => toCell(G, ll), cellNm);
        } catch (e) { console.warn('fairways', e); }
      }
      const clrU = Math.round(3 * Math.max(1.5, Math.min(R.MAX_CLR_CELLS, clearanceNm / cellNm)));
      const snapR = Math.max(3, Math.min(80, Math.ceil(0.25 / cellNm)));
      prog(base + span * 0.55, TP.t('routing.progSearch'));
      const res = await solveGrid(G, toCell(G, a), toCell(G, b), {
        clrU, snapR, signal, onProg: f => prog(base + span * (0.55 + 0.45 * f), TP.t('routing.progSearch')),
      });
      return { res, G };
    };
    const finish = (G, res, z) => {
      const path = [{ lat: a.lat, lng: a.lng }];
      const pts = res.pts.map(p => toLL(G, p));
      // erster/letzter Rasterpunkt sind a/b selbst, wenn nicht verschoben
      const inner = pts.slice(res.snappedStart ? 0 : 1, res.snappedEnd ? pts.length : pts.length - 1);
      for (const p of inner) path.push(p);
      path.push({ lat: b.lat, lng: b.lng });
      const clean = path.filter((p, i) => i === 0 || Math.abs(p.lat - path[i - 1].lat) + Math.abs(p.lng - path[i - 1].lng) > 1e-7);
      prog(1, TP.t('routing.progDone'));
      return { ok: true, path: clean, dist: TP.nav.pathLength(clean), zoom: z };
    };
    try {
      for (let k = 0; ; k++) {
        if (k === 1) {   // weitere Versuche (erst nach dem ersten planbar)
          if (nopathCoarse) add(Math.max(1.2 * D, 6), 40, MINZ);          // weiter ausholen (Halbinseln)
          const z2 = add(Math.max(0.2 * D, 1), 160, z1 + 1);               // Binnengewässer: feiner
          if (z2 >= 0 && z2 < MAXZ) add(Math.max(0.1 * D, 0.5), 320, MAXZ);
        }
        const A = attempts[k]; if (!A) break;
        const n = Math.max(attempts.length, k + 2), base = k / n, span = 1 / n;
        if (k > 0) prog(base, TP.t('routing.progRefine', { z: A.z }));
        const r = await run(A, base, span);
        if (!r) continue;
        const { res, G } = r;
        if (res.ok) {
          // Weg führt überwiegend durch schmale Gewässer (nur Fluss-/Kanallinien)? → im Korridor feiner nachrechnen
          const narrow = res.cells.reduce((s, i) => s + (G.dist[i] <= 4 ? 1 : 0), 0) / res.cells.length;
          if (narrow > 0.15 && A.z < 13) {
            let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
            for (const i of res.cells) {
              const x = G.x0 + (i % G.W) / G.s, y = G.y0 + ((i / G.W) | 0) / G.s;
              if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
            }
            const p = Math.max(0.5, 0.05 * D) / nmPerUnit(lat);
            const bb = { x0: Math.max(0, x0 - p), x1: Math.min(1, x1 + p), y0: Math.max(0, y0 - p), y1: Math.min(1, y1 + p) };
            const z = pickZoom(bb, 160, A.z + 1);
            if (z >= 0) {
              prog(base + span * 0.9, TP.t('routing.progRefine', { z }));
              const r2 = await run({ bb, z }, base + span * 0.9, span * 0.1);
              if (r2 && r2.res.ok) return finish(r2.G, r2.res, z);
            }
          }
          return finish(G, res, A.z);
        }
        if (res.reason === 'nopath') { anySnap = true; if (k === 0) nopathCoarse = true; }
        await yieldUI();
      }
    } catch (e) {
      if (e instanceof Aborted || (signal && signal.aborted)) return fail('aborted', 'routing.aborted');
      throw e;
    }
    if (anyMissing) return fail('no-data', 'routing.noData');
    return anySnap ? fail('no-path', 'routing.noPath') : fail('no-path', 'routing.notOnWater');
  }

  /**
   * Route über Wasser von a nach b.
   * opts: {onProgress(f,text), signal, clearanceNm, avoid:[{lat,lng,radiusM}]} – avoid-Kreise werden wie Land behandelt
   *       (z. B. zu niedrige feste Brücken, gesperrte Wasserstraßen aus TP.hazards.analyze().avoid).
   * → {ok:true, path:[{lat,lng}…], dist, zoom} | {ok:false, code:'no-path'|'no-data'|'too-far'|'aborted', message}
   * Danach Feinprüfung: Segmente, die mit feineren Daten doch Land schneiden (kleine Inseln, Hafeneinfahrten),
   * werden lokal neu geroutet.
   */
  const prog1 = opts => { try { opts.onProgress && opts.onProgress(1, TP.t('routing.progDone')); } catch { } };
  R.route = async (a, b, opts = {}) => {
    // Grobsuche bis 85 %, danach Feinprüfung der Abschnitte
    const report = (f, txt) => { try { opts.onProgress && opts.onProgress(f, txt); } catch { } };
    const res = await routeCore(a, b, Object.assign({}, opts, { onProgress: (f, txt) => report(f * 0.85, txt) }));
    if (!res.ok || opts._noPolish || res.path.length > 400) { if (res.ok) prog1(opts); return res; }
    return polish(res, opts, report, 0.85);
  };

  /**
   * Feinprüfung: Abschnitte von res.path, die mit feineren Daten Land schneiden, lokal neu routen.
   * Auch für Pfade anderer Herkunft (Klimarouting). report(f, text) erhält Fortschritt ab f0.
   */
  async function polish(res, opts, report, f0) {
    report = report || (() => { });
    try {
      // bis zu 3 Durchgänge; neu entstandene Segmente werden im nächsten Durchgang erneut geprüft
      const done = new Set(), key = (p, q) => `${p.lat},${p.lng},${q.lat},${q.lng}`;
      let path = res.path, changed = false;
      for (let pass = 0; pass < 3; pass++) {
        const out = [path[0]]; let any = false;
        for (let i = 1; i < path.length; i++) {
          const p = path[i - 1], q = path[i], k = key(p, q);
          let sub = null;
          if (pass === 0) report(f0 + (1 - f0) * i / path.length, TP.t('routing.progCheck', { n: i, total: path.length - 1 }));
          if (!done.has(k) && out.length < 600) {
            done.add(k);
            // feinere Daten als die Grobsuche; lange Abschnitte (Fernrouten) mindestens eine Zoomstufe feiner
            const zc = Math.min(MAXZ, Math.max(pickZoom(padBB(p, q, 0.2), 16, 6), (res.zoom || MINZ) + 1));
            if (zc > res.zoom && await R.legCrossesLand(p, q, { signal: opts.signal, avoid: opts.avoid }) === true)
              sub = await routeCore(p, q, { signal: opts.signal, clearanceNm: opts.clearanceNm, minZ: zc, avoid: opts.avoid });
          }
          if (sub && sub.ok && sub.path.length > 2) { for (const pt of sub.path.slice(1)) out.push(pt); any = true; }
          else { out.push(q); done.add(k); }
        }
        path = out; changed = changed || any;
        if (!any) break;
      }
      if (opts.signal && opts.signal.aborted) return fail('aborted', 'routing.aborted');
      prog1(opts);
      if (changed) return { ok: true, path, dist: TP.nav.pathLength(path), zoom: res.zoom };
    } catch (e) {
      if (opts.signal && opts.signal.aborted) return fail('aborted', 'routing.aborted');
      console.warn('routing polish', e);
    }
    return res;
  }
  R.polish = polish;

  /**
   * Führt die gerade Strecke a→b über Land? true/false; null = keine Daten.
   * Die Enden (Steg, Hafenmauer) werden auf ~0,05 sm nicht geprüft.
   * opts.avoid: Sperrkreise zählen wie Land (Kreise um a oder b werden ignoriert).
   */
  R.legCrossesLand = async (a, b, opts = {}) => {
    const D = TP.nav.rhumb(a, b).dist; if (D < 1e-4) return false;
    const bb = padBB(a, b, Math.max(0.05 * D, 0.2));
    let z = pickZoom(bb, 16, 6); if (z < 0) z = 6;
    let G;
    try { G = await buildGrid(bb, z, 1000000, { signal: opts.signal, avoid: opts.avoid, keep: [a, b] }); } catch (e) { if (e instanceof Aborted) return null; throw e; }
    if (G.missing) return null;
    const p = toCell(G, a), q = toCell(G, b);
    const lat = (a.lat + b.lat) / 2, cellNm = nmPerUnit(lat) / G.s;
    const skip = Math.max(2, 0.05 / cellNm), len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const n = Math.max(1, Math.ceil(len / 0.4));
    for (let s = 0; s <= n; s++) {
      const t = s / n, along = t * len; if (along < skip || len - along < skip) continue;
      const x = Math.floor(p[0] + (q[0] - p[0]) * t), y = Math.floor(p[1] + (q[1] - p[1]) * t);
      if (x < 0 || y < 0 || x >= G.W || y >= G.H) continue;
      if (!G.mask[y * G.W + x]) return true;
    }
    return false;
  };

  /* ---------------- Offline-Vorrat ---------------- */
  function* tilesFor(boundsList, zooms) {
    const seen = new Set();
    for (const z of zooms) for (const b of boundsList) {
      const r = tileRange(boundsToBB(b), z);
      for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) {
        const k = `${z}/${x}/${y}`; if (seen.has(k)) continue; seen.add(k); yield [z, x, y];
      }
    }
  }
  R.estimateTiles = (boundsList, zooms = R.DEFAULT_ZOOMS) => { let n = 0; for (const _ of tilesFor(boundsList, zooms)) n++; return n; };

  /** Kacheln für Gebiete vorab laden → {fetched, skipped, failed} */
  R.downloadArea = async (boundsList, { zooms = R.DEFAULT_ZOOMS, onProgress, signal } = {}) => {
    const list = [...tilesFor(boundsList, zooms)];
    let fetched = 0, skipped = 0, failed = 0, done = 0;
    if (!online()) return { fetched, skipped: 0, failed: list.length };
    try {
      await pool(list, 6, async ([z, x, y]) => {
        checkAbort(signal);
        let has = false; try { has = await TP.db.has('vt', `${z}/${x}/${y}`); } catch { }
        if (has) skipped++;
        else { const buf = await rawTile(z, x, y, signal); buf ? fetched++ : failed++; }
        done++;
        try { onProgress && onProgress(done / list.length, TP.t('routing.dlProgress', { n: done, total: list.length })); } catch { }
      });
    } catch (e) { if (!(e instanceof Aborted)) throw e; }
    return { fetched, skipped, failed: failed + (list.length - done) };
  };

  R.stats = async () => {
    let tiles = 0, bytes = 0;
    try {
      await TP.db.req('vt', 'readonly', st => {
        const c = st.openCursor();
        c.onsuccess = () => { const cur = c.result; if (cur) { tiles++; bytes += (cur.value && cur.value.byteLength) || 0; cur.continue(); } };
        return null;
      });
    } catch { }
    return { tiles, bytes };
  };
  R.clear = async () => { lru.clear(); try { await TP.db.clear('vt'); } catch { } };

  /* intern, für Tests */
  R._ = { lng2n, lat2n, n2lng, n2lat, rasterize, distanceTransform, applyAvoid, astar, smooth, los, losFollow, snap, solveGrid, buildGrid, pickZoom, tileRange, padBB, toCell, toLL };
})(window.TP);
