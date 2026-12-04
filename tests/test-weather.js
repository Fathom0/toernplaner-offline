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

  T.test('weather: tackFactor Geometrie (cos β / cos θ)', async () => {
    T.close(W.tackFactor(0, 45), Math.SQRT2, 1e-9, 'β=0, θ=45 → √2');
    T.close(W.tackFactor(0), Math.SQRT2, 1e-9, 'Standard θ=45');
    T.eq(W.tackFactor(45, 45), 1, 'β=θ → 1'); T.eq(W.tackFactor(90, 45), 1); T.eq(W.tackFactor(null), 1); T.eq(W.tackFactor(NaN), 1);
    T.close(W.tackFactor(20, 40), Math.cos(20 * Math.PI / 180) / Math.cos(40 * Math.PI / 180), 1e-12);
    // gegen explizite Zerlegung in zwei Schläge prüfen: a·u(θ) + b·u(−θ) = u(β)
    const r = d => d * Math.PI / 180;
    for (const [b, th] of [[0, 45], [10, 45], [30, 45], [44, 45], [15, 50], [5, 35]]) {
      const sum = Math.cos(r(b)) / Math.cos(r(th)), diff = Math.sin(r(b)) / Math.sin(r(th));
      const A = (sum + diff) / 2, B = (sum - diff) / 2;
      T.ok(A >= 0 && B >= -1e-12, 'Schläge ≥ 0');
      T.close(A * Math.cos(r(th)) + B * Math.cos(r(-th)), Math.cos(r(b)), 1e-12, 'längs');
      T.close(A * Math.sin(r(th)) + B * Math.sin(r(-th)), Math.sin(r(b)), 1e-12, 'quer');
      T.close(W.tackFactor(b, th), A + B, 1e-12, `β=${b} θ=${th}`);
    }
    // monoton fallend in β, stetig bei β→θ
    let prev = Infinity; for (let b = 0; b <= 45; b += 5) { const f = W.tackFactor(b); T.ok(f <= prev + 1e-12, 'monoton'); prev = f; }
    T.close(W.tackFactor(44.999), 1, 1e-4);
  });

  T.test('weather: polarFactor Plausibilität', async () => {
    T.eq(W.polarFactor(null, 12), 1); T.eq(W.polarFactor(NaN, 12), 1);
    for (let a = 0; a <= 180; a += 5) for (const w of [0, 3, 6, 12, 25, 45, null]) {
      const f = W.polarFactor(a, w); T.ok(f >= 0.3 && f <= 1.05, `Bereich ${a}/${w}: ${f}`);
    }
    // TWA: No-go < hart am Wind < halber Wind; bis 90° monoton steigend; vor dem Wind langsamer als raum
    for (let a = 5; a <= 90; a += 5) T.ok(W.polarFactor(a, 12) >= W.polarFactor(a - 5, 12) - 1e-12, 'steigend bis 90° bei ' + a);
    T.ok(W.polarFactor(20, 12) < 0.5, 'No-go'); T.close(W.polarFactor(45, 12), 0.78, 1e-9, 'hart am Wind');
    T.close(W.polarFactor(90, 12), 1, 1e-9); T.ok(W.polarFactor(180, 12) < W.polarFactor(120, 12), 'Platt vor dem Wind langsamer');
    // Wind: unter 10 kn monoton steigend, Leichtwind deutlich langsamer
    for (let w = 1; w <= 10; w++) T.ok(W.polarFactor(90, w) >= W.polarFactor(90, w - 1), 'Wind steigend ' + w);
    T.ok(W.polarFactor(90, 3) < 0.6, 'Leichtwind'); T.eq(W.polarFactor(90, null), 1, 'Wind unbekannt');
    T.eq(W.polarFactor(-90, 12), W.polarFactor(90, 12)); T.eq(W.polarFactor(270, 12), W.polarFactor(90, 12));
  });

  /* synthetische Windzelle in Cache legen (frisch, damit kein Netz) */
  const putWind = async (lat, lng, t0, n, fn) => {
    const c = W.cellFor('wind', lat, lng), speed = [], dir = [], gust = [];
    for (let i = 0; i < n; i++) { const w = fn(i); speed.push(w[0]); dir.push(w[1]); gust.push(w[2]); }
    await TP.db.put('wx', c.key, { ts: Date.now(), data: { t0, step: H, n, v: { speed, dir, gust } } });
    return c;
  };
  const noNet = async fn => {
    const prevS = TP.settings, prevF = TP.net.fetchJSON; let calls = 0;
    TP.settings = Object.assign({}, prevS, { offlineMode: true });
    TP.net.fetchJSON = async () => { calls++; throw new Error('kein Netz im Test'); };
    try { await fn(); } finally { TP.settings = prevS; TP.net.fetchJSON = prevF; }
    return calls;
  };

  T.test('weather: legAnalysis Kreuzen/Polare/tackAngle (offline)', async () => {
    if (!TP.db.db) return;
    const t0 = Math.floor(Date.now() / H) * H - 2 * H;
    const c = await putWind(-20.0, -20.0, t0, 30, () => [12, 0, 16]);   // Nordwind 12 kn
    try {
      const calls = await noNet(async () => {
        const now = new Date(), a = { lat: -20.03, lng: -20.0 }, b = { lat: -19.97, lng: -20.0 };
        const r = await W.legAnalysis([
          { a, b, course: 0, dist: 6, speed: 5, start: now, end: new Date(+now + H) },
          { a, b, course: 0, dist: 6, speed: 5, motor: true, start: now, end: new Date(+now + H) },
          { a, b, course: 50, dist: 6, speed: 5, start: now, end: new Date(+now + H) },
          { a, b, course: 90, dist: 6, start: now, end: new Date(+now + H) },
        ]);
        T.ok(r[0].upwind && r[0].tack, 'Kreuzschlag');
        T.close(r[0].tack.factor, 1.414, 1e-3); T.close(r[0].tack.extraNm, 6 * (Math.SQRT2 - 1), 0.01);
        T.close(r[0].tack.extraHours, 6 * (Math.SQRT2 - 1) / 5, 0.01); T.close(r[0].speedFactor, 0.78, 1e-3);
        T.close(r[0].estHours, 6 * Math.SQRT2 / (5 * 0.78), 0.01);
        T.eq(r[1].tack, null, 'Motor: kein Kreuzen'); T.eq(r[1].speedFactor, 1); T.close(r[1].estHours, 1.2, 1e-9);
        T.eq(r[2].upwind, false); T.eq(r[2].tack, null);
        T.eq(r[3].speedFactor, 1, 'halber Wind 12 kn'); T.eq(r[3].estHours, null, 'ohne speed');
        const txt = W.legText(r[0]).text;
        T.ok(txt.includes(TP.t('wx.tackExtra', { nm: TP.util.fmtNum(r[0].tack.extraNm, 1) })), 'legText nennt Kreuz-Umweg: ' + txt);
        T.ok(!W.legText(r[2]).text.includes('+'), 'kein Kreuzen-Text');
        const r55 = await W.legAnalysis([{ a, b, course: 50, dist: 6, speed: 5, start: now, end: now }], { tackAngle: 55 });
        T.eq(r55[0].upwind, true, 'tackAngle 55'); T.close(r55[0].tack.factor, Math.cos(50 * Math.PI / 180) / Math.cos(55 * Math.PI / 180), 1e-3);
      });
      T.eq(calls, 0, 'keine Netzanfrage');
    } finally { await TP.db.del('wx', c.key); }
  });

  T.test('weather: bestDeparture Ranking (synthetische Vorhersage, offline)', async () => {
    if (!TP.db.db) return;
    const t0 = Math.floor(Date.now() / H) * H - 2 * H, n = 48;
    // Phase A (0–11 h): Nordwind 30 kn, Böen 38 · Phase B (12–23 h): Westwind 12 kn (halber Wind) · Phase C: Nordwind 12 kn (Kreuzen)
    const wx = i => (i < 12 ? [30, 0, 38] : i < 24 ? [12, 270, 15] : [12, 0, 15]);
    const a = { lat: -30.05, lng: -40.0 }, m1 = { lat: -30.0, lng: -40.0 }, b = { lat: -29.95, lng: -40.0 };
    const cells = [];
    for (const p of [a, m1, b]) cells.push(await putWind(p.lat, p.lng, t0, n, wx));
    // 2 Schläge nach Norden (zusammen 6 sm)
    const legs = [{ a, b: m1, speed: 5 }, { a: m1, b, speed: 5 }];
    try {
      let res;
      const calls = await noNet(async () => {
        res = await W.bestDeparture(legs, { from: new Date(t0), to: new Date(t0 + 46 * H), speed: 5, avoidDark: false });
      });
      T.eq(calls, 0, 'keine Netzanfrage (nur Cache)');
      const o = res.options;
      T.ok(o.length > 20 && o.length < 47, 'Kandidaten am Vorhersageende verworfen: ' + o.length);
      T.eq(res.outOfRange, false); T.eq(res.best, o[0]); T.ok(res.ts > 0 && res.stale === false);
      for (let i = 1; i < o.length; i++) T.ok(o[i - 1].score >= o[i].score, 'sortiert');
      const ph = x => ((+x.dep - t0) / H);
      T.ok(ph(res.best) >= 12 && ph(res.best) < 23, 'beste Abfahrt in Phase B: ' + ph(res.best));
      T.eq(res.best.upwindShare, 0); T.eq(res.best.extraNm, 0); T.close(res.best.hours, 6 / 5, 0.02); T.ok(res.best.score >= 95);
      const A = o.find(x => ph(x) === 0), C = o.find(x => ph(x) === 30);
      T.ok(A.maxWind === 30 && A.maxGust === 38 && A.score < 50, 'Starkwind schlecht: ' + A.score);
      T.ok(A.reasons.some(s => s === TP.t('wx.r.windHigh', { v: '30' })), 'Grund Wind');
      T.close(C.upwindShare, 1, 1e-6); T.close(C.extraNm, 6 * (Math.SQRT2 - 1), 0.05);
      T.close(C.hours, 6 * Math.SQRT2 / (5 * 0.78), 0.05); T.ok(C.score < res.best.score && C.score > A.score, 'Kreuzen mittel');
      T.ok(C.reasons.length >= 2 && C.eta instanceof Date && typeof C.darkArrival === 'boolean' && typeof C.darkDeparture === 'boolean');
      T.ok(W.departureListHtml(res).includes('tp-wx-dep-score'));
      // Motor: kein Kreuzen, Dauer dist/speed
      const mot = await W.bestDeparture(legs, { from: new Date(t0 + 30 * H), to: new Date(t0 + 30 * H), speed: 6, motor: true, avoidDark: false });
      T.eq(mot.options.length, 1); T.eq(mot.best.upwindShare, 0); T.close(mot.best.hours, 1, 0.02);
      // außerhalb des Vorhersagezeitraums
      const far = await W.bestDeparture(legs, { from: new Date(t0 + 100 * H), to: new Date(t0 + 110 * H), speed: 5 });
      T.eq(far.outOfRange, true); T.eq(far.options.length, 0); T.eq(far.best, null);
      const none = await W.bestDeparture([], {}); T.eq(none.options.length, 0);
    } finally { for (const c of cells) await TP.db.del('wx', c.key); }
  });

  /* ---------- Online ---------- */
  T.test('weather online: bestDeparture Split → Hvar (48 h)', async () => {
    if (!window.TEST_ONLINE) return;
    const split = { lat: 43.503, lng: 16.437 }, mid = { lat: 43.30, lng: 16.45 }, hvar = { lat: 43.170, lng: 16.440 };
    const from = new Date(Math.ceil(Date.now() / H) * H);
    const res = await W.bestDeparture([{ a: split, b: mid, speed: 5 }, { a: mid, b: hvar, speed: 5 }],
      { from, to: new Date(+from + 48 * H), stepH: 2, speed: 5 });
    T.ok(res.options.length >= 20, 'Optionen ' + res.options.length); T.eq(res.outOfRange, false);
    for (let i = 1; i < res.options.length; i++) T.ok(res.options[i - 1].score >= res.options[i].score, 'sortiert');
    const b = res.best; T.ok(b.hours > 3 && b.hours < 12, 'Dauer ' + b.hours);
    T.ok(b.score >= 0 && b.score <= 100 && b.reasons.length > 0 && +b.eta > +b.dep);
  });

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
