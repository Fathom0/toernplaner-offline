/* Törnplaner – Klima-/Passatrouting für lange Überfahrten (z. B. Atlantik).
 *
 * Daten: mittlerer Wind je Monat (NCEP/NCAR Reanalysis 1, Klimanormal 1991–2020, ~1,9°), data/climate/wind.js
 * (erzeugt von tools/build_climate.py), wird erst bei Bedarf geladen.
 *
 * Verfahren: Wassermaske aus den Routing-Kacheln (grob), darauf zeitabhängige A*-Suche mit 16 Kursrichtungen.
 * Kosten = Fahrzeit: Strecke / (Planungsfahrt · Polarfaktor(TWA, TWS)), am Wind mit Kreuzfaktor; der Wind wird
 * für den Monat zur jeweiligen (geschätzten) Ankunftszeit an der Zelle interpoliert. So sucht die Route die
 * Passatwinde, meidet Flauten und Gegenwind. Danach Vereinfachung (nur über Wasser) und Feinprüfung gegen Land
 * (TP.routing.polish). Klimamittel, keine Vorhersage – für die Planung, nicht für die Navigation unterwegs.
 */
'use strict';
(function (TP) {
  const C = TP.climate = {};
  const MS2KN = 1.943844;
  const MAX_NM = C.MAX_NM = 6000;
  C.VAR_WIND = 0.6;    // Anteil der mittleren Windstärke, der bei unbeständigem Wind angesetzt wird
  C.MAX_CURRENT = 4;   // mitlaufender Strom wird in der Suche höchstens so stark angesetzt (kn) – hält die A*-Heuristik zulässig
  const BASE = (() => {
    const cs = document.currentScript, src = cs && cs.src || '';
    return /js\/climate\.js(\?.*)?$/.test(src) ? src.replace(/js\/climate\.js(\?.*)?$/, 'data/climate/') : 'data/climate/';
  })();

  TP.i18n.add({
    de: {
      'clim.noData': 'Klimadaten (Wind) nicht verfügbar.', 'clim.tooFar': 'Strecke zu lang für das Klimarouting (max. {max} sm).',
      'clim.progLoad': 'Lade Klimadaten …', 'clim.progGrid': 'Wassermaske für die Überfahrt …', 'clim.progSearch': 'Suche schnellste Route mit Passat/Klimawind …',
      'clim.noPath': 'Keine Route über Wasser gefunden. Bitte Zwischenpunkte setzen.',
    },
    en: {
      'clim.noData': 'Climate wind data not available.', 'clim.tooFar': 'Passage too long for climate routing (max. {max} nm).',
      'clim.progLoad': 'Loading climate data …', 'clim.progGrid': 'Water mask for the passage …', 'clim.progSearch': 'Searching fastest route with trade/climate winds …',
      'clim.noPath': 'No route over water found. Please add intermediate points.',
    },
  });

  /* ======================= Daten ======================= */
  let D = null, loading = null;
  const b64 = (s, Signed) => { const bin = atob(s), a = new Signed(bin.length); const u = new Uint8Array(a.buffer); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return a; };
  function decode(w) {
    return { lat: w.lat, lon0: w.lon0, dlon: w.dlon, nlat: w.nlat, nlon: w.nlon, u: b64(w.u, Int8Array), v: b64(w.v, Int8Array), s: b64(w.s, Uint8Array), uvScale: w.uvScale, sScale: w.sScale, src: w.src };
  }
  C.load = () => {
    if (D) return Promise.resolve(true);
    if (window.TP_CLIMATE_WIND) { D = decode(window.TP_CLIMATE_WIND); return Promise.resolve(true); }
    return loading || (loading = new Promise(res => {
      const el = document.createElement('script'); el.src = BASE + 'wind.js'; el.async = true;
      el.onload = () => { el.remove(); try { D = window.TP_CLIMATE_WIND ? decode(window.TP_CLIMATE_WIND) : null; } catch (e) { console.warn(e); } res(!!D); };
      el.onerror = () => { el.remove(); loading = null; res(false); };
      document.head.appendChild(el);
    }));
  };
  C.ready = () => !!D;

  /* ---- Meeresströmung (Klimamittel, data/climate/currents.js, optional) ---- */
  let CU = null, cuLoading = null;
  C.loadCurrents = () => {
    if (CU) return Promise.resolve(true);
    const dec = w => ({ lat0: w.lat0, dlat: w.dlat, nlat: w.nlat, lon0: w.lon0, dlon: w.dlon, nlon: w.nlon, scale: w.scale, u: b64(w.u, Int8Array), v: b64(w.v, Int8Array) });
    if (window.TP_CLIMATE_CURRENT) { CU = dec(window.TP_CLIMATE_CURRENT); return Promise.resolve(true); }
    return cuLoading || (cuLoading = new Promise(res => {
      const el = document.createElement('script'); el.src = BASE + 'currents.js'; el.async = true;
      el.onload = () => { el.remove(); try { CU = window.TP_CLIMATE_CURRENT ? dec(window.TP_CLIMATE_CURRENT) : null; } catch (e) { console.warn(e); } res(!!CU); };
      el.onerror = () => { el.remove(); cuLoading = null; res(false); };
      document.head.appendChild(el);
    }));
  };
  function sampleCur(m, lat, lng) {
    let y = (lat - CU.lat0) / CU.dlat; if (y < 0 || y > CU.nlat - 1) return { u: 0, v: 0 };
    const i0 = Math.min(CU.nlat - 2, Math.floor(y)), fy = y - i0;
    const x = ((lng - CU.lon0) % 360 + 360) % 360 / CU.dlon, j0 = Math.floor(x) % CU.nlon, j1 = (j0 + 1) % CU.nlon, fx = x - Math.floor(x);
    const base = m * CU.nlat * CU.nlon, at = (arr, i, j) => arr[base + i * CU.nlon + j];
    const bil = arr => (at(arr, i0, j0) * (1 - fx) + at(arr, i0, j1) * fx) * (1 - fy) + (at(arr, i0 + 1, j0) * (1 - fx) + at(arr, i0 + 1, j1) * fx) * fy;
    return { u: bil(CU.u) / CU.scale, v: bil(CU.v) / CU.scale };
  }
  /** mittlere Oberflächenströmung → {u, v} in kn (Ost/Nord, wohin) | null (nicht geladen) */
  C.currentAt = (lat, lng, date) => {
    if (!CU) return null;
    const mp = monthPos(date || new Date()), m0 = ((Math.floor(mp) % 12) + 12) % 12, m1 = (m0 + 1) % 12, f = mp - Math.floor(mp);
    const a = sampleCur(m0, lat, lng), b = sampleCur(m1, lat, lng);
    return { u: (a.u * (1 - f) + b.u * f) * MS2KN, v: (a.v * (1 - f) + b.v * f) * MS2KN };
  };
  /** Stromkomponente längs Kurs brg (kn, + = mitlaufend) */
  const alongOf = (c, brg) => { if (!c) return 0; const r = brg * Math.PI / 180; return c.u * Math.sin(r) + c.v * Math.cos(r); };

  /** Breitenindex (Gauß-Raster, Nord→Süd) → [i0, f] */
  function latPos(lat) {
    const L = D.lat; if (lat >= L[0]) return [0, 0]; if (lat <= L[L.length - 1]) return [L.length - 2, 1];
    let lo = 0, hi = L.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (L[m] >= lat) lo = m; else hi = m; }
    return [lo, (L[lo] - lat) / (L[lo] - L[hi])];
  }
  /** Rohwerte (m/s) eines Monats, bilinear */
  function sample(m, lat, lng) {
    const [i0, fy] = latPos(lat);
    let x = ((lng - D.lon0) % 360 + 360) % 360 / D.dlon; const j0 = Math.floor(x) % D.nlon, j1 = (j0 + 1) % D.nlon, fx = x - Math.floor(x);
    const base = m * D.nlat * D.nlon;
    const at = (arr, i, j) => arr[base + i * D.nlon + j];
    const bil = arr => (at(arr, i0, j0) * (1 - fx) + at(arr, i0, j1) * fx) * (1 - fy) + (at(arr, i0 + 1, j0) * (1 - fx) + at(arr, i0 + 1, j1) * fx) * fy;
    return { u: bil(D.u) / D.uvScale, v: bil(D.v) / D.uvScale, s: bil(D.s) / D.sScale };
  }
  /** Monatsposition (0…12) für ein Datum; Monatsmitte = ganzzahlig */
  const monthPos = date => { const d = new Date(date); const dim = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); return d.getMonth() + (d.getDate() - 1 + d.getHours() / 24) / dim - 0.5; };
  /**
   * Klimawind an Ort/Datum → {speed (kn, skalares Mittel), dir (° woher), steady (0…1, Beständigkeit)} | null (Daten nicht geladen)
   */
  C.windAt = (lat, lng, date) => {
    if (!D) return null;
    let mp = monthPos(date || new Date()); const m0 = ((Math.floor(mp) % 12) + 12) % 12, m1 = (m0 + 1) % 12, f = mp - Math.floor(mp);
    const a = sample(m0, lat, lng), b = sample(m1, lat, lng);
    const u = a.u * (1 - f) + b.u * f, v = a.v * (1 - f) + b.v * f, s = a.s * (1 - f) + b.s * f;
    const vec = Math.hypot(u, v);
    return { speed: s * MS2KN, dir: (Math.atan2(-u, -v) * 180 / Math.PI + 360) % 360, steady: s > 0.1 ? Math.min(1, vec / s) : 0 };
  };

  /* ======================= Routing ======================= */
  const DIRS = (() => {   // 16 Kursrichtungen: 8 Nachbarn + Springerzüge
    const out = [];
    for (const [dx, dy] of [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]])
      out.push({ dx, dy, len: Math.hypot(dx, dy), brg: (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360 });
    return out;
  })();

  /** Fahrtfaktor längs des Kurses bei fester Windrichtung (Kreuzen eingerechnet) */
  const dirFactor = (twa, kn, tackAngle) => TP.wx.polarFactor(Math.max(twa, tackAngle), kn) / TP.wx.tackFactor(twa, tackAngle);
  /** Mittel über alle Windrichtungen (für unbeständigen Wind), je ganzzahliger Windstärke zwischengespeichert */
  const avgCache = new Map();
  const avgFactor = (kn, tackAngle) => {
    const k = Math.round(kn) + ':' + tackAngle; let v = avgCache.get(k);
    if (v == null) { v = 0; for (let a = 5; a < 180; a += 10) v += dirFactor(a, kn, tackAngle); v /= 18; avgCache.set(k, v); }
    return v;
  };
  /**
   * Effektive Fahrt längs Kurs brg relativ zur Planungsfahrt bei Klimawind w.
   * Beständiger Wind (Passat) zählt mit seiner Richtung, unbeständiger (Mittelbreiten, Kalmen) mit dem Mittel über alle Richtungen –
   * sonst würde eine zufällige mittlere Richtung als verlässlicher Rückenwind gewertet.
   */
  function speedOn(brg, w, tackAngle) {
    const st = Math.max(0, Math.min(1, w.steady == null ? 1 : w.steady));
    // unbeständiger Anteil: wechselnde Richtung und im Mittel schwächer (Flauten zwischen Fronten) → VAR_WIND der mittleren Stärke
    return st * dirFactor(TP.nav.twa(brg, w.dir), w.speed, tackAngle) + (1 - st) * avgFactor(w.speed * C.VAR_WIND, tackAngle);
  }

  /**
   * Schnellste Route von a nach b mit Klimawind.
   * opts: {start: Date, speed (kn, Planungsfahrt), tackAngle (°), signal, onProgress(f, text), clearanceNm,
   *        currents (Standard true: Klima-Meeresströmung einrechnen),
   *        wind(lat, lng, date) / current(lat, lng, date) / timeBin(ms) – eigene Felder (z. B. Vorhersage, TP.wxroute)}
   * → {ok, path, dist, hours, direct:{dist, hours}, stats:{avgWind, upwindPct, lightPct}} | {ok:false, code, message}
   */
  C.route = async (a, b, opts = {}) => {
    const R = TP.routing, X = R && R._;
    const prog = (f, txt) => { try { opts.onProgress && opts.onProgress(Math.max(0, Math.min(1, f)), txt); } catch { } };
    const fail = (code, key, p) => ({ ok: false, code, message: TP.t(key, p) });
    const Dnm = TP.nav.rhumb(a, b).dist;
    if (Dnm > MAX_NM) return fail('too-far', 'clim.tooFar', { max: MAX_NM });
    prog(0.02, TP.t('clim.progLoad'));
    if (!(await C.load())) return fail('no-data', 'clim.noData');
    const useCur = opts.currents !== false && (opts.current || await C.loadCurrents());
    const windFn = opts.wind || C.windAt, curFn = useCur ? (opts.current || C.currentAt) : null;
    const curMax = +opts.maxCurrent > 0 ? +opts.maxCurrent : C.MAX_CURRENT;
    const timeBin = opts.timeBin || (ms => Math.round(monthPos(ms) * 2) + 2);   // Standard: halbmonatlich
    const speed = +opts.speed > 0 ? +opts.speed : 6, tackAngle = +opts.tackAngle || 45, start = opts.start ? new Date(opts.start) : new Date();
    const signal = opts.signal;
    // Raster: großzügig gepolstert (Passatroute weicht weit nach Süden/Norden aus), ~6 sm/Zelle oder gröber
    const pad = Math.max(0.35 * Dnm, 150);
    const bb = X.padBB(a, b, pad);
    const dz = X.pickZoom(bb, 64, 2, 7);
    if (dz < 0) return fail('too-far', 'clim.tooFar', { max: MAX_NM });
    prog(0.05, TP.t('clim.progGrid'));
    let G;
    try { G = await X.buildGrid(bb, dz, 400000, { signal, onProg: f => prog(0.05 + 0.25 * f, TP.t('clim.progGrid')) }); }
    catch (e) { if (signal && signal.aborted) return fail('aborted', 'routing.aborted'); throw e; }
    if (G.missing === G.total) return fail('no-data', 'routing.noData');
    X.distanceTransform(G);
    const { W, H, mask, dist } = G, N = W * H;
    const nmPerWorld = 40075016.686 / 1852;
    // Zeilen: Breite und Zellgröße (sm)
    const rowLat = new Float64Array(H), rowNm = new Float64Array(H);
    for (let y = 0; y < H; y++) { rowLat[y] = X.n2lat(G.y0 + (y + 0.5) / G.s); rowNm[y] = nmPerWorld * Math.cos(rowLat[y] * Math.PI / 180) / G.s; }
    const colLng = new Float64Array(W); for (let x = 0; x < W; x++) colLng[x] = X.n2lng(G.x0 + (x + 0.5) / G.s);
    const cellOf = ll => { const c = X.toCell(G, ll); return [c[0], c[1]]; };
    const si = X.snap(G, ...cellOf(a), 40), ei = X.snap(G, ...cellOf(b), 40);
    if (si < 0 || ei < 0) return fail('no-path', 'routing.notOnWater');
    // Wind-/Stromcache je Zelle und Zeitraster (lazy)
    const wcache = new Map(), ccache = new Map();
    const windCell = (i, t) => {
      const key = i * 4096 + timeBin(t);
      let w = wcache.get(key);
      if (!w) { w = windFn(rowLat[(i / W) | 0], colLng[i % W], new Date(t)); wcache.set(key, w); }
      return w;
    };
    const curCell = (i, t) => {
      if (!curFn) return null;
      const key = i * 4096 + timeBin(t);
      let c = ccache.get(key);
      if (c === undefined) { c = curFn(rowLat[(i / W) | 0], colLng[i % W], new Date(t)) || null; ccache.set(key, c); }
      return c;
    };
    // Küstennähe: leichter Aufschlag (Klimawind gilt auf offener See; Häfen erreicht die Feinprüfung)
    const clr = 3 * 2;
    const coast = i => { const d = dist[i]; return d >= clr ? 1 : 1 + 0.5 * (clr - d) / clr; };
    const gx = ei % W, gy = (ei / W) | 0;
    const vmax = speed * 1.05 + (curFn ? curMax : 0);   // zulässig: Polarfaktor ≤ 1,05, mitlaufender Strom in der Suche ≤ curMax
    // Großkreisabstand zum Ziel: kürzer als jeder Weg über das Raster, auch wenn der Weg polwärts ausholt
    // (Zellen werden zu den Polen kleiner, die Zellengröße an Start/Ziel wäre dort zu groß angesetzt)
    const RAD = Math.PI / 180, R_NM = 3440.065, gLat = rowLat[gy] * RAD, gLng = colLng[gx] * RAD, cosG = Math.cos(gLat);
    const cosRow = rowLat.map(l => Math.cos(l * RAD));
    const h = i => {
      const x = i % W, y = (i / W) | 0, sLat = Math.sin((rowLat[y] * RAD - gLat) / 2), sLng = Math.sin((colLng[x] * RAD - gLng) / 2);
      return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(sLat * sLat + cosRow[y] * cosG * sLng * sLng))) / vmax;
    };
    const g = new Float64Array(N).fill(Infinity), par = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    // Binärheap
    let hi = new Int32Array(1 << 16), hk = new Float64Array(1 << 16), hn = 0;
    const push = (i, k) => { if (hn === hi.length) { const a2 = new Int32Array(hn * 2); a2.set(hi); hi = a2; const b2 = new Float64Array(hn * 2); b2.set(hk); hk = b2; } let p = hn++; while (p > 0) { const q = (p - 1) >> 1; if (hk[q] <= k) break; hi[p] = hi[q]; hk[p] = hk[q]; p = q; } hi[p] = i; hk[p] = k; };
    const pop = () => { const top = hi[0], li = hi[--hn], lk = hk[hn]; let p = 0; for (; ;) { let c = 2 * p + 1; if (c >= hn) break; if (c + 1 < hn && hk[c + 1] < hk[c]) c++; if (hk[c] >= lk) break; hi[p] = hi[c]; hk[p] = hk[c]; p = c; } hi[p] = li; hk[p] = lk; return top; };
    g[si] = 0; push(si, h(si));
    const h0 = h(si) || 1; let it = 0, best = h0, found = false;
    prog(0.3, TP.t('clim.progSearch'));
    const t0 = +start;
    while (hn) {
      const cur = pop(); if (closed[cur]) continue; closed[cur] = 1;
      if (cur === ei) { found = true; break; }
      if (++it % 20000 === 0) {
        if (signal && signal.aborted) return fail('aborted', 'routing.aborted');
        const hc = h(cur); if (hc < best) best = hc; prog(0.3 + 0.55 * (1 - best / h0), TP.t('clim.progSearch'));
        await new Promise(r => setTimeout(r, 0));
      }
      const cx = cur % W, cy = (cur / W) | 0, gc = g[cur];
      const w = windCell(cur, t0 + gc * 3600e3), cc = curCell(cur, t0 + gc * 3600e3);
      for (const d of DIRS) {
        const nx = cx + d.dx, ny = cy + d.dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx; if (!mask[ni] || closed[ni]) continue;
        // Diagonalen/Springerzüge: Verbindungslinie muss über Wasser führen
        if (d.len > 1 && !X.los(G, [cx + 0.5, cy + 0.5], [nx + 0.5, ny + 0.5], 0)) continue;
        const nm = d.len * (rowNm[cy] + rowNm[ny]) / 2;
        const f = Math.max(0.05, speedOn(d.brg, w, tackAngle));
        const sog = Math.max(speed * 0.1, speed * f + Math.min(curMax, alongOf(cc, d.brg)));
        const ng = gc + nm / sog * coast(ni);
        if (ng < g[ni]) { g[ni] = ng; par[ni] = cur; push(ni, ng + h(ni)); }
      }
    }
    if (!found) return fail('no-path', 'clim.noPath');
    const cells = []; for (let i = ei; i !== -1; i = par[i]) cells.push(i); cells.reverse();
    // Vereinfachen: Sehne nur, wenn über Wasser und höchstens ~3 Zellen vom gesuchten Pfad entfernt
    const pts = cells.map(i => [i % W + 0.5, ((i / W) | 0) + 0.5]);
    const simp = [pts[0]]; let i = 0;
    while (i < pts.length - 1) {
      let bestJ = i + 1;
      for (let j = i + 2; j < pts.length; j++) {
        const p = pts[i], q = pts[j], dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy) || 1;
        let ok = X.los(G, p, q, 0);
        for (let k = i + 1; ok && k < j; k++) { const r = pts[k]; if (Math.abs((r[0] - p[0]) * dy - (r[1] - p[1]) * dx) / L > 3) ok = false; }
        if (ok) bestJ = j; else if (j - bestJ > 40) break;
      }
      simp.push(pts[bestJ]); i = bestJ;
    }
    const path = [{ lat: a.lat, lng: a.lng }, ...simp.slice(1, -1).map(p => X.toLL(G, p)), { lat: b.lat, lng: b.lng }];
    // Kennzahlen entlang der gefundenen Route (Zeit, Wind, Am-Wind-Anteil, Flaute)
    const evalPath = P => {
      let t = 0, d = 0, wsum = 0, up = 0, light = 0, csum = 0;
      for (let k = 1; k < P.length; k++) {
        const p = P[k - 1], q = P[k], r = TP.nav.rhumb(p, q), n = Math.max(1, Math.ceil(r.dist / 20));
        for (let s = 0; s < n; s++) {
          const f = (s + 0.5) / n, ll = { lat: p.lat + (q.lat - p.lat) * f, lng: p.lng + (q.lng - p.lng) * f };
          const when = new Date(t0 + t * 3600e3), w = windFn(ll.lat, ll.lng, when), seg = r.dist / n;
          const ca = curFn ? alongOf(curFn(ll.lat, ll.lng, when), r.brg) : 0;
          const v = Math.max(speed * 0.1, speed * Math.max(0.05, speedOn(r.brg, w, tackAngle)) + ca);
          t += seg / v; d += seg; wsum += w.speed * seg; csum += ca * seg;
          if (TP.nav.twa(r.brg, w.dir) < tackAngle) up += seg;
          if (w.speed < 6) light += seg;
        }
      }
      return { hours: t, dist: d, avgWind: d ? wsum / d : 0, upwindPct: d ? 100 * up / d : 0, lightPct: d ? 100 * light / d : 0, avgCurrent: d ? csum / d : 0 };
    };
    prog(0.86, TP.t('routing.progCheck', { n: 0, total: path.length - 1 }));
    let res = { ok: true, path, dist: TP.nav.pathLength(path), zoom: dz };
    if (R.polish) { const pr = await R.polish(res, { signal, clearanceNm: opts.clearanceNm }, prog, 0.86); if (pr && pr.ok) res = pr; else if (pr && pr.code === 'aborted') return pr; }
    const st = evalPath(res.path), dir = evalPath([a, b]);
    prog(1, TP.t('routing.progDone'));
    return Object.assign(res, { ok: true, climate: true, hours: st.hours, stats: { avgWind: st.avgWind, upwindPct: st.upwindPct, lightPct: st.lightPct, avgCurrent: st.avgCurrent, currents: !!curFn }, direct: { dist: dir.dist, hours: dir.hours, upwindPct: dir.upwindPct } });
  };

  C._ = { monthPos, speedOn, alongOf, DIRS, sample: (m, lat, lng) => D && sample(m, lat, lng) };
})(window.TP);
