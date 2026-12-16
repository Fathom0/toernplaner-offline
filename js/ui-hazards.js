/* Törnplaner – Revierprüfung entlang der Route: Schiffbarkeit, Brückenhöhen, Schleusen, Sperr-/Schutzgebiete, Wassertiefe.
 * Nutzt TP.hazards (Datenmodul) und zeigt Ergebnisse im Törn-Tab und auf der Karte. */
'use strict';
(function (TP) {
  const { esc, toast } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app, map = A.map;
  const wpSig = t => t.waypoints.map(p => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
  const boatOf = t => ({ ...St.newBoat(), ...(t.boat || {}) });
  const ICON = { navigability: '⛔', bridge: '🌉', restricted: '🚫', protected: '🌿', military: '🎯', depth: '〰', lock: '🔒' };

  A.hz = { sig: null, boatKey: null, result: null, loading: false, error: null, progress: '' };
  let ctl = null, layer = null;
  const ensureLayer = () => { if (!layer && TP.hazards && TP.hazards.createLayer) { try { layer = TP.hazards.createLayer(map); map.addLayer(layer.layer); } catch (e) { console.error(e); } } return layer; };

  /** Analyse starten (force = Cache ignorieren und neu laden) */
  A.analyzeHazards = async (force = false) => {
    const t = St.active();
    if (!t || !TP.hazards || !TP.hazards.analyze || t.waypoints.length < 2) { A.hz = { ...A.hz, sig: null, result: null, loading: false }; ensureLayer() && layer.set(null); return; }
    const sig = wpSig(t), boat = boatOf(t), bk = JSON.stringify(boat);
    if (!force && A.hz.sig === sig && A.hz.boatKey === bk && (A.hz.result || A.hz.loading)) return;
    if (ctl) ctl.abort();
    ctl = new AbortController(); const my = ctl;
    A.hz = { sig, boatKey: bk, result: A.hz.sig === sig ? A.hz.result : null, loading: true, error: null, progress: '' };
    A.renderTripTab();
    try {
      const res = await TP.hazards.analyze(t.waypoints.map(p => ({ lat: p.lat, lng: p.lng })), boat, {
        signal: my.signal, force,
        onProgress: (f, txt) => { A.hz.progress = `${Math.round((f || 0) * 100)} %${txt ? ' · ' + txt : ''}`; const el = document.querySelector('.hzline'); if (el) el.innerHTML = A.hazardStatus(St.active()); },
      });
      if (my.signal.aborted || ctl !== my) return;
      A.hz = { sig, boatKey: bk, result: res, loading: false, error: null };
      ensureLayer() && layer.set(res);
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      console.error(e); A.hz = { ...A.hz, loading: false, error: e.message || String(e) };
    }
    TP.emit('trip'); // Zeiten neu berechnen (Schleusen) und anzeigen
  };
  const auto = TP.util.debounce(() => A.analyzeHazards(false), 2500);

  /* ======================= Gezeiten an flachen Stellen ======================= */
  // Bathymetrie (EMODnet) bezieht sich in Tidengewässern auf Seekartennull (≈ niedrigster Wasserstand).
  // Wasser über Seekartennull ≈ modellierter Wasserstand − niedrigster Wert im Vorhersagezeitraum (vorsichtig geschätzt).
  const TIDE_MAX_WAIT = 12 * 3600e3, TIDE_STEP = 600e3, tideCache = new Map();
  const tideKey = x => `${(+x.lat).toFixed(3)},${(+x.lng).toFixed(3)}`;
  function loadTide(x) {
    const k = tideKey(x); if (tideCache.has(k)) return;
    tideCache.set(k, { loading: true });
    const now = Date.now();
    TP.wx.tides(x.lat, x.lng, new Date(now - 864e5), new Date(now + 16 * 864e5))
      .then(r => tideCache.set(k, r && r.series && r.series.length > 1 && r.significant !== false
        ? { series: r.series.map(p => ({ t: +p.t, h: p.h })), low: Math.min(...r.series.map(p => p.h)) } : { none: true }),
      e => { console.warn('tide', e); tideCache.set(k, { none: true, error: true }); })
      .then(() => TP.emit('trip'));
  }
  const levelAt = (s, t) => {
    if (t <= s[0].t) return s[0].h;
    for (let i = 1; i < s.length; i++) if (t <= s[i].t) { const a = s[i - 1], b = s[i]; return a.h + (b.h - a.h) * (t - a.t) / (b.t - a.t); }
    return s[s.length - 1].h;
  };
  /** Tiefe an einer flachen Stelle zur Zeit `arr` → {ok, avail, rise} | {waitMin, from} | {never, max} | {outOfRange} | null (keine/keine nennenswerte Tide) */
  A.tideCheck = (x, arr) => {
    if (!TP.wx || !TP.wx.tides || !x || !x.data || x.data.depth == null || x.data.required == null) return null;
    const e = tideCache.get(tideKey(x)); if (!e) { loadTide(x); return null; }
    if (!e.series) return null;
    const s = e.series, t0 = +arr, end = s[s.length - 1].t;
    if (!(t0 >= s[0].t && t0 <= end)) return { outOfRange: true };
    const avail = tt => x.data.depth + levelAt(s, tt) - e.low, need = x.data.required, a0 = avail(t0);
    if (a0 >= need) return { ok: true, avail: a0, rise: a0 - x.data.depth };
    let max = a0;
    for (let tt = t0 + TIDE_STEP; tt <= Math.min(t0 + TIDE_MAX_WAIT, end); tt += TIDE_STEP) {
      const a = avail(tt); if (a >= need) return { avail: a0, rise: a0 - x.data.depth, waitMin: Math.round((tt - t0) / 60000), from: new Date(tt) };
      max = Math.max(max, a);
    }
    return { never: true, avail: a0, max };
  };
  A._tide = { cache: tideCache, levelAt };
  /** Gezeiten-Notizen des Törns nach Issue-ID; c = bereits berechneter Törn (St.computeTrip), sonst wird neu berechnet */
  const tideNotes = (t, c) => {
    const m = {}; try { (c || St.computeTrip(t)).legs.forEach(l => (l && l.notes || []).forEach(n => { if (n.type === 'tide') m[n.id] = n; })); } catch { }
    return m;
  };
  const tideText = n => !n ? '' : n.ok ? TP.t('hzui.tideOk', { t: TP.util.fmtTime(n.arr), d: TP.util.fmtNum(n.avail, 1) })
    : n.waitMin ? TP.t('hzui.tideWait', { t: TP.util.fmtTime(n.from), w: TP.util.fmtDur(n.waitMin / 60) })
      : n.never ? TP.t('hzui.tideNever', { d: TP.util.fmtNum(n.max, 1) }) : '';

  const issuesIn = (t, from, to) => {
    const r = A.hz.result; if (!r || A.hz.sig !== wpSig(t)) return [];
    return (r.issues || []).filter(x => x.legIndex >= from && x.legIndex < to && x.type !== 'lock' && x.severity !== 'info');
  };
  /** Warnzeilen je Etappe (HTML) */
  /** c: berechneter Törn der laufenden Darstellung (spart die Neuberechnung je Etappe) */
  A.hazardWarnings = (t, from, to, c) => {
    const list = issuesIn(t, from, to), tn = list.some(x => x.type === 'depth') ? tideNotes(t, c) : {};
    const out = list.slice(0, 8).map(x => {
      const n = tn[x.id], cls = n && n.ok ? 'ok' : x.severity;
      return `<span class="hz-warn ${cls}" data-hz="${esc(x.id)}" title="${esc(x.text || '')}">${ICON[x.type] || '⚠'} ${esc(x.title)}${n ? ' – ' + esc(tideText(n)) : ''}</span>`;
    });
    if (list.length > 8) out.push(`<span class="small">${TP.t('hzui.more', { n: list.length - 8 })}</span>`);
    const blocks = list.filter(x => x.severity === 'block');
    if (blocks.length && A.hz.result.avoid && A.hz.result.avoid.length) out.push(`<button class="btn sm" data-hzreroute="${from}:${to}">↻ ${TP.t('hzui.reroute')}</button>`);
    return out;
  };
  /** Statuszeile unter den Wetterinfos */
  A.hazardStatus = t => {
    if (!TP.hazards || !t || t.waypoints.length < 2) return '';
    const h = A.hz;
    if (h.loading) return `<span class="spinner"></span> ${TP.t('hzui.loading')} ${esc(h.progress || '')}`;
    if (h.error) return `${TP.t('hzui.error')}: ${esc(h.error)}`;
    if (!h.result || h.sig !== wpSig(t)) return `${TP.t('hzui.notChecked')} <button class="btn sm" data-hzrun="1">${TP.t('hzui.run')}</button>`;
    const r = h.result, iss = (r.issues || []).filter(x => x.type !== 'lock');
    const nb = iss.filter(x => x.severity === 'block').length, nw = iss.filter(x => x.severity === 'warn').length;
    const parts = [nb || nw ? TP.t('hzui.summary', { b: nb, w: nw }) : TP.t('hzui.ok')];
    if ((r.locks || []).length) parts.push(TP.t('hzui.locks', { n: r.locks.length }));
    if (r.minDepth && r.minDepth.depth != null) parts.push(TP.t('hzui.minDepth', { d: TP.util.fmtNum(r.minDepth.depth, 1) }));
    if (r.offline || r.stale) parts.push(TP.t('hzui.cached'));
    if ((r.errors || []).length) parts.push(`<span title="${esc(r.errors.join('\n'))}">${TP.t('hzui.partial')}</span>`);
    return `🧭 ${parts.join(' · ')} <button class="btn sm" data-hzrun="1" title="${TP.t('hzui.refresh')}">↻</button>`;
  };

  // Klicks im Törn-Tab: Hinweis zeigen, neu prüfen, umfahren
  document.getElementById('tab-trip').addEventListener('click', e => {
    const t = St.active(); if (!t) return;
    const hz = e.target.closest('[data-hz]'), run = e.target.closest('[data-hzrun]'), rr = e.target.closest('[data-hzreroute]');
    if (run) { A.analyzeHazards(true); return; }
    if (hz) {
      const x = (A.hz.result.issues || []).find(i => String(i.id) === hz.dataset.hz); if (!x) return;
      map.setView([x.lat, x.lng], Math.max(map.getZoom(), 14));
      const tt = x.type === 'depth' ? tideText(tideNotes(t)[x.id]) : '';
      A.dialog({ title: `${ICON[x.type] || '⚠'} ${esc(x.title)}`, cancel: null, ok: TP.t('act.close'), body: `<p>${esc(x.text || '')}</p>${tt ? `<p>〰 ${esc(tt)}</p>` : ''}<p class="small muted">${TP.t('hzui.disclaimer')}</p>` });
      return;
    }
    if (rr) {
      const [from, to] = rr.dataset.hzreroute.split(':').map(Number);
      const avoid = A.hz.result.avoid || [];
      // alle Nutzer-Abschnitte der Etappe, in denen eine Sperre liegt, mit Meidepunkten neu routen
      const blocks = issuesIn(t, from, to).filter(x => x.severity === 'block');
      const pairs = A.userPairs(t).filter(([i, j]) => blocks.some(x => x.legIndex >= i && x.legIndex < j));
      const ids = pairs.map(([i, j]) => [t.waypoints[i].id, t.waypoints[j].id]);
      toast(TP.t('hzui.rerouting'));
      Promise.all(ids.map(([a, b]) => A.rerouteSegment(a, b, avoid))).then(() => A.analyzeHazards(true));
    }
  });

  TP.on('trip', () => { const t = St.active(); if (!t || !TP.hazards) return; if (A.hz.sig !== wpSig(t) || A.hz.boatKey !== JSON.stringify(boatOf(t))) auto(); });
  TP.on('boat', () => auto());

  TP.i18n.add({
    de: {
      'hzui.loading': 'Revierprüfung läuft …', 'hzui.error': 'Revierprüfung fehlgeschlagen', 'hzui.notChecked': 'Route noch nicht auf Brücken, Tiefe, Sperrgebiete geprüft.', 'hzui.run': 'Jetzt prüfen',
      'hzui.summary': '{b} Sperre(n), {w} Warnung(en)', 'hzui.ok': 'Keine Hindernisse gefunden', 'hzui.locks': '{n} Schleuse(n)', 'hzui.minDepth': 'min. Tiefe ≈ {d} m',
      'hzui.cached': 'aus gespeicherten Daten', 'hzui.partial': 'unvollständig', 'hzui.refresh': 'Neu prüfen', 'hzui.more': '… und {n} weitere',
      'hzui.reroute': 'Hindernisse umfahren', 'hzui.noDetourTitle': 'Keine Umfahrung gefunden', 'hzui.noDetour': 'Es gibt keinen Wasserweg, der die Hindernisse meidet. Die bisherige Route bleibt bestehen – bitte Zwischenpunkte setzen, ein anderes Ziel wählen oder die Bootsdaten prüfen.', 'hzui.rerouting': 'Suche Route um die Hindernisse …',
      'hzui.disclaimer': 'Daten aus OpenStreetMap/OpenSeaMap und Bathymetrie-Modellen – unvollständig und ohne Gewähr. Amtliche Karten und Bekanntmachungen beachten.',
    },
    en: {
      'hzui.loading': 'Checking route …', 'hzui.error': 'Route check failed', 'hzui.notChecked': 'Route not yet checked for bridges, depth, restricted areas.', 'hzui.run': 'Check now',
      'hzui.summary': '{b} blocking, {w} warning(s)', 'hzui.ok': 'No obstacles found', 'hzui.locks': '{n} lock(s)', 'hzui.minDepth': 'min. depth ≈ {d} m',
      'hzui.cached': 'from stored data', 'hzui.partial': 'incomplete', 'hzui.refresh': 'Check again', 'hzui.more': '… and {n} more',
      'hzui.reroute': 'Route around obstacles', 'hzui.noDetourTitle': 'No detour found', 'hzui.noDetour': 'There is no waterway that avoids the obstacles. The current route is kept – set intermediate points, choose another destination or check the boat data.', 'hzui.rerouting': 'Searching route around obstacles …',
      'hzui.disclaimer': 'Data from OpenStreetMap/OpenSeaMap and bathymetry models – incomplete and without warranty. Follow official charts and notices.',
    },
  });
})(window.TP);
