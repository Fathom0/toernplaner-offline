/* Tests für js/weather.js (TP.wx) */
'use strict';
(function () {
  if (!window.TP || !TP.wx) return;
  const W = TP.wx, T = TEST, H = 3600e3;

  T.test('weather: pointOfSail Schwellen', async () => {
    T.eq(W.pointOfSail(0), 'upwind'); T.eq(W.pointOfSail(44.9), 'upwind'); T.eq(W.pointOfSail(45), 'close');
    T.eq(W.pointOfSail(74), 'close'); T.eq(W.pointOfSail(75), 'beam'); T.eq(W.pointOfSail(114), 'beam');
    T.eq(W.pointOfSail(115), 'broad'); T.eq(W.pointOfSail(149), 'broad'); T.eq(W.pointOfSail(150), 'run');
    T.eq(W.pointOfSail(180), 'run'); T.eq(W.pointOfSail(null), null); T.eq(W.pointOfSail(NaN), null);
  });

  T.test('weather: Interpolation stündlich inkl. Richtung 350°→10°', async () => {
    const t0 = Date.UTC(2026, 5, 1, 0);
    const data = { t0, step: H, n: 3, v: { speed: [10, 20, null], dir: [350, 10, 90], gust: [15, 25, 30] } };
    const w = W.sampleWind(data, t0 + 0.5 * H);
    T.close(w.speed, 15, 1e-9); T.close(w.gust, 20, 1e-9);
    T.ok(w.dir === 0 || w.dir === 360, 'dir 0°, erhalten ' + w.dir);
    T.close(W.interpAngle(350, 10, 0.25), 355, 1e-9); T.close(W.interpAngle(10, 350, 0.25), 5, 1e-9);
    T.close(W.interpAngle(90, 270, 0.5) % 180, 0, 1e-9);
    T.eq(W.sampleWind(data, t0).speed, 10);
    T.eq(W.sampleWind(data, t0 - 1), null, 'vor Beginn → null');
    T.eq(W.sampleWind(data, t0 + 2.5 * H), null, 'nach Ende → null');
    // Lücke: nächster Wert
    T.eq(W.interpField(data, 'speed', t0 + 1.2 * H), 20);
  });

  T.test('weather: Open-Meteo-Antwort parsen (GMT ohne Z, km/h → kn)', async () => {
    const j = { latitude: 43.5, longitude: 16.5, hourly_units: { ocean_current_velocity: 'km/h' },
      hourly: { time: ['2026-06-01T00:00', '2026-06-01T01:00'], ocean_current_velocity: [1.852, 3.704], ocean_current_direction: [0, 90],
        sea_level_height_msl: [0.1, 0.2], wave_height: [null, null], wave_direction: [null, null], wave_period: [null, null] } };
    const s = W.parseSeries('marine', j);
    T.eq(s.t0, Date.UTC(2026, 5, 1, 0)); T.eq(s.step, H); T.eq(s.n, 2);
    T.close(s.v.cv[0], 1, 1e-9); T.close(s.v.cv[1], 2, 1e-9);
    const m = W.sampleMarine(s, s.t0 + H / 2);
    T.close(m.current, 1.5, 1e-9); T.eq(m.currentDir, 45); T.eq(m.wave, null);
    const land = W.parseSeries('marine', { hourly: { time: ['2026-06-01T00:00'], sea_level_height_msl: [null] } });
    T.ok(land.empty, 'Landzelle leer'); T.eq(W.sampleMarine(land, land.t0), null);
  });

  T.test('weather: Gezeiten-Extrema auf Sinus (M2 12,42 h)', async () => {
    const P = 12.42, t0 = Date.UTC(2026, 5, 1, 0), phase = 1.7;
    const series = [];
    for (let i = 0; i <= 48; i++) series.push({ t: new Date(t0 + i * H), h: 1.5 * Math.cos(2 * Math.PI * (i - phase) / P) });
    const r = W.findExtremes(series);
    T.ok(r.significant); T.close(r.range, 3, 0.05);
    const hw = r.extremes.filter(e => e.type === 'HW'), lw = r.extremes.filter(e => e.type === 'LW');
    T.ok(hw.length >= 3 && hw.length <= 4, 'HW ' + hw.length); T.ok(lw.length >= 3 && lw.length <= 4, 'LW ' + lw.length);
    // erste HW bei phase (+ k·P), parabolisch auf ~10 min genau
    const expHW = hw.map(e => (+e.t - t0) / H).map(h => ((h - phase) % P + P) % P).map(x => Math.min(x, P - x));
    expHW.forEach(d => T.ok(d < 0.17, 'HW-Zeit Abweichung ' + d.toFixed(3) + ' h'));
    hw.forEach(e => T.close(e.h, 1.5, 0.05)); lw.forEach(e => T.close(e.h, -1.5, 0.05));
    for (let i = 1; i < r.extremes.length; i++) T.ok(r.extremes[i].type !== r.extremes[i - 1].type, 'abwechselnd');
  });

  T.test('weather: kein nennenswerter Tidenhub bei flacher Reihe; Kleinwellen ignoriert', async () => {
    const t0 = Date.UTC(2026, 5, 1);
    const flat = []; for (let i = 0; i < 48; i++) flat.push({ t: new Date(t0 + i * H), h: 0.2 + 0.03 * Math.sin(i) });
    const r = W.findExtremes(flat);
    T.eq(r.significant, false); T.eq(r.extremes.length, 0);
    // Tide mit kleinem Zacken nahe HW (lokales Min/Max mit 3 cm) → Zacken wird nicht als Extremum gemeldet
    const s = []; for (let i = 0; i <= 26; i++) s.push({ t: new Date(t0 + i * H), h: Math.cos(2 * Math.PI * i / 12.42) + (i === 12 ? -0.25 : 0) });
    const r2 = W.findExtremes(s);
    T.eq(r2.extremes.map(e => e.type).join(','), 'LW,HW,LW,HW');
    T.ok(Math.abs((+r2.extremes[1].t - t0) / H - 13) < 0.6, 'HW bei ~13 h');
  });

  T.test('weather: Rasterrundung & Cache-Schlüssel', async () => {
    T.eq(W.cellFor('wind', 43.51, 16.44).key, 'wind:43.50:16.50');
    T.eq(W.cellFor('wind', 43.62, 16.37).key, 'wind:43.50:16.25');
    T.eq(W.cellFor('marine', 53.87, 8.70).key, 'marine:53.9:8.7');
    T.eq(W.cellFor('marine', -0.04, -0.04).key, 'marine:0.0:0.0', 'kein -0');
    T.eq(W.cellFor('wind', 10, 181).key, 'wind:10.00:-179.00', 'Länge normiert');
    const c = W.cellFor('wind', 43.51, 16.44); T.eq(c.lat, 43.5); T.eq(c.lng, 16.5);
  });

  T.test('weather: Beaufort & Farben, Tide-SVG', async () => {
    T.eq(W.beaufort(0), 0); T.eq(W.beaufort(3.9), 1); T.eq(W.beaufort(10), 3); T.eq(W.beaufort(25), 6); T.eq(W.beaufort(70), 12);
    T.ok(W.colorFor(2) !== W.colorFor(30));
    const t0 = Date.now() - 2 * H, series = [];
    for (let i = 0; i < 26; i++) series.push({ t: new Date(t0 + i * H), h: Math.cos(i / 2) });
    const fx = W.findExtremes(series);
    const svg = W.tideChartSVG({ series, extremes: fx.extremes, significant: true }, { highlight: [new Date(t0 + 5 * H)] });
    T.ok(svg.startsWith('<svg') && svg.includes('tp-tide-line') && svg.includes('tp-tide-hl'), 'SVG');
    T.ok(W.tideChartSVG(null).includes('tp-tide-none'));
  });

  T.test('weather: legAnalysis/legText mit Cache (offline)', async () => {
    if (!TP.db.db) return;
    // synthetische Daten in den Cache legen, dann offline abfragen
    const t0 = Math.floor(Date.now() / H) * H - 5 * H, n = 40;
    const c = W.cellFor('wind', 10.0, -30.0), m = W.cellFor('marine', 10.0, -30.0);
    await TP.db.put('wx', c.key, { ts: Date.now() - 10 * H, data: { t0, step: H, n, v: { speed: Array(n).fill(12), dir: Array(n).fill(0), gust: Array(n).fill(18) } } });
    await TP.db.put('wx', m.key, { ts: Date.now() - 10 * H, data: { t0, step: H, n, v: { sl: Array(n).fill(0), cv: Array(n).fill(1), cd: Array(n).fill(180), wh: Array(n).fill(1.2), wd: Array(n).fill(0), wp: Array(n).fill(5) } } });
    const prev = TP.settings; TP.settings = Object.assign({}, prev, { offlineMode: true });
    try {
      const now = new Date();
      const w = await W.windAt(10.0, -30.0, now);
      T.ok(w && w.speed === 12 && w.stale === true, 'stale aus Cache');
      const a = { lat: 9.95, lng: -30.0 }, b = { lat: 10.05, lng: -30.0 };
      const r = await W.legAnalysis([{ a, b, course: 0, dist: 6, start: now, end: new Date(+now + H) },
        { a: b, b: a, course: 180, dist: 6, start: now, end: new Date(+now + H) }]);
      T.eq(r[0].upwind, true, 'Kurs 0 bei Nordwind'); T.eq(r[0].pointOfSail, 'upwind');
      T.eq(r[1].pointOfSail, 'run');
      T.close(r[0].current.along, -1, 1e-6, 'Strom gegenan'); T.close(r[1].current.along, 1, 1e-6);
      T.eq(r[0].wave.height, 1.2);
      T.ok(W.legText(r[0]).warn && W.legText(r[0]).text.length > 10);
      const far = await W.windAt(10, -30, new Date(t0 + 100 * H));
      T.eq(far, null, 'außerhalb Vorhersage');
      const none = await W.windAt(-60, 100, now);
      T.eq(none, null, 'offline ohne Cache → null');
    } finally {
      TP.settings = prev;
      await TP.db.del('wx', c.key); await TP.db.del('wx', m.key);
    }
  });

  /* ---------- Online ---------- */
  T.test('weather online: windAt Split liefert Zahlen', async () => {
    if (!window.TEST_ONLINE) return;
    const w = await W.windAt(43.50, 16.44, new Date());
    T.ok(w, 'Ergebnis'); T.ok(isFinite(w.speed) && w.speed >= 0 && w.speed < 150, 'speed ' + w.speed);
    T.ok(w.dir >= 0 && w.dir <= 360, 'dir'); T.ok(w.ts > Date.now() - 4 * H, 'ts');
    const pts = await W.windForPoints([{ lat: 43.5, lng: 16.44, time: new Date() }, { lat: 43.2, lng: 16.6, time: new Date(Date.now() + 24 * H) },
      { lat: 43.5, lng: 16.44, time: new Date(Date.now() + 40 * 86400e3) }]);
    T.ok(pts[0] && pts[1], 'gebündelt'); T.eq(pts[2], null, '+40 Tage → null');
  });

  T.test('weather online: Gezeiten Cuxhaven (2 HW + 2 NW, Hub > 2 m)', async () => {
    if (!window.TEST_ONLINE) return;
    const from = new Date(), to = new Date(Date.now() + 24 * H);
    const t = await W.tides(53.87, 8.70, from, to);
    T.ok(t && t.series.length >= 24, 'Reihe');
    const hw = t.extremes.filter(e => e.type === 'HW').length, lw = t.extremes.filter(e => e.type === 'LW').length;
    T.ok(hw >= 1 && hw <= 3 && lw >= 1 && lw <= 3 && hw + lw >= 3, `HW ${hw} NW ${lw}`);
    T.ok(t.range > 2, 'Hub ' + t.range); T.ok(t.significant);
  });

  T.test('weather online: marineAt offene Adria (Strom oder null)', async () => {
    if (!window.TEST_ONLINE) return;
    const m = await W.marineAt(42.8, 16.0, new Date());
    T.ok(m === null || typeof m === 'object', 'Objekt oder null');
    if (m) { T.ok(m.current == null || (m.current >= 0 && m.current < 10), 'kn ' + m.current); T.ok(m.wave == null || m.wave >= 0); }
    const land = await W.marineAt(48.14, 11.58, new Date());   // München → null
    T.eq(land, null, 'Land → null');
  });
})();
