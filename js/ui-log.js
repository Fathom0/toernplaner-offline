/* Törnplaner – Logbuch: GPS-Track aufzeichnen, Einträge, Soll/Ist-Vergleich, Track-GPX. */
'use strict';
(function (TP) {
  const { $, esc, uid, toast, fmtNum, fmtDur, fmtTime, fmtDate, fmtDateTime } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app, map = A.map;
  let rec = null;        // {tripId, trackId}
  let wakeLock = null;
  const dayKey = d => { const x = new Date(d); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };
  const logOf = t => (t.log = t.log || { tracks: [], entries: [] });

  /* ---------- Aufzeichnung ---------- */
  async function startRec() {
    const t = St.active(); if (!t) return toast(TP.t('trip.none'));
    if (!A.gps.start('log')) return;
    const tr = { id: uid(), start: Date.now(), end: null, points: [] };
    logOf(t).tracks.push(tr); rec = { tripId: t.id, trackId: tr.id }; t.log.recording = tr.id;
    try { wakeLock = navigator.wakeLock ? await navigator.wakeLock.request('screen') : null; } catch { wakeLock = null; }
    A.save(); updatePill(); render(); toast(TP.t('log.started'));
    if (A.lastFix) onFix(A.lastFix);
  }
  function stopRec() {
    if (!rec) return;
    const t = S.trips.find(x => x.id === rec.tripId), tr = t && logOf(t).tracks.find(x => x.id === rec.trackId);
    if (tr) { tr.end = Date.now(); if (tr.points.length < 2) t.log.tracks = t.log.tracks.filter(x => x !== tr); }
    if (t) delete t.log.recording;
    rec = null; A.gps.stop('log'); if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null; }
    A.save(); updatePill(); render(); drawTracks(); toast(TP.t('log.stopped'));
  }
  function onFix(p) {
    if (!rec) return;
    const t = S.trips.find(x => x.id === rec.tripId), tr = t && logOf(t).tracks.find(x => x.id === rec.trackId);
    if (!tr || p.coords.accuracy > 100) return;
    const pt = [+p.coords.latitude.toFixed(6), +p.coords.longitude.toFixed(6), p.timestamp || Date.now(), p.coords.speed != null ? +(p.coords.speed * 1.94384).toFixed(1) : null];
    const last = tr.points[tr.points.length - 1];
    if (last) {
      const d = TP.nav.gcDist({ lat: last[0], lng: last[1] }, { lat: pt[0], lng: pt[1] }) * 1852;
      if (d < 10 && pt[2] - last[2] < 60000) return;
    }
    tr.points.push(pt); tr.end = pt[2];
    if (tr.points.length % 5 === 0) A.save();
    drawTracks(); updatePill();
    if (A.currentTab() === 'log' && tr.points.length % 5 === 0) render();
  }
  TP.on('fix', onFix);
  document.addEventListener('visibilitychange', async () => { if (rec && document.visibilityState === 'visible' && navigator.wakeLock) { try { wakeLock = await navigator.wakeLock.request('screen'); } catch { } } });
  function updatePill() {
    const el = $('#recState'); el.hidden = !rec; if (!rec) return;
    const t = S.trips.find(x => x.id === rec.tripId), tr = t && t.log.tracks.find(x => x.id === rec.trackId);
    el.textContent = `● REC ${tr ? fmtNum(St.trackLength(tr)) + ' ' + TP.t('unit.nm') : ''}`;
  }

  /* ---------- Karte ---------- */
  function drawTracks() {
    A.trackLayer.clearLayers();
    const t = St.active(); if (!t) return;
    logOf(t).tracks.forEach(tr => {
      if (tr.points.length < 2) return;
      L.polyline(tr.points.map(p => [p[0], p[1]]), { color: '#d63cff', weight: 3, opacity: .9, interactive: true })
        .bindTooltip(`${TP.t('log.track')} ${fmtDate(new Date(tr.start))} · ${fmtNum(St.trackLength(tr))} ${TP.t('unit.nm')}`, { sticky: true }).addTo(A.trackLayer);
    });
    logOf(t).entries.forEach(en => { if (en.lat != null) L.circleMarker([en.lat, en.lng], { radius: 5, color: '#fff', weight: 2, fillColor: '#d63cff', fillOpacity: 1 }).bindTooltip(`${fmtDateTime(new Date(en.t))}: ${esc(en.text)}`).addTo(A.trackLayer); });
  }

  /* ---------- Tab ---------- */
  function render() {
    const el = $('#tab-log'), t = St.active();
    if (!t) { el.innerHTML = `<div class="empty">${TP.t('trip.none')}</div>`; return; }
    const lg = logOf(t), c = St.computeTrip(t);
    // Soll/Ist je Kalendertag
    const actual = {};
    lg.tracks.forEach(tr => { for (let i = 1; i < tr.points.length; i++) { const k = dayKey(tr.points[i][2]); actual[k] = (actual[k] || 0) + TP.nav.rhumb({ lat: tr.points[i - 1][0], lng: tr.points[i - 1][1] }, { lat: tr.points[i][0], lng: tr.points[i][1] }).dist; } });
    const totalAct = Object.values(actual).reduce((a, b) => a + b, 0);
    const cmp = c.stages.map((s, si) => { const a = actual[dayKey(s.etd)] || 0; const pct = s.dist ? Math.min(100, a / s.dist * 100) : 0; return `<tr><td>${TP.t('trip.day')} ${si + 1}</td><td>${fmtDate(s.etd)}</td><td class="num">${fmtNum(s.dist)}</td><td class="num">${a ? fmtNum(a) : '–'}</td><td><div class="progress sm"><div style="width:${pct}%"></div></div></td></tr>`; }).join('');
    const tracks = [...lg.tracks].reverse().map(tr => {
      const len = St.trackLength(tr), h = ((tr.end || Date.now()) - tr.start) / 3600e3;
      return `<div class="card row" data-id="${tr.id}"><div class="grow"><b>${fmtDate(new Date(tr.start))} ${fmtTime(new Date(tr.start))}${tr.end ? '–' + fmtTime(new Date(tr.end)) : ''}</b>
        <div class="small muted">${fmtNum(len)} ${TP.t('unit.nm')} · ${fmtDur(h)} · Ø ${h > 0 ? fmtNum(len / h) : '–'} kn · ${tr.points.length} ${TP.t('log.points')}${rec && rec.trackId === tr.id ? ' · <b class="rec">● REC</b>' : ''}</div></div>
        <button class="icon-btn" data-a="fitTrack" title="${TP.t('wp.showOnMap')}">⌖</button><button class="icon-btn" data-a="gpxTrack" title="GPX">⤓</button><button class="icon-btn" data-a="delTrack" title="${TP.t('act.delete')}">✕</button></div>`;
    }).join('');
    const entries = [...lg.entries].sort((a, b) => b.t - a.t).map(en => `<div class="log-entry" data-id="${en.id}"><div class="small muted">${fmtDateTime(new Date(en.t))}${en.lat != null ? ' · ' + TP.nav.fmtLatLng(en) : ''}</div><div>${esc(en.text)}</div><button class="icon-btn" data-a="delEntry" title="${TP.t('act.delete')}">✕</button></div>`).join('');
    const resumable = !rec && lg.recording;
    el.innerHTML = `
      <div class="btns">${rec ? `<button class="btn danger" data-a="stop">■ ${TP.t('log.stop')}</button>` : `<button class="btn primary" data-a="start">● ${TP.t('log.start')}</button>`}
        <button class="btn" data-a="importTrack">${TP.t('log.importGpx')}</button></div>
      ${resumable ? `<p class="notice small">${TP.t('log.interrupted')} <button class="btn sm" data-a="resume">${TP.t('log.resume')}</button></p>` : ''}
      <p class="small muted">${TP.t('log.hint')}</p>
      <div class="stats"><div class="stat"><b>${fmtNum(totalAct)}</b><span>${TP.t('log.sailed')}</span></div><div class="stat"><b>${fmtNum(c.total)}</b><span>${TP.t('log.planned')}</span></div><div class="stat"><b>${lg.tracks.length}</b><span>${TP.t('log.tracks')}</span></div></div>
      ${cmp ? `<h3>${TP.t('log.compare')}</h3><table class="tbl"><tr><th></th><th></th><th class="num">${TP.t('log.plan')}</th><th class="num">${TP.t('log.actual')}</th><th></th></tr>${cmp}</table>` : ''}
      <h3>${TP.t('log.entries')}</h3>
      <form id="logForm" class="row"><input type="text" class="grow" name="text" placeholder="${TP.t('log.entryPh')}"><button class="btn sm primary">+</button></form>
      <div>${entries || `<p class="small muted">${TP.t('log.noEntries')}</p>`}</div>
      <h3>${TP.t('log.tracks')}</h3>${tracks || `<p class="small muted">${TP.t('log.noTracks')}</p>`}`;
  }
  const el = $('#tab-log');
  el.addEventListener('submit', e => {
    e.preventDefault(); const t = St.active(); const text = e.target.text.value.trim(); if (!t || !text) return;
    const f = A.lastFix && Date.now() - A.lastFix.timestamp < 300000 ? A.lastFix.coords : null;
    logOf(t).entries.push({ id: uid(), t: Date.now(), text, lat: f ? +f.latitude.toFixed(6) : null, lng: f ? +f.longitude.toFixed(6) : null });
    A.save(); render(); drawTracks(); $('#logForm input').focus();
  });
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const t = St.active(); if (!t) return; const lg = logOf(t);
    const tr = b.closest('[data-id]') && lg.tracks.find(x => x.id === b.closest('[data-id]').dataset.id);
    switch (b.dataset.a) {
      case 'start': startRec(); break;
      case 'stop': stopRec(); break;
      case 'resume': {
        const old = lg.tracks.find(x => x.id === lg.recording);
        if (old && A.gps.start('log')) { rec = { tripId: t.id, trackId: old.id }; updatePill(); render(); toast(TP.t('log.started')); } else { delete lg.recording; render(); }
        break;
      }
      case 'fitTrack': if (tr && tr.points.length) map.fitBounds(L.latLngBounds(tr.points.map(p => [p[0], p[1]])).pad(0.1)); break;
      case 'gpxTrack': if (tr) TP.util.download(`track-${new Date(tr.start).toISOString().slice(0, 10)}.gpx`, trackGpx(t, tr), 'application/gpx+xml'); break;
      case 'delTrack': if (tr && await A.confirm(TP.t('log.delTrackQ'))) { if (rec && rec.trackId === tr.id) stopRec(); lg.tracks = lg.tracks.filter(x => x !== tr); A.save(); render(); drawTracks(); } break;
      case 'delEntry': lg.entries = lg.entries.filter(x => x.id !== b.closest('[data-id]').dataset.id); A.save(); render(); drawTracks(); break;
      case 'importTrack': importTrack(t); break;
    }
  });
  const trackGpx = (t, tr) => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Toernplaner Offline" xmlns="http://www.topografix.com/GPX/1/1">
  <trk><name>${A.xmlEsc(t.name)} ${new Date(tr.start).toISOString().slice(0, 10)}</name><trkseg>
${tr.points.map(p => `    <trkpt lat="${p[0]}" lon="${p[1]}"><time>${new Date(p[2]).toISOString()}</time></trkpt>`).join('\n')}
  </trkseg></trk>
</gpx>`;
  async function importTrack(t) {
    const f = await TP.util.pickFile('.gpx,application/gpx+xml'); if (!f) return;
    try {
      const doc = new DOMParser().parseFromString(f.text, 'application/xml');
      const pts = [...doc.getElementsByTagName('trkpt')].map((p, i) => { const tm = p.getElementsByTagName('time')[0]; return [+p.getAttribute('lat'), +p.getAttribute('lon'), tm ? Date.parse(tm.textContent) : Date.now() + i * 1000, null]; }).filter(p => isFinite(p[0]) && isFinite(p[1]));
      if (pts.length < 2) throw new Error(TP.t('log.noTrkpt'));
      logOf(t).tracks.push({ id: uid(), start: pts[0][2], end: pts[pts.length - 1][2], points: pts });
      A.save(); render(); drawTracks(); toast(TP.t('log.imported', { n: pts.length }));
    } catch (err) { toast(TP.t('data.importFail', { m: err.message }), 4000); }
  }

  TP.on('trip', () => { drawTracks(); if (A.currentTab() === 'log') render(); });
  TP.on('tab', n => { if (n === 'log') render(); });
  TP.on('rerender', () => { if (A.currentTab() === 'log') render(); updatePill(); });

  TP.i18n.add({
    de: {
      'log.start': 'Aufzeichnung starten', 'log.stop': 'Aufzeichnung beenden', 'log.started': 'GPS-Aufzeichnung läuft', 'log.stopped': 'Aufzeichnung beendet',
      'log.hint': 'Zeichnet die Position per GPS auf (alle ~10 m bzw. 1 min). Den Bildschirm möglichst eingeschaltet lassen – Browser stoppen GPS im Hintergrund oft.',
      'log.interrupted': 'Eine Aufzeichnung wurde unterbrochen (Seite neu geladen).', 'log.resume': 'Fortsetzen', 'log.importGpx': 'GPX-Track importieren',
      'log.sailed': 'sm gesegelt', 'log.planned': 'sm geplant', 'log.tracks': 'Tracks', 'log.track': 'Track', 'log.points': 'Punkte', 'log.compare': 'Soll / Ist pro Tag (sm)', 'log.plan': 'Plan', 'log.actual': 'Ist',
      'log.entries': 'Logbuch-Einträge', 'log.entryPh': 'Eintrag (Wetter, Segelführung, Ereignis …)', 'log.noEntries': 'Noch keine Einträge.', 'log.noTracks': 'Noch keine Tracks.',
      'log.delTrackQ': 'Diesen Track löschen?', 'log.noTrkpt': 'Keine Trackpunkte gefunden', 'log.imported': 'Track mit {n} Punkten importiert',
    },
    en: {
      'log.start': 'Start recording', 'log.stop': 'Stop recording', 'log.started': 'GPS recording running', 'log.stopped': 'Recording stopped',
      'log.hint': 'Records your position via GPS (every ~10 m or 1 min). Keep the screen on if possible – browsers often pause GPS in the background.',
      'log.interrupted': 'A recording was interrupted (page reloaded).', 'log.resume': 'Resume', 'log.importGpx': 'Import GPX track',
      'log.sailed': 'nm sailed', 'log.planned': 'nm planned', 'log.tracks': 'Tracks', 'log.track': 'Track', 'log.points': 'points', 'log.compare': 'Plan vs. actual per day (nm)', 'log.plan': 'Plan', 'log.actual': 'Actual',
      'log.entries': 'Log entries', 'log.entryPh': 'Entry (weather, sail plan, event …)', 'log.noEntries': 'No entries yet.', 'log.noTracks': 'No tracks yet.',
      'log.delTrackQ': 'Delete this track?', 'log.noTrkpt': 'No track points found', 'log.imported': 'Imported track with {n} points',
    },
  });
})(window.TP);
