/* Törnplaner – Wetter: Windvorhersage entlang der Route, Windkarte mit Zeitregler, Kreuz-Warnung,
 * Gezeiten (modelliert) & Strömung. Daten: Open-Meteo (Forecast + Marine), offline zwischengespeichert
 * im IndexedDB-Store 'wx' als {ts, data} (gleiches Format wie TP.net.cached).
 *
 * Cache-Schlüssel:  wind:<lat>:<lng>   (Raster 0,25°, max. Alter 3 h, 16 Tage stündlich, kn)
 *                   marine:<lat>:<lng> (Raster 0,1°,  max. Alter 3 h, 10 Tage stündlich)
 * Einheiten: Wind/Böen/Strömung in kn, Richtungen in ° (Wind: woher, Strömung/Welle: Strömung wohin,
 *            Welle woher), Wasserstand/Wellenhöhe in m, Wellenperiode in s.
 */
'use strict';
(function (TP) {
  const HOUR = 3600e3;
  const STORE = 'wx';

  const KINDS = {
    wind: {
      grid: 0.25, dec: 2, maxAge: 3 * HOUR,
      url: (lats, lngs) => 'https://api.open-meteo.com/v1/forecast?latitude=' + lats + '&longitude=' + lngs +
        '&hourly=wind_speed_10m,wind_direction_10m,wind_gusts_10m&wind_speed_unit=kn&timezone=GMT&forecast_days=16',
      fields: { speed: 'wind_speed_10m', dir: 'wind_direction_10m', gust: 'wind_gusts_10m' },
      speedFields: ['speed', 'gust'],
    },
    marine: {
      grid: 0.1, dec: 1, maxAge: 3 * HOUR,
      url: (lats, lngs) => 'https://marine-api.open-meteo.com/v1/marine?latitude=' + lats + '&longitude=' + lngs +
        '&hourly=sea_level_height_msl,ocean_current_velocity,ocean_current_direction,wave_height,wave_direction,wave_period' +
        '&wind_speed_unit=kn&timezone=GMT&forecast_days=10',
      fields: { sl: 'sea_level_height_msl', cv: 'ocean_current_velocity', cd: 'ocean_current_direction', wh: 'wave_height', wd: 'wave_direction', wp: 'wave_period' },
      speedFields: ['cv'],
    },
  };
  const CHUNK = 80;            // Koordinaten pro Anfrage (URL bleibt < ~2000 Zeichen)
  const MIN_GAP_MS = 300;      // höflicher Abstand zwischen Anfragen

  /* ======================= reine Helfer ======================= */
  const norm360 = d => ((d % 360) + 360) % 360;
  const normLng = l => ((((l + 180) % 360) + 360) % 360) - 180;
  /** auf Raster runden (ohne -0) */
  const gridRound = (v, step) => { const r = Math.round(v / step) * step; return Math.abs(r) < 1e-9 ? 0 : r; };
  /** Rasterzelle für Art ('wind'|'marine') → {key, lat, lng} */
  const cellFor = (kind, lat, lng) => {
    const K = KINDS[kind];
    const la = gridRound(Math.max(-89.9, Math.min(89.9, lat)), K.grid), lo = gridRound(normLng(lng), K.grid);
    const f = v => (Math.abs(v) < 1e-9 ? 0 : v).toFixed(K.dec);
    return { key: kind + ':' + f(la) + ':' + f(lo), lat: +f(la), lng: +f(lo) };
  };
  /** Winkel-Interpolation über den kürzeren Bogen (350° → 10° läuft über 0°) */
  const interpAngle = (a, b, f) => { const d = ((b - a + 540) % 360) - 180; return norm360(a + d * f); };
  const lerp = (a, b, f) => a + (b - a) * f;
  /** Wert aus stündlicher Reihe {t0, step, v:{name:[]}} zur Zeit (ms) – null außerhalb oder bei Lücken */
  const sampleIdx = (data, t) => {
    if (!data || !data.n) return null;
    const x = (t - data.t0) / data.step;
    if (!(x >= -1e-9 && x <= data.n - 1 + 1e-9)) return null;
    const i = Math.min(data.n - 1, Math.max(0, Math.floor(x + 1e-9)));
    return { i, f: Math.max(0, x - i) };
  };
  const interpField = (data, name, t, angle) => {
    const s = sampleIdx(data, t); if (!s) return null;
    const arr = data.v[name]; if (!arr) return null;
    const a = arr[s.i];
    if (s.f < 1e-9 || s.i >= arr.length - 1) return a == null ? null : a;
    const b = arr[s.i + 1];
    if (a == null || b == null) return s.f < 0.5 ? (a ?? null) : (b ?? null);
    return angle ? interpAngle(a, b, s.f) : lerp(a, b, s.f);
  };
  /** Open-Meteo-Antwort (ein Ort) → kompakte Reihe */
  const parseSeries = (kind, j) => {
    const K = KINDS[kind], h = j.hourly || {}, units = j.hourly_units || {};
    const times = h.time || [];
    const t0 = times.length ? Date.parse(times[0] + (/Z|[+-]\d\d:?\d\d$/.test(times[0]) ? '' : 'Z')) : 0;
    const step = times.length > 1 ? Date.parse(times[1] + 'Z') - Date.parse(times[0] + 'Z') : HOUR;
    const v = {}; let any = false;
    for (const name in K.fields) {
      const src = K.fields[name]; let arr = (h[src] || []).slice(0, times.length);
      const u = String(units[src] || '').toLowerCase();
      if (K.speedFields.includes(name)) {
        const fac = u === 'km/h' ? 1 / 1.852 : u === 'm/s' ? 1.943844 : u === 'mph' ? 0.868976 : 1;
        if (fac !== 1) arr = arr.map(x => (x == null ? null : Math.round(x * fac * 100) / 100));
      }
      if (arr.some(x => x != null)) any = true;
      v[name] = arr;
    }
    return { t0, step, n: times.length, mlat: j.latitude, mlng: j.longitude, elev: j.elevation, empty: !any, v };
  };

  /** Segelstellung aus wahrem Windeinfallswinkel (0…180°) */
  const pointOfSail = twa => {
    if (twa == null || !isFinite(twa)) return null;
    const a = Math.abs(twa) > 180 ? 360 - norm360(twa) : Math.abs(twa);
    if (a < 45) return 'upwind';
    if (a < 75) return 'close';
    if (a < 115) return 'beam';
    if (a < 150) return 'broad';
    return 'run';
  };

  /**
   * Kreuz-Geometrie. Wind von vorn (Achse 0°), Ziel liegt β = TWA vom Wind, das Boot segelt nicht höher als θ
   * (Wendewinkel zur Windachse, Standard 45° → 90° Wendewinkel zwischen den Schlägen).
   * Zerlegung des Ziel-Vektors u(β) in zwei Schläge a·u(+θ) + b·u(−θ):
   *   längs der Windachse:  (a + b)·cos θ = cos β
   *   quer:                 (a − b)·sin θ = sin β    (a, b ≥ 0 für β ≤ θ)
   * ⇒ gesegelte Strecke / direkte Strecke = a + b = cos β / cos θ   (unabhängig von der Zahl der Wenden).
   * Probe: β = 0, θ = 45° → 1/cos 45° = √2 ≈ 1,414;  β = θ → 1.
   */
  const tackFactor = (twaDeg, tackAngleDeg = 45) => {
    if (twaDeg == null || !isFinite(twaDeg)) return 1;
    const th = Math.max(1, Math.min(89, +tackAngleDeg || 45));
    let b = Math.abs(twaDeg); if (b > 180) b = 360 - norm360(b);
    if (b >= th) return 1;
    return Math.cos(b * Math.PI / 180) / Math.cos(th * Math.PI / 180);
  };

  /**
   * Vereinfachte Polare (Fahrtfaktor relativ zur Planungsgeschwindigkeit) = f(TWA) · g(Wind), begrenzt auf 0,3…1,05.
   * Fahrtenyacht-Faustwerte, keine Bootspolare:
   *   f(TWA): 0° 0,30 · 30° 0,35 (No-go-Zone) · 40° 0,70 · 45° 0,78 (hart am Wind) · 60° 0,92 · 90° 1,00 (halber Wind)
   *           · 120° 1,03 · 135° 1,00 (raum) · 150° 0,92 · 180° 0,85 (vor dem Wind)
   *   g(Wind kn): 0 0,30 · 2 0,35 · 4 0,55 · 6 0,75 · 8 0,90 · 10–20 1,00 · 30 0,92 (gerefft) · 40 0,80
   * Linear interpoliert. Unbekannter TWA → 1; unbekannter Wind → g = 1. Motorschläge: keine Polare (Faktor 1, Aufrufer).
   * Beim Kreuzen wird mit dem Kurs hart am Wind gerechnet: polarFactor(max(TWA, Wendewinkel)).
   */
  const POLAR_TWA = [[0, 0.30], [30, 0.35], [40, 0.70], [45, 0.78], [60, 0.92], [90, 1.00], [120, 1.03], [135, 1.00], [150, 0.92], [180, 0.85]];
  const POLAR_WIND = [[0, 0.30], [2, 0.35], [4, 0.55], [6, 0.75], [8, 0.90], [10, 1.00], [20, 1.00], [30, 0.92], [40, 0.80]];
  const table = (tab, x) => {
    if (x <= tab[0][0]) return tab[0][1];
    for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1], [x1, y1] = tab[i]; return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
    return tab[tab.length - 1][1];
  };
  const polarFactor = (twaDeg, windKn) => {
    if (twaDeg == null || !isFinite(twaDeg)) return 1;
    let a = Math.abs(twaDeg); if (a > 180) a = 360 - norm360(a);
    const g = windKn == null || !isFinite(windKn) ? 1 : table(POLAR_WIND, Math.max(0, windKn));
    return Math.max(0.3, Math.min(1.05, table(POLAR_TWA, a) * g));
  };

  /** Beaufort aus kn */
  const BFT = [1, 4, 7, 11, 17, 22, 28, 34, 41, 48, 56, 64];
  const beaufort = kn => { let b = 0; while (b < BFT.length && kn >= BFT[b]) b++; return b; };
  /** Farbskala (Beaufort-nah) – Legende: Obergrenzen in kn */
  const SCALE = [
    { max: 4, c: '#9ecae1' }, { max: 7, c: '#56b4e9' }, { max: 11, c: '#2bb39a' }, { max: 17, c: '#7cc242' },
    { max: 22, c: '#f2d22e' }, { max: 28, c: '#f8a13f' }, { max: 34, c: '#ee5d35' }, { max: 41, c: '#d42a3c' }, { max: Infinity, c: '#8e1b6e' },
  ];
  const colorFor = kn => (SCALE.find(s => kn < s.max) || SCALE[SCALE.length - 1]).c;

  /**
   * Hoch-/Niedrigwasser in einer Reihe [{t:Date|ms, h}] (gleichabständig).
   * Parabolische Interpolation um lokale Extrema; kleine Wellen (< minAmp) werden entfernt.
   * Rückgabe {extremes:[{t:Date,h,type}], range, significant}
   */
  const findExtremes = (series, { minRange = 0.1, minAmp } = {}) => {
    const pts = series.filter(p => p && p.h != null && isFinite(p.h));
    if (pts.length < 3) return { extremes: [], range: 0, significant: false };
    let lo = Infinity, hi = -Infinity; pts.forEach(p => { lo = Math.min(lo, p.h); hi = Math.max(hi, p.h); });
    const range = hi - lo;
    if (range < minRange) return { extremes: [], range, significant: false };
    const amp = minAmp ?? Math.max(0.05, range * 0.15);
    let ex = [];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1].h, b = pts[i].h, c = pts[i + 1].h;
      const isMax = b >= a && b > c, isMin = b <= a && b < c;
      if (!isMax && !isMin) continue;
      const den = a - 2 * b + c;
      let off = den !== 0 ? 0.5 * (a - c) / den : 0; off = Math.max(-0.5, Math.min(0.5, off));
      const h = b - 0.25 * (a - c) * off;
      const t0 = +pts[i].t, dt = (+pts[i + 1].t) - t0;
      ex.push({ t: new Date(t0 + off * dt), h: Math.round(h * 100) / 100, type: isMax ? 'HW' : 'LW' });
    }
    // bereinigen: gleiche Typen hintereinander → extremeren behalten; kleine Paare → entfernen
    let changed = true;
    while (changed && ex.length) {
      changed = false;
      for (let i = 0; i < ex.length - 1; i++) {
        const p = ex[i], q = ex[i + 1];
        if (p.type === q.type) {
          const keepP = p.type === 'HW' ? p.h >= q.h : p.h <= q.h;
          ex.splice(keepP ? i + 1 : i, 1); changed = true; break;
        }
        if (Math.abs(p.h - q.h) < amp) {
          // ein Paar kleiner Wellen: beide entfernen, wenn innen; am Rand nur das Randglied
          if (i === 0) ex.splice(0, 1); else if (i + 1 === ex.length - 1) ex.splice(i + 1, 1); else ex.splice(i, 2);
          changed = true; break;
        }
      }
    }
    return { extremes: ex, range: Math.round(range * 100) / 100, significant: true };
  };

  /* ======================= Laden & Cache ======================= */
  const mem = new Map();          // key → {ts, data}
  const pending = new Map();      // key → Promise
  let queue = Promise.resolve(), lastReq = 0;
  /** Anfragen nacheinander mit Mindestabstand stellen */
  const enqueue = fn => {
    const p = queue.then(async () => {
      const wait = lastReq + MIN_GAP_MS - Date.now();
      if (wait > 0) await new Promise(r => setTimeout(r, wait));
      lastReq = Date.now();
      return fn();
    });
    queue = p.catch(() => { });
    return p;
  };
  const fetchChunk = (kind, cells, signal) => enqueue(async () => {
    if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
    const url = KINDS[kind].url(cells.map(c => c.lat).join(','), cells.map(c => c.lng).join(','));
    let j;
    for (let attempt = 0; ; attempt++) {
      try { j = await TP.net.fetchJSON(url, { signal, timeout: 45000 }); break; } catch (e) {
        if (e.status === 429 && attempt < 2) { await new Promise(r => setTimeout(r, 2000 * (attempt + 1))); continue; }
        throw e;
      }
    }
    const arr = Array.isArray(j) ? j : [j];
    const m = new Map();
    cells.forEach((c, i) => { if (arr[i]) m.set(c.key, parseSeries(kind, arr[i])); });
    return m;
  });

  /**
   * Stellt Daten für Zellen bereit (Cache, sonst gebündelt laden). Rückgabe Map key → {data, ts, stale, fromCache}|null
   */
  async function ensure(kind, cells, { force = false, signal, onChunk } = {}) {
    const K = KINDS[kind];
    const uniq = [...new Map(cells.map(c => [c.key, c])).values()];
    const out = new Map(), todo = [];
    await Promise.all(uniq.map(async c => {
      let e = mem.get(c.key);
      if (!e) { try { e = await TP.db.get(STORE, c.key); } catch { } if (e) mem.set(c.key, e); }
      if (e && !force && Date.now() - e.ts < K.maxAge) out.set(c.key, { data: e.data, ts: e.ts, stale: false, fromCache: true });
      else if (pending.has(c.key) && !force) todo.push({ c, p: pending.get(c.key) });
      else todo.push({ c });
    }));
    const fresh = todo.filter(x => !x.p).map(x => x.c);
    for (let i = 0; i < fresh.length; i += CHUNK) {
      const chunk = fresh.slice(i, i + CHUNK);
      let got = null;
      const lazy = () => got || (got = fetchChunk(kind, chunk, signal).then(m => { onChunk && onChunk(chunk.length); return m; }));
      for (const c of chunk) {
        const p = TP.net.cached(STORE, c.key, force ? 0 : K.maxAge, () => lazy().then(m => {
          const d = m.get(c.key); if (!d) throw new Error('no data'); return d;
        }), { force }).then(r => { if (r) mem.set(c.key, { ts: r.ts, data: r.data }); return r; })
          .finally(() => pending.delete(c.key));
        pending.set(c.key, p);
        todo.find(x => x.c === c).p = p;
      }
    }
    await Promise.all(todo.map(async x => {
      let r = null; try { r = await x.p; } catch (e) {
        const old = mem.get(x.c.key); if (old) r = { data: old.data, ts: old.ts, stale: true, fromCache: true };
      }
      out.set(x.c.key, r ? { data: r.data, ts: r.ts, stale: !!r.stale, fromCache: !!r.fromCache } : null);
    }));
    return out;
  }

  /* ======================= Abfragen ======================= */
  const sampleWind = (data, t) => {
    if (!data || data.empty) return null;
    const speed = interpField(data, 'speed', t), dir = interpField(data, 'dir', t, true);
    if (speed == null || dir == null) return null;
    const gust = interpField(data, 'gust', t);
    return { speed: Math.round(speed * 10) / 10, dir: Math.round(dir), gust: gust == null ? null : Math.round(gust * 10) / 10 };
  };
  const sampleMarine = (data, t) => {
    if (!data || data.empty || !sampleIdx(data, t)) return null;
    const r = (v, d = 2) => (v == null ? null : Math.round(v * 10 ** d) / 10 ** d);
    const o = {
      current: r(interpField(data, 'cv', t)), currentDir: r(interpField(data, 'cd', t, true), 0),
      seaLevel: r(interpField(data, 'sl', t)), wave: r(interpField(data, 'wh', t)),
      waveDir: r(interpField(data, 'wd', t, true), 0), wavePeriod: r(interpField(data, 'wp', t), 1),
    };
    return Object.values(o).every(v => v == null) ? null : o;
  };
  const timeOf = p => +(p.time instanceof Date ? p.time : new Date(p.time ?? Date.now()));

  async function forPoints(kind, list, sampler, opts) {
    const cells = list.map(p => cellFor(kind, p.lat, p.lng));
    const m = await ensure(kind, cells, opts);
    return list.map((p, i) => {
      const e = m.get(cells[i].key); if (!e) return null;
      const v = sampler(e.data, timeOf(p)); if (!v) return null;
      return Object.assign(v, { ts: e.ts, stale: e.stale });
    });
  }
  const windForPoints = (list, opts) => forPoints('wind', list || [], sampleWind, opts);
  const marineForPoints = (list, opts) => forPoints('marine', list || [], sampleMarine, opts);
  const windAt = (lat, lng, date) => windForPoints([{ lat, lng, time: date || new Date() }]).then(r => r[0]);
  const marineAt = (lat, lng, date) => marineForPoints([{ lat, lng, time: date || new Date() }]).then(r => r[0]);

  /** Gezeiten: Wasserstand (modelliert, inkl. Gezeiten) und HW/NW. Sucht bei Landzelle die nächste Wasserzelle (±0,1°). */
  async function tides(lat, lng, from, to) {
    from = from ? new Date(from) : new Date(); to = to ? new Date(to) : new Date(+from + 24 * HOUR);
    const c0 = cellFor('marine', lat, lng);
    const ring = [c0];
    for (const dy of [-1, 0, 1]) for (const dx of [-1, 0, 1]) if (dx || dy) ring.push(cellFor('marine', lat + dy * 0.1, lng + dx * 0.1));
    let m = await ensure('marine', [c0]);
    let e = m.get(c0.key);
    const hasSl = x => x && x.data && !x.data.empty && (x.data.v.sl || []).some(v => v != null);
    if (!hasSl(e)) {
      m = await ensure('marine', ring.slice(1));
      e = ring.slice(1).map(c => m.get(c.key)).find(hasSl) || null;
    }
    if (!hasSl(e)) return null;
    const d = e.data, all = [];
    for (let i = 0; i < d.n; i++) { const h = d.v.sl[i]; if (h != null) all.push({ t: new Date(d.t0 + i * d.step), h }); }
    // eine Stunde Rand, damit Extrema am Intervallrand gefunden werden
    const wide = all.filter(p => +p.t >= +from - 2 * HOUR && +p.t <= +to + 2 * HOUR);
    const series = all.filter(p => +p.t >= +from - HOUR && +p.t <= +to + HOUR);
    if (series.length < 2) return null;
    const fx = findExtremes(wide);
    const extremes = fx.extremes.filter(x => +x.t >= +from && +x.t <= +to);
    return { series, extremes, range: fx.range, significant: fx.significant, model: { lat: d.mlat, lng: d.mlng }, ts: e.ts, stale: e.stale };
  }

  /** Analyse je Etappe (Mittelpunkt & mittlere Zeit) */
  /**
   * opts.tackAngle (Standard 45°): höchster Kurs am Wind; darunter gilt der Schlag als Kreuzschlag.
   * Zusätzlich je Ergebnis:
   *   tack: {factor, extraNm, extraHours} | null – nur Segelschläge mit TWA < tackAngle;
   *         extraNm = dist·(factor−1), extraHours = extraNm / legs[i].speed (null ohne speed)
   *   speedFactor: Polarfaktor (1 bei Motor oder ohne Wind)
   *   estHours: dist·tackFactor / (speed·speedFactor) bzw. dist/speed bei Motor (null ohne speed)
   */
  async function legAnalysis(legs, opts = {}) {
    legs = legs || [];
    const tackAngle = +(opts && opts.tackAngle) || 45;
    const pts = legs.map(l => {
      const course = l.course ?? TP.nav.rhumb(l.a, l.b).brg;
      const dist = l.dist ?? TP.nav.rhumb(l.a, l.b).dist;
      const mid = dist > 0 ? TP.nav.rhumbDest(l.a, course, dist / 2) : { lat: l.a.lat, lng: l.a.lng };
      const s = l.start ? +new Date(l.start) : Date.now(), en = l.end ? +new Date(l.end) : s;
      return { lat: mid.lat, lng: mid.lng, time: new Date((s + en) / 2), course, dist };
    });
    const [w, mr] = await Promise.all([windForPoints(pts).catch(() => pts.map(() => null)), marineForPoints(pts).catch(() => pts.map(() => null))]);
    return pts.map((p, i) => {
      const wind = w[i] ? { speed: w[i].speed, dir: w[i].dir, gust: w[i].gust } : null;
      const twa = wind ? Math.round(TP.nav.twa(p.course, wind.dir)) : null;
      const m = mr[i];
      const current = m && m.current != null && m.currentDir != null
        ? { speed: m.current, dir: m.currentDir, along: Math.round(TP.nav.alongTrack(m.current, m.currentDir, p.course) * 100) / 100 } : null;
      const wave = m && m.wave != null ? { height: m.wave, dir: m.waveDir, period: m.wavePeriod } : null;
      const upwind = twa != null && twa < tackAngle;
      const motor = !!legs[i].motor, speed = +legs[i].speed > 0 ? +legs[i].speed : null;
      let tack = null, speedFactor = 1;
      if (!motor && wind) {
        speedFactor = Math.round(polarFactor(upwind ? tackAngle : twa, wind.speed) * 1000) / 1000;
        if (upwind) {
          const factor = tackFactor(twa, tackAngle), extraNm = p.dist * (factor - 1);
          tack = { factor: Math.round(factor * 1000) / 1000, extraNm: Math.round(extraNm * 100) / 100,
            extraHours: speed ? Math.round(extraNm / speed * 100) / 100 : null };
        }
      }
      const estHours = speed ? p.dist * (tack ? tack.factor : 1) / (speed * speedFactor) : null;
      return {
        mid: { lat: p.lat, lng: p.lng }, time: p.time, course: p.course,
        wind, twa, pointOfSail: pointOfSail(twa), upwind, tack, speedFactor, estHours,
        current, wave, ts: (w[i] && w[i].ts) || (m && m.ts) || null, stale: !!((w[i] && w[i].stale) || (m && m.stale)),
      };
    });
  }

  /** Kurztext/Warnungen zu einem legAnalysis-Ergebnis → {text, warn:boolean} */
  const legText = r => {
    if (!r) return { text: '', warn: false };
    const U = TP.util, parts = [];
    if (r.wind) parts.push(`${TP.t('wx.wind')} ${compass(r.wind.dir)} ${U.fmtNum(r.wind.speed, 0)} kn` +
      (r.wind.gust != null ? ` (${TP.t('wx.gusts')} ${U.fmtNum(r.wind.gust, 0)})` : '') + (r.pointOfSail ? ` · ${TP.t('wx.pos.' + r.pointOfSail)}` : ''));
    if (r.current && Math.abs(r.current.along) >= 0.3)
      parts.push(TP.t(r.current.along > 0 ? 'wx.currentWith' : 'wx.currentAgainst', { v: U.fmtNum(Math.abs(r.current.along), 1) }));
    if (r.wave) parts.push(`${TP.t('wx.waves')} ${U.fmtNum(r.wave.height, 1)} m`);
    if (r.tack && r.tack.extraNm >= 0.05)
      parts.unshift(TP.t('wx.tackExtra', { nm: U.fmtNum(r.tack.extraNm, 1) }) +
        (r.tack.extraHours != null ? ` (≈ +${U.fmtDur(r.tack.extraHours)})` : ''));
    const warn = !!r.upwind;
    return { text: (warn ? TP.t('wx.upwindWarn', { twa: r.twa }) + ' · ' : '') + parts.join(' · '), warn };
  };

  /* ======================= Beste Abfahrtszeit ======================= */
  /**
   * Bewertung einer Abfahrt (0…100, höher = besser). Startwert 100, Abzüge:
   *   Wind  > maxWind:  30 + 4 je kn darüber        (Maximum entlang der Etappe)
   *   Böen  > maxGust:  20 + 3 je kn darüber
   *   Wind  > 80 % von maxWind (aber ≤ maxWind): bis 8 (linear)
   *   Mittelwind < minWind (nur Segeln): 5 je kn darunter, max. 25
   *   Kreuzanteil (Strecke mit TWA < Wendewinkel, nur Segeln): 20 × Anteil
   *   Umweg durch Kreuzen: 40 × extraNm/Distanz, max. 15
   *   Dunkelheit (avoidDark): Abfahrt 10, Ankunft 15
   *   Dauer gegenüber der schnellsten Option: 20 × (h/hMin − 1), max. 15
   * Gründe (reasons) werden für jeden Abzug ≥ 1 Punkt erzeugt, sonst „gute Bedingungen“.
   */
  const SCORE = { windOver: 30, windPerKn: 4, gustOver: 20, gustPerKn: 3, windNear: 8, lowPerKn: 5, lowMax: 25,
    upwind: 20, extra: 40, extraMax: 15, darkDep: 10, darkArr: 15, slow: 20, slowMax: 15 };

  /**
   * Simuliert eine Etappe für verschiedene Abfahrtszeiten und sortiert sie (beste zuerst).
   * Die Wetterzellen (Mitte jedes Schlags) werden einmal geladen (Cache/Netz), danach wird nur noch zeitlich interpoliert.
   * Schlagdauer: Segeln dist·tackFactor/(speed·polarFactor), Motor dist/speed. Wind an Schlagmitte zur Schlagmitte-Zeit
   * (zweimal iteriert, da die Dauer vom Wind abhängt). Pausen zwischen Schlägen (legs[i+1].start − legs[i].end) bleiben erhalten.
   */
  async function bestDeparture(stageLegs, opts = {}) {
    const o = Object.assign({ stepH: 1, motor: false, tackAngle: 45, maxWind: 25, maxGust: 30, minWind: 4, avoidDark: true }, opts);
    const legsIn = (stageLegs || []).filter(l => l && l.a && l.b);
    const empty = { options: [], best: null, ts: null, stale: false, outOfRange: false };
    if (!legsIn.length) return empty;
    const from = o.from ? new Date(o.from) : new Date(Math.ceil(Date.now() / HOUR) * HOUR);
    const to = o.to ? new Date(o.to) : new Date(+from + 48 * HOUR);
    const stepMs = Math.max(0.25, +o.stepH || 1) * HOUR;
    const legs = legsIn.map((l, i) => {
      const r = (l.course == null || l.dist == null) ? TP.nav.rhumb(l.a, l.b) : null;
      const course = l.course ?? r.brg, dist = l.dist ?? r.dist;
      const mid = dist > 0 ? TP.nav.rhumbDest(l.a, course, dist / 2) : { lat: l.a.lat, lng: l.a.lng };
      const next = legsIn[i + 1];
      const pause = next && l.end && next.start ? Math.max(0, +new Date(next.start) - +new Date(l.end)) : 0;
      const speed = Math.max(0.1, +o.speed || +l.speed || 5);
      return { a: l.a, b: l.b, course, dist, mid, pause, speed, motor: !!(o.motor || l.motor), cell: cellFor('wind', mid.lat, mid.lng) };
    });
    const totalDist = legs.reduce((s, l) => s + l.dist, 0);
    const m = await ensure('wind', legs.map(l => l.cell), { signal: o.signal });
    if (o.signal && o.signal.aborted) throw new DOMException('aborted', 'AbortError');
    let ts = null, stale = false;
    legs.forEach(l => { const e = m.get(l.cell.key); l.data = e && e.data; if (e) { ts = ts == null ? e.ts : Math.min(ts, e.ts); stale = stale || !!e.stale; } });

    const legHours = (l, w) => {
      if (l.motor || !w) return { h: l.dist / l.speed, twa: w ? TP.nav.twa(l.course, w.dir) : null, tf: 1 };
      const twa = TP.nav.twa(l.course, w.dir), up = twa < o.tackAngle;
      const tf = tackFactor(twa, o.tackAngle), pf = polarFactor(up ? o.tackAngle : twa, w.speed);
      return { h: l.dist * tf / (l.speed * pf), twa, tf };
    };
    const simulate = dep => {
      let t = +dep, maxWind = 0, maxGust = 0, windNm = 0, upNm = 0, extraNm = 0, sailNm = 0;
      for (let i = 0; i < legs.length; i++) {
        const l = legs[i];
        let h = l.dist / l.speed, w = null, r = null;
        for (let k = 0; k < 2; k++) {
          w = sampleWind(l.data, t + h * HOUR / 2); if (!w) return null;   // außerhalb des Vorhersagezeitraums
          r = legHours(l, w); h = r.h;
        }
        maxWind = Math.max(maxWind, w.speed); maxGust = Math.max(maxGust, w.gust ?? w.speed);
        windNm += w.speed * l.dist;
        if (!l.motor) { sailNm += l.dist; if (r.twa < o.tackAngle) { upNm += l.dist; extraNm += l.dist * (r.tf - 1); } }
        t += h * HOUR + (i < legs.length - 1 ? l.pause : 0);
      }
      const eta = new Date(t), a = legs[0].a, b = legs[legs.length - 1].b;
      return {
        dep: new Date(+dep), eta, hours: Math.round((t - +dep) / HOUR * 100) / 100,
        maxWind: Math.round(maxWind * 10) / 10, maxGust: Math.round(maxGust * 10) / 10,
        avgWind: Math.round((totalDist > 0 ? windNm / totalDist : 0) * 10) / 10,
        upwindShare: totalDist > 0 ? Math.round(upNm / totalDist * 1000) / 1000 : 0,
        extraNm: Math.round(extraNm * 100) / 100, sailNm,
        darkDeparture: TP.nav.isDark(new Date(+dep), a.lat, a.lng), darkArrival: TP.nav.isDark(eta, b.lat, b.lng),
      };
    };

    let candidates = 0; const opts2 = [];
    for (let t = +from; t <= +to + 1; t += stepMs) {
      candidates++;
      const r = simulate(new Date(t)); if (r) opts2.push(r);
      if (candidates > 2000) break;
    }
    if (!opts2.length) return Object.assign(empty, { ts, stale, outOfRange: candidates > 0 });
    const hMin = Math.min(...opts2.map(x => x.hours)) || 1;
    const S = SCORE, U = TP.util;
    opts2.forEach(x => {
      let score = 100; const reasons = [];
      const pen = (p, key, params) => { if (p <= 0) return; score -= p; if (p >= 1 && key) reasons.push(TP.t(key, params)); };
      if (x.maxWind > o.maxWind) pen(S.windOver + S.windPerKn * (x.maxWind - o.maxWind), 'wx.r.windHigh', { v: U.fmtNum(x.maxWind, 0) });
      else if (x.maxWind > 0.8 * o.maxWind) pen(S.windNear * (x.maxWind - 0.8 * o.maxWind) / (0.2 * o.maxWind), 'wx.r.windFresh', { v: U.fmtNum(x.maxWind, 0) });
      if (x.maxGust > o.maxGust) pen(S.gustOver + S.gustPerKn * (x.maxGust - o.maxGust), 'wx.r.gustHigh', { v: U.fmtNum(x.maxGust, 0) });
      if (x.sailNm > 0 && x.avgWind < o.minWind) pen(Math.min(S.lowMax, S.lowPerKn * (o.minWind - x.avgWind)), 'wx.r.windLow', { v: U.fmtNum(x.avgWind, 0) });
      pen(S.upwind * x.upwindShare, 'wx.r.upwind', { pct: Math.round(x.upwindShare * 100) });
      if (totalDist > 0) pen(Math.min(S.extraMax, S.extra * x.extraNm / totalDist), 'wx.r.tack', { nm: U.fmtNum(x.extraNm, 1) });
      if (o.avoidDark && x.darkDeparture) pen(S.darkDep, 'wx.r.darkDep');
      if (o.avoidDark && x.darkArrival) pen(S.darkArr, 'wx.r.darkArr');
      pen(Math.min(S.slowMax, S.slow * (x.hours / hMin - 1)), 'wx.r.slow', { dur: U.fmtDur(x.hours) });
      if (!reasons.length) reasons.push(TP.t('wx.r.good'));
      x.score = Math.max(0, Math.min(100, Math.round(score)));
      x.reasons = reasons;
      delete x.sailNm;
    });
    opts2.sort((p, q) => q.score - p.score || +p.dep - +q.dep);
    return { options: opts2, best: opts2[0] || null, ts, stale, outOfRange: false };
  }

  /** Kompakte HTML-Liste der besten Optionen (für Popups/Panels); res = Ergebnis von bestDeparture */
  const departureListHtml = (res, { limit = 5 } = {}) => {
    const esc = TP.util.esc, U = TP.util;
    if (!res || !res.options || !res.options.length)
      return `<div class="tp-wx-dep-none">${esc(TP.t(res && res.outOfRange ? 'wx.outOfRange' : 'wx.r.none'))}</div>`;
    const cls = s => (s >= 75 ? 'good' : s >= 50 ? 'ok' : 'bad');
    return `<ol class="tp-wx-dep">` + res.options.slice(0, limit).map(x =>
      `<li><span class="tp-wx-dep-score ${cls(x.score)}" title="${esc(TP.t('wx.r.score'))}">${x.score}</span>` +
      `<span class="tp-wx-dep-time">${esc(U.fmtDateTime(x.dep))} → ${esc(U.fmtTime(x.eta))}</span>` +
      `<span class="tp-wx-dep-wind">${esc(U.fmtNum(x.avgWind, 0))}–${esc(U.fmtNum(x.maxWind, 0))} kn` +
      `${x.maxGust > x.maxWind ? ` (${esc(TP.t('wx.gusts'))} ${esc(U.fmtNum(x.maxGust, 0))})` : ''} · ${esc(U.fmtDur(x.hours))}</span>` +
      `<span class="tp-wx-dep-why">${esc(x.reasons.join(' · '))}</span></li>`).join('') +
      `</ol>` + (res.stale ? `<div class="tp-wx-dep-stale">${esc(TP.t('wx.staleShort'))}</div>` : '');
  };

  /** Daten für Offline-Nutzung laden (Wind + Marine) */
  async function prefetch(points, { onProgress, signal, force = false } = {}) {
    points = points || [];
    const wc = [...new Map(points.map(p => cellFor('wind', p.lat, p.lng)).map(c => [c.key, c])).values()];
    const mc = [...new Map(points.map(p => cellFor('marine', p.lat, p.lng)).map(c => [c.key, c])).values()];
    const total = wc.length + mc.length; let done = 0, fetched = 0, cached = 0, failed = 0;
    const report = () => { try { onProgress && onProgress({ done, total, fetched, cached, failed }); } catch { } };
    report();
    for (const [kind, cells] of [['wind', wc], ['marine', mc]]) {
      for (let i = 0; i < cells.length; i += CHUNK) {
        if (signal && signal.aborted) throw new DOMException('aborted', 'AbortError');
        const chunk = cells.slice(i, i + CHUNK);
        const m = await ensure(kind, chunk, { signal, force });
        chunk.forEach(c => { const r = m.get(c.key); if (!r || r.stale) failed++; else if (r.fromCache) cached++; else fetched++; done++; });
        report();
      }
    }
    return { fetched, cached, failed, total };
  }
  /** Rasterpunkte für ein Gebiet (L.LatLngBounds oder {south,west,north,east}) */
  const pointsInBounds = (b, step = 0.25) => {
    const s = b.getSouth ? b.getSouth() : b.south, n = b.getNorth ? b.getNorth() : b.north;
    const w = b.getWest ? b.getWest() : b.west, e = b.getEast ? b.getEast() : b.east;
    const out = [];
    for (let la = Math.floor(s / step) * step; la <= n + 1e-9; la += step)
      for (let lo = Math.floor(w / step) * step; lo <= e + 1e-9; lo += step) out.push({ lat: +la.toFixed(4), lng: +lo.toFixed(4) });
    return out;
  };

  async function stats() {
    let points = 0, bytes = 0, wind = 0, marine = 0, oldest = null, newest = null;
    try {
      for (const kind of ['wind', 'marine']) {
        const all = await TP.db.getAll(STORE, kind + ':');
        all.forEach(e => {
          points++; kind === 'wind' ? wind++ : marine++;
          try { bytes += JSON.stringify(e).length; } catch { }
          if (e && e.ts) { oldest = oldest == null ? e.ts : Math.min(oldest, e.ts); newest = newest == null ? e.ts : Math.max(newest, e.ts); }
        });
      }
    } catch { }
    return { points, wind, marine, bytes, oldest: oldest && new Date(oldest), newest: newest && new Date(newest) };
  }
  async function clear() {
    mem.clear();
    try { await TP.db.deletePrefix(STORE, 'wind:'); await TP.db.deletePrefix(STORE, 'marine:'); } catch { }
  }

  /* ======================= Karte: Windlayer ======================= */
  const floorHour = d => new Date(Math.floor(+d / HOUR) * HOUR);
  const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
  const compass = d => {
    const c = COMPASS[Math.round(norm360(d) / 22.5) % 16];
    return TP.i18n && TP.i18n.lang === 'de' ? c.replace(/E/g, 'O') : c;
  };
  const NICE = [0.25, 0.5, 0.75, 1, 1.5, 2, 2.5, 5, 10, 15, 20, 30];

  function createWindLayer(map) {
    const group = L.layerGroup();
    let time = floorHour(new Date());
    let pts = [], data = new Map(), seq = 0, loading = false;
    const info = { ts: null, stale: false, missing: 0 };

    const gridPoints = () => {
      const b = map.getBounds(), size = map.getSize();
      const cols = Math.max(3, Math.round(size.x / 85)), rows = Math.max(3, Math.round(size.y / 85));
      const s = Math.max(-85, b.getSouth()), n = Math.min(85, b.getNorth()), w = b.getWest(), e = b.getEast();
      const want = Math.max((e - w) / cols, (n - s) / rows);
      const step = NICE.find(x => x >= want) || 30;
      const out = [];
      if (want < 0.25 * 0.6) {
        // stark hineingezoomt: gleichmäßig in der Ansicht verteilt, Daten aus der nächsten 0,25°-Zelle
        const fc = Math.max(2, Math.round(size.x / 150)), fr = Math.max(2, Math.round(size.y / 150));
        for (let r = 0; r < fr; r++) for (let c = 0; c < fc; c++)
          out.push({ lat: s + (n - s) * (r + 0.5) / fr, lng: w + (e - w) * (c + 0.5) / fc });
        return out;
      }
      const ps = map.latLngToContainerPoint.bind(map);
      for (let la = Math.ceil(s / step) * step; la <= n; la += step)
        for (let lo = Math.ceil(w / step) * step; lo <= e; lo += step) {
          const p = ps([la, lo]);
          if (p.x < 18 || p.y < 18 || p.x > size.x - 18 || p.y > size.y - 18) continue;
          out.push({ lat: +la.toFixed(4), lng: +lo.toFixed(4) });
        }
      return out.slice(0, 160);
    };

    const iconHtml = w => {
      if (!w) return '';
      const col = colorFor(w.speed), rot = norm360(w.dir + 180);
      const len = 11 + Math.min(9, w.speed * 0.4);
      const tip = (`${TP.t('wx.windFrom')} ${compass(w.dir)} (${Math.round(w.dir)}°) ${TP.util.fmtNum(w.speed, 0)} kn` +
        (w.gust != null ? ` · ${TP.t('wx.gusts')} ${TP.util.fmtNum(w.gust, 0)} kn` : '') + ` · Bft ${beaufort(w.speed)}`);
      const shaft = `M0,${len} L0,${-len + 7}`, head = `M0,${-len - 3} L-7,${-len + 9} L0,${-len + 6} L7,${-len + 9} Z`;
      return `<div class="tp-wx-a" title="${TP.util.esc(tip)}"><svg viewBox="-22 -22 44 44" width="44" height="44" style="transform:rotate(${rot}deg)">` +
        `<path d="${shaft}" class="tp-wx-halo" stroke-width="6.5"/><path d="${head}" class="tp-wx-halo" stroke-width="3"/>` +
        `<path d="${shaft}" stroke="${col}" stroke-width="3.5" stroke-linecap="round"/>` +
        `<path d="${head}" fill="${col}"/></svg>` +
        `<span class="tp-wx-kn" style="border-color:${col}">${Math.round(w.speed)}</span></div>`;
    };

    const render = () => {
      let missing = 0, ts = null, stale = false;
      group.eachLayer(mk => {
        const d = data.get(mk._tpKey);
        const w = d ? sampleWind(d.data, +time) : null;
        if (!w) missing++;
        if (d) { ts = ts == null ? d.ts : Math.min(ts, d.ts); stale = stale || d.stale; }
        const el = mk.getElement(); if (el) el.innerHTML = iconHtml(w);
      });
      Object.assign(info, { ts, stale, missing, count: pts.length, loading });
      group.fire('wxrender', info);
    };

    const regrid = async () => {
      if (!map.hasLayer(group)) return;
      const my = ++seq;
      pts = gridPoints();
      group.clearLayers();
      pts.forEach(p => {
        const mk = L.marker([p.lat, p.lng], {
          icon: L.divIcon({ className: 'tp-wx-icon', html: '', iconSize: [44, 44], iconAnchor: [22, 22] }),
          interactive: false, keyboard: false, pane: 'markerPane',
        });
        mk._tpKey = cellFor('wind', p.lat, p.lng).key;
        group.addLayer(mk);
      });
      render();
      loading = true; group.fire('wxloading');
      let m;
      try { m = await ensure('wind', pts.map(p => cellFor('wind', p.lat, p.lng))); } catch (e) { console.warn('wind', e); m = new Map(); }
      if (my !== seq) return;
      loading = false;
      data = m; render();
    };
    const onMove = TP.util.debounce(regrid, 400);
    const onLang = () => { if (map.hasLayer(group)) render(); };

    group.on('add', () => { map.on('moveend', onMove); regrid(); });
    group.on('remove', () => { map.off('moveend', onMove); seq++; });
    TP.on('lang', onLang);

    return {
      layer: group,
      setTime(d) { time = new Date(+d); render(); group.fire('timechange', { time }); },
      getTime: () => new Date(+time),
      refresh: async (force) => {
        if (force) { await ensure('wind', pts.map(p => cellFor('wind', p.lat, p.lng)), { force: true }); }
        return regrid();
      },
      info: () => Object.assign({}, info),
      destroy() { seq++; map.off('moveend', onMove); if (map.hasLayer(group)) map.removeLayer(group); group.clearLayers(); },
    };
  }

  /* ======================= Karte: Zeitregler ======================= */
  const legendHtml = () => {
    let prev = 0;
    return `<div class="tp-wx-legend" title="${TP.util.esc(TP.t('wx.legendTitle'))}">` + SCALE.map(s => {
      const lbl = s.max === Infinity ? `${prev}+` : `${prev}`; prev = s.max;
      return `<span style="background:${s.c}">${lbl}</span>`;
    }).join('') + `<em>kn</em></div>`;
  };

  function createTimeControl(map, windLayer, { hours = 168, stepH = 1 } = {}) {
    if (!map._controlCorners.bottomcenter) {
      const c = L.DomUtil.create('div', 'leaflet-bottom tp-wx-center', map._controlContainer);
      map._controlCorners.bottomcenter = c;
    }
    let start = floorHour(new Date()), timer = null;
    const Ctl = L.Control.extend({
      options: { position: 'bottomcenter' },
      onAdd() {
        const el = L.DomUtil.create('div', 'leaflet-control tp-wx-time');
        el.innerHTML = `<div class="tp-wx-row"><button type="button" class="tp-wx-play" aria-label=""></button>` +
          `<input type="range" class="tp-wx-range" min="0" max="${hours}" step="${stepH}" value="0">` +
          `<span class="tp-wx-when"></span></div><div class="tp-wx-row tp-wx-sub"><span class="tp-wx-status"></span><span class="tp-wx-leg"></span></div>`;
        L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el);
        const range = el.querySelector('.tp-wx-range'), when = el.querySelector('.tp-wx-when'), play = el.querySelector('.tp-wx-play');
        const status = el.querySelector('.tp-wx-status'), leg = el.querySelector('.tp-wx-leg');
        const label = () => {
          const t = windLayer.getTime();
          when.textContent = TP.util.fmtDateTime(t);
          play.textContent = timer ? '❚❚' : '▶';
          play.title = TP.t(timer ? 'wx.pause' : 'wx.play'); play.setAttribute('aria-label', play.title);
          range.title = TP.t('wx.slider');
          leg.innerHTML = legendHtml();
        };
        const showStatus = inf => {
          inf = inf || windLayer.info();
          let s = '';
          if (inf.loading) s = TP.t('wx.loading');
          else if (inf.count && inf.missing === inf.count) s = TP.t(TP.net.isOnline() ? 'wx.noData' : 'wx.noDataOffline');
          else if (inf.ts) s = TP.t(inf.stale ? 'wx.issuedStale' : 'wx.issued', { time: TP.util.fmtDateTime(new Date(inf.ts)) });
          status.textContent = s; status.classList.toggle('stale', !!inf.stale);
        };
        const fromSlider = () => windLayer.setTime(new Date(+start + range.value * HOUR));
        range.addEventListener('input', fromSlider);
        play.addEventListener('click', () => {
          if (timer) { clearInterval(timer); timer = null; } else {
            timer = setInterval(() => {
              let v = +range.value + Math.max(stepH, 1); if (v > hours) v = 0;
              range.value = v; fromSlider();
            }, 700);
          }
          label();
        });
        this._sync = () => {
          const v = Math.round((+windLayer.getTime() - +start) / HOUR);
          if (v < 0 || v > hours) { start = floorHour(new Date()); }
          range.value = Math.max(0, Math.min(hours, Math.round((+windLayer.getTime() - +start) / HOUR)));
          label();
        };
        this._status = showStatus;
        this._lang = () => { label(); showStatus(); };
        windLayer.layer.on('timechange', this._sync);
        windLayer.layer.on('wxrender wxloading', this._status);
        TP.on('lang', this._lang);
        this._vis = e => { if (e.layer === windLayer.layer) { el.hidden = !map.hasLayer(windLayer.layer); if (el.hidden && timer) { clearInterval(timer); timer = null; label(); } } };
        map.on('layeradd layerremove', this._vis);
        el.hidden = !map.hasLayer(windLayer.layer);
        this._sync(); showStatus();
        return el;
      },
      onRemove() {
        if (timer) clearInterval(timer); timer = null;
        windLayer.layer.off('timechange', this._sync);
        windLayer.layer.off('wxrender wxloading', this._status);
        map.off('layeradd layerremove', this._vis);
        this._lang = () => { };
      },
    });
    return new Ctl();
  }

  /* ======================= Gezeiten-Diagramm (SVG) ======================= */
  function tideChartSVG(t, { width = 320, height = 130, highlight = [], note = true } = {}) {
    const esc = TP.util.esc;
    if (!t || !t.series || t.series.length < 2) return `<div class="tp-tide-none">${esc(TP.t('wx.noTideData'))}</div>`;
    const S = t.series, padL = 30, padR = 8, padT = 18, padB = note ? 30 : 18;
    const x0 = +S[0].t, x1 = +S[S.length - 1].t;
    let lo = Math.min(...S.map(p => p.h)), hi = Math.max(...S.map(p => p.h));
    if (hi - lo < 0.2) { const m = (hi + lo) / 2; lo = m - 0.1; hi = m + 0.1; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const W = width - padL - padR, H = height - padT - padB;
    const X = tt => padL + (+tt - x0) / (x1 - x0 || 1) * W, Y = h => padT + (hi - h) / (hi - lo) * H;
    const f1 = v => v.toFixed(1);
    const line = S.map((p, i) => `${i ? 'L' : 'M'}${f1(X(p.t))},${f1(Y(p.h))}`).join('');
    const area = `${line}L${f1(X(S[S.length - 1].t))},${f1(padT + H)}L${f1(X(S[0].t))},${f1(padT + H)}Z`;
    let g = '';
    // Achsen / Nulllinie / Tage
    g += `<line x1="${padL}" y1="${padT + H}" x2="${padL + W}" y2="${padT + H}" class="tp-tide-axis"/>`;
    if (lo < 0 && hi > 0) g += `<line x1="${padL}" y1="${f1(Y(0))}" x2="${padL + W}" y2="${f1(Y(0))}" class="tp-tide-zero"/>`;
    [hi - pad, lo + pad].forEach(v => { g += `<text x="${padL - 3}" y="${f1(Y(v) + 3)}" text-anchor="end" class="tp-tide-lbl">${esc(TP.util.fmtNum(v, 1))}</text>`; });
    g += `<text x="${padL - 3}" y="${padT - 6}" text-anchor="end" class="tp-tide-lbl">m</text>`;
    const spanH = (x1 - x0) / HOUR, tickH = spanH <= 30 ? 6 : spanH <= 72 ? 12 : 24;
    const firstTick = new Date(x0); firstTick.setMinutes(0, 0, 0);
    for (let tt = +firstTick; tt <= x1; tt += HOUR) {
      const d = new Date(tt); if (tt < x0 || d.getHours() % tickH) continue;
      const x = f1(X(tt)), midnight = d.getHours() === 0;
      g += `<line x1="${x}" y1="${padT}" x2="${x}" y2="${padT + H}" class="${midnight ? 'tp-tide-day' : 'tp-tide-grid'}"/>`;
      g += `<text x="${x}" y="${padT + H + 11}" text-anchor="middle" class="tp-tide-lbl">${esc(midnight ? d.toLocaleDateString(TP.util.locale(), { day: '2-digit', month: '2-digit' }) : TP.util.pad(d.getHours()))}</text>`;
    }
    // Hervorhebungen (ETD/ETA …)
    (highlight || []).forEach((h, i) => {
      const d = h instanceof Date ? h : new Date(h && h.t ? h.t : h); if (isNaN(d) || +d < x0 || +d > x1) return;
      const lab = h && h.label ? h.label : TP.util.fmtTime(d);
      const x = f1(X(d));
      g += `<line x1="${x}" y1="${padT - 2}" x2="${x}" y2="${padT + H}" class="tp-tide-hl"/>` +
        `<text x="${x}" y="${padT + H + 22}" text-anchor="middle" class="tp-tide-hl-lbl">${esc(lab)}</text>`;
    });
    // HW/NW
    (t.extremes || []).forEach(e => {
      if (+e.t < x0 || +e.t > x1) return;
      const x = X(e.t), y = Y(e.h), hw = e.type === 'HW';
      const anchor = x < padL + 24 ? 'start' : x > padL + W - 24 ? 'end' : 'middle';
      const tx = anchor === 'start' ? Math.max(padL, x - 4) : anchor === 'end' ? Math.min(padL + W, x + 4) : x;
      g += `<circle cx="${f1(x)}" cy="${f1(y)}" r="2.6" class="${hw ? 'tp-tide-hw' : 'tp-tide-lw'}"/>` +
        `<text x="${f1(tx)}" y="${f1(hw ? y - 5 : y + 11)}" text-anchor="${anchor}" class="tp-tide-ex">${esc(TP.t(hw ? 'wx.HW' : 'wx.LW'))} ${esc(TP.util.fmtTime(e.t))}</text>`;
    });
    // jetzt
    const now = Date.now();
    if (now >= x0 && now <= x1) g += `<line x1="${f1(X(now))}" y1="${padT}" x2="${f1(X(now))}" y2="${padT + H}" class="tp-tide-now"/>`;
    let foot = '';
    if (note) {
      const txt = (t.significant === false ? TP.t('wx.noSignificantTide') + ' · ' : '') + TP.t('wx.tideModelNote');
      foot = `<text x="${width - padR}" y="${height - 3}" text-anchor="end" class="tp-tide-note">${esc(txt)}${t.stale ? ' · ' + esc(TP.t('wx.staleShort')) : ''}</text>`;
    }
    return `<svg class="tp-tide-chart" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" xmlns="http://www.w3.org/2000/svg">` +
      `<title>${esc(TP.t('wx.tideTitle'))}</title>` +
      `<path d="${area}" class="tp-tide-area"/><path d="${line}" class="tp-tide-line"/>${g}${foot}</svg>`;
  }

  /* ======================= Texte ======================= */
  TP.i18n.add({
    de: {
      'wx.windFrom': 'Wind aus', 'wx.gusts': 'Böen', 'wx.legendTitle': 'Windstärke in Knoten (Beaufort-Skala)',
      'wx.play': 'Abspielen', 'wx.pause': 'Anhalten', 'wx.slider': 'Vorhersagezeitpunkt',
      'wx.loading': 'Lade Windvorhersage …', 'wx.noData': 'Keine Winddaten für diese Ansicht',
      'wx.noDataOffline': 'Offline – keine gespeicherten Winddaten für diese Ansicht',
      'wx.issued': 'Vorhersage-Stand {time}', 'wx.issuedStale': 'Veraltet (offline): Stand {time}', 'wx.staleShort': 'veraltet',
      'wx.HW': 'HW', 'wx.LW': 'NW', 'wx.tideTitle': 'Wasserstand / Gezeiten',
      'wx.tideModelNote': 'Modellwerte – keine amtliche Gezeitentafel',
      'wx.noSignificantTide': 'Kein nennenswerter Tidenhub', 'wx.noTideData': 'Keine Gezeitendaten für diesen Ort',
      'wx.pos.upwind': 'am Wind (Kreuzen)', 'wx.pos.close': 'hoch am Wind', 'wx.pos.beam': 'halber Wind',
      'wx.pos.broad': 'raumer Wind', 'wx.pos.run': 'vor dem Wind',
      'wx.upwindWarn': 'Gegenwind: Kurs liegt {twa}° am Wind – Kreuzen nötig',
      'wx.currentWith': 'Strom mit {v} kn', 'wx.currentAgainst': 'Strom gegenan {v} kn',
      'wx.wind': 'Wind', 'wx.current': 'Strömung', 'wx.waves': 'Welle',
      'wx.outOfRange': 'Außerhalb des Vorhersagezeitraums',
      'wx.layer': 'Wind (Vorhersage)',
      'wx.tackExtra': 'Kreuzen: +{nm} sm',
      'wx.r.windHigh': 'Wind bis {v} kn – über dem Limit', 'wx.r.windFresh': 'frischer Wind bis {v} kn',
      'wx.r.gustHigh': 'Böen bis {v} kn – über dem Limit', 'wx.r.windLow': 'zu wenig Wind (Ø {v} kn)',
      'wx.r.upwind': '{pct} % der Strecke am Wind', 'wx.r.tack': 'Kreuzen: +{nm} sm',
      'wx.r.darkDep': 'Abfahrt bei Dunkelheit', 'wx.r.darkArr': 'Ankunft bei Dunkelheit',
      'wx.r.slow': 'längere Fahrtzeit ({dur})', 'wx.r.good': 'gute Bedingungen',
      'wx.r.none': 'Keine Abfahrtsoptionen verfügbar', 'wx.r.score': 'Bewertung (0–100, höher ist besser)',
      'wx.r.title': 'Beste Abfahrtszeit',
    },
    en: {
      'wx.windFrom': 'Wind from', 'wx.gusts': 'gusts', 'wx.legendTitle': 'Wind speed in knots (Beaufort scale)',
      'wx.play': 'Play', 'wx.pause': 'Pause', 'wx.slider': 'Forecast time',
      'wx.loading': 'Loading wind forecast …', 'wx.noData': 'No wind data for this view',
      'wx.noDataOffline': 'Offline – no saved wind data for this view',
      'wx.issued': 'Forecast as of {time}', 'wx.issuedStale': 'Outdated (offline): as of {time}', 'wx.staleShort': 'outdated',
      'wx.HW': 'HW', 'wx.LW': 'LW', 'wx.tideTitle': 'Sea level / tides',
      'wx.tideModelNote': 'Model values – not official tide tables',
      'wx.noSignificantTide': 'No significant tide', 'wx.noTideData': 'No tide data for this location',
      'wx.pos.upwind': 'upwind (beating)', 'wx.pos.close': 'close reach', 'wx.pos.beam': 'beam reach',
      'wx.pos.broad': 'broad reach', 'wx.pos.run': 'running',
      'wx.upwindWarn': 'Headwind: course is {twa}° off the wind – tacking required',
      'wx.currentWith': 'Current with you {v} kn', 'wx.currentAgainst': 'Current against you {v} kn',
      'wx.wind': 'Wind', 'wx.current': 'Current', 'wx.waves': 'Waves',
      'wx.outOfRange': 'Outside forecast range',
      'wx.layer': 'Wind (forecast)',
      'wx.tackExtra': 'Tacking: +{nm} NM',
      'wx.r.windHigh': 'wind up to {v} kn – above limit', 'wx.r.windFresh': 'fresh wind up to {v} kn',
      'wx.r.gustHigh': 'gusts up to {v} kn – above limit', 'wx.r.windLow': 'too little wind (avg {v} kn)',
      'wx.r.upwind': '{pct} % of the distance upwind', 'wx.r.tack': 'Tacking: +{nm} NM',
      'wx.r.darkDep': 'departure in darkness', 'wx.r.darkArr': 'arrival in darkness',
      'wx.r.slow': 'longer passage ({dur})', 'wx.r.good': 'good conditions',
      'wx.r.none': 'No departure options available', 'wx.r.score': 'Score (0–100, higher is better)',
      'wx.r.title': 'Best departure time',
    },
  });

  TP.wx = {
    // Abfragen
    ensure, windAt, windForPoints, marineAt, marineForPoints, tides, legAnalysis, legText, bestDeparture, departureListHtml, prefetch, pointsInBounds,
    // Karte
    createWindLayer, createTimeControl, tideChartSVG,
    // Cache
    stats, clear,
    // reine Helfer (auch für Tests)
    pointOfSail, tackFactor, polarFactor, POLAR_TWA, POLAR_WIND, SCORE, beaufort, colorFor, compass, cellFor, gridRound, interpAngle, interpField, sampleWind, sampleMarine,
    parseSeries, findExtremes, SCALE, KINDS,
  };
})(window.TP);
