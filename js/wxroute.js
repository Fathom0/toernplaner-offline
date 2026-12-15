/* Törnplaner – Wetterrouting mit aktueller Vorhersage (Open-Meteo, bis 16 Tage Wind, ~10 Tage Strömung).
 *
 * Verfahren: Vorhersage auf einem groben Raster über dem Fahrtgebiet laden (TP.wx-Cache, offline weiterverwendbar),
 * daraus Wind (u/v bilinear, zeitlich interpoliert) und Strömung als Felder für die zeitabhängige A*-Suche von
 * TP.climate.route (16 Kursrichtungen, Polaren, Kreuzen, Strom längs Kurs). Jenseits des Vorhersagezeitraums
 * oder ohne Daten wird auf Klimawind/-strömung zurückgegriffen; der Anteil der Vorhersage wird zurückgegeben.
 * Planungshilfe – unterwegs mit offiziellen Wetterberichten abgleichen.
 */
'use strict';
(function (TP) {
  const W = TP.wxroute = {};
  const HOUR = 3600e3;
  W.MAX_POINTS = 420;     // Rasterpunkte je Abfrage (Open-Meteo schonen)
  W.MIN_NM = 30;
  W.HORIZON_H = 16 * 24;

  TP.i18n.add({
    de: { 'wxr.progFetch': 'Lade Wettervorhersage ({n} Punkte) …', 'wxr.noForecast': 'Keine Wettervorhersage für das Gebiet verfügbar (offline?) – bitte Klimaroute verwenden.', 'wxr.tooLate': 'Abfahrt liegt außerhalb des Vorhersagezeitraums (16 Tage) – bitte Klimaroute verwenden.' },
    en: { 'wxr.progFetch': 'Loading weather forecast ({n} points) …', 'wxr.noForecast': 'No weather forecast available for this area (offline?) – please use the climate route.', 'wxr.tooLate': 'Departure is beyond the forecast range (16 days) – please use the climate route.' },
  });

  /** Rasterweite (°, Vielfaches von 0,25) für ein Gebiet, sodass höchstens maxPts Punkte entstehen */
  function gridStep(bb, maxPts) {
    const area = Math.max(1e-6, (bb.n - bb.s) * (bb.e - bb.w));
    let g = Math.max(0.5, Math.ceil(Math.sqrt(area / maxPts) / 0.25) * 0.25);
    while (((Math.ceil(bb.n / g) - Math.floor(bb.s / g) + 1) * (Math.ceil(bb.e / g) - Math.floor(bb.w / g) + 1)) > maxPts) g += 0.25;   // wie in field()
    return g;
  }

  /**
   * Vorhersagefelder für ein Gebiet laden → {wind(lat,lng,date), current(lat,lng,date), cover(), step, n} | null
   * wind/current liefern null außerhalb des Vorhersagezeitraums bzw. ohne Daten (dann Klima-Rückfall in route).
   */
  W.field = async (bb, opts = {}) => {
    const wx = TP.wx; if (!wx || !wx.ensure) return null;
    const g = gridStep(bb, opts.maxPoints || W.MAX_POINTS);
    const i0 = Math.floor(bb.s / g), i1 = Math.ceil(bb.n / g), j0 = Math.floor(bb.w / g), j1 = Math.ceil(bb.e / g);
    const ny = i1 - i0 + 1, nx = j1 - j0 + 1;
    const nodes = [];
    for (let i = 0; i < ny; i++) for (let j = 0; j < nx; j++) nodes.push({ lat: (i0 + i) * g, lng: (j0 + j) * g });
    const wc = nodes.map(p => wx.cellFor('wind', p.lat, p.lng)), mc = nodes.map(p => wx.cellFor('marine', p.lat, p.lng));
    opts.onProgress && opts.onProgress(nodes.length);
    const [wm, mm] = await Promise.all([
      wx.ensure('wind', wc, { signal: opts.signal }).catch(() => new Map()),
      opts.currents === false ? Promise.resolve(new Map()) : wx.ensure('marine', mc, { signal: opts.signal }).catch(() => new Map()),
    ]);
    const wd = wc.map(c => { const e = wm.get(c.key); return e && e.data && !e.data.empty ? e.data : null; });
    const md = mc.map(c => { const e = mm.get(c.key); return e && e.data && !e.data.empty ? e.data : null; });
    if (!wd.some(Boolean)) return null;
    let hit = 0, miss = 0;
    const corners = (lat, lng) => {
      const y = lat / g - i0, x = lng / g - j0;
      if (y < 0 || x < 0 || y > ny - 1 || x > nx - 1) return null;
      const yi = Math.min(ny - 2, Math.floor(y)), xi = Math.min(nx - 2, Math.floor(x)), fy = y - yi, fx = x - xi;
      return [[yi * nx + xi, (1 - fx) * (1 - fy)], [yi * nx + xi + 1, fx * (1 - fy)], [(yi + 1) * nx + xi, (1 - fx) * fy], [(yi + 1) * nx + xi + 1, fx * fy]];
    };
    // Vektorfeld bilinear (u/v), Gewichte fehlender Punkte (Land, keine Daten) verteilt
    const vec = (arr, sampler, toUV, lat, lng, t) => {
      const cs = corners(lat, lng); if (!cs) return null;
      let u = 0, v = 0, s = 0, wsum = 0;
      for (const [k, wt] of cs) {
        if (!(wt > 0) || !arr[k]) continue;
        const r = sampler(arr[k], t); if (!r) continue;
        const uv = toUV(r); if (!uv) continue;
        u += uv[0] * wt; v += uv[1] * wt; s += uv[2] * wt; wsum += wt;
      }
      return wsum > 0.2 ? [u / wsum, v / wsum, s / wsum] : null;
    };
    const rad = Math.PI / 180;
    const windUV = r => [-r.speed * Math.sin(r.dir * rad), -r.speed * Math.cos(r.dir * rad), r.speed];   // dir = woher
    const curUV = r => r.current == null || r.currentDir == null ? null : [r.current * Math.sin(r.currentDir * rad), r.current * Math.cos(r.currentDir * rad), r.current];   // wohin
    const wind = (lat, lng, date) => {
      const o = vec(wd, wx.sampleWind, windUV, lat, lng, +date);
      if (!o) { miss++; return null; }
      hit++;
      // Richtung aus dem Vektormittel, Stärke als Mittel der Beträge (kein künstliches Abschwächen bei Drehungen)
      return { speed: o[2], dir: (Math.atan2(-o[0], -o[1]) / rad + 360) % 360, steady: 1 };
    };
    const current = (lat, lng, date) => { const o = vec(md, wx.sampleMarine, curUV, lat, lng, +date); return o ? { u: o[0], v: o[1] } : null; };
    return { wind, current, step: g, n: nodes.length, cover: () => (hit + miss ? hit / (hit + miss) : 0), _reset: () => { hit = miss = 0; } };
  };

  /**
   * Schnellste Route nach aktueller Vorhersage (Rückfall auf Klima jenseits der Vorhersage).
   * opts wie TP.climate.route. → wie TP.climate.route, zusätzlich {forecast:true, forecastPct, step}
   */
  W.route = async (a, b, opts = {}) => {
    const C = TP.climate, X = TP.routing && TP.routing._;
    const fail = (code, key) => ({ ok: false, code, message: TP.t(key) });
    if (!C || !X) return fail('no-data', 'clim.noData');
    const start = opts.start ? new Date(opts.start) : new Date();
    if (+start > Date.now() + (W.HORIZON_H - 12) * HOUR) return fail('too-late', 'wxr.tooLate');
    const prog = (f, txt) => { try { opts.onProgress && opts.onProgress(f, txt); } catch { } };
    await C.load(); const curClim = opts.currents !== false && await C.loadCurrents();
    const Dnm = TP.nav.rhumb(a, b).dist;
    const nb = X.padBB(a, b, Math.max(0.35 * Dnm, 150));   // normiert (Web-Mercator 0…1)
    const bb = { s: X.n2lat(nb.y1), n: X.n2lat(nb.y0), w: X.n2lng(nb.x0), e: X.n2lng(nb.x1) };
    let n = 0;
    const F = await W.field(bb, { signal: opts.signal, currents: opts.currents, onProgress: k => { n = k; prog(0.01, TP.t('wxr.progFetch', { n: k })); } });
    if (!F) return fail('no-data', 'wxr.noForecast');
    const t0 = +start;
    const wind = (lat, lng, d) => F.wind(lat, lng, d) || C.windAt(lat, lng, d);
    const current = opts.currents === false ? null : (lat, lng, d) => F.current(lat, lng, d) || (curClim ? C.currentAt(lat, lng, d) : null);
    const res = await C.route(a, b, Object.assign({}, opts, {
      wind, current: current || undefined, currents: opts.currents,
      timeBin: ms => Math.max(0, Math.min(4095, Math.floor((ms - t0) / (3 * HOUR)))),
    }));
    if (!res.ok) return res;
    // Anteil der Vorhersage entlang der fertigen Route (nicht der Suche)
    F._reset();
    const total = res.dist || TP.nav.pathLength(res.path) || 1; let done = 0;
    for (let k = 1; k < res.path.length; k++) {
      const p = res.path[k - 1], q = res.path[k], r = TP.nav.rhumb(p, q), m = Math.max(1, Math.ceil(r.dist / 20));
      for (let s = 0; s < m; s++) {
        const f = (s + 0.5) / m, when = new Date(t0 + res.hours * HOUR * (done + r.dist * f) / total);   // Zeit ≈ anteilig zur Strecke
        F.wind(p.lat + (q.lat - p.lat) * f, p.lng + (q.lng - p.lng) * f, when);
      }
      done += r.dist;
    }
    return Object.assign(res, { forecast: true, forecastPct: Math.round(F.cover() * 100), step: F.step, points: n });
  };

  W._ = { gridStep };
})(window.TP);
