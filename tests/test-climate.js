/* Tests für TP.climate (Klimawind, Passatrouting) */
(function () {
  if (!window.TP || !TP.climate) return;
  const T = window.TEST, C = TP.climate;

  T.test('climate: Klimawind – Passat, Westwinde, Monatsposition', async () => {
    T.ok(await C.load(), 'Daten geladen');
    const trade = C.windAt(15, -40, new Date(2026, 0, 15));
    T.ok(trade.dir > 30 && trade.dir < 100, 'Passat aus NO/O: ' + trade.dir.toFixed(0));
    T.ok(trade.speed > 10 && trade.steady > 0.85, 'beständig ' + trade.speed.toFixed(1) + ' kn / ' + trade.steady.toFixed(2));
    const west = C.windAt(45, -30, new Date(2026, 0, 15));
    T.ok(west.dir > 200 && west.dir < 300, 'Westwind: ' + west.dir.toFixed(0));
    const med = C.windAt(37.5, 25, new Date(2026, 7, 1));
    T.ok(med.dir > 320 || med.dir < 40, 'Meltemi aus Nord: ' + med.dir.toFixed(0));
    T.close(C._.monthPos(new Date(2026, 0, 16, 12)), 0, 0.05);
    T.ok(C._.monthPos(new Date(2026, 11, 31)) > 11.4, 'Jahresende');
    // Längengrad-Übergang (Datumsgrenze / Nullmeridian) ohne Sprung
    const a = C.windAt(0, 179.9, new Date(2026, 5, 1)), b = C.windAt(0, -179.9, new Date(2026, 5, 1));
    T.ok(Math.abs(a.speed - b.speed) < 1, 'Datumsgrenze');
  });

  T.test('climate: Fahrt mit Wind von achtern > am Wind, unbeständiger Wind = Mittel', () => {
    const w = { speed: 15, dir: 90, steady: 1 };
    T.ok(C._.speedOn(270, w, 45) > C._.speedOn(90, w, 45) * 1.5, 'raumschots schneller als gegenan');
    const vary = { speed: 15, dir: 90, steady: 0 };
    T.close(C._.speedOn(270, vary, 45), C._.speedOn(90, vary, 45), 1e-9, 'ohne Beständigkeit richtungsunabhängig');
  });

  T.test('climate (online): Las Palmas → Antigua im Dezember folgt dem Passat nach Süden', async () => {
    if (!window.TEST_ONLINE) return;
    const r = await C.route({ lat: 28.13, lng: -15.42 }, { lat: 17.0, lng: -61.76 }, { start: new Date(2026, 11, 1, 10), speed: 6 });
    T.ok(r.ok, r.message);
    // Breite bei 40° W: südlich der direkten Linie (dort ~23,6° N)
    let lat40 = null;
    for (let i = 1; i < r.path.length; i++) { const p = r.path[i - 1], q = r.path[i]; if (p.lng >= -40 && q.lng <= -40) lat40 = p.lat + (q.lat - p.lat) * (-40 - p.lng) / (q.lng - p.lng); }
    T.ok(lat40 != null && lat40 < 22, 'Breite bei 40° W: ' + (lat40 && lat40.toFixed(1)));
    T.ok(r.hours / 24 > 15 && r.hours / 24 < 30, 'Dauer ' + (r.hours / 24).toFixed(1) + ' Tage');
    T.ok(r.stats.upwindPct < 10, 'kaum am Wind');
    let bad = 0; for (let i = 1; i < r.path.length; i++) if (await TP.routing.legCrossesLand(r.path[i - 1], r.path[i]) === true) bad++;
    T.ok(bad <= 2, 'Abschnitte über Land (nur Hafenzufahrten): ' + bad);
  });
})();
