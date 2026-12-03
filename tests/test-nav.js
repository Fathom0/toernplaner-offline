'use strict';
(() => {
  const N = TP.nav;
  TEST.test('nav: Loxodrome Kiel → Bornholm (Distanz/Kurs plausibel)', () => {
    const r = N.rhumb({ lat: 54.5, lng: 10.3 }, { lat: 55.1, lng: 14.7 });
    TEST.close(r.dist, 156.5, 0.5, 'Distanz'); TEST.close(r.brg, 76.6, 1, 'Kurs');
  });
  TEST.test('nav: Kurs Nord/Ost/Süd/West', () => {
    const o = { lat: 50, lng: 10 };
    TEST.close(N.rhumb(o, { lat: 51, lng: 10 }).brg, 0, 1e-6); TEST.close(N.rhumb(o, { lat: 51, lng: 10 }).dist, 60, 0.05, '1° Breite = 60 sm');
    TEST.close(N.rhumb(o, { lat: 50, lng: 11 }).brg, 90, 1e-6); TEST.close(N.rhumb(o, { lat: 49, lng: 10 }).brg, 180, 1e-6); TEST.close(N.rhumb(o, { lat: 50, lng: 9 }).brg, 270, 1e-6);
  });
  TEST.test('nav: Datumsgrenze', () => { const r = N.rhumb({ lat: 0, lng: 179.5 }, { lat: 0, lng: -179.5 }); TEST.close(r.dist, 60, 0.1); TEST.close(r.brg, 90, 1e-6); });
  TEST.test('nav: rhumbDest ist Umkehrung von rhumb', () => {
    const a = { lat: 43.5, lng: 16.4 }, b = N.rhumbDest(a, 123, 37.5), r = N.rhumb(a, b);
    TEST.close(r.dist, 37.5, 1e-6); TEST.close(r.brg, 123, 1e-6);
  });
  TEST.test('nav: Großkreis ≤ Loxodrome', () => { const a = { lat: 50, lng: -5 }, b = { lat: 40, lng: -70 }; TEST.ok(N.gcDist(a, b) < N.rhumb(a, b).dist); });
  TEST.test('nav: angleDiff/twa/alongTrack', () => {
    TEST.eq(N.angleDiff(350, 10), 20); TEST.eq(N.twa(0, 30), 30); TEST.close(N.alongTrack(2, 90, 90), 2, 1e-9); TEST.close(N.alongTrack(2, 270, 90), -2, 1e-9);
  });
  const cases = [
    ["43°30,5' N 16°26,1' E", 43.508333, 16.435], ['43.508, 16.435', 43.508, 16.435], ['43,508 16,435', 43.508, 16.435],
    ['N 43 30.5 E 16 26.1', 43.508333, 16.435], ['42 49.6 S 16 56.4 W', -42.826667, -16.94], ['54 19 30 N 10 08 00 O', 54.325, 10.133333], ['-33.9 18.4', -33.9, 18.4],
  ];
  cases.forEach(([s, la, lo]) => TEST.test(`nav: parseCoord "${s}"`, () => { const r = N.parseCoord(s); TEST.ok(r, 'null'); TEST.close(r.lat, la, 1e-5); TEST.close(r.lng, lo, 1e-5); }));
  ['foo', '91 10', '43 30.5 16 26.1', ''].forEach(s => TEST.test(`nav: parseCoord lehnt "${s}" ab`, () => TEST.eq(N.parseCoord(s), null)));
  TEST.test('nav: fmtLatLng ↔ parseCoord', () => { const ll = { lat: 43.123456, lng: -8.654321 }; const r = N.parseCoord(N.fmtLatLng(ll)); TEST.close(r.lat, ll.lat, 1e-5); TEST.close(r.lng, ll.lng, 1e-5); });
  TEST.test('nav: Sonnenzeiten Hamburg Sommersonnenwende', () => {
    const t = N.sunTimes(new Date(2026, 5, 21, 12), 53.55, 10.0);
    // Sonnenaufgang ~02:49 UTC, Untergang ~19:53 UTC (21:53 MESZ)
    TEST.close(t.sunrise.getUTCHours() * 60 + t.sunrise.getUTCMinutes(), 2 * 60 + 49, 6, 'Aufgang');
    TEST.close(t.sunset.getUTCHours() * 60 + t.sunset.getUTCMinutes(), 19 * 60 + 53, 6, 'Untergang');
    TEST.ok(t.dawn < t.sunrise && t.dusk > t.sunset);
  });
  TEST.test('nav: Polartag liefert null und isDark=false im Sommer', () => {
    const t = N.sunTimes(new Date(2026, 5, 21, 12), 78, 15); TEST.eq(t.sunrise, null); TEST.eq(N.isDark(new Date(2026, 5, 21, 0), 78, 15), false);
  });
})();
