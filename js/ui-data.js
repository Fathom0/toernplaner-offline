/* Törnplaner – Daten: Törn-Liste, Import/Export (GPX, Sicherung), Offline-Downloads (Karten, Routing, Häfen, Wetter). */
'use strict';
(function (TP) {
  const { $, esc, uid, toast, fmtNum, fmtDate, fmtBytes } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app, map = A.map;

  /* ======================= Törns ======================= */
  function renderTrips() {
    const el = $('#tab-trips');
    const items = [...S.trips].sort((a, b) => b.created - a.created).map(t => {
      const c = St.computeTrip(t);
      return `<div class="card trip-item ${t.id === S.activeId ? 'active' : ''}" data-id="${t.id}">
        <div class="grow" data-a="open"><b>${esc(t.name)}</b><span class="small muted">${t.departure ? fmtDate(new Date(t.departure)) : ''} · ${fmtNum(c.total)} ${TP.t('unit.nm')} · ${c.stages.length} ${TP.t('print.stages')}</span></div>
        <button class="icon-btn" data-a="dup" title="${TP.t('data.dup')}">⧉</button><button class="icon-btn" data-a="del" title="${TP.t('act.delete')}">✕</button></div>`;
    }).join('');
    el.innerHTML = `<div class="btns" style="margin-bottom:10px"><button class="btn primary" data-a="new">+ ${TP.t('data.newTrip')}</button><button class="btn" data-a="importGpx">${TP.t('data.importGpx')}</button></div>
      ${items || `<div class="empty">${TP.t('data.noTrips')}</div>`}
      <h3>${TP.t('data.backup')}</h3><p class="small muted">${TP.t('data.backupHint')}</p>
      <div class="btns"><button class="btn" data-a="backup">${TP.t('data.backupExport')}</button><button class="btn" data-a="backupPhotos">${TP.t('data.backupExportPhotos')}</button><button class="btn" data-a="restore">${TP.t('data.backupImport')}</button></div>`;
  }
  $('#tab-trips').addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    const id = b.closest('[data-id]') && b.closest('[data-id]').dataset.id, t = S.trips.find(x => x.id === id);
    switch (b.dataset.a) {
      case 'new': {
        const d = await A.dialog({ title: TP.t('data.newTrip'), ok: TP.t('act.create'), body: `<label class="fld">${TP.t('f.name')}<input type="text" name="name" placeholder="${TP.t('data.namePh')}"></label>` });
        if (d) { const nt = St.newTrip(d.name.trim()); S.trips.push(nt); A.setActive(nt.id); A.showTab('trip'); A.setMode('route'); }
        break;
      }
      case 'open': A.setActive(id); A.showTab('trip'); A.fitTrip(); break;
      case 'dup': { const c = St.migrate({ trips: [JSON.parse(JSON.stringify(t))], schema: St.SCHEMA }).trips[0]; c.id = uid(); c.name += ' (' + TP.t('data.copy') + ')'; c.created = Date.now(); c.log = { tracks: [], entries: [] }; S.trips.push(c); A.save(); renderTrips(); break; }
      case 'del': if (await A.confirm(TP.t('data.delTripQ', { name: esc(t.name) }))) { S.trips = S.trips.filter(x => x !== t); if (S.activeId === id) A.setActive(S.trips[0] ? S.trips[0].id : null); A.save(); renderTrips(); } break;
      case 'importGpx': importGpx(); break;
      case 'backup': backup(false); break;
      case 'backupPhotos': backup(true); break;
      case 'restore': restore(); break;
    }
  });

  /* ---------- GPX ---------- */
  function parseGpx(text) {
    const doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) throw new Error(TP.t('data.noGpx'));
    const kid = (el, n) => { for (const c of el.children) if (c.localName === n) return c.textContent.trim(); return ''; };
    const pt = el => ({ lat: +el.getAttribute('lat'), lng: +el.getAttribute('lon'), name: kid(el, 'name'), notes: kid(el, 'desc') || kid(el, 'cmt'), type: kid(el, 'type') });
    const nameEl = doc.querySelector('metadata > name, rte > name, trk > name');
    return { name: nameEl && nameEl.textContent.trim(), wpts: [...doc.getElementsByTagName('wpt')].map(pt), rte: [...doc.getElementsByTagName('rtept')].map(pt), trk: [...doc.getElementsByTagName('trkpt')].map(pt) };
  }
  async function importGpx() {
    const f = await TP.util.pickFile('.gpx,application/gpx+xml'); if (!f) return;
    try {
      const g = parseGpx(f.text);
      let pts = g.rte.length ? g.rte : g.trk.length ? g.trk : g.wpts;
      if (!g.rte.length && g.trk.length > 300) { const step = Math.ceil(pts.length / 300); pts = pts.filter((_, i) => i % step === 0 || i === g.trk.length - 1); }
      if (!pts.length) throw new Error(TP.t('data.noPoints'));
      const t = St.newTrip(g.name || f.name.replace(/\.gpx$/i, ''));
      const stopNames = new Set(g.wpts.map(w => w.name).filter(Boolean));
      t.waypoints = pts.filter(p => isFinite(p.lat) && isFinite(p.lng)).map(p => St.newWaypoint(p, { name: p.name, notes: p.notes, stop: g.rte.length > 0 && stopNames.has(p.name) }));
      S.trips.push(t); A.setActive(t.id); A.showTab('trip'); A.fitTrip(); toast(TP.t('data.imported', { n: t.waypoints.length }));
    } catch (err) { toast(TP.t('data.importFail', { m: err.message }), 4000); }
  }
  A.importPoisGpx = async () => {
    const f = await TP.util.pickFile('.gpx,application/gpx+xml'); if (!f) return;
    try {
      const g = parseGpx(f.text); if (!g.wpts.length) throw new Error(TP.t('data.noWpt'));
      g.wpts.forEach(w => S.pois.push({ id: uid(), lat: w.lat, lng: w.lng, name: w.name || TP.t('pl.place'), notes: w.notes, rating: 0, photos: [],
        type: ['marina', 'anchor', 'buoy', 'fuel', 'lock', 'other'].includes(w.type) ? w.type : /anker|anchor/i.test(w.name + w.type) ? 'anchor' : /marina|hafen|harbou?r|port|aci/i.test(w.name + w.type) ? 'marina' : 'other' }));
      A.save(); TP.emit('pois'); toast(TP.t('data.placesImported', { n: g.wpts.length }));
    } catch (err) { toast(TP.t('data.importFail', { m: err.message }), 4000); }
  };

  /* ---------- Sicherung ---------- */
  const blobToDataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
  async function backup(withPhotos) {
    const data = { app: 'toernplaner', schema: St.SCHEMA, exported: new Date().toISOString(), trips: S.trips, pois: S.pois, placeExtras: S.placeExtras };
    if (withPhotos) {
      const keys = new Set(); S.pois.forEach(p => (p.photos || []).forEach(k => keys.add(k))); Object.values(S.placeExtras).forEach(x => (x.photos || []).forEach(k => keys.add(k)));
      data.media = {}; for (const k of keys) { const b = await TP.db.get('media', k).catch(() => null); if (b) data.media[k] = await blobToDataUrl(b); }
    }
    TP.util.download(`toernplaner-${new Date().toISOString().slice(0, 10)}${withPhotos ? '-fotos' : ''}.json`, JSON.stringify(data), 'application/json');
  }
  async function restore() {
    const f = await TP.util.pickFile('.json,application/json'); if (!f) return;
    try {
      const raw = JSON.parse(f.text); if (!Array.isArray(raw.trips)) throw new Error(TP.t('data.badFormat'));
      const d = St.migrate(raw);
      const ok = await A.dialog({ title: TP.t('data.backupImport'), ok: TP.t('data.merge'), body: `<p>${TP.t('data.restoreInfo', { t: d.trips.length, p: d.pois.length })}</p>` });
      if (!ok) return;
      const merge = (arr, add) => add.forEach(x => { const i = arr.findIndex(y => y.id === x.id); i >= 0 ? (arr[i] = x) : arr.push(x); });
      merge(S.trips, d.trips); merge(S.pois, d.pois); Object.assign(S.placeExtras, d.placeExtras);
      if (raw.media) for (const [k, v] of Object.entries(raw.media)) { const b = await (await fetch(v)).blob(); await TP.db.put('media', k, b); }
      if (!S.activeId && S.trips[0]) S.activeId = S.trips[0].id;
      A.save(); St.resetHistory(); TP.emit('trip'); TP.emit('pois'); renderTrips(); toast(TP.t('data.restored'));
    } catch (err) { toast(TP.t('data.importFail', { m: err.message }), 4000); }
  }

  /* ======================= Offline-Downloads ======================= */
  const DL = { running: false, ctl: null, rect: null, rectLayer: null };
  const TILE_SRCS = ['sat', 'sea', 'labels', 'depth', 'osm'];
  let form = { area: 'route', buffer: 3, zmin: 8, zmax: 14, src_sat: true, src_sea: true, src_labels: false, src_depth: false, routing: true, osm: true, osmDetails: false, hz: true, wx: true };

  function boundsList(o) {
    if (o.area === 'route') { const t = St.active(); if (!t || !t.waypoints.length) return null; return TP.tiles.corridor(t.waypoints, +o.buffer || 3); }
    const b = o.area === 'rect' ? DL.rect : map.getBounds(); if (!b) return null;
    return [[b.getSouth(), b.getWest(), b.getNorth(), b.getEast()]];
  }
  function readForm() {
    const f = $('#dlForm'); if (!f) return form;
    const o = {}; new FormData(f).forEach((v, k) => (o[k] = v)); f.querySelectorAll('input[type=checkbox]').forEach(c => (o[c.name] = c.checked));
    form = { ...form, ...o }; return form;
  }
  function wxPoints(o, bl) {
    if (o.area === 'route') { const t = St.active(); const pts = []; t.waypoints.forEach((p, i) => { pts.push(p); const n = t.waypoints[i + 1]; if (n) { const k = Math.floor(TP.nav.rhumb(p, n).dist / 10); for (let j = 1; j <= k; j++) pts.push({ lat: p.lat + (n.lat - p.lat) * j / (k + 1), lng: p.lng + (n.lng - p.lng) * j / (k + 1) }); } }); return pts; }
    const b = bl[0]; return TP.wx.pointsInBounds ? TP.wx.pointsInBounds({ south: b[0], west: b[1], north: b[2], east: b[3] }) : [];
  }
  function estimate() {
    const el = $('#dlEstimate'); if (!el) return;
    const o = readForm(), bl = boundsList(o);
    if (!bl) { el.textContent = o.area === 'rect' ? TP.t('off.drawFirst') : TP.t('off.noRoute'); return; }
    if (+o.zmin > +o.zmax) { el.textContent = TP.t('off.zoomOrder'); return; }
    const srcs = TILE_SRCS.filter(k => o['src_' + k] && TP.tiles.SOURCES[k].bulk);
    const tiles = srcs.length ? TP.tiles.tileList(bl, +o.zmin, +o.zmax) : [];
    const n = tiles.length * srcs.length, kb = tiles.length * srcs.reduce((s, k) => s + TP.tiles.SOURCES[k].avgKB, 0);
    const parts = [`<b>${n.toLocaleString()} ${TP.t('off.tiles')}</b> (≈ ${fmtBytes(kb * 1024)})`];
    if (o.routing && TP.routing && TP.routing.estimateTiles) { try { parts.push(`${TP.routing.estimateTiles(bl).toLocaleString()} ${TP.t('off.routingTiles')}`); } catch { } }
    if (o.osm && TP.osm && TP.osm.estimateCells) { try { parts.push(`${TP.osm.estimateCells(bl)} ${TP.t('off.osmCells')}`); } catch { } }
    if (o.hz && TP.hazards && TP.hazards.estimateCells) { try { parts.push(`${TP.hazards.estimateCells(bl)} ${TP.t('off.hzCells')}`); } catch { } }
    if (o.wx && TP.wx) parts.push(`${wxPoints(o, bl).length} ${TP.t('off.wxPoints')}`);
    el.innerHTML = parts.join(' · ') + (n > MAX_TILES ? `<br><b class="upwind">${TP.t('off.tooMany', { n: MAX_TILES.toLocaleString() })}</b>` : '');
  }
  const MAX_TILES = 60000;

  async function renderOffline() {
    const el = $('#tab-offline'); if (DL.running) return;
    const o = form, z = Math.round(map.getZoom());
    const zOpts = sel => Array.from({ length: 19 }, (_, i) => `<option ${+sel === i ? 'selected' : ''}>${i}</option>`).join('');
    const chk = (name, label, dis) => `<label><input type="checkbox" name="${name}" ${o[name] ? 'checked' : ''} ${dis ? 'disabled' : ''}> ${label}</label>`;
    el.innerHTML = `<p class="small muted" style="margin-top:0">${TP.t('off.intro')}</p>
      <form id="dlForm" onsubmit="return false">
      <h3>1. ${TP.t('off.area')}</h3>
      <div class="checks">
        <label><input type="radio" name="area" value="route" ${o.area === 'route' ? 'checked' : ''}> ${TP.t('off.corridor')}</label>
        <label class="small" style="padding-left:22px">${TP.t('off.width')} <input type="number" name="buffer" min="0.5" max="30" step="0.5" value="${o.buffer}" class="mini"> ${TP.t('unit.nm')}</label>
        <label><input type="radio" name="area" value="view" ${o.area === 'view' ? 'checked' : ''}> ${TP.t('off.view')}</label>
        <label><input type="radio" name="area" value="rect" ${o.area === 'rect' ? 'checked' : ''}> ${TP.t('off.rect')} <button type="button" class="btn sm" data-a="drawRect">${DL.rect ? TP.t('off.redraw') : TP.t('off.draw')}</button></label>
      </div>
      <h3>2. ${TP.t('off.maps')}</h3>
      <div class="checks">${TILE_SRCS.map(k => chk('src_' + k, TP.tiles.name(k) + (TP.tiles.SOURCES[k].bulk ? '' : ` <span class="small muted">– ${TP.t('off.osmPolicy')}</span>`), !TP.tiles.SOURCES[k].bulk)).join('')}</div>
      <div class="row"><label class="fld grow">${TP.t('off.zoomFrom')}<select name="zmin">${zOpts(o.zmin)}</select></label><label class="fld grow">${TP.t('off.zoomTo')}<select name="zmax">${zOpts(o.zmax)}</select></label></div>
      <p class="small muted">${TP.t('off.zoomHint', { z })}</p>
      <h3>3. ${TP.t('off.data')}</h3>
      <div class="checks">
        ${chk('routing', TP.t('off.routing'), !TP.routing)}
        ${chk('osm', TP.t('off.osm'), !TP.osm)}
        <label class="small" style="padding-left:22px"><input type="checkbox" name="osmDetails" ${o.osmDetails ? 'checked' : ''} ${TP.osm ? '' : 'disabled'}> ${TP.t('off.osmDetails')}</label>
        ${chk('hz', TP.t('off.hz'), !(TP.hazards && TP.hazards.downloadArea))}
        ${chk('wx', TP.t('off.wx'), !TP.wx)}
      </div>
      <div class="notice" id="dlEstimate" style="margin-top:8px">…</div>
      <div class="btns" style="margin-top:10px"><button type="button" class="btn primary" data-a="start">${TP.t('off.start')}</button><button type="button" class="btn" data-a="preview">${TP.t('off.preview')}</button></div>
      </form>
      <div id="dlProgress" hidden><div class="progress"><div></div></div><div class="small" id="dlText"></div><button class="btn sm danger" data-a="cancel" style="margin-top:6px">${TP.t('act.cancel')}</button></div>
      <h3>${TP.t('off.stored')}</h3><div id="cacheStats" class="small muted">${TP.t('off.calc')}</div>`;
    estimate(); stats();
  }
  async function stats() {
    const el = $('#cacheStats'); if (!el || !TP.db.db) return;
    const rows = [];
    for (const k of TILE_SRCS) { const n = await TP.db.countPrefix('tiles', k + '/'); rows.push([TP.tiles.name(k), `${n.toLocaleString()} ${TP.t('off.tiles')}`, n ? `tiles:${k}` : '']); }
    const safe = async f => { try { return await f(); } catch { return null; } };
    if (TP.routing && TP.routing.stats) { const s = await safe(TP.routing.stats); if (s) rows.push([TP.t('off.routing'), `${(s.tiles || 0).toLocaleString()} ${TP.t('off.tiles')}${s.bytes ? ' · ' + fmtBytes(s.bytes) : ''}`, s.tiles ? 'routing' : '']); }
    if (TP.hazards && TP.hazards.stats) { const s = await safe(TP.hazards.stats); if (s) rows.push([TP.t('off.hz'), `${s.cells || 0} ${TP.t('off.hzCells')}${s.depth ? ' · ' + s.depth + ' ' + TP.t('off.hzDepth') : ''}`, (s.cells || s.depth) ? 'hz' : '']); }
    if (TP.osm && TP.osm.stats) { const s = await safe(TP.osm.stats); if (s) rows.push([TP.t('off.osm'), `${s.cells || 0} ${TP.t('off.osmCells')} · ${s.details || 0} ${TP.t('off.details')} · ${s.images || 0} ${TP.t('off.images')}`, (s.cells || s.details) ? 'osm' : '']); if (s && s.bundle) rows.push([TP.t('off.bundle'), TP.t('off.bundleVal', { n: (s.bundle.count || 0).toLocaleString(), d: s.bundle.date }), '']); }
    if (TP.fairways) { const f = TP.fairways.info(); if (f && f.count) rows.push([TP.t('off.fairways'), TP.t('off.bundleVal', { n: f.count.toLocaleString(), d: f.date }), '']); }
    if (TP.wx && TP.wx.stats) { const s = await safe(TP.wx.stats); if (s) rows.push([TP.t('off.wx'), `${s.points || 0} ${TP.t('off.wxPoints')}${s.newest ? ' · ' + TP.util.fmtDateTime(new Date(s.newest)) : ''}`, s.points ? 'wx' : '']); }
    let est = ''; try { const e = await navigator.storage.estimate(); est = TP.t('off.usage', { u: fmtBytes(e.usage || 0), q: fmtBytes(e.quota || 0) }); } catch { }
    let pers = ''; try { pers = (await navigator.storage.persisted()) ? ' ' + TP.t('off.persistOn') : ` <button class="btn sm" data-a="persist">${TP.t('off.persist')}</button>`; } catch { }
    if (!$('#cacheStats')) return;
    el.innerHTML = `<table class="tbl">${rows.map(r => `<tr><td>${r[0]}</td><td class="num">${r[1]}</td><td class="num"><button class="btn sm danger" data-a="clear" data-what="${r[2]}" ${r[2] ? '' : 'disabled'}>${TP.t('act.delete')}</button></td></tr>`).join('')}</table><p>${est}${pers}</p>`;
  }
  const offEl = $('#tab-offline');
  offEl.addEventListener('change', estimate);
  offEl.addEventListener('input', TP.util.debounce(estimate, 200));
  offEl.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b) return;
    switch (b.dataset.a) {
      case 'drawRect': offEl.querySelector('input[name=area][value=rect]').checked = true; readForm(); A.setMode('rect'); break;
      case 'preview': preview(); break;
      case 'start': startDownload(); break;
      case 'cancel': DL.ctl && DL.ctl.abort(); break;
      case 'persist': try { await navigator.storage.persist(); } catch { } stats(); break;
      case 'clear': {
        const w = b.dataset.what; if (!w || !(await A.confirm(TP.t('off.clearQ')))) break;
        if (w.startsWith('tiles:')) { await TP.db.deletePrefix('tiles', w.slice(6) + '/'); A.redrawTiles(); }
        if (w === 'routing') await TP.routing.clear();
        if (w === 'osm') { await TP.osm.clear(); A.osmCtl && A.osmCtl.refresh(); }
        if (w === 'hz') { await TP.hazards.clear(); }
        if (w === 'wx') await TP.wx.clear();
        stats(); break;
      }
    }
  });
  function preview() {
    const o = readForm(), bl = boundsList(o); A.helperLayer.clearLayers(); if (!bl) return;
    const all = L.latLngBounds([]);
    bl.forEach(b => { const r = L.rectangle([[b[0], b[1]], [b[2], b[3]]], { color: '#f0a020', weight: 1, fillOpacity: .1, interactive: false }).addTo(A.helperLayer); all.extend(r.getBounds()); });
    if (all.isValid()) map.fitBounds(all, { padding: [20, 20] });
    setTimeout(() => A.helperLayer.clearLayers(), 8000);
  }
  async function startDownload() {
    const o = readForm(), bl = boundsList(o);
    if (!bl) return toast(TP.t('off.noArea'));
    if (!navigator.onLine || S.settings.offlineMode) return toast(TP.t('net.offline'));
    const srcs = TILE_SRCS.filter(k => o['src_' + k] && TP.tiles.SOURCES[k].bulk);
    const tiles = srcs.length ? TP.tiles.tileList(bl, +o.zmin, +o.zmax) : [];
    const jobs = []; srcs.forEach(s => tiles.forEach(k => jobs.push(s + '/' + k)));
    if (jobs.length > MAX_TILES) return toast(TP.t('off.tooMany', { n: MAX_TILES.toLocaleString() }), 4000);
    try { await navigator.storage.persist(); } catch { }
    DL.running = true; DL.ctl = new AbortController(); const signal = DL.ctl.signal;
    $('#dlForm').hidden = true; $('#dlProgress').hidden = false;
    const bar = $('#dlProgress .progress > div'), txt = $('#dlText');
    const phases = [];
    if (jobs.length) phases.push(['maps', async set => { const st = await TP.tiles.download(jobs, { signal, onProgress: (f, s) => set(f, `${s.got + s.skipped}/${s.total} · ${fmtBytes(s.bytes)}${s.failed ? ' · ' + TP.t('off.failed') + ' ' + s.failed : ''}`) }); return `${TP.t('off.maps')}: ${st.got} ${TP.t('off.new')}`; }]);
    if (o.routing && TP.routing) phases.push(['routing', async set => { const r = await TP.routing.downloadArea(bl, { signal, onProgress: (f, s) => set(typeof f === 'number' ? f : 0, typeof s === 'string' ? s : '') }); return `${TP.t('off.routing')}: ${r ? (r.fetched || 0) : 0} ${TP.t('off.new')}`; }]);
    if (o.osm && TP.osm) phases.push(['osm', async set => { const r = await TP.osm.downloadArea(bl, { withDetails: !!o.osmDetails, signal, onProgress: (f, s) => set(typeof f === 'number' ? f : 0, typeof s === 'string' ? s : '') }); return `${TP.t('off.osm')}: ${r ? (r.places || 0) : 0}`; }]);
    if (o.hz && TP.hazards && TP.hazards.downloadArea) phases.push(['hz', async set => { const r = await TP.hazards.downloadArea(bl, { signal, onProgress: (f, s) => set(typeof f === 'number' ? f : 0, typeof s === 'string' ? s : '') }); return `${TP.t('off.hz')}: ${r ? (r.cells || 0) : 0}`; }]);
    if (o.wx && TP.wx) phases.push(['wx', async set => { const pts = wxPoints(o, bl); const r = await TP.wx.prefetch(pts, { signal, onProgress: p => set(p && p.total ? p.done / p.total : 0, p ? `${p.done}/${p.total}` : '') }); return `${TP.t('off.wx')}: ${r ? r.fetched + r.cached : 0}`; }]);
    const results = [];
    for (let i = 0; i < phases.length && !signal.aborted; i++) {
      const [key, fn] = phases[i];
      const set = (f, s) => { bar.style.width = ((i + Math.max(0, Math.min(1, f || 0))) / phases.length * 100).toFixed(1) + '%'; txt.textContent = `${TP.t('off.phase.' + key)} (${i + 1}/${phases.length}) ${s || ''}`; };
      set(0, '');
      try { results.push(await fn(set)); } catch (err) { console.error(err); results.push(`${TP.t('off.phase.' + key)}: ${TP.t('off.error')} (${err.message})`); }
    }
    DL.running = false;
    toast(signal.aborted ? TP.t('off.aborted') : TP.t('off.done') + ' ' + results.join(' · '), 6000);
    renderOffline(); A.redrawTiles(); A.osmCtl && A.osmCtl.refresh();
  }

  /* ---------- Rechteck zeichnen ---------- */
  let rStart = null, rTmp = null;
  A.registerMode('rect', {
    banner: () => TP.t('off.rectBanner'),
    enter() { map.dragging.disable(); },
    exit() { map.dragging.enable(); if (rTmp) A.helperLayer.removeLayer(rTmp); rStart = rTmp = null; },
  });
  map.on('mousedown', e => { if (S.mode !== 'rect') return; rStart = e.latlng; rTmp = L.rectangle([rStart, rStart], { color: '#f0a020', weight: 2, dashArray: '6 4' }).addTo(A.helperLayer); });
  map.on('mousemove', e => { if (rStart && rTmp) rTmp.setBounds([rStart, e.latlng]); });
  map.on('mouseup', e => {
    if (S.mode !== 'rect' || !rStart) return;
    DL.rect = L.latLngBounds(rStart, e.latlng); rStart = null;
    if (DL.rectLayer) A.helperLayer.removeLayer(DL.rectLayer);
    DL.rectLayer = rTmp; rTmp = null; form.area = 'rect';
    A.setMode(null); A.showTab('offline'); toast(TP.t('off.rectDone'));
  });

  TP.on('tab', n => { if (n === 'offline') renderOffline(); if (n === 'trips') renderTrips(); });
  TP.on('trip', () => { renderTrips(); if (A.currentTab() === 'offline' && !DL.running) estimate(); });
  TP.on('rerender', () => { renderTrips(); if (A.currentTab() === 'offline') renderOffline(); });
  map.on('moveend', () => { if (A.currentTab() === 'offline' && !DL.running) estimate(); });

  TP.i18n.add({
    de: {
      'data.newTrip': 'Neuer Törn', 'data.namePh': 'z. B. Kornaten 2027', 'data.importGpx': 'GPX importieren', 'data.noTrips': 'Noch keine Törns gespeichert.', 'data.dup': 'Duplizieren', 'data.copy': 'Kopie',
      'data.delTripQ': 'Törn „{name}“ löschen?', 'data.backup': 'Datensicherung', 'data.backupHint': 'Alle Törns, Orte und Notizen liegen lokal in diesem Browser. Erstelle regelmäßig eine Sicherung.',
      'data.backupExport': 'Sicherung exportieren', 'data.backupExportPhotos': 'Sicherung inkl. Fotos', 'data.backupImport': 'Sicherung importieren', 'data.merge': 'Zusammenführen',
      'data.restoreInfo': '{t} Törns und {p} Orte gefunden. Einträge mit gleicher ID werden überschrieben.', 'data.restored': 'Sicherung importiert', 'data.badFormat': 'Unbekanntes Format',
      'data.noGpx': 'Keine gültige GPX-Datei', 'data.noPoints': 'Keine Punkte gefunden', 'data.noWpt': 'Keine Wegpunkte (wpt) gefunden', 'data.imported': '{n} Wegpunkte importiert',
      'data.placesImported': '{n} Orte importiert', 'data.importFail': 'Import fehlgeschlagen: {m}',
      'off.intro': 'Lade Karten, Wasser-Routingdaten, Häfen/Schleusen und Wetter für dein Revier, solange du Internet hast. Danach funktioniert der Planer auch ohne Verbindung.',
      'off.area': 'Gebiet', 'off.corridor': 'Korridor entlang der aktuellen Route', 'off.width': 'Breite links/rechts:', 'off.view': 'Aktueller Kartenausschnitt', 'off.rect': 'Eigenes Rechteck', 'off.draw': 'Auf Karte zeichnen', 'off.redraw': 'Neu zeichnen',
      'off.maps': 'Karten', 'off.osmPolicy': 'Massen-Download laut OSM-Richtlinie nicht erlaubt; wird beim Ansehen gespeichert', 'off.zoomFrom': 'Zoom von', 'off.zoomTo': 'bis',
      'off.zoomHint': 'Aktuelle Zoomstufe: {z}. Für Ansteuerungen/Buchten 15–16, Übersicht 8–12. Jede Stufe mehr ≈ 4× so viele Kacheln.',
      'off.data': 'Weitere Daten', 'off.routing': 'Wasserflächen für Land-Umfahrung (Routing)', 'off.osm': 'Häfen, Ankerplätze, Schleusen (OSM)', 'off.osmDetails': 'inkl. Details & Bilder (langsamer)', 'off.hz': 'Brücken, Sperrgebiete, Wasserstraßen (Revierprüfung)', 'off.hzCells': 'Prüfzellen', 'off.hzDepth': 'Tiefenprofile', 'off.phase.hz': 'Revierdaten', 'off.wx': 'Wind, Strom & Gezeiten (Vorhersage)',
      'off.start': 'Herunterladen', 'off.preview': 'Gebiet anzeigen', 'off.stored': 'Gespeicherte Daten', 'off.calc': 'Wird berechnet …', 'off.tiles': 'Kacheln', 'off.routingTiles': 'Routing-Kacheln', 'off.osmCells': 'Gebietszellen', 'off.bundle': 'Orte (mitgeliefert)', 'off.fairways': 'Fahrwasser (mitgeliefert)', 'off.bundleVal': '{n} Einträge · Stand {d}',
      'off.wxPoints': 'Wetterpunkte', 'off.details': 'Details', 'off.images': 'Bilder', 'off.tooMany': 'Zu viele Kacheln (max. {n}). Gebiet oder Zoom verkleinern.', 'off.drawFirst': 'Bitte zuerst ein Rechteck auf der Karte zeichnen.',
      'off.noRoute': 'Der aktuelle Törn hat noch keine Route.', 'off.zoomOrder': 'Start-Zoom muss ≤ End-Zoom sein.', 'off.noArea': 'Kein Gebiet ausgewählt', 'off.failed': 'Fehler', 'off.new': 'neu', 'off.error': 'Fehler',
      'off.aborted': 'Download abgebrochen', 'off.done': 'Fertig.', 'off.usage': 'Belegt: {u} von ca. {q}.', 'off.persistOn': 'Dauerhafte Speicherung: aktiv ✓', 'off.persist': 'Dauerhafte Speicherung anfordern',
      'off.clearQ': 'Diese gespeicherten Daten löschen?', 'off.rectBanner': 'Rechteck mit gedrückter Maustaste aufziehen', 'off.rectDone': 'Gebiet gewählt',
      'off.phase.maps': 'Karten', 'off.phase.routing': 'Routing-Daten', 'off.phase.osm': 'Häfen & Schleusen', 'off.phase.wx': 'Wetter & Gezeiten',
    },
    en: {
      'data.newTrip': 'New trip', 'data.namePh': 'e.g. Kornati 2027', 'data.importGpx': 'Import GPX', 'data.noTrips': 'No trips saved yet.', 'data.dup': 'Duplicate', 'data.copy': 'copy',
      'data.delTripQ': 'Delete trip “{name}”?', 'data.backup': 'Backup', 'data.backupHint': 'All trips, places and notes are stored locally in this browser. Make regular backups.',
      'data.backupExport': 'Export backup', 'data.backupExportPhotos': 'Backup incl. photos', 'data.backupImport': 'Import backup', 'data.merge': 'Merge',
      'data.restoreInfo': 'Found {t} trips and {p} places. Entries with the same ID will be overwritten.', 'data.restored': 'Backup imported', 'data.badFormat': 'Unknown format',
      'data.noGpx': 'Not a valid GPX file', 'data.noPoints': 'No points found', 'data.noWpt': 'No waypoints (wpt) found', 'data.imported': '{n} waypoints imported',
      'data.placesImported': '{n} places imported', 'data.importFail': 'Import failed: {m}',
      'off.intro': 'Download maps, water routing data, harbours/locks and weather for your cruising area while you have internet. The planner then works without a connection.',
      'off.area': 'Area', 'off.corridor': 'Corridor along the current route', 'off.width': 'Width each side:', 'off.view': 'Current map view', 'off.rect': 'Custom rectangle', 'off.draw': 'Draw on map', 'off.redraw': 'Redraw',
      'off.maps': 'Maps', 'off.osmPolicy': 'bulk download not allowed by OSM policy; stored while viewing', 'off.zoomFrom': 'Zoom from', 'off.zoomTo': 'to',
      'off.zoomHint': 'Current zoom: {z}. For approaches/bays use 15–16, overview 8–12. Each level ≈ 4× as many tiles.',
      'off.data': 'More data', 'off.routing': 'Water areas for routing around land', 'off.osm': 'Harbours, anchorages, locks (OSM)', 'off.osmDetails': 'incl. details & photos (slower)', 'off.hz': 'Bridges, restricted areas, waterways (route check)', 'off.hzCells': 'check cells', 'off.hzDepth': 'depth profiles', 'off.phase.hz': 'Route-check data', 'off.wx': 'Wind, current & tides (forecast)',
      'off.start': 'Download', 'off.preview': 'Show area', 'off.stored': 'Stored data', 'off.calc': 'Calculating …', 'off.tiles': 'tiles', 'off.routingTiles': 'routing tiles', 'off.osmCells': 'area cells', 'off.bundle': 'Places (bundled)', 'off.fairways': 'Fairways (bundled)', 'off.bundleVal': '{n} entries · as of {d}',
      'off.wxPoints': 'weather points', 'off.details': 'details', 'off.images': 'images', 'off.tooMany': 'Too many tiles (max. {n}). Reduce area or zoom.', 'off.drawFirst': 'Please draw a rectangle on the map first.',
      'off.noRoute': 'The current trip has no route yet.', 'off.zoomOrder': 'Start zoom must be ≤ end zoom.', 'off.noArea': 'No area selected', 'off.failed': 'failed', 'off.new': 'new', 'off.error': 'error',
      'off.aborted': 'Download cancelled', 'off.done': 'Done.', 'off.usage': 'Used: {u} of approx. {q}.', 'off.persistOn': 'Persistent storage: on ✓', 'off.persist': 'Request persistent storage',
      'off.clearQ': 'Delete this stored data?', 'off.rectBanner': 'Drag a rectangle with the mouse button held down', 'off.rectDone': 'Area selected',
      'off.phase.maps': 'Maps', 'off.phase.routing': 'Routing data', 'off.phase.osm': 'Harbours & locks', 'off.phase.wx': 'Weather & tides',
    },
  });
})(window.TP);
