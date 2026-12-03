/* Törnplaner – Navigationsmathematik (rein, ohne DOM/Leaflet; wird in tests/ getestet). */
'use strict';
(function (TP) {
  const N = TP.nav = {};
  const R_NM = N.R_NM = 3440.065;          // Erdradius in Seemeilen
  const rad = N.rad = d => d * Math.PI / 180;
  const deg = N.deg = r => r * 180 / Math.PI;
  N.norm360 = d => ((d % 360) + 360) % 360;
  /** kleinster Winkel zwischen zwei Richtungen (0…180) */
  N.angleDiff = (a, b) => { const d = Math.abs(N.norm360(a) - N.norm360(b)); return d > 180 ? 360 - d : d; };

  /** Loxodrome: Distanz (sm) und rechtweisender Kurs (°) von a nach b ({lat,lng}) */
  N.rhumb = (a, b) => {
    const φ1 = rad(a.lat), φ2 = rad(b.lat), Δφ = φ2 - φ1;
    let Δλ = rad(b.lng - a.lng);
    if (Math.abs(Δλ) > Math.PI) Δλ = Δλ > 0 ? -(2 * Math.PI - Δλ) : 2 * Math.PI + Δλ;
    const Δψ = Math.log(Math.tan(Math.PI / 4 + φ2 / 2) / Math.tan(Math.PI / 4 + φ1 / 2));
    const q = Math.abs(Δψ) > 1e-12 ? Δφ / Δψ : Math.cos(φ1);
    return { dist: Math.sqrt(Δφ * Δφ + q * q * Δλ * Δλ) * R_NM, brg: N.norm360(deg(Math.atan2(Δλ, Δψ))) };
  };
  /** Zielpunkt auf Loxodrome: Start, Kurs (°), Distanz (sm) */
  N.rhumbDest = (a, brg, dist) => {
    const δ = dist / R_NM, φ1 = rad(a.lat), λ1 = rad(a.lng), θ = rad(brg);
    const Δφ = δ * Math.cos(θ); let φ2 = φ1 + Δφ;
    if (Math.abs(φ2) > Math.PI / 2) φ2 = φ2 > 0 ? Math.PI - φ2 : -Math.PI - φ2;
    const Δψ = Math.log(Math.tan(φ2 / 2 + Math.PI / 4) / Math.tan(φ1 / 2 + Math.PI / 4));
    const q = Math.abs(Δψ) > 10e-12 ? Δφ / Δψ : Math.cos(φ1);
    const λ2 = λ1 + δ * Math.sin(θ) / q;
    return { lat: deg(φ2), lng: ((deg(λ2) + 540) % 360) - 180 };
  };
  /** Großkreis-Distanz (sm) */
  N.gcDist = (a, b) => {
    const φ1 = rad(a.lat), φ2 = rad(b.lat), Δφ = φ2 - φ1, Δλ = rad(b.lng - a.lng);
    const h = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return 2 * R_NM * Math.asin(Math.min(1, Math.sqrt(h)));
  };
  /** Gesamtlänge einer Punktfolge (sm, Loxodrome) */
  N.pathLength = pts => { let s = 0; for (let i = 1; i < pts.length; i++) s += N.rhumb(pts[i - 1], pts[i]).dist; return s; };

  /**
   * Strömungs-/Windkomponente: liefert den Anteil eines Vektors (Richtung `toDir` = wohin er setzt) entlang des Kurses.
   * positiv = mitlaufend, negativ = gegenan
   */
  N.alongTrack = (speed, toDir, course) => speed * Math.cos(rad(toDir - course));
  /** Wahrer Windeinfallswinkel (0 = genau von vorn) aus Kurs und Windrichtung (woher der Wind kommt) */
  N.twa = (course, windFrom) => N.angleDiff(course, windFrom);

  /* ---------- Koordinaten ---------- */
  /** Parser: 43.5 16.4 | 43,5 16,4 | 43°30,5' N 16°26,1' E | N 43 30.5 E 16 26.1 | 43 30 30 N 16 26 06 E → {lat,lng}|null */
  N.parseCoord = input => {
    const s = String(input).trim().toUpperCase().replace(/(\d),(\d)/g, '$1.$2').replace(/[,;]/g, ' ').replace(/[°'′"″]/g, ' ').replace(/\s+/g, ' ').trim();
    const valid = (lat, lng) => (isFinite(lat) && isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null);
    let m = s.match(/^(-?\d+(?:\.\d+)?) (-?\d+(?:\.\d+)?)$/);
    if (m) return valid(+m[1], +m[2]);
    const P = '(\\d+(?:\\.\\d+)?)(?: (\\d+(?:\\.\\d+)?))?(?: (\\d+(?:\\.\\d+)?))?';
    m = s.match(new RegExp(`^([NS])? ?${P} ?([NS])? ([EWO])? ?${P} ?([EWO])?$`));
    if (!m) return null;
    const h1 = m[1] || m[5], h2 = m[6] || m[10];
    if (!h1 || !h2) return null;
    const dms = (d, mi, se) => +d + (+(mi || 0)) / 60 + (+(se || 0)) / 3600;
    let lat = dms(m[2], m[3], m[4]), lng = dms(m[7], m[8], m[9]);
    if (h1 === 'S') lat = -lat; if (h2 === 'W') lng = -lng;
    return valid(lat, lng);
  };
  const part = (v, pos, neg, w, dec) => {
    const h = v >= 0 ? pos : neg; v = Math.abs(v);
    let d = Math.floor(v), m = (v - d) * 60;
    if (Math.round(m * 1000) / 1000 >= 60) { d += 1; m = 0; }
    return `${String(d).padStart(w, '0')}°${m.toFixed(3).replace('.', dec).padStart(6, '0')}' ${h}`;
  };
  /** 43°30,500' N  016°26,100' E (Dezimaltrennzeichen je Sprache) */
  N.fmtLatLng = ll => {
    const dec = TP.i18n && TP.i18n.lang === 'en' ? '.' : ',';
    const lng = ((ll.lng + 540) % 360) - 180;
    return `${part(ll.lat, 'N', 'S', 2, dec)}  ${part(lng, 'E', 'W', 3, dec)}`;
  };

  /* ---------- Sonne (NOAA-Algorithmus) ---------- */
  /**
   * Sonnenauf-/-untergang und bürgerliche Dämmerung für das Datum (lokaler Kalendertag von `date`) am Ort.
   * Rückgabe: {sunrise, sunset, dawn, dusk} als Date oder null (Polartag/-nacht).
   */
  N.sunTimes = (date, lat, lng) => {
    const d0 = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
    const jd = d0.getTime() / 864e5 + 2440587.5;
    const n = Math.round(jd - 2451545.0 + 0.0008 - lng / 360);
    const Jstar = n - lng / 360;                            // mittlerer Sonnenmittag
    const M = N.norm360(357.5291 + 0.98560028 * Jstar);
    const C = 1.9148 * Math.sin(rad(M)) + 0.02 * Math.sin(rad(2 * M)) + 0.0003 * Math.sin(rad(3 * M));
    const λ = N.norm360(M + C + 180 + 102.9372);
    const Jtransit = 2451545.0 + Jstar + 0.0053 * Math.sin(rad(M)) - 0.0069 * Math.sin(rad(2 * λ));
    const δ = Math.asin(Math.sin(rad(λ)) * Math.sin(rad(23.4397)));
    const toDate = j => new Date((j - 2440587.5) * 864e5);
    const at = h0 => {
      const cosω = (Math.sin(rad(h0)) - Math.sin(rad(lat)) * Math.sin(δ)) / (Math.cos(rad(lat)) * Math.cos(δ));
      if (cosω < -1 || cosω > 1) return null;
      const ω = deg(Math.acos(cosω)) / 360;
      return [toDate(Jtransit - ω), toDate(Jtransit + ω)];
    };
    const s = at(-0.833), c = at(-6);
    return { sunrise: s && s[0], sunset: s && s[1], dawn: c && c[0], dusk: c && c[1], noon: toDate(Jtransit) };
  };
  /** true, wenn Zeitpunkt zwischen Sonnenuntergang und -aufgang liegt */
  N.isDark = (date, lat, lng) => {
    const t = N.sunTimes(date, lat, lng);
    if (!t.sunrise) { const summer = (lat > 0) === (date.getMonth() >= 3 && date.getMonth() <= 8); return !summer; }
    return date < t.sunrise || date > t.sunset;
  };
})(window.TP);
