/* Törnplaner – Törn-Tab: Route auf der Karte, Etappenliste, Wegpunkt-Dialoge, Land-Umfahrung, Wetter je Schlag,
 * Gezeiten, Ausweichhäfen, Druckansicht mit Kartenbildern, GPX. */
'use strict';
(function (TP) {
  const { $, esc, uid, toast, fmtNum, fmtDur, fmtTime, fmtDate, fmtDeg, fmtMoney, pad } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app, map = A.map;
  const STAGE_COLORS = ['#f0a020', '#ff5a5f', '#38d39f', '#b18cff', '#4fc3f7', '#ffd54f'];
  A.STAGE_COLORS = STAGE_COLORS;
  const nm = v => `${fmtNum(v)} ${TP.t('unit.nm')}`;
  const isUser = w => !w.auto;

  /** Anzeigenummer = Position unter den nicht-automatischen Wegpunkten */
  const userNumbers = t => { let n = 0; return t.waypoints.map(w => (w.auto ? null : ++n)); };
  /** Paare aufeinanderfolgender Nutzer-Wegpunkte [i, j] */
  const userPairs = t => { const w = t.waypoints, out = []; let last = -1; w.forEach((p, i) => { if (!p.auto) { if (last >= 0) out.push([last, i]); last = i; } }); return out; };

  /* ======================= Wetteranalyse (async, im Speicher) ======================= */
  let wx = { key: null, legs: [], loading: false, error: null };
  const boatOf = t => ({ ...St.newBoat(), ...(t.boat || {}) });
  const wxKey = (t, c) => t.id + '|' + boatOf(t).tackAngle + '|' + c.legs.map(l => l && `${l.start.getTime()}:${l.dist.toFixed(2)}:${l.speed}:${l.motor ? 1 : 0}`).join(',');
  /** Zeiten ohne Zuschläge (Kreuzen/Schleusen) – Grundlage für Wetterabfrage, damit sich Zuschläge und Wetter nicht gegenseitig verschieben */
  const baseTrip = t => { const h = St.legAdjust; St.legAdjust = null; try { return St.computeTrip(t); } finally { St.legAdjust = h; } };
  const loadWx = TP.util.debounce(async () => {
    const t = St.active(); if (!t || !TP.wx || !TP.wx.legAnalysis) return;
    const c = baseTrip(t); if (!c.legs.length) return;
    const key = wxKey(t, c); if (key === wx.key && !wx.error) return;
    const first = c.stages[0] && c.stages[0].etd, last = c.stages.length && c.stages[c.stages.length - 1].eta;
    const now = Date.now();
    if (!first || last < now - 6 * 3600e3 || first > now + 16 * 864e5) { wx = { key, legs: [], loading: false, outOfRange: true }; renderTripTab(); return; }
    wx = { key, legs: [], loading: true }; renderTripTab();
    try {
      const input = c.legs.map((l, k) => ({ a: t.waypoints[k], b: t.waypoints[k + 1], course: l.brg, dist: l.dist, start: l.start, end: l.end, speed: l.speed, motor: l.motor }));
      const res = await TP.wx.legAnalysis(input, { tackAngle: +boatOf(t).tackAngle || 45 });
      // Ergebnis gehört zu genau diesem Wegpunkt-Stand (für den Zeit-Zuschlag beim Kreuzen)
      if (wx.key === key) { wx = { key, tripId: t.id, sig: wpSig(t), legs: res || [], loading: false }; renderRoute(); renderTripTab(); TP.emit('plan:times'); }
    } catch (e) { if (wx.key === key) { wx = { key, legs: [], loading: false, error: e.message }; renderTripTab(); } }
  }, 900);
  const wpSig = t => t.waypoints.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
  A.wxLegs = () => wx.legs;

  /* ======================= Zuschläge je Schlag: Kreuzen + Schleusen ======================= */
  St.legAdjust = (t, k, leg) => {
    if (t.id !== S.activeId) return null;
    const notes = []; let factor = 1, extraMin = 0;
    // Kreuzen: Mehrweg auf Am-Wind-Schlägen (nur unter Segeln, nur wenn die Wetteranalyse zu diesem Wegpunkt-Stand passt)
    const sig = (wx.tripId === t.id && wx.sig) ? wx.sig : null;
    const r = sig && sig === wpSig(t) ? wx.legs[k] : null;
    if (r && r.tack && r.tack.factor > 1.001 && !leg.motor) { factor = r.tack.factor; notes.push({ type: 'tack', extraNm: leg.dist * (factor - 1) }); }
    // Strömung: Fahrt über Grund = Fahrt durchs Wasser + Stromkomponente längs Kurs (Modellwert zur Schlagmitte)
    const cf = currentFactor(r, leg);
    if (cf) { const before = leg.hours * factor; factor *= cf.factor; notes.push({ type: 'current', along: cf.along, deltaMin: Math.round((leg.hours * factor - before) * 60) }); }
    // Schleusen und zu öffnende Brücken: Durchfahrtszeit + Wartezeit laut Öffnungszeiten (in Fahrtrichtung nacheinander)
    const hz = A.hz && A.hz.result && A.hz.sig === wpSig(t) ? A.hz.result : null;
    if (hz && TP.hazards) {
      const a = t.waypoints[k];
      const stops = (hz.locks || []).filter(l => l.legIndex === k).map(l => ({ kind: 'lock', x: l }))
        .concat(TP.hazards.bridgeWait ? (hz.issues || []).filter(x => x.type === 'bridge' && x.legIndex === k && x.severity !== 'block' && x.data && x.data.mustOpen).map(x => ({ kind: 'bridge', x })) : [])
        .map(o => Object.assign(o, { dA: TP.nav.rhumb(a, o.x).dist })).sort((p, q) => p.dA - q.dA);
      stops.forEach(({ kind, x, dA }) => {
        const frac = leg.dist > 0 ? Math.min(1, dA / leg.dist) : 0;
        const arr = new Date(+leg.start + leg.hours * factor * frac * 3600e3 + extraMin * 60e3);
        if (kind === 'lock') {
          let wait = { waitMin: 0 }; try { wait = TP.hazards.lockWait(x, arr) || wait; } catch { }
          const pass = +x.passMin || 30, wm = isFinite(+wait.waitMin) ? +wait.waitMin || 0 : 0;
          extraMin += pass + wm;
          notes.push({ type: 'lock', name: x.name, passMin: pass, waitMin: wm, opensAt: wait.opensAt, unknown: wait.unknown, closed: wait.closed });
        } else {
          let w = null; try { w = TP.hazards.bridgeWait(x, arr); } catch { }
          if (!w) return;
          const wm = isFinite(+w.waitMin) ? +w.waitMin || 0 : 0;
          extraMin += w.passMin + wm;
          notes.push({ type: 'bridge', name: x.title, passMin: w.passMin, waitMin: wm, opensAt: w.opensAt, unknown: w.unknown, closed: w.closed });
        }
      });
    }
    // Flache Stellen: Wasserstand (Gezeiten) zur Durchfahrtszeit, ggf. auf genug Wasser warten
    if (hz && A.tideCheck) {
      (hz.issues || []).filter(x => x.type === 'depth' && x.legIndex === k).forEach(x => {
        const dA = TP.nav.rhumb(t.waypoints[k], x).dist, frac = leg.dist > 0 ? Math.min(1, dA / leg.dist) : 0;
        const arr = new Date(+leg.start + leg.hours * factor * frac * 3600e3 + extraMin * 60e3);
        const r = A.tideCheck(x, arr); if (!r || r.outOfRange) return;
        if (r.waitMin) extraMin += r.waitMin;
        notes.push(Object.assign({ type: 'tide', id: x.id, arr }, r));
      });
    }
    return Math.abs(factor - 1) > 1e-3 || extraMin > 0 ? { factor, extraMin, notes } : null;
  };
  /** Zeitfaktor durch Strom längs Kurs → {factor, along} | null (abgeschaltet, kein Strom, < 0,1 kn) */
  function currentFactor(r, leg) {
    if (S.settings.currentEta === false || !r || !r.current || !(leg.speed > 0)) return null;
    const along = +r.current.along; if (!isFinite(along) || Math.abs(along) < 0.1) return null;
    const sog = Math.max(leg.speed * 0.25, leg.speed + along);   // gegen sehr starken Strom: höchstens Faktor 4
    return { factor: leg.speed / sog, along };
  }
  A.currentFactor = currentFactor;

  const upwindAngle = () => S.settings.upwindAngle || 45;
  const isUpwind = r => r && r.wind && r.twa != null && r.twa < upwindAngle();

  /* ======================= Karte: Route ======================= */
  let legLines = [];
  A.landLegs = new Set();  // "idA>idB" – Strecke über Land ohne Umfahrung

  function wpIcon(t, i, num) {
    const w = t.waypoints[i], n = t.waypoints.length;
    if (w.auto) return L.divIcon({ className: '', html: '<div class="wp-auto"></div>', iconSize: [12, 12], iconAnchor: [6, 6] });
    const cls = i === 0 ? 'start' : w.stop || i === n - 1 ? 'stop' : '';
    const sz = cls === 'stop' ? 28 : 22;
    const badge = +w.pause > 0 ? '<span class="wp-badge">☕</span>' : '';
    return L.divIcon({ className: '', html: `<div class="wp-icon ${cls}">${num}${badge}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] });
  }

  function renderRoute() {
    A.routeLayer.clearLayers(); A.extraLayer.clearLayers(); legLines = [];
    const t = St.active(); if (!t) return;
    const w = t.waypoints, c = St.computeTrip(t), nums = userNumbers(t);
    c.legs.forEach((lg, i) => {
      const col = STAGE_COLORS[lg.stage % STAGE_COLORS.length];
      const land = A.landLegs.has(w[i].id + '>' + w[i + 1].id);
      const halo = L.polyline([w[i], w[i + 1]], { color: '#0b1a30', weight: 7, opacity: .4, interactive: false }).addTo(A.routeLayer);
      const line = L.polyline([w[i], w[i + 1]], { color: land ? '#e53935' : col, weight: land ? 5 : 4, dashArray: land ? '4 8' : lg.motor ? '10 7' : null, className: 'leg-line', bubblingMouseEvents: false }).addTo(A.routeLayer);
      const r = wx.legs[i];
      let tip = `${nm(lg.dist)} · ${fmtDeg(lg.brg)} · ${fmtDur(lg.hours)}`;
      if (r && r.wind) tip += ` · ${TP.t('wx.wind')} ${fmtNum(r.wind.speed, 0)} kn ${fmtDeg(r.wind.dir)}`;
      if (land) tip += ` · ⚠ ${TP.t('route.overLand')}`;
      line.bindTooltip(tip, { sticky: true, className: 'leg-tip' });
      line.on('click', e => { L.DomEvent.stop(e); if (S.mode === 'route') insertWaypoint(i + 1, e.latlng); });
      if (isUpwind(r)) L.polyline([w[i], w[i + 1]], { color: '#e53935', weight: 10, opacity: .28, interactive: false }).addTo(A.extraLayer);
      legLines.push([halo, line]);
    });
    w.forEach((p, i) => {
      const m = L.marker(p, { icon: wpIcon(t, i, nums[i]), draggable: true, zIndexOffset: p.auto ? 500 : 1000, autoPan: true }).addTo(A.routeLayer);
      if (!p.auto) m.bindTooltip(esc(p.name || `WP ${nums[i]}`), { direction: 'top', offset: [0, -12] });
      m.on('drag', e => {
        const ll = e.target.getLatLng(); p.lat = ll.lat; p.lng = ll.lng;
        if (legLines[i - 1]) legLines[i - 1].forEach(l => l.setLatLngs([w[i - 1], p]));
        if (legLines[i]) legLines[i].forEach(l => l.setLatLngs([p, w[i + 1]]));
      });
      m.on('dragend', () => {
        p.lat = +p.lat.toFixed(6); p.lng = +p.lng.toFixed(6); A.changed();
        if (!p.auto && S.settings.autoRoute !== false) { const id = p.id; autoRouteAround(id); }
      });
      m.on('click', () => openWaypointPopup(i));
    });
    // Ausweichhäfen
    c.stages.forEach((s, si) => s.alternatives.forEach(alt => {
      L.polyline([w[s.from], alt], { color: '#9aa7b8', weight: 2, dashArray: '3 6', interactive: false }).addTo(A.extraLayer);
      L.marker(alt, { icon: L.divIcon({ className: '', html: '<div class="alt-icon">⇢</div>', iconSize: [20, 20], iconAnchor: [10, 10] }) }).addTo(A.extraLayer)
        .bindTooltip(`${TP.t('alt.title')} ${TP.t('trip.day')} ${si + 1}: ${esc(alt.name || '')} · ${nm(alt.dist)}`, { direction: 'top' });
    }));
  }
  A.renderRoute = renderRoute;

  function openWaypointPopup(i) {
    const t = St.active(), p = t.waypoints[i], num = userNumbers(t)[i];
    const html = `<h4>${p.auto ? TP.t('wp.auto') : `${num}. ${esc(p.name || TP.t('wp.waypoint'))}`}</h4><div class="pp-coord">${TP.nav.fmtLatLng(p)}</div>
      ${p.notes ? `<div class="pp-notes">${esc(p.notes)}</div>` : ''}
      <div class="btns">${p.auto ? `<button class="btn sm" data-a="keep">${TP.t('wp.makeUser')}</button>` : `<button class="btn sm" data-a="edit">${TP.t('act.edit')}</button>
      <button class="btn sm" data-a="stop">${p.stop ? TP.t('wp.noStop') : TP.t('wp.stop')}</button>
      ${p.stop || i === t.waypoints.length - 1 ? `<button class="btn sm" data-a="alt">+ ${TP.t('alt.title')}</button>` : ''}`}
      <button class="btn sm danger" data-a="del">${TP.t('act.delete')}</button></div>`;
    const pop = L.popup({ offset: [0, -8] }).setLatLng(p).setContent(html).openOn(map);
    pop.getElement().addEventListener('click', e => {
      const a = e.target.dataset.a; if (!a) return;
      map.closePopup();
      if (a === 'edit') editWaypoint(i);
      if (a === 'keep') { p.auto = false; A.changed(); }
      if (a === 'stop') { p.stop = !p.stop; A.changed(); }
      if (a === 'alt') startAltPick(p.id);
      if (a === 'del') { t.waypoints.splice(i, 1); A.changed(); }
    });
  }

  /* ======================= Wegpunkte ändern ======================= */
  A.addWaypoint = (ll, extra = {}) => {
    let t = St.active(); if (!t) { t = St.newTrip(); S.trips.push(t); A.setActive(t.id); }
    const wp = St.newWaypoint(ll, extra);
    t.waypoints.push(wp); A.changed();
    const prev = [...t.waypoints].reverse().find(w => !w.auto && w.id !== wp.id);
    if (prev && S.settings.autoRoute !== false) autoRouteSegment(prev.id, wp.id);
    return wp;
  };
  A.addPlaceToRoute = p => {
    const stop = ['marina', 'anchorage', 'mooring'].includes(p.kind);
    A.addWaypoint({ lat: p.lat, lng: p.lng }, { name: TP.osm.displayName(p), stop, osmId: p.id });
    toast(TP.t('msg.addedToRoute', { name: TP.osm.displayName(p) }));
  };
  function insertWaypoint(idx, ll) {
    const t = St.active();
    t.waypoints.splice(idx, 0, St.newWaypoint(ll)); A.changed();
  }

  A.registerMode('route', {
    banner: () => TP.t('route.banner'),
    enter() { if (!St.active()) { const t = St.newTrip(); S.trips.push(t); A.setActive(t.id); } },
    click(e) { A.addWaypoint(e.latlng.wrap()); },
    key(e) {
      if (e.key === 'Backspace' || e.key === 'Delete') {
        const t = St.active(); if (!t || !t.waypoints.length) return;
        // letzten Nutzerpunkt samt davor eingefügter Umfahrungspunkte entfernen
        t.waypoints.pop(); while (t.waypoints.length && t.waypoints[t.waypoints.length - 1].auto) t.waypoints.pop();
        A.changed();
      }
    },
  });

  /* ======================= Land-Umfahrung ======================= */
  let routingQueue = Promise.resolve();
  /** Strecke zwischen zwei Nutzer-Wegpunkten (per ID) prüfen und ggf. umfahren. force: auch ohne Landberührung neu berechnen */
  function autoRouteSegment(idA, idB, force = false, extra = {}) {
    routingQueue = routingQueue.then(() => doRoute(idA, idB, force, extra)).catch(e => console.error(e));
    return routingQueue;
  }
  /** Für die Revierprüfung: Abschnitt neu routen und dabei Punkte meiden (zu niedrige Brücke, gesperrte Wasserstraße …) */
  A.rerouteSegment = (idA, idB, avoid) => autoRouteSegment(idA, idB, true, { avoid });
  A.userPairs = userPairs;
  async function doRoute(idA, idB, force, extra = {}) {
    if (!TP.routing) return;
    const t = St.active(); if (!t) return;
    const ia = t.waypoints.findIndex(w => w.id === idA), ib = t.waypoints.findIndex(w => w.id === idB);
    if (ia < 0 || ib < 0 || ib <= ia) return;
    const a = t.waypoints[ia], b = t.waypoints[ib];
    const hadAutos = ib - ia > 1;
    if (extra.climate) return doClimateRoute(t, ia, ib, extra.forecast);
    const crosses = await TP.routing.legCrossesLand(a, b);
    if (crosses === null) { toast(TP.t('route.noData')); return; }
    if (!crosses && !force) {
      if (hadAutos) { t.waypoints.splice(ia + 1, ib - ia - 1); A.landLegs.delete(idA + '>' + idB); A.changed(); }
      else if (A.landLegs.delete(idA + '>' + idB)) renderRoute();
      return;
    }
    const busy = A.busy(TP.t('route.computing'));
    let res;
    try { res = await TP.routing.route(a, b, { boat: boatOf(t), clearanceNm: +boatOf(t).coastNm || undefined, avoid: extra.avoid || [], signal: busy.signal, onProgress: (f, txt) => busy.update(`${TP.t('route.computing')} ${Math.round(f * 100)} %${txt ? ' · ' + txt : ''}`) }); }
    catch (e) { res = { ok: false, code: 'error', message: e.message }; }
    finally { busy.done(); }
    const t2 = St.active(); if (!t2 || t2.id !== t.id) return;
    const ja = t2.waypoints.findIndex(w => w.id === idA), jb = t2.waypoints.findIndex(w => w.id === idB);
    if (ja < 0 || jb < 0) return;
    if (res.ok) {
      const inner = res.path.slice(1, -1).map(p => St.newWaypoint(p, { auto: true }));
      t2.waypoints.splice(ja + 1, jb - ja - 1, ...inner);
      delete t2.waypoints[ja + 1 + inner.length].clim;
      A.landLegs.delete(idA + '>' + idB);
      A.changed();
      toast(TP.t('route.found', { n: inner.length, d: fmtNum(res.dist) }));
    } else if (res.code === 'too-far' && TP.climate && !extra.avoid) {
      // länger als das Küstenrouting erlaubt → Überfahrt mit Klimawind routen
      return doClimateRoute(t2, ja, jb);
    } else if (res.code !== 'aborted' && extra.avoid && extra.avoid.length) {
      // Umfahrung von Hindernissen gescheitert: bisherige Route behalten, Hindernisse bleiben markiert
      A.dialog({ title: TP.t('hzui.noDetourTitle'), cancel: null, body: `<p>${TP.t('hzui.noDetour')}</p><p class="small muted">${esc(res.message || '')}</p>` });
    } else if (res.code !== 'aborted') {
      if (hadAutos) t2.waypoints.splice(ja + 1, jb - ja - 1);
      A.landLegs.add(idA + '>' + idB);
      A.changed();
      A.dialog({ title: TP.t('route.failTitle'), cancel: null, body: `<p>${esc(res.message || TP.t('route.fail'))}</p><p class="small muted">${TP.t('route.failHint')}</p>` });
    }
  }
  /** Lange Überfahrt: schnellste Route nach mittlerem Monatswind (Passat), ab geplanter Abfahrtszeit des Schlags */
  async function doClimateRoute(t, ia, ib, forecast = false) {
    if (!TP.climate || (forecast && !TP.wxroute)) return;
    const idA = t.waypoints[ia].id, idB = t.waypoints[ib].id;
    const c = baseTrip(t), leg = c.legs[ia];
    const label = TP.t(forecast ? 'wxr.computing' : 'clim.computing');
    const busy = A.busy(label);
    let res;
    try {
      res = await (forecast ? TP.wxroute : TP.climate).route(t.waypoints[ia], t.waypoints[ib], {
        start: leg && leg.start, speed: (leg && leg.speed) || t.speed || 6, tackAngle: +boatOf(t).tackAngle || 45, clearanceNm: +boatOf(t).coastNm || undefined,
        currents: S.settings.currentEta !== false,
        signal: busy.signal, onProgress: (f, txt) => busy.update(`${label} ${Math.round(f * 100)} %${txt ? ' · ' + txt : ''}`),
      });
    } catch (e) { res = { ok: false, code: 'error', message: e.message }; }
    finally { busy.done(); }
    const t2 = St.active(); if (!t2 || t2.id !== t.id) return;
    const ja = t2.waypoints.findIndex(w => w.id === idA), jb = t2.waypoints.findIndex(w => w.id === idB);
    if (ja < 0 || jb < 0) return;
    if (!res.ok) { if (res.code !== 'aborted') A.dialog({ title: TP.t('route.failTitle'), cancel: null, body: `<p>${esc(res.message || TP.t('route.fail'))}</p>` }); return; }
    const inner = res.path.slice(1, -1).map(p => St.newWaypoint(p, { auto: true }));
    t2.waypoints.splice(ja + 1, jb - ja - 1, ...inner);
    const days = h => fmtNum(h / 24, 1);
    t2.waypoints[ja + 1 + inner.length].clim = {
      month: leg && leg.start ? new Date(leg.start).getMonth() : new Date().getMonth(),
      days: +(res.hours / 24).toFixed(1), directDays: +(res.direct.hours / 24).toFixed(1),
      wind: +res.stats.avgWind.toFixed(1), up: Math.round(res.stats.upwindPct),
      cur: +(res.stats.avgCurrent || 0).toFixed(2),
    };
    if (res.forecast) Object.assign(t2.waypoints[ja + 1 + inner.length].clim, { fc: true, fcPct: res.forecastPct, at: Date.now() });
    A.landLegs.delete(idA + '>' + idB);
    A.changed();
    toast(TP.t(res.forecast ? 'wxr.found' : 'clim.found', { d: fmtNum(res.dist, 0), days: days(res.hours), h: fmtDur(res.hours), direct: days(res.direct.hours), directH: fmtDur(res.direct.hours), pct: res.forecastPct }));
  }
  A.climateRoute = (idA, idB) => autoRouteSegment(idA, idB, true, { climate: true });
  A.forecastRoute = (idA, idB) => autoRouteSegment(idA, idB, true, { climate: true, forecast: true });

  function autoRouteAround(id) {
    const t = St.active(); if (!t) return;
    const users = t.waypoints.filter(isUser), k = users.findIndex(w => w.id === id);
    if (k > 0) autoRouteSegment(users[k - 1].id, id);
    if (k >= 0 && k < users.length - 1) autoRouteSegment(id, users[k + 1].id);
  }
  async function checkWholeRoute() {
    const t = St.active(); if (!t) return;
    const ids = t.waypoints.filter(isUser).map(w => w.id);
    for (let k = 0; k < ids.length - 1; k++) await autoRouteSegment(ids[k], ids[k + 1]);
    toast(A.landLegs.size ? TP.t('route.checkedWarn', { n: A.landLegs.size }) : TP.t('route.checkedOk'));
  }

  /* ======================= Ausweichhäfen ======================= */
  let altFor = null;
  function startAltPick(wpId) { altFor = wpId; A.setMode('alt'); }
  A.registerMode('alt', {
    banner: () => TP.t('alt.banner'),
    click(e) { addAlternative(altFor, { lat: e.latlng.lat, lng: e.latlng.lng, name: '' }); },
    exit() { altFor = null; },
  });
  A.altPick = place => altFor && addAlternative(altFor, place);
  function addAlternative(wpId, place) {
    const t = St.active(); const w = t && t.waypoints.find(x => x.id === wpId); if (!w) return;
    (w.alternatives = w.alternatives || []).push({ id: uid(), name: (TP.osm && place.kind ? TP.osm.displayName(place) : place.name) || '', lat: +(+place.lat).toFixed(6), lng: +(+place.lng).toFixed(6) });
    A.setMode(null); A.changed(); toast(TP.t('alt.added'));
  }
  /** Von außen (Orte-Info): Ort als Ausweichhafen einer Etappe wählen */
  A.addAsAlternative = async place => {
    const t = St.active(); if (!t) return toast(TP.t('trip.none'));
    const c = St.computeTrip(t); if (!c.stages.length) return toast(TP.t('alt.noStages'));
    const opts = c.stages.map((s, si) => `<option value="${t.waypoints[s.to].id}">${TP.t('trip.day')} ${si + 1}: ${esc(t.waypoints[s.to].name || 'WP')}</option>`).join('');
    const d = await A.dialog({ title: TP.t('alt.title'), ok: TP.t('act.add'), body: `<label class="fld">${TP.t('alt.forStage')}<select name="wp">${opts}</select></label>` });
    if (d) addAlternative(d.wp, place);
  };

  /* ======================= Dialoge ======================= */
  async function editWaypoint(i) {
    const t = St.active(), p = t.waypoints[i], num = userNumbers(t)[i];
    const d = await A.dialog({
      title: `${TP.t('wp.waypoint')} ${num || ''}`, ok: TP.t('act.save'),
      body: `<label class="fld">${TP.t('f.name')}<input type="text" name="name" value="${esc(p.name)}"></label>
        <label class="fld">${TP.t('f.position')}<input type="text" name="coord" value="${esc(TP.nav.fmtLatLng(p))}"></label>
        <div class="checks"><label><input type="checkbox" name="stop" ${p.stop ? 'checked' : ''}> ${TP.t('wp.stopLong')}</label></div>
        <div class="grid2"><label class="fld">${TP.t('wp.stay')}<input type="number" name="stay" min="0" max="30" value="${+p.stay || 0}"></label>
        <label class="fld">${TP.t('wp.pause')}<input type="number" name="pause" min="0" max="1440" step="15" value="${+p.pause || 0}"></label>
        <label class="fld">${TP.t('wp.cost')} (${esc(t.currency || '€')})<input type="number" name="cost" min="0" step="1" value="${+p.cost || 0}"></label>
        <label class="fld">${TP.t('wp.speed')}<input type="number" name="speed" min="0" max="40" step="0.5" value="${p.speed || ''}" placeholder="${t.speed}"></label></div>
        <div class="checks"><label><input type="checkbox" name="motor" ${p.motor ? 'checked' : ''}> ${TP.t('wp.motor')}</label></div>
        <label class="fld">${TP.t('f.notes')}<textarea name="notes">${esc(p.notes || '')}</textarea></label>`,
    });
    if (!d) return;
    const ll = TP.nav.parseCoord(d.coord);
    Object.assign(p, { name: d.name.trim(), stop: d.stop, stay: Math.max(0, +d.stay || 0), pause: Math.max(0, +d.pause || 0), cost: Math.max(0, +d.cost || 0), speed: +d.speed > 0 ? +d.speed : null, motor: d.motor, notes: d.notes });
    const moved = ll && (Math.abs(ll.lat - p.lat) > 1e-6 || Math.abs(ll.lng - p.lng) > 1e-6);
    if (ll) { p.lat = ll.lat; p.lng = ll.lng; }
    A.changed();
    if (moved && S.settings.autoRoute !== false) autoRouteAround(p.id);
  }
  async function editPause(i) {
    const t = St.active(), p = t.waypoints[i];
    const d = await A.dialog({ title: TP.t('wp.pauseTitle'), ok: TP.t('act.save'), body: `<label class="fld">${TP.t('wp.pause')}<input type="number" name="pause" min="0" max="1440" step="15" value="${+p.pause || 60}"></label><p class="small muted">${TP.t('wp.pauseHint')}</p>` });
    if (d) { p.pause = Math.max(0, +d.pause || 0); A.changed(); }
  }

  /* ======================= Törn-Tab ======================= */
  function renderTripTab() {
    const el = $('#tab-trip'), t = St.active();
    if (!t) { el.innerHTML = `<div class="empty"><p>${TP.t('trip.none')}</p><button class="btn primary" data-a="new">+ ${TP.t('trip.create')}</button></div>`; return; }
    const c = St.computeTrip(t), w = t.waypoints;
    let list = '';
    if (!w.length) list = `<div class="empty">${TP.t('trip.emptyHint')}</div>`;
    else if (c.stages.length === 0) list = rowsHtml(t, c, 0, 0) + `<p class="muted small">${TP.t('trip.addMore')}</p>`;
    else c.stages.forEach((s, si) => {
      const warns = [];
      if (s.darkDeparture) warns.push(`🌙 ${TP.t('sun.darkDep', { t: fmtTime(s.sun.start.sunrise) })}`);
      if (s.darkArrival) warns.push(`🌙 ${TP.t('sun.darkArr', { t: fmtTime(s.sun.end.sunset) })}`);
      const upLegs = []; for (let k = s.from; k < s.to; k++) if (isUpwind(wx.legs[k])) upLegs.push(k);
      if (upLegs.length) warns.push(`⛵ ${TP.t('wx.upwindStage', { n: upLegs.length })}`);
      let tackNm = 0, lockMin = 0, nLocks = 0, tideMin = 0, brMin = 0, nBr = 0, curMin = 0;
      for (let k = s.from; k < s.to; k++) (c.legs[k] && c.legs[k].notes || []).forEach(n => { if (n.type === 'tack') tackNm += n.extraNm; if (n.type === 'lock') { lockMin += n.passMin + n.waitMin; nLocks++; } if (n.type === 'tide') tideMin += n.waitMin || 0; if (n.type === 'bridge') { brMin += n.passMin + n.waitMin; nBr++; } if (n.type === 'current') curMin += n.deltaMin; });
      if (tackNm >= 0.1) warns.push(`↯ ${TP.t('dep.tackStage', { nm: fmtNum(tackNm) })}`);
      if (nLocks) warns.push(`🔒 ${TP.t('hzui.locksStage', { n: nLocks, t: fmtDur(lockMin / 60) })}`);
      if (Math.abs(curMin) >= 10) warns.push(`≋ ${TP.t(curMin > 0 ? 'cur.stageLoss' : 'cur.stageGain', { t: fmtDur(Math.abs(curMin) / 60) })}`);
      if (nBr) warns.push(`🌉 ${TP.t('hzui.bridgesStage', { n: nBr, t: fmtDur(brMin / 60) })}`);
      if (tideMin) warns.push(`〰 ${TP.t('hzui.tideStage', { t: fmtDur(tideMin / 60) })}`);
      if (A.hazardWarnings) warns.push(...A.hazardWarnings(t, s.from, s.to, c));
      for (let k = s.from; k < s.to; k++) if (A.landLegs.has(w[k].id + '>' + w[k + 1].id)) { warns.push(`⚠ ${TP.t('route.overLand')}`); break; }
      const sun = s.sun.end.sunset ? `☀ ${fmtTime(s.sun.start.sunrise)} – ${fmtTime(s.sun.end.sunset)}` : '';
      list += `<div class="stage-head" style="border-left:6px solid ${STAGE_COLORS[si % STAGE_COLORS.length]}"><span>${TP.t('trip.day')} ${si + 1} · ${fmtDate(s.etd)}</span>
        <small>${nm(s.dist)} · ${fmtDur(s.hours)} · ${fmtTime(s.etd)}–${fmtTime(s.eta)}</small></div>
        <div class="stage-body">
          <div class="stage-opts"><label>${TP.t('wp.speedShort')} <input type="number" class="mini" data-f="speed" data-i="${s.from}" min="0" step="0.5" value="${w[s.from].speed || ''}" placeholder="${t.speed}"> kn</label>
            <label><input type="checkbox" data-f="motor" data-i="${s.from}" ${w[s.from].motor ? 'checked' : ''}> ${TP.t('wp.motorShort')}</label>
            <span class="muted small">${sun}</span>
            ${TP.wx && TP.wx.tides ? `<button class="btn sm" data-a="tides" data-s="${si}">≈ ${TP.t('tide.btn')}</button>` : ''}
            ${TP.wx && TP.wx.bestDeparture ? `<button class="btn sm" data-a="bestDep" data-s="${si}">🕑 ${TP.t('dep.best')}</button>` : ''}
            ${si > 0 && w[s.from].etd ? `<span class="small dep-fixed">📌 ${TP.t('dep.fixed', { t: fmtTime(new Date(w[s.from].etd)) })} <button class="icon-btn" data-a="unfixDep" data-i="${s.from}" title="${TP.t('dep.unfix')}">✕</button></span>` : ''}</div>
          ${warns.length ? `<div class="warn">${warns.join('<br>')}</div>` : ''}
          ${rowsHtml(t, c, s.from, s.to)}
          ${s.alternatives.length ? `<div class="alts">${s.alternatives.map(a => `<div class="alt-row">⇢ ${TP.t('alt.title')}: <b>${esc(a.name || TP.nav.fmtLatLng(a))}</b> · ${nm(a.dist)} · ${fmtDeg(a.brg)} · ${fmtDur(a.hours)} <button class="icon-btn" data-a="delAlt" data-wp="${w[s.to].id}" data-alt="${a.id}" title="${TP.t('act.delete')}">✕</button></div>`).join('')}</div>` : ''}
          <div class="stage-foot"><button class="btn sm" data-a="addAlt" data-wp="${w[s.to].id}">+ ${TP.t('alt.title')}</button>${s.cost ? `<span class="small muted">${TP.t('wp.cost')}: ${fmtMoney(s.cost, t.currency)}</span>` : ''}</div>
        </div>`;
    });
    let wxLine = '';
    if (TP.wx) {
      if (wx.loading) wxLine = `<span class="spinner"></span> ${TP.t('wx.loading')}`;
      else if (wx.outOfRange) wxLine = TP.t('wx.outOfRange');
      else if (wx.error) wxLine = `${TP.t('wx.error')}: ${esc(wx.error)}`;
      else if (wx.legs.length) { const r0 = wx.legs.find(r => r && r.ts); wxLine = r0 ? TP.t('wx.asOf', { t: TP.util.fmtDateTime(new Date(r0.ts)) }) + (r0.stale ? ` (${TP.t('wx.stale')})` : '') : TP.t('wx.noData'); }
    }
    const hzLine = A.hazardStatus ? A.hazardStatus(t) : '';
    el.innerHTML = `
      <div class="row"><input type="text" class="grow" id="tripName" value="${esc(t.name)}" style="font-weight:700;font-size:15px"></div>
      <div class="grid2" style="margin-top:8px">
        <label class="fld">${TP.t('trip.departure')}<input type="datetime-local" id="tripDep" value="${esc(t.departure)}"></label>
        <label class="fld" title="${esc(TP.t(S.settings.currentEta !== false ? 'trip.speedStwHint' : 'trip.speedHint'))}">${TP.t(S.settings.currentEta !== false ? 'trip.speedStw' : 'trip.speed')}<input type="number" id="tripSpeed" min="0.5" max="40" step="0.5" value="${t.speed}"></label>
        <label class="fld">${TP.t('trip.dayStart')}<input type="time" id="tripDay" value="${esc(t.dayStart)}"></label>
        <label class="fld">&nbsp;<button class="btn ${S.mode === 'route' ? 'primary' : ''}" data-a="route">${S.mode === 'route' ? '✓ ' + TP.t('trip.routeActive') : '✎ ' + TP.t('trip.routeMode')}</button></label>
      </div>
      <div class="stats">
        <div class="stat"><b>${fmtNum(c.total)}</b><span>${TP.t('trip.nmTotal')}</span></div>
        <div class="stat"><b>${c.days}</b><span>${TP.t('trip.daysStages', { n: c.stages.length })}</span></div>
        <div class="stat"><b>${fmtDur(c.totalH).replace(' h', '')}</b><span>${TP.t('trip.hoursUnderway')}</span></div>
      </div>
      <div class="btns">
        <button class="btn sm" data-a="fit">${TP.t('trip.fit')}</button>
        <button class="btn sm" data-a="check" ${TP.routing ? '' : 'disabled'}>${TP.t('route.check')}</button>
        <button class="btn sm" data-a="wx" ${TP.wx ? '' : 'disabled'}>${TP.t('wx.refresh')}</button>
        <button class="btn sm" data-a="reverse">${TP.t('trip.reverse')}</button>
        <button class="btn sm" data-a="print">${TP.t('trip.print')}</button>
        <button class="btn sm" data-a="gpx">GPX</button>
        <button class="btn sm danger" data-a="clear">${TP.t('trip.clear')}</button>
      </div>
      ${wxLine ? `<p class="small muted wxline">${wxLine}</p>` : ''}
      ${hzLine ? `<p class="small muted wxline hzline">${hzLine}</p>` : ''}
      ${list}
      <h3 style="margin-top:16px">${TP.t('trip.notes')}</h3>
      <textarea id="tripNotes" placeholder="${TP.t('trip.notesPh')}">${esc(t.notes || '')}</textarea>`;
  }
  A.renderTripTab = renderTripTab;

  function rowsHtml(t, c, from, to) {
    const w = t.waypoints, nums = userNumbers(t);
    let h = '', i = from;
    while (i <= to) {
      const p = w[i];
      if (p.auto) { // Gruppe automatischer Punkte
        let j = i; while (j <= to && w[j].auto) j++;
        h += `<div class="auto-row">↳ ${TP.t('route.autoPoints', { n: j - i })} <button class="icon-btn" data-a="clearAuto" data-i="${i}" data-j="${j}" title="${TP.t('route.removeAuto')}">✕</button></div>`;
        i = j; continue;
      }
      const isStop = p.stop || i === w.length - 1;
      const etaTxt = i === from && c.etd[i] ? TP.t('trip.dep') + ' ' + fmtTime(c.etd[i]) : c.eta[i] && i ? TP.t('trip.arr') + ' ' + fmtTime(c.eta[i]) : '';
      h += `<div class="wp-row" data-i="${i}">
        <span class="wp-num ${isStop && i ? 'stop' : ''}" data-a="zoom" title="${TP.t('wp.showOnMap')}">${nums[i]}</span>
        <input type="text" class="grow" data-f="name" value="${esc(p.name)}" placeholder="${TP.nav.fmtLatLng(p)}">
        <span class="wp-eta">${etaTxt}${+p.pause > 0 ? ` · ☕${p.pause}′` : ''}</span>
        <span class="wp-tools">
          <button class="icon-btn ${p.stop ? 'on' : ''}" data-a="stop" title="${TP.t('wp.stopLong')}">⚓</button>
          <button class="icon-btn ${+p.pause > 0 ? 'on' : ''}" data-a="pause" title="${TP.t('wp.pauseTitle')}">☕</button>
          <button class="icon-btn" data-a="edit" title="${TP.t('act.edit')}">✎</button>
          <button class="icon-btn" data-a="up" title="${TP.t('wp.up')}">▲</button>
          <button class="icon-btn" data-a="down" title="${TP.t('wp.down')}">▼</button>
          <button class="icon-btn" data-a="del" title="${TP.t('act.delete')}">✕</button>
        </span></div>`;
      // Schlag bis zum nächsten Nutzerpunkt
      let j = i + 1; while (j <= to && w[j] && w[j].auto) j++;
      if (j <= to && w[j]) {
        let dist = 0, hours = 0, up = false, wind = null, cur = null, maxD = -1;
        for (let k = i; k < j; k++) { const l = c.legs[k]; if (!l) continue; dist += l.dist; hours += l.hours; const r = wx.legs[k]; if (isUpwind(r)) up = true; if (r && l.dist > maxD) { maxD = l.dist; wind = r.wind; cur = r.current; } }
        const single = j === i + 1 && c.legs[i];
        const land = A.landLegs.has(w[i].id + '>' + w[j].id);
        let extra = '';
        if (wind) extra += ` · <span class="wind-chip" title="${TP.t('wx.gusts')} ${fmtNum(wind.gust || 0, 0)} kn"><i style="transform:rotate(${wind.dir + 180}deg)">↑</i>${fmtNum(wind.speed, 0)} kn</span>`;
        if (cur && Math.abs(cur.along) >= 0.2) extra += ` · ${TP.t('wx.current')} ${cur.along > 0 ? '+' : ''}${fmtNum(cur.along)} kn`;
        if (up) extra += ` · <b class="upwind">${TP.t('wx.upwind')}</b>`;
        let tk = 0, curD = 0, curA = 0, curN = 0; const lk = [];
        for (let k = i; k < j; k++) (c.legs[k] && c.legs[k].notes || []).forEach(n => { if (n.type === 'tack') tk += n.extraNm; if (n.type === 'lock' || n.type === 'bridge' || (n.type === 'tide' && n.waitMin)) lk.push(n); if (n.type === 'current') { curD += n.deltaMin; curA += n.along * c.legs[k].dist; curN += c.legs[k].dist; } });
        if (Math.abs(curD) >= 1) lk.unshift({ type: 'current', deltaMin: curD, along: curN ? curA / curN : 0 });
        if (tk >= 0.1) extra += ` · <span title="${TP.t('dep.tackHint')}">↯ +${nm(tk)}</span>`;
        lk.forEach(n => { if (n.type === 'current') { extra += ` · <span class="lock-chip" title="${esc(TP.t(n.deltaMin > 0 ? 'cur.stageLoss' : 'cur.stageGain', { t: fmtDur(Math.abs(n.deltaMin) / 60) }))}">≋ ${n.deltaMin > 0 ? '+' : '−'}${fmtDur(Math.abs(n.deltaMin) / 60)}</span>`; return; } if (n.type === 'tide') { extra += ` · <span class="lock-chip" title="${esc(TP.t('hzui.tideWait', { t: fmtTime(n.from), w: fmtDur(n.waitMin / 60) }))}">〰 ${TP.t('hzui.wait')} ${fmtDur(n.waitMin / 60)}</span>`; return; } extra += ` · <span class="lock-chip" title="${esc(n.name || '')}${n.opensAt ? ' – ' + esc(TP.t('hzui.opensAt', { t: fmtTime(n.opensAt) })) : ''}">${n.type === 'bridge' ? '🌉' : '🔒'} ${fmtDur((n.passMin + n.waitMin) / 60)}${n.waitMin ? ` (${TP.t('hzui.wait')} ${fmtDur(n.waitMin / 60)})` : ''}${n.unknown ? '?' : ''}</span>`; });
        const cl = w[j].clim;
        if (cl && cl.fc) extra += ` · <span class="clim-chip" title="${esc(TP.t('wxr.hint', { pct: cl.fcPct, t: fmtDate(new Date(cl.at)) }))}">⛅ ${TP.t('wxr.chip', { w: fmtNum(cl.wind, 0), up: cl.up, h: fmtDur(cl.days * 24), direct: fmtDur(cl.directDays * 24), pct: cl.fcPct })}</span>`;
        else if (cl) extra += ` · <span class="clim-chip" title="${esc(TP.t('clim.hint'))}">🌬 ${TP.t('clim.chip', { w: fmtNum(cl.wind, 0), up: cl.up, days: fmtNum(cl.days, 1), direct: fmtNum(cl.directDays, 1) })}</span>`;
        const legStart = c.legs[i] && c.legs[i].start;
        if (TP.wxroute && dist >= TP.wxroute.MIN_NM && legStart && +legStart < Date.now() + (TP.wxroute.HORIZON_H - 12) * 3600e3 && +legStart > Date.now() - 24 * 3600e3)
          extra += ` <button class="btn sm" data-a="fcRoute" data-i="${i}" data-j="${j}" title="${esc(TP.t('wxr.btnTitle'))}">⛅ ${TP.t(cl && cl.fc ? 'wxr.again' : 'wxr.btn')}</button>`;
        if (TP.climate && dist >= 250) extra += ` <button class="btn sm" data-a="climRoute" data-i="${i}" data-j="${j}" title="${esc(TP.t('clim.btnTitle'))}">🌬 ${TP.t(cl && !cl.fc ? 'clim.again' : 'clim.btn')}</button>`;
        if (land) extra += ` · <b class="upwind">⚠ ${TP.t('route.overLand')}</b> <button class="btn sm" data-a="reroute" data-i="${i}" data-j="${j}">${TP.t('route.retry')}</button>`;
        h += `<div class="leg"><span>${nm(dist)} · ${single ? fmtDeg(c.legs[i].brg) : TP.t('route.via', { n: j - i - 1 })} · ${fmtDur(hours)}${extra}</span></div>`;
      }
      i++;
    }
    return h;
  }

  const tabEl = $('#tab-trip');
  tabEl.addEventListener('change', e => {
    const t = St.active(); if (!t) return;
    const f = e.target.dataset.f, id = e.target.id;
    if (id === 'tripName') { t.name = e.target.value.trim() || TP.t('trip.new'); A.changed(); return; }
    if (id === 'tripNotes') { t.notes = e.target.value; A.save(); return; }
    if (id === 'tripDep') t.departure = e.target.value;
    else if (id === 'tripSpeed') t.speed = Math.max(0.5, +e.target.value || 5);
    else if (id === 'tripDay') t.dayStart = e.target.value || '09:00';
    else if (f === 'name') { t.waypoints[+e.target.closest('.wp-row').dataset.i].name = e.target.value.trim(); St.record(); A.save(); renderRoute(); TP.emit('tripMeta'); return; }
    else if (f === 'speed') t.waypoints[+e.target.dataset.i].speed = +e.target.value > 0 ? +e.target.value : null;
    else if (f === 'motor') t.waypoints[+e.target.dataset.i].motor = e.target.checked;
    A.changed();
  });
  tabEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const a = b.dataset.a;
    if (a === 'new') { const t = St.newTrip(); S.trips.push(t); A.setActive(t.id); A.setMode('route'); return; }
    const t = St.active(); if (!t) return;
    const row = b.closest('.wp-row'), i = row ? +row.dataset.i : -1, w = t.waypoints;
    switch (a) {
      case 'route': A.setMode(S.mode === 'route' ? null : 'route'); break;
      case 'fit': A.fitTrip(); break;
      case 'check': checkWholeRoute().then(() => A.analyzeHazards && A.analyzeHazards(false)); break;
      case 'wx': wx.key = null; loadWx(); break;
      case 'reverse': w.reverse(); w.forEach(p => (p.alternatives = [])); A.changed(); break;
      case 'print': printTrip(t); break;
      case 'gpx': TP.util.download(`${t.name.replace(/[^\wäöüÄÖÜß -]/g, '_')}.gpx`, A.tripToGpx(t), 'application/gpx+xml'); break;
      case 'clear': if (w.length && await A.confirm(TP.t('trip.clearQ'), TP.t('trip.clear'))) { t.waypoints = []; A.landLegs.clear(); A.changed(); } break;
      case 'zoom': map.setView(w[i], Math.max(map.getZoom(), 13)); openWaypointPopup(i); break;
      case 'stop': w[i].stop = !w[i].stop; A.changed(); break;
      case 'pause': editPause(i); break;
      case 'edit': editWaypoint(i); break;
      case 'up': case 'down': {
        // Nutzerpunkt mit dem vorherigen/nächsten Nutzerpunkt tauschen; Umfahrungspunkte daneben verwerfen
        const users = w.map((p, k) => (p.auto ? -1 : k)).filter(k => k >= 0), u = users.indexOf(i), v = a === 'up' ? u - 1 : u + 1;
        if (v < 0 || v >= users.length) break;
        const ids = users.map(k => w[k].id); [ids[u], ids[v]] = [ids[v], ids[u]];
        t.waypoints = ids.map(id => w.find(p => p.id === id)); A.changed();
        if (S.settings.autoRoute !== false) checkWholeRoute();
        break;
      }
      case 'del': {
        w.splice(i, 1);
        while (w[i] && w[i].auto) w.splice(i, 1);       // Umfahrung nach dem Punkt
        while (i > 0 && w[i - 1] && w[i - 1].auto) { w.splice(i - 1, 1); i--; } // und davor
        A.changed();
        const prev = w.slice(0, i).reverse().find(isUser), next = w.slice(i).find(isUser);
        if (prev && next && S.settings.autoRoute !== false) autoRouteSegment(prev.id, next.id);
        break;
      }
      case 'clearAuto': { const n = w[+b.dataset.j]; if (n) delete n.clim; w.splice(+b.dataset.i, +b.dataset.j - +b.dataset.i); A.changed(); break; }
      case 'climRoute': A.climateRoute(w[+b.dataset.i].id, w[+b.dataset.j].id); break;
      case 'fcRoute': A.forecastRoute(w[+b.dataset.i].id, w[+b.dataset.j].id); break;
      case 'reroute': autoRouteSegment(w[+b.dataset.i].id, w[+b.dataset.j].id, true); break;
      case 'addAlt': startAltPick(b.dataset.wp); toast(TP.t('alt.banner')); break;
      case 'delAlt': { const p = w.find(x => x.id === b.dataset.wp); p.alternatives = p.alternatives.filter(x => x.id !== b.dataset.alt); A.changed(); break; }
      case 'tides': showTides(t, +b.dataset.s); break;
      case 'bestDep': bestDeparture(t, +b.dataset.s); break;
      case 'unfixDep': w[+b.dataset.i].etd = null; A.changed(); break;
    }
  });
  A.fitTrip = () => { const t = St.active(); if (t && t.waypoints.length) map.fitBounds(L.latLngBounds(t.waypoints.map(p => [p.lat, p.lng])).pad(0.15), { maxZoom: 13 }); };

  /* ======================= Gezeiten ======================= */
  /* ======================= Beste Abfahrtszeit ======================= */
  const isoLocal = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  async function bestDeparture(t, si) {
    const c = baseTrip(t), s = c.stages[si]; if (!s) return;
    const boat = boatOf(t);
    const legs = []; for (let k = s.from; k < s.to; k++) { const l = c.legs[k]; legs.push({ a: t.waypoints[k], b: t.waypoints[k + 1], course: l.brg, dist: l.dist, start: l.start, end: l.end, speed: l.speed, motor: l.motor }); }
    // Suchfenster: frühestens Ankunft am Etappenstart (bzw. jetzt), bis 2 Tage danach
    const earliest = new Date(Math.max(Date.now(), si > 0 && c.eta[s.from] ? +c.eta[s.from] : 0));
    earliest.setMinutes(0, 0, 0); earliest.setHours(earliest.getHours() + 1);
    const base = si === 0 ? new Date(Math.max(+earliest, +new Date(t.departure) - 24 * 3600e3)) : earliest;
    let res = null, form = null;
    const busy = A.busy(TP.t('dep.searching'));
    try { res = await TP.wx.bestDeparture(legs, { from: base, to: new Date(+base + 48 * 3600e3), stepH: 1, speed: s.speed, motor: s.motor, tackAngle: +boat.tackAngle || 45, signal: busy.signal }); }
    catch (e) { if (e.name !== 'AbortError') toast(TP.t('wx.error') + ': ' + e.message); }
    finally { busy.done(); }
    if (!res) return;
    await A.dialog({
      title: `${TP.t('dep.best')} · ${TP.t('trip.day')} ${si + 1}`, cancel: null, ok: TP.t('act.close'), wide: true,
      body: `<p class="small muted">${TP.t('dep.intro', { from: esc(t.waypoints[s.from].name || TP.nav.fmtLatLng(t.waypoints[s.from])), to: esc(t.waypoints[s.to].name || TP.nav.fmtLatLng(t.waypoints[s.to])) })}</p>
        <div class="dep-list">${TP.wx.departureListHtml(res, { limit: 8 })}</div><p class="small muted">${TP.t('dep.disclaimer')}</p>`,
      onOpen: f => {
        form = f;
        f.querySelectorAll('.tp-wx-dep li').forEach((li, k) => {
          const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'btn sm primary'; btn.textContent = TP.t('dep.use');
          btn.onclick = () => {
            const o = res.options[k]; if (!o) return;
            if (si === 0) t.departure = isoLocal(o.dep); else t.waypoints[s.from].etd = isoLocal(o.dep);
            A.changed(); toast(TP.t('dep.set', { t: TP.util.fmtDateTime(o.dep) })); f.closest('dialog').close();
          };
          li.appendChild(btn);
        });
      },
    });
  }

  async function showTides(t, si) {
    const c = St.computeTrip(t), s = c.stages[si], w = t.waypoints;
    const from = new Date(s.etd.getTime() - 6 * 3600e3), to = new Date(s.eta.getTime() + 6 * 3600e3);
    const busy = A.busy(TP.t('tide.loading'), false);
    let a = null, b = null;
    try { [a, b] = await Promise.all([TP.wx.tides(w[s.from].lat, w[s.from].lng, from, to), TP.wx.tides(w[s.to].lat, w[s.to].lng, from, to)]); }
    catch (e) { console.error(e); } finally { busy.done(); }
    const block = (title, td, hl) => {
      if (!td || !td.series || !td.series.length) return `<h4>${title}</h4><p class="muted">${TP.t('tide.none')}</p>`;
      const ex = (td.extremes || []).map(x => `${TP.t("wx." + x.type)} ${fmtDate(x.t)} ${fmtTime(x.t)} (${fmtNum(x.h, 2)} m)`).join('<br>');
      return `<h4>${title}</h4>${TP.wx.tideChartSVG ? TP.wx.tideChartSVG(td, { width: 400, height: 140, highlight: hl }) : ''}<p class="small">${ex || TP.t('tide.noSig')}</p>`;
    };
    A.dialog({
      title: `${TP.t('tide.title')} – ${TP.t('trip.day')} ${si + 1}`, cancel: null, ok: TP.t('act.close'), wide: true,
      body: block(`${TP.t('trip.dep')}: ${esc(w[s.from].name || 'WP')} (${fmtTime(s.etd)})`, a, [s.etd]) + block(`${TP.t('trip.arr')}: ${esc(w[s.to].name || 'WP')} (${fmtTime(s.eta)})`, b, [s.eta]) + `<p class="small muted">${TP.t('tide.disclaimer')}</p>`,
    });
  }

  /* ======================= GPX ======================= */
  const xmlEsc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
  A.xmlEsc = xmlEsc;
  A.tripToGpx = t => {
    const c = St.computeTrip(t), nums = userNumbers(t);
    const wpts = t.waypoints.map((p, i) => ({ p, i })).filter(({ p, i }) => !p.auto && (p.stop || i === 0 || i === t.waypoints.length - 1))
      .map(({ p, i }) => `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.name || `WP${nums[i]}`)}</name>${p.notes ? `<desc>${xmlEsc(p.notes)}</desc>` : ''}<sym>Anchor</sym></wpt>`).join('\n');
    let ac = 0;
    const rtepts = t.waypoints.map((p, i) => `    <rtept lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.auto ? `R${String(++ac).padStart(3, '0')}` : p.name || `WP${String(nums[i]).padStart(3, '0')}`)}</name></rtept>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Toernplaner Offline" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xmlEsc(t.name)}</name><desc>${fmtNum(c.total)} nm, ${c.stages.length} stages</desc></metadata>
${wpts}
  <rte><name>${xmlEsc(t.name)}</name>
${rtepts}
  </rte>
</gpx>`;
  };

  /* ======================= Drucken (mit Kartenbildern) ======================= */
  async function stageMap(t, from, to, si, w = 760, h = 380) {
    const pts = t.waypoints.slice(from, to + 1);
    const b = L.latLngBounds(pts.map(p => [p.lat, p.lng])).pad(0.2);
    const layers = [S.settings.base === 'osm' ? 'osm' : 'sat']; if (S.settings.sea) layers.push('sea');
    const cv = await TP.tiles.renderStatic({
      bounds: [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]], width: w, height: h, layers,
      draw(ctx, pr) {
        const all = t.waypoints;
        ctx.lineJoin = 'round';
        const line = (a, z, col, width) => { ctx.beginPath(); const p0 = pr(a), p1 = pr(z); ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.strokeStyle = col; ctx.lineWidth = width; ctx.stroke(); };
        const c = St.computeTrip(t);
        for (let k = 0; k < all.length - 1; k++) { const own = k >= from && k < to; line(all[k], all[k + 1], 'rgba(11,26,48,.6)', own ? 7 : 4); line(all[k], all[k + 1], own ? STAGE_COLORS[c.legs[k].stage % STAGE_COLORS.length] : 'rgba(255,255,255,.5)', own ? 4 : 2); }
        const nums = userNumbers(t);
        all.forEach((p, k) => {
          if (p.auto) return; const [x, y] = pr(p);
          ctx.beginPath(); ctx.arc(x, y, 10, 0, 2 * Math.PI); ctx.fillStyle = p.stop || k === all.length - 1 ? '#f0a020' : k === 0 ? '#2e9e5b' : '#2a7fd4'; ctx.fill();
          ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke(); ctx.fillStyle = '#fff'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(nums[k], x, y);
        });
      },
    });
    return cv.toDataURL('image/jpeg', 0.85);
  }
  async function printTrip(t) {
    const win = window.open('', '_blank');
    if (!win) return toast(TP.t('msg.popupBlocked'));
    win.document.write(`<p style="font-family:sans-serif">${TP.t('print.preparing')}</p>`);
    const c = St.computeTrip(t), w = t.waypoints, nums = userNumbers(t);
    const busy = A.busy(TP.t('print.preparing'), false);
    let overview = '', maps = [];
    try {
      if (w.length > 1) overview = await stageMap(t, 0, w.length - 1, -1, 760, 420);
      maps = await Promise.all(c.stages.map((s, si) => stageMap(t, s.from, s.to, si)));
    } catch (e) { console.error(e); } finally { busy.done(); }
    const rows = c.stages.map((s, si) => {
      const legs = [];
      for (let i = s.from; i < s.to; i++) {
        if (w[i].auto && w[i + 1].auto) continue;
        const r = wx.legs[i];
        legs.push(`<tr><td>${w[i].auto ? '↳' : nums[i]} → ${w[i + 1].auto ? '↳' : nums[i + 1]}</td><td>${esc(w[i].name || '')} → ${esc(w[i + 1].name || '')}</td><td>${fmtDeg(c.legs[i].brg)}</td><td>${nm(c.legs[i].dist)}</td><td>${fmtTime(c.legs[i].end)}</td><td>${r && r.wind ? `${fmtNum(r.wind.speed, 0)} kn ${fmtDeg(r.wind.dir)}${isUpwind(r) ? ' ⚠' : ''}` : ''}</td></tr>`);
      }
      const hzTxt = (A.hz && A.hz.result && A.hz.sig === wpSig(t) ? (A.hz.result.issues || []) : []).filter(x => x.legIndex >= s.from && x.legIndex < s.to && x.type !== 'lock' && x.severity !== 'info').map(x => `${x.severity === 'block' ? '⛔' : '⚠'} ${esc(x.title)}`);
      const notes = []; for (let k = s.from; k < s.to; k++) (c.legs[k] && c.legs[k].notes || []).forEach(n => notes.push(n));
      const tk = notes.filter(n => n.type === 'tack').reduce((a, n) => a + n.extraNm, 0), lk = notes.filter(n => n.type === 'lock' || n.type === 'bridge');
      const warn = [s.darkArrival ? `🌙 ${TP.t('sun.darkArr', { t: fmtTime(s.sun.end.sunset) })}` : '', s.darkDeparture ? `🌙 ${TP.t('sun.darkDep', { t: fmtTime(s.sun.start.sunrise) })}` : '',
        tk >= 0.1 ? `↯ ${TP.t('dep.tackStage', { nm: fmtNum(tk) })}` : '', ...lk.map(n => `${n.type === 'bridge' ? '🌉' : '🔒'} ${esc(n.name || '')} ${fmtDur((n.passMin + n.waitMin) / 60)}`), ...notes.filter(n => n.type === 'tide' && n.waitMin).map(n => `〰 ${esc(TP.t('hzui.tideWait', { t: fmtTime(n.from), w: fmtDur(n.waitMin / 60) }))}`), ...hzTxt].filter(Boolean).join(' · ');
      return `<section class="stage"><h2>${TP.t('trip.day')} ${si + 1} – ${fmtDate(s.etd)}: ${esc(w[s.from].name || 'WP ' + nums[s.from])} → ${esc(w[s.to].name || 'WP ' + nums[s.to])}</h2>
        <p>${nm(s.dist)} · ${fmtDur(s.hours)} · ${TP.t('trip.dep')} ${fmtTime(s.etd)} · ${TP.t('trip.arr')} ${fmtTime(s.eta)} · Ø ${fmtNum(s.speed)} kn${s.motor ? ' · ' + TP.t('wp.motorShort') : ''}${w[s.to].stay ? ` · ${w[s.to].stay} ${TP.t('print.layDays')}` : ''}${s.cost ? ` · ${fmtMoney(s.cost, t.currency)}` : ''}</p>
        ${warn ? `<p class="warn">${warn}</p>` : ''}
        ${maps[si] ? `<img class="map" src="${maps[si]}">` : ''}
        <table><tr><th>#</th><th>${TP.t('print.fromTo')}</th><th>${TP.t('print.course')}</th><th>${TP.t('print.dist')}</th><th>ETA</th><th>${TP.t('wx.wind')}</th></tr>${legs.join('')}</table>
        ${s.alternatives.length ? `<p>${TP.t('alt.title')}: ${s.alternatives.map(a => `${esc(a.name || TP.nav.fmtLatLng(a))} (${nm(a.dist)}, ${fmtDeg(a.brg)})`).join('; ')}</p>` : ''}</section>`;
    }).join('');
    // Wachplan & Kassenbuch
    const wp = St.watchPlan(t, c), gName = g => String.fromCharCode(65 + g);
    const watchHtml = wp.stages.length ? `<section class="stage"><h2>${TP.t('watch.title')}</h2><p>${wp.groups.map((g, i) => `<b>${TP.t('watch.group')} ${gName(i)}</b>: ${esc(g.join(', '))}`).join(' · ')}</p>
      <table>${wp.stages.map(x => x.blocks.map(b => `<tr><td>${TP.t('trip.day')} ${x.stage + 1}</td><td>${fmtDate(b.start).split(',')[0]} ${fmtTime(b.start)}–${fmtTime(b.end)}</td><td><b>${gName(b.group)}</b> ${esc(wp.groups[b.group].join(', '))}</td></tr>`).join('')).join('')}</table></section>` : '';
    const st = (t.members || []).length ? St.settle(t) : null, mName = id => esc(((t.members || []).find(m => m.id === id) || {}).name || '?');
    const cashHtml = st && st.rows.some(r => r.paid) ? `<section class="stage"><h2>${TP.t('cash.title')}</h2><table><tr><th>${TP.t('cash.member')}</th><th>${TP.t('cash.paid')}</th><th>${TP.t('cash.share')}</th><th>${TP.t('cash.balance')}</th></tr>
      ${st.rows.map(r => `<tr><td>${esc(r.name)}</td><td>${fmtMoney(r.paid, t.currency)}</td><td>${fmtMoney(r.share, t.currency)}</td><td>${fmtMoney(r.balance, t.currency)}</td></tr>`).join('')}</table>
      ${st.transfers.length ? `<p>${st.transfers.map(x => TP.t('cash.pays', { from: mName(x.from), to: mName(x.to), amount: fmtMoney(x.amount, t.currency) })).join('<br>')}</p>` : ''}</section>` : '';
    const wps = w.map((p, i) => p.auto ? '' : `<tr><td>${nums[i]}</td><td>${esc(p.name || '')}</td><td style="font-family:monospace">${TP.nav.fmtLatLng(p)}</td><td>${esc(p.notes || '')}</td></tr>`).join('');
    win.document.open();
    win.document.write(`<!doctype html><html lang="${TP.i18n.lang}"><head><meta charset="utf-8"><title>${esc(t.name)}</title><style>
      body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;margin:24px;color:#111}h1{margin:0 0 4px}h2{font-size:16px;margin:0 0 2px;color:#173a6b}
      .stage{break-inside:avoid;margin-top:22px}img.map{width:100%;max-width:760px;border:1px solid #ccc;border-radius:6px;display:block;margin:6px 0}
      table{border-collapse:collapse;width:100%;font-size:12px;margin-top:6px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#eef2f7}
      .sum{color:#555}.warn{color:#b26a00}.foot{font-size:11px;color:#777;margin-top:24px}pre{white-space:pre-wrap;font-family:inherit}</style></head><body>
      <h1>${esc(t.name)}</h1><div class="sum">${nm(c.total)} · ${c.stages.length} ${TP.t('print.stages')} · ${c.days} ${TP.t('print.days')} · Ø ${fmtNum(+t.speed)} kn${c.totalCosts ? ` · ${TP.t('cost.total')} ${fmtMoney(c.totalCosts, t.currency)} (${fmtMoney(c.perPerson, t.currency)} ${TP.t('cost.pp')})` : ''}</div>
      ${overview ? `<img class="map" src="${overview}">` : ''}
      ${t.notes ? `<pre>${esc(t.notes)}</pre>` : ''}${rows}${watchHtml}${cashHtml}<section class="stage"><h2>${TP.t('print.wpList')}</h2><table><tr><th>#</th><th>${TP.t('f.name')}</th><th>${TP.t('f.position')}</th><th>${TP.t('f.notes')}</th></tr>${wps}</table></section>
      <p class="foot">${TP.t('print.disclaimer')}</p><script>setTimeout(()=>print(),500)<\/script></body></html>`);
    win.document.close();
  }

  /* ======================= Ereignisse ======================= */
  TP.on('trip', () => { renderRoute(); renderTripTab(); loadWx(); });
  TP.on('mode', () => renderTripTab());
  TP.on('init', () => { if (S.trips.length && !S.activeId) A.setActive(S.trips[0].id); });

  TP.i18n.add({
    de: {
      'dep.best': 'Beste Abfahrt', 'dep.fixed': 'Abfahrt fest {t}', 'dep.unfix': 'Feste Abfahrt aufheben (wieder Tagesbeginn)', 'dep.searching': 'Suche beste Abfahrtszeit …',
      'dep.intro': 'Abfahrtszeiten für {from} → {to} in den nächsten 48 Stunden, bewertet nach Wind, Böen, Am-Wind-Anteil, Kreuzschlägen und Tageslicht.',
      'dep.disclaimer': 'Modellvorhersage (Open-Meteo), Kreuzen und Bootsgeschwindigkeit grob geschätzt. Eigene Wetterberichte beachten.',
      'dep.use': 'Übernehmen', 'dep.set': 'Abfahrt auf {t} gesetzt', 'dep.tackStage': 'Kreuzen: ca. +{nm} sm Mehrweg (in der Zeit berücksichtigt)',
      'dep.tackHint': 'Mehrweg durch Kreuzen gegen den Wind (Wendewinkel aus den Bootsdaten)',
      'hzui.locksStage': '{n} Schleuse(n): ca. {t} inkl. Wartezeit', 'hzui.wait': 'Warten',
      'hzui.bridgesStage': '{n} Brückenöffnung(en): ca. {t} inkl. Wartezeit', 'hzui.opensAt': 'öffnet {t}',
      'cur.stageLoss': 'Strom gegenan: ca. {t} länger', 'cur.stageGain': 'Strom mit: ca. {t} schneller', 'set.currentEta': 'Strömung in Fahrzeiten einrechnen',
      'hzui.tideStage': 'Auf Wasser warten (Gezeiten): ca. {t}', 'hzui.tideOk': 'bei Durchfahrt ({t}) mit Gezeit ≈ {d} m – ausreichend',
      'hzui.tideWait': 'genug Wasser erst ab {t} (Wartezeit {w}, in der Zeit berücksichtigt)', 'hzui.tideNever': 'auch mit Gezeit in den nächsten 12 h zu flach (max. ≈ {d} m)',
      'trip.none': 'Noch kein Törn ausgewählt.', 'trip.create': 'Neuen Törn anlegen', 'trip.new': 'Neuer Törn',
      'trip.emptyHint': 'Aktiviere <b>Route planen</b> (Stecknadel rechts) und klicke in die Karte. Ein Klick auf einen Hafen oder Ankerplatz übernimmt ihn als Etappenziel. Führt eine Strecke über Land, wird eine Umfahrung vorgeschlagen.',
      'trip.addMore': 'Setze einen weiteren Wegpunkt.', 'trip.day': 'Tag', 'trip.departure': 'Abfahrt', 'trip.speed': 'Ø Fahrt über Grund (kn)', 'trip.speedStw': 'Ø Fahrt durchs Wasser (kn)',
      'trip.speedStwHint': 'Strömung aus der Vorhersage wird je Schlag eingerechnet (Einstellungen → Strömung in Fahrzeiten einrechnen).', 'trip.speedHint': 'Strömung bitte in dieser Geschwindigkeit berücksichtigen (Strömung in Fahrzeiten ist abgeschaltet).', 'trip.dayStart': 'Tägliche Abfahrt',
      'trip.routeMode': 'Route planen', 'trip.routeActive': 'Route planen aktiv', 'trip.nmTotal': 'Seemeilen', 'trip.daysStages': 'Tage · {n} Etappen', 'trip.hoursUnderway': 'Std. unterwegs',
      'trip.fit': 'Auf Route zoomen', 'trip.reverse': 'Umkehren', 'trip.print': 'Drucken', 'trip.clear': 'Route leeren', 'trip.clearQ': 'Alle Wegpunkte dieses Törns entfernen?',
      'trip.notes': 'Notizen zum Törn', 'trip.notesPh': 'Crew, Charter, Proviant, Wetter …', 'trip.dep': 'ab', 'trip.arr': 'an',
      'wp.waypoint': 'Wegpunkt', 'wp.auto': 'Umfahrungspunkt', 'wp.makeUser': 'Als festen Wegpunkt übernehmen', 'wp.stop': 'Etappenziel', 'wp.noStop': 'Kein Etappenziel',
      'wp.stopLong': 'Etappenziel (Übernachtung im Hafen / vor Anker)', 'wp.stay': 'Zusätzliche Liegetage', 'wp.pause': 'Pause (Minuten)', 'wp.pauseTitle': 'Pause / Badestopp',
      'wp.pauseHint': 'Die Pause verlängert die Etappe, beendet sie aber nicht.', 'wp.cost': 'Liegegebühr', 'wp.speed': 'Ø Fahrt ab hier (kn)', 'wp.speedShort': 'Ø', 'wp.motor': 'Etappe ab hier unter Motor', 'wp.motorShort': 'Motor',
      'wp.up': 'Nach oben', 'wp.down': 'Nach unten', 'wp.showOnMap': 'Auf Karte zeigen',
      'f.name': 'Name', 'f.position': 'Position', 'f.notes': 'Notizen',
      'route.banner': 'Route planen: Klick = Wegpunkt · Klick auf Linie = einfügen · Ziehen = verschieben', 'route.overLand': 'Strecke führt über Land',
      'clim.btn': 'Passatroute', 'clim.again': 'Passatroute neu', 'clim.btnTitle': 'Schnellste Route nach mittlerem Monatswind (Klimadaten, z. B. Passat) für die geplante Abfahrtszeit berechnen',
      'clim.computing': 'Passat-/Klimaroute wird berechnet …', 'clim.found': 'Klimaroute: {d} sm, ca. {days} Tage (direkte Linie ca. {direct} Tage)',
      'clim.chip': 'Klimaroute ≈ {days} Tage (direkt ≈ {direct}) · Ø {w} kn · {up} % am Wind',
      'clim.hint': 'Nach mittlerem Monatswind 1991–2020 (NCEP/NOAA) – keine Vorhersage. Vor der Abfahrt mit aktueller Wettervorhersage prüfen.',
      'wxr.btn': 'Wetterroute', 'wxr.again': 'Wetterroute neu', 'wxr.btnTitle': 'Schnellste Route nach aktueller Wind- und Strömungsvorhersage (Open-Meteo, bis 16 Tage) für die geplante Abfahrtszeit berechnen',
      'wxr.computing': 'Wetterroute wird berechnet …', 'wxr.found': 'Wetterroute: {d} sm, ca. {h} (direkte Linie ca. {directH}), {pct} % aus Vorhersage',
      'wxr.chip': 'Wetterroute ≈ {h} (direkt ≈ {direct}) · Ø {w} kn · {up} % am Wind',
      'wxr.hint': 'Nach Wettervorhersage vom {t} ({pct} % der Strecke aus der Vorhersage, Rest Klimamittel). Vorhersagen ändern sich – vor der Abfahrt neu berechnen.',
      'route.computing': 'Umfahrung wird berechnet …', 'route.found': 'Route um Land gefunden: {n} Zwischenpunkte, {d} sm', 'route.failTitle': 'Keine Wasserroute gefunden',
      'route.fail': 'Zwischen diesen Punkten wurde keine Route auf dem Wasser gefunden.', 'route.failHint': 'Die Strecke bleibt rot markiert. Setze Zwischenpunkte oder prüfe, ob beide Punkte im Wasser liegen. Ohne Internet funktioniert das nur in heruntergeladenen Gebieten (Offline → Routing-Daten).',
      'route.noData': 'Keine Wasserdaten für dieses Gebiet (offline) – Landprüfung übersprungen', 'route.check': 'Route prüfen (Land, Brücken, Tiefe …)', 'route.checkedOk': 'Alle Strecken liegen auf dem Wasser',
      'route.checkedWarn': '{n} Strecke(n) führen weiter über Land', 'route.autoPoints': '{n} Umfahrungspunkte', 'route.removeAuto': 'Umfahrung entfernen', 'route.retry': 'Erneut versuchen', 'route.via': 'über {n} Punkte',
      'alt.title': 'Ausweichhafen', 'alt.banner': 'Ausweichhafen: in die Karte klicken', 'alt.added': 'Ausweichhafen hinzugefügt', 'alt.noStages': 'Der Törn hat noch keine Etappen', 'alt.forStage': 'Für Etappe',
      'sun.darkArr': 'Ankunft nach Sonnenuntergang ({t})', 'sun.darkDep': 'Abfahrt vor Sonnenaufgang ({t})',
      'wx.wind': 'Wind', 'wx.gusts': 'Böen', 'wx.current': 'Strom', 'wx.upwind': 'Am Wind', 'wx.upwindStage': '{n} Schlag/Schläge hoch am Wind', 'wx.loading': 'Wetter wird geladen …',
      'wx.outOfRange': 'Windvorhersage verfügbar, wenn der Törn innerhalb der nächsten 16 Tage liegt.', 'wx.error': 'Wetter nicht verfügbar', 'wx.asOf': 'Wind/Strom: Vorhersage vom {t}', 'wx.stale': 'offline gespeichert', 'wx.refresh': 'Wetter aktualisieren', 'wx.noData': 'Für diese Zeit/Orte liegen keine Wetterdaten vor.',
      'tide.btn': 'Gezeiten', 'tide.title': 'Gezeiten', 'tide.loading': 'Gezeiten werden geladen …', 'tide.none': 'Keine Gezeitendaten (Binnengewässer oder offline nicht gespeichert).', 'tide.noSig': 'Kein nennenswerter Tidenhub.',
      'tide.disclaimer': 'Modellierter Wasserstand (Open-Meteo), keine amtlichen Gezeitentafeln – für die Navigation BSH/Admiralty verwenden.',
      'msg.addedToRoute': '„{name}“ zur Route hinzugefügt', 'msg.popupBlocked': 'Pop-up blockiert – bitte Pop-ups erlauben',
      'print.preparing': 'Druckansicht wird vorbereitet …', 'print.layDays': 'Liegetag(e)', 'print.fromTo': 'Von → Nach', 'print.course': 'Kurs', 'print.dist': 'Distanz', 'print.stages': 'Etappen', 'print.days': 'Tage', 'print.wpList': 'Wegpunktliste',
      'print.disclaimer': 'Kurse rechtweisend (Loxodrome), ohne Missweisung, Strom und Abdrift. Wetter/Gezeiten: Modelldaten. Nicht zur Navigation geeignet – amtliche Seekarten verwenden.',
    },
    en: {
      'dep.best': 'Best departure', 'dep.fixed': 'Departure fixed {t}', 'dep.unfix': 'Remove fixed departure (back to day start)', 'dep.searching': 'Searching best departure time …',
      'dep.intro': 'Departure times for {from} → {to} over the next 48 hours, rated by wind, gusts, upwind share, tacking and daylight.',
      'dep.disclaimer': 'Model forecast (Open-Meteo); tacking and boat speed are rough estimates. Check official forecasts.',
      'dep.use': 'Use', 'dep.set': 'Departure set to {t}', 'dep.tackStage': 'Tacking: approx. +{nm} nm extra distance (included in times)',
      'dep.tackHint': 'Extra distance from beating to windward (tacking angle from boat data)',
      'hzui.locksStage': '{n} lock(s): approx. {t} incl. waiting', 'hzui.wait': 'wait',
      'hzui.bridgesStage': '{n} bridge opening(s): approx. {t} incl. waiting', 'hzui.opensAt': 'opens {t}',
      'cur.stageLoss': 'Foul current: approx. {t} longer', 'cur.stageGain': 'Fair current: approx. {t} faster', 'set.currentEta': 'Include currents in passage times',
      'hzui.tideStage': 'Waiting for water (tide): approx. {t}', 'hzui.tideOk': 'at passage ({t}) with tide ≈ {d} m – sufficient',
      'hzui.tideWait': 'enough water only from {t} (wait {w}, included in times)', 'hzui.tideNever': 'too shallow even with tide in the next 12 h (max. ≈ {d} m)',
      'trip.none': 'No trip selected yet.', 'trip.create': 'Create new trip', 'trip.new': 'New trip',
      'trip.emptyHint': 'Turn on <b>Plan route</b> (pin on the right) and click the map. Clicking a harbour or anchorage adds it as a stop. If a leg crosses land, a route around it is suggested.',
      'trip.addMore': 'Add another waypoint.', 'trip.day': 'Day', 'trip.departure': 'Departure', 'trip.speed': 'Avg. speed over ground (kn)', 'trip.speedStw': 'Avg. speed through water (kn)',
      'trip.speedStwHint': 'The forecast current is added per leg (Settings → Include currents in passage times).', 'trip.speedHint': 'Please allow for current in this speed (currents in passage times are switched off).', 'trip.dayStart': 'Daily departure',
      'trip.routeMode': 'Plan route', 'trip.routeActive': 'Route planning on', 'trip.nmTotal': 'nautical miles', 'trip.daysStages': 'days · {n} stages', 'trip.hoursUnderway': 'hours underway',
      'trip.fit': 'Zoom to route', 'trip.reverse': 'Reverse', 'trip.print': 'Print', 'trip.clear': 'Clear route', 'trip.clearQ': 'Remove all waypoints of this trip?',
      'trip.notes': 'Trip notes', 'trip.notesPh': 'Crew, charter, provisions, weather …', 'trip.dep': 'dep', 'trip.arr': 'arr',
      'wp.waypoint': 'Waypoint', 'wp.auto': 'Routing point', 'wp.makeUser': 'Keep as fixed waypoint', 'wp.stop': 'Overnight stop', 'wp.noStop': 'No overnight stop',
      'wp.stopLong': 'Overnight stop (harbour / at anchor)', 'wp.stay': 'Extra days in port', 'wp.pause': 'Break (minutes)', 'wp.pauseTitle': 'Break / swim stop',
      'wp.pauseHint': 'The break extends the stage but does not end it.', 'wp.cost': 'Mooring fee', 'wp.speed': 'Avg. speed from here (kn)', 'wp.speedShort': 'Avg', 'wp.motor': 'Motoring from here', 'wp.motorShort': 'Motor',
      'wp.up': 'Move up', 'wp.down': 'Move down', 'wp.showOnMap': 'Show on map',
      'f.name': 'Name', 'f.position': 'Position', 'f.notes': 'Notes',
      'route.banner': 'Plan route: click = waypoint · click line = insert · drag = move', 'route.overLand': 'Leg crosses land',
      'clim.btn': 'Trade-wind route', 'clim.again': 'Recompute trade-wind route', 'clim.btnTitle': 'Compute the fastest route using average monthly winds (climate data, e.g. trade winds) for the planned departure',
      'clim.computing': 'Computing trade-wind/climate route …', 'clim.found': 'Climate route: {d} nm, approx. {days} days (direct line approx. {direct} days)',
      'clim.chip': 'Climate route ≈ {days} days (direct ≈ {direct}) · avg {w} kn · {up} % upwind',
      'clim.hint': 'Based on average monthly winds 1991–2020 (NCEP/NOAA) – not a forecast. Check with a current weather forecast before departure.',
      'wxr.btn': 'Weather route', 'wxr.again': 'Recompute weather route', 'wxr.btnTitle': 'Compute the fastest route using the current wind and current forecast (Open-Meteo, up to 16 days) for the planned departure',
      'wxr.computing': 'Computing weather route …', 'wxr.found': 'Weather route: {d} nm, approx. {h} (direct line approx. {directH}), {pct} % from forecast',
      'wxr.chip': 'Weather route ≈ {h} (direct ≈ {direct}) · avg {w} kn · {up} % upwind',
      'wxr.hint': 'Based on the weather forecast of {t} ({pct} % of the route from the forecast, remainder climate averages). Forecasts change – recompute before departure.',
      'route.computing': 'Computing route around land …', 'route.found': 'Route around land found: {n} intermediate points, {d} nm', 'route.failTitle': 'No water route found',
      'route.fail': 'No route on the water was found between these points.', 'route.failHint': 'The leg stays marked red. Add intermediate points or check that both points are in the water. Offline this only works in downloaded areas (Offline → routing data).',
      'route.noData': 'No water data for this area (offline) – land check skipped', 'route.check': 'Check route (land, bridges, depth …)', 'route.checkedOk': 'All legs are on the water',
      'route.checkedWarn': '{n} leg(s) still cross land', 'route.autoPoints': '{n} routing points', 'route.removeAuto': 'Remove detour', 'route.retry': 'Try again', 'route.via': 'via {n} points',
      'alt.title': 'Bail-out harbour', 'alt.banner': 'Bail-out harbour: click the map', 'alt.added': 'Bail-out harbour added', 'alt.noStages': 'The trip has no stages yet', 'alt.forStage': 'For stage',
      'sun.darkArr': 'Arrival after sunset ({t})', 'sun.darkDep': 'Departure before sunrise ({t})',
      'wx.wind': 'Wind', 'wx.gusts': 'Gusts', 'wx.current': 'Current', 'wx.upwind': 'Upwind', 'wx.upwindStage': '{n} leg(s) close-hauled', 'wx.loading': 'Loading weather …',
      'wx.outOfRange': 'Wind forecast is available when the trip is within the next 16 days.', 'wx.error': 'Weather unavailable', 'wx.asOf': 'Wind/current: forecast from {t}', 'wx.stale': 'stored offline', 'wx.refresh': 'Refresh weather', 'wx.noData': 'No weather data for these times/places.',
      'tide.btn': 'Tides', 'tide.title': 'Tides', 'tide.loading': 'Loading tides …', 'tide.none': 'No tide data (inland water or not stored offline).', 'tide.noSig': 'No significant tidal range.',
      'tide.disclaimer': 'Modelled sea level (Open-Meteo), not official tide tables – use Admiralty/national tables for navigation.',
      'msg.addedToRoute': '“{name}” added to route', 'msg.popupBlocked': 'Pop-up blocked – please allow pop-ups',
      'print.preparing': 'Preparing print view …', 'print.layDays': 'day(s) in port', 'print.fromTo': 'From → To', 'print.course': 'Course', 'print.dist': 'Distance', 'print.stages': 'stages', 'print.days': 'days', 'print.wpList': 'Waypoint list',
      'print.disclaimer': 'Courses are true (rhumb line), without variation, current and leeway. Weather/tides: model data. Not for navigation – use official charts.',
    },
  });
})(window.TP);
