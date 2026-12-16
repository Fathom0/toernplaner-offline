/* Törnplaner – App-Grundgerüst: Karte, Ebenen, Modi, Dialoge, Einstellungen, Suche, GPS, Start. */
'use strict';
(function (TP) {
  const { $, $$, esc, toast } = TP.util;
  const S = TP.S, St = TP.state;
  const A = TP.app = {};

  /* ======================= Speichern / Änderungen ======================= */
  let saveTimer;
  A.save = () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (!TP.db.db) return;
      TP.db.put('kv', 'trips', S.trips); TP.db.put('kv', 'pois', S.pois); TP.db.put('kv', 'placeExtras', S.placeExtras);
      TP.db.put('kv', 'settings', S.settings); TP.db.put('kv', 'activeId', S.activeId); TP.db.put('kv', 'schema', St.SCHEMA);
    }, 250);
  };
  /** Nach Änderungen am aktiven Törn: speichern, Verlauf, neu zeichnen */
  A.changed = () => { St.record(); A.save(); TP.emit('trip'); updateUndo(); };
  const updateUndo = () => { $('#btnUndo').disabled = !St.canUndo(); $('#btnRedo').disabled = !St.canRedo(); };
  A.undo = () => { if (St.undo()) { A.save(); TP.emit('trip'); updateUndo(); toast(TP.t('msg.undone')); } };
  A.redo = () => { if (St.redo()) { A.save(); TP.emit('trip'); updateUndo(); } };
  A.setActive = id => { S.activeId = id; St.resetHistory(); A.save(); TP.emit('trip'); updateUndo(); };

  /* ======================= Dialoge ======================= */
  A.dialog = ({ title, body, ok = TP.t('act.ok'), cancel = TP.t('act.cancel'), danger = false, onOpen, wide = false }) => new Promise(res => {
    const dlg = $('#dlg'), form = $('#dlgForm');
    dlg.classList.toggle('wide', wide);
    form.innerHTML = `<div class="dlg-head">${title}</div><div class="dlg-body">${body}</div>
      <div class="dlg-foot">${cancel ? `<button class="btn" value="cancel" formnovalidate>${cancel}</button>` : ''}
      ${ok ? `<button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${ok}</button>` : ''}</div>`;
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return res(null);
      const data = {}; new FormData(form).forEach((v, k) => (data[k] = v));
      $$('input[type=checkbox]', form).forEach(c => (data[c.name] = c.checked));
      res(data);
    };
    dlg.returnValue = ''; dlg.showModal(); onOpen && onOpen(form);
    const first = $('input:not([type=checkbox]),select,textarea', form); first && first.focus();
  });
  A.confirm = (msg, ok = TP.t('act.delete')) => A.dialog({ title: TP.t('dlg.confirm'), body: `<p>${msg}</p>`, ok, danger: true }).then(Boolean);
  A.lightbox = url => { const lb = $('#lightbox'); $('img', lb).src = url; lb.hidden = false; };
  $('#lightbox').addEventListener('click', () => ($('#lightbox').hidden = true));

  /** Fortschrittsbanner für längere Aktionen. Rückgabe {update(text), done(), signal} */
  A.busy = (text, cancellable = true) => {
    const ctl = new AbortController(), b = $('#busyBanner');
    $('#busyText').textContent = text; $('#busyCancel').hidden = !cancellable; b.hidden = false;
    $('#busyCancel').onclick = () => ctl.abort();
    return { signal: ctl.signal, update: t => ($('#busyText').textContent = t), done: () => (b.hidden = true) };
  };

  /* ======================= Karte ======================= */
  const map = A.map = TP.map = L.map('map', { zoomControl: true, worldCopyJump: true, maxZoom: 20, doubleClickZoom: true });
  map.zoomControl.setPosition('bottomright');
  L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);
  const NmScale = L.Control.extend({
    options: { position: 'bottomleft' },
    onAdd() { this._d = L.DomUtil.create('div', 'nm-scale'); map.on('load moveend zoomend', this._upd, this); return this._d; },
    _upd() {
      if (!map._loaded) return;
      const y = map.getSize().y / 2, a = map.containerPointToLatLng([0, y]), b = map.containerPointToLatLng([100, y]);
      const nm = a.distanceTo(b) / 1852, p = 10 ** Math.floor(Math.log10(nm)), n = [1, 2, 5].map(k => k * p).filter(v => v <= nm).pop() || p;
      this._d.style.width = Math.round(100 * n / nm) + 'px'; this._d.textContent = `${n >= 1 ? n : TP.util.fmtNum(n, 2)} ${TP.t('unit.nm')}`;
    },
  });
  new NmScale().addTo(map);

  const layers = A.layers = {};
  ['sat', 'osm', 'labels', 'sea', 'depth'].forEach((k, i) => (layers[k] = new TP.tiles.CachedLayer(k, { zIndex: [1, 1, 5, 6, 3][i] })));
  A.routeLayer = L.layerGroup().addTo(map);
  A.extraLayer = L.layerGroup().addTo(map);   // Ausweichhäfen, Am-Wind-Markierungen
  A.trackLayer = L.layerGroup().addTo(map);   // Logbuch-Tracks
  A.poiLayer = L.layerGroup();
  A.helperLayer = L.layerGroup().addTo(map);  // Download-Gebiet, Messen
  map.createPane('osmPane').style.zIndex = 590;

  A.applyLayers = () => {
    const st = S.settings;
    ['sat', 'osm'].forEach(k => (st.base === k ? map.addLayer(layers[k]) : map.removeLayer(layers[k])));
    st.sea ? map.addLayer(layers.sea) : map.removeLayer(layers.sea);
    st.labels ? map.addLayer(layers.labels) : map.removeLayer(layers.labels);
    if (st.depth) { layers.depth.setOpacity(st.depthOpacity || 0.55); map.addLayer(layers.depth); } else map.removeLayer(layers.depth);
    st.showPois ? map.addLayer(A.poiLayer) : map.removeLayer(A.poiLayer);
    if (A.osmCtl) st.showOsm ? map.addLayer(A.osmCtl.layer) : map.removeLayer(A.osmCtl.layer);
    if (A.windCtl) {
      if (st.showWind) { map.addLayer(A.windCtl.layer); A.timeCtl && A.timeCtl.addTo(map); }
      else { map.removeLayer(A.windCtl.layer); A.timeCtl && A.timeCtl.remove(); }
    }
    $$('input[name=base]').forEach(r => (r.checked = r.value === st.base));
    $('#ovSea').checked = st.sea; $('#ovLabels').checked = st.labels; $('#ovPois').checked = st.showPois; $('#ovDepth').checked = st.depth;
    $('#ovOsm').checked = st.showOsm; $('#ovWind').checked = st.showWind;
    $('#optOffline').checked = st.offlineMode; $('#optAutoCache').checked = st.autoCache;
    $('[data-act=wind]').classList.toggle('on', st.showWind);
    updateNet();
  };
  A.redrawTiles = () => Object.values(layers).forEach(l => map.hasLayer(l) && l.redraw());

  $('#layersPanel').addEventListener('change', e => {
    const st = S.settings, t = e.target;
    if (t.name === 'base') st.base = t.value;
    const m = { ovSea: 'sea', ovLabels: 'labels', ovPois: 'showPois', ovDepth: 'depth', ovOsm: 'showOsm', ovWind: 'showWind', optAutoCache: 'autoCache' };
    if (m[t.id]) st[m[t.id]] = t.checked;
    if (t.id === 'optOffline') { st.offlineMode = t.checked; A.redrawTiles(); }
    A.applyLayers(); A.save();
  });

  /* ======================= Einstellungen / Theme / Sprache ======================= */
  A.applyTheme = () => { document.documentElement.dataset.theme = S.settings.theme || 'light'; };
  $('#settingsPanel').addEventListener('change', e => {
    const st = S.settings, t = e.target;
    if (t.id === 'setLang') { st.lang = t.value; TP.i18n.setLang(t.value); }
    if (t.id === 'setTheme') { st.theme = t.value; A.applyTheme(); }
    if (t.id === 'setAutoRoute') st.autoRoute = t.checked;
    if (t.id === 'setCurrentEta') { st.currentEta = t.checked; TP.emit('trip'); }
    if (t.id === 'setUpwind') { st.upwindAngle = Math.max(20, Math.min(90, +t.value || 45)); TP.emit('trip'); }
    A.save();
  });
  const syncSettingsPanel = () => {
    $('#setLang').value = TP.i18n.lang; $('#setTheme').value = S.settings.theme || 'light';
    $('#setAutoRoute').checked = S.settings.autoRoute !== false; $('#setUpwind').value = S.settings.upwindAngle || 45;
    $('#setCurrentEta').checked = S.settings.currentEta !== false;
  };
  TP.on('lang', () => { TP.i18n.apply(); updateNet(); syncSettingsPanel(); A.setMode(S.mode); TP.emit('trip'); TP.emit('pois'); TP.emit('rerender'); });

  /* ======================= Sidebar ======================= */
  let currentTab = 'trip';
  A.showTab = name => {
    $('#sidebar').classList.add('open'); currentTab = name;
    $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    $$('.tab-body').forEach(s => (s.hidden = s.id !== 'tab-' + name));
    TP.emit('tab', name);
    setTimeout(() => map.invalidateSize(), 220);
  };
  A.currentTab = () => currentTab;
  $$('.tabs button').forEach(b => b.addEventListener('click', () => A.showTab(b.dataset.tab)));
  $('#sbClose').onclick = () => { $('#sidebar').classList.remove('open'); setTimeout(() => map.invalidateSize(), 220); };
  $('#sbOpen').onclick = () => A.showTab(currentTab);
  $('#btnUndo').onclick = A.undo; $('#btnRedo').onclick = A.redo;

  /* ======================= Modi ======================= */
  const modeHandlers = {};   // name → {click(e), enter(), exit(), banner()}
  A.registerMode = (name, h) => (modeHandlers[name] = h);
  A.setMode = m => {
    const prev = S.mode;
    if (prev && prev !== m && modeHandlers[prev] && modeHandlers[prev].exit) modeHandlers[prev].exit();
    S.mode = m || null;
    $('#map').className = m ? 'mode-' + m : '';
    ['route', 'poi', 'measure'].forEach(k => $(`[data-act=${k}]`).classList.toggle('on', m === k));
    const ban = $('#modeBanner'), h = m && modeHandlers[m];
    ban.hidden = !m;
    if (m) ban.innerHTML = `<span>${h && h.banner ? h.banner() : ''}</span><button class="btn sm" data-i18n="act.done">${TP.t('act.done')}</button>`;
    if (m && h && h.enter && prev !== m) h.enter();
    TP.emit('mode', m);
  };
  $('#modeBanner').addEventListener('click', e => { if (e.target.closest('button')) A.setMode(null); });
  map.on('click', e => { const h = S.mode && modeHandlers[S.mode]; if (h && h.click) h.click(e); });
  map.on('mousemove', e => ($('#cursorPos').textContent = TP.nav.fmtLatLng(e.latlng)));

  document.addEventListener('keydown', e => {
    const typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName) || $('#dlg').open;
    if (e.key === 'Escape' && S.mode && !$('#dlg').open) A.setMode(null);
    if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? A.redo() : A.undo(); }
    if (!typing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); A.redo(); }
    if (!typing && S.mode && modeHandlers[S.mode] && modeHandlers[S.mode].key) modeHandlers[S.mode].key(e);
  });

  /* ---------- Messen (Lineal) ---------- */
  let mPts = [], mLine = null, mGroup = L.layerGroup();
  const measureLabel = () => {
    if (mPts.length < 2) return TP.t('measure.start');
    const tot = TP.nav.pathLength(mPts), last = TP.nav.rhumb(mPts[mPts.length - 2], mPts[mPts.length - 1]);
    return `${TP.util.fmtNum(tot, 2)} ${TP.t('unit.nm')} · ${TP.t('measure.last')} ${TP.util.fmtNum(last.dist, 2)} ${TP.t('unit.nm')} ${TP.util.fmtDeg(last.brg)}`;
  };
  const drawMeasure = () => {
    mGroup.clearLayers();
    if (!mPts.length) return;
    mLine = L.polyline(mPts, { color: '#ffeb3b', weight: 3, dashArray: '8 6', interactive: false }).addTo(mGroup);
    mPts.forEach((p, i) => L.circleMarker(p, { radius: 4, color: '#222', weight: 1, fillColor: '#ffeb3b', fillOpacity: 1, interactive: false }).addTo(mGroup)
      .bindTooltip(i ? `${TP.util.fmtNum(TP.nav.pathLength(mPts.slice(0, i + 1)), 2)} ${TP.t('unit.nm')} · ${TP.util.fmtDeg(TP.nav.rhumb(mPts[i - 1], p).brg)}` : TP.t('measure.startpt'), { permanent: i === mPts.length - 1, direction: 'right', className: 'measure-tip' }));
    $('#modeBanner span').textContent = measureLabel();
  };
  A.registerMode('measure', {
    banner: measureLabel,
    enter() { mPts = []; mGroup.addTo(map); drawMeasure(); },
    exit() { mPts = []; mGroup.clearLayers(); map.removeLayer(mGroup); },
    click(e) { mPts.push(e.latlng); drawMeasure(); },
    key(e) { if (e.key === 'Backspace' || e.key === 'Delete') { mPts.pop(); drawMeasure(); } },
  });

  /* ======================= Toolbar ======================= */
  const togglePop = (id, btn) => { const p = $(id); const show = p.hidden; $$('.popover').forEach(x => (x.hidden = true)); $$('#toolbar button[data-act=layers],#toolbar button[data-act=settings]').forEach(b => b.classList.remove('on')); p.hidden = !show; btn.classList.toggle('on', show); };
  $$('.popover [data-close]').forEach(b => (b.onclick = () => { b.closest('.popover').hidden = true; $$('#toolbar button[data-act=layers],#toolbar button[data-act=settings]').forEach(x => x.classList.remove('on')); }));
  $('#toolbar').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    switch (b.dataset.act) {
      case 'search': A.toggleSearch(); break;
      case 'route': A.setMode(S.mode === 'route' ? null : 'route'); if (S.mode === 'route') A.showTab('trip'); break;
      case 'measure': A.setMode(S.mode === 'measure' ? null : 'measure'); break;
      case 'poi': A.setMode(S.mode === 'poi' ? null : 'poi'); break;
      case 'layers': togglePop('#layersPanel', b); break;
      case 'settings': syncSettingsPanel(); togglePop('#settingsPanel', b); break;
      case 'wind': S.settings.showWind = !S.settings.showWind; A.applyLayers(); A.save(); if (S.settings.showWind && !TP.wx) toast(TP.t('msg.moduleMissing')); break;
      case 'locate': A.toggleLocate(); break;
      case 'help': showHelp(); break;
    }
  });

  /* ======================= Online-Status ======================= */
  function updateNet() {
    const el = $('#netState'), on = TP.net.isOnline();
    el.className = 'pill ' + (on ? 'on' : 'off');
    el.textContent = S.settings.offlineMode ? TP.t('net.offlineMode') : navigator.onLine === false ? TP.t('net.offline') : TP.t('net.online');
  }
  A.updateNet = updateNet;
  window.addEventListener('online', () => { updateNet(); A.redrawTiles(); });
  window.addEventListener('offline', updateNet);
  map.on('moveend', () => { S.settings.view = { c: map.getCenter(), z: map.getZoom() }; A.save(); });

  /* ======================= Suche ======================= */
  let searchSel = -1, searchItems = [];
  A.toggleSearch = () => {
    const box = $('#searchBox'), b = $('[data-act=search]'); box.hidden = !box.hidden; b.classList.toggle('on', !box.hidden);
    if (!box.hidden) { $('#searchInput').focus(); $('#searchInput').select(); runSearch($('#searchInput').value); }
  };
  async function runSearch(q, online = false) {
    const box = $('#searchResults'); q = q.trim(); searchItems = [];
    if (!q) { box.innerHTML = ''; return; }
    const ll = TP.nav.parseCoord(q);
    if (ll) searchItems.push({ label: TP.t('search.coord'), sub: TP.nav.fmtLatLng(ll), ll, zoom: 14, coord: true });
    const lq = q.toLowerCase();
    S.pois.filter(p => p.name.toLowerCase().includes(lq)).slice(0, 10).forEach(p => searchItems.push({ label: p.name, sub: TP.t('search.ownPlace'), ll: L.latLng(p), zoom: 14, poi: p }));
    S.trips.forEach(t => t.waypoints.forEach((w, i) => { if (w.name && w.name.toLowerCase().includes(lq)) searchItems.push({ label: w.name, sub: TP.t('search.wp', { n: i + 1, trip: t.name }), ll: L.latLng(w), zoom: 14, trip: t.id }); }));
    if (TP.osm && TP.osm.search) {
      try { (await TP.osm.search(q, { near: map.getCenter() })).slice(0, 15).forEach(p => searchItems.push({ label: TP.osm.displayName ? TP.osm.displayName(p) : (p.name || TP.t('kind.' + p.kind)), sub: TP.t('kind.' + p.kind), ll: L.latLng(p.lat, p.lng), zoom: 15, osm: p })); } catch { }
    }
    searchItems = searchItems.slice(0, 40);
    if (!online) searchItems.push({ label: TP.net.isOnline() ? '🌐 ' + TP.t('search.online') : TP.t('search.offline'), sub: 'OpenStreetMap Nominatim', online: true });
    drawResults();
  }
  const drawResults = () => ($('#searchResults').innerHTML = searchItems.map((r, i) => `<div class="sr ${i === searchSel ? 'sel' : ''}" data-i="${i}">${esc(r.label)}<small>${esc(r.sub)}</small></div>`).join(''));
  async function onlineSearch(q) {
    if (!TP.net.isOnline()) return toast(TP.t('net.offline'));
    $('#searchResults').innerHTML = `<div class="sr">${TP.t('search.searching')}</div>`;
    try {
      const data = await TP.net.fetchJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=${TP.i18n.lang}&q=${encodeURIComponent(q)}`);
      await runSearch(q, true);
      searchItems = searchItems.concat(data.map(d => ({ label: d.name || d.display_name.split(',')[0], sub: d.display_name, ll: L.latLng(+d.lat, +d.lon), zoom: 13 })));
      if (!data.length) searchItems.push({ label: TP.t('search.none'), sub: '' });
      drawResults();
    } catch { toast(TP.t('search.failed')); }
  }
  function pickResult(i) {
    const r = searchItems[i]; if (!r) return;
    if (r.online) return onlineSearch($('#searchInput').value);
    if (!r.ll) return;
    if (r.trip && r.trip !== S.activeId) A.setActive(r.trip);
    map.setView(r.ll, r.zoom);
    if (r.poi) A.openPoiPopup && A.openPoiPopup(r.poi);
    else if (r.osm) A.showPlaceInfo && A.showPlaceInfo(r.osm);
    else {
      const p = L.popup().setLatLng(r.ll).setContent(`<h4>${esc(r.label)}</h4><div class="pp-coord">${TP.nav.fmtLatLng(r.ll)}</div>
        <div class="btns"><button class="btn sm primary" data-a="wp">+ ${TP.t('act.toRoute')}</button><button class="btn sm" data-a="poi">${TP.t('act.saveAsPlace')}</button></div>`).openOn(map);
      p.getElement().addEventListener('click', e => {
        const a = e.target.dataset.a; if (!a) return; map.closePopup();
        if (a === 'wp') A.addWaypoint(r.ll, { name: r.coord ? '' : r.label });
        if (a === 'poi') A.editPoi({ id: TP.util.uid(), lat: r.ll.lat, lng: r.ll.lng, name: r.coord ? '' : r.label, type: 'marina', notes: '', rating: 0, photos: [] }, true);
      });
    }
    $('#searchBox').hidden = true; $('[data-act=search]').classList.remove('on');
  }
  $('#searchInput').addEventListener('input', TP.util.debounce(e => { searchSel = -1; runSearch(e.target.value); }, 150));
  $('#searchInput').addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { searchSel = Math.min(searchItems.length - 1, searchSel + 1); drawResults(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { searchSel = Math.max(0, searchSel - 1); drawResults(); e.preventDefault(); }
    else if (e.key === 'Enter') { if (searchSel >= 0) pickResult(searchSel); else if (searchItems[0] && searchItems[0].ll) pickResult(0); else onlineSearch(e.target.value); }
    else if (e.key === 'Escape') A.toggleSearch();
  });
  $('#searchResults').addEventListener('click', e => { const r = e.target.closest('.sr'); if (r && r.dataset.i) pickResult(+r.dataset.i); });

  /* ======================= GPS ======================= */
  let watchId = null, posMarker = null, posCircle = null, firstFix = false;
  A.lastFix = null;
  /** Gemeinsame Positionsquelle für Anzeige und Logbuch */
  const gpsUsers = new Set();
  A.gps = {
    start(user) {
      gpsUsers.add(user);
      if (watchId !== null) return true;
      if (!navigator.geolocation) { toast(TP.t('gps.na')); return false; }
      watchId = navigator.geolocation.watchPosition(p => { A.lastFix = p; TP.emit('fix', p); }, err => { toast(TP.t('gps.err', { m: err.message }), 4000); TP.emit('fixerror', err); }, { enableHighAccuracy: true, maximumAge: 3000, timeout: 30000 });
      return true;
    },
    stop(user) { gpsUsers.delete(user); if (!gpsUsers.size && watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; } },
  };
  A.toggleLocate = () => {
    const btn = $('[data-act=locate]');
    if (btn.classList.contains('on')) { btn.classList.remove('on'); A.gps.stop('locate'); posMarker && map.removeLayer(posMarker); posCircle && map.removeLayer(posCircle); posMarker = posCircle = null; return; }
    if (A.gps.start('locate')) { btn.classList.add('on'); firstFix = true; toast(TP.t('gps.locating')); if (A.lastFix) showFix(A.lastFix); }
  };
  function showFix(p) {
    if (!$('[data-act=locate]').classList.contains('on')) return;
    const ll = L.latLng(p.coords.latitude, p.coords.longitude);
    if (!posMarker) {
      posMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="pos-icon"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 2000, interactive: true }).addTo(map);
      posCircle = L.circle(ll, { radius: p.coords.accuracy, color: '#1e88ff', weight: 1, fillOpacity: .08, interactive: false }).addTo(map);
    } else { posMarker.setLatLng(ll); posCircle.setLatLng(ll).setRadius(p.coords.accuracy); }
    const sog = p.coords.speed != null ? ` · ${TP.util.fmtNum(p.coords.speed * 1.94384)} kn` : '';
    posMarker.bindTooltip(TP.nav.fmtLatLng(ll) + sog);
    if (firstFix) { map.setView(ll, Math.max(map.getZoom(), 13)); firstFix = false; }
  }
  TP.on('fix', showFix);

  /* ======================= Hilfe ======================= */
  function showHelp() { A.dialog({ title: TP.t('help.title'), cancel: null, ok: TP.t('act.close'), body: TP.t('help.body'), wide: true }); }

  /* ======================= Start ======================= */
  A.init = async () => {
    TP.i18n.apply();
    try { await TP.db.open(); } catch (e) { toast(TP.t('msg.nodb'), 6000); }
    if (TP.db.db) {
      const keys = ['trips', 'pois', 'settings', 'activeId', 'placeExtras', 'schema'];
      const [trips, pois, settings, activeId, placeExtras, schema] = await Promise.all(keys.map(k => TP.db.get('kv', k).catch(() => null)));
      const m = St.migrate({ trips: trips || [], pois: pois || [], placeExtras: placeExtras || {}, schema: schema || (trips ? 1 : St.SCHEMA) });
      S.trips = m.trips; S.pois = m.pois; S.placeExtras = m.placeExtras; Object.assign(S.settings, settings || {});
      S.activeId = activeId || (S.trips[0] && S.trips[0].id) || null;
      if (m.schema !== schema) A.save();
    }
    if (S.settings.lang && S.settings.lang !== TP.i18n.lang) TP.i18n.setLang(S.settings.lang); else TP.i18n.apply();
    A.applyTheme(); St.resetHistory(); updateUndo();
    const v = S.settings.view;
    if (v && v.c) map.setView([v.c.lat, v.c.lng], v.z); else map.setView([43.7, 15.9], 8);
    // Module der Helfer einbinden (falls vorhanden)
    if (TP.osm && TP.osm.createLayer) {
      try { let retried = false;
      const osmStatus = st => {
        const el = $('#osmState'); if (!el) return;
        // Ladefehler (z. B. überlastete Overpass-Server): anzeigen und einmal nach 20 s erneut versuchen
        if (st.loading) { el.textContent = ''; return; }
        if (st.message && !st.zoomIn) {
          el.textContent = st.message;
          if ((st.error || st.errors) && !retried && TP.net.isOnline()) { retried = true; setTimeout(() => A.osmCtl && A.osmCtl.refresh(), 20000); }
        } else { el.textContent = ''; retried = false; }
      };
      A.osmCtl = TP.osm.createLayer(map, { onAddToRoute: p => A.addPlaceToRoute(p), onShowInfo: p => A.showPlaceInfo(p), onStatus: osmStatus, minZoom: 9 }); } catch (e) { console.error(e); }
    }
    if (TP.wx && TP.wx.createWindLayer) {
      try { A.windCtl = TP.wx.createWindLayer(map); A.timeCtl = TP.wx.createTimeControl ? TP.wx.createTimeControl(map, A.windCtl) : null; } catch (e) { console.error(e); }
    }
    A.applyLayers();
    TP.emit('init');
    TP.emit('trip'); TP.emit('pois');
    if (window.innerWidth < 700) $('#sidebar').classList.remove('open');
    setTimeout(() => map.invalidateSize(), 50);
  };
  document.addEventListener('DOMContentLoaded', () => A.init());

  /* ======================= Texte ======================= */
  TP.i18n.add({
    de: {
      'app.title': 'Törnplaner',
      'tab.trip': 'Törn', 'tab.plan': 'Planung', 'tab.log': 'Logbuch', 'tab.places': 'Orte', 'tab.trips': 'Törns', 'tab.offline': 'Offline',
      'act.ok': 'OK', 'act.cancel': 'Abbrechen', 'act.delete': 'Löschen', 'act.save': 'Speichern', 'act.close': 'Schließen', 'act.done': 'Fertig', 'act.edit': 'Bearbeiten',
      'act.undo': 'Rückgängig (⌘/Strg+Z)', 'act.redo': 'Wiederholen (⌘/Strg+⇧+Z)', 'act.closeSidebar': 'Seitenleiste schließen', 'act.openSidebar': 'Seitenleiste öffnen',
      'act.toRoute': 'Zur Route', 'act.saveAsPlace': 'Als Ort speichern', 'act.add': 'Hinzufügen', 'act.create': 'Anlegen', 'act.import': 'Importieren', 'act.export': 'Exportieren',
      'dlg.confirm': 'Bitte bestätigen',
      'tb.search': 'Suche', 'tb.route': 'Route planen: Klick in die Karte setzt Wegpunkte', 'tb.measure': 'Distanz & Peilung messen', 'tb.poi': 'Eigenen Ort anlegen',
      'tb.layers': 'Kartenebenen', 'tb.wind': 'Windvorhersage auf der Karte', 'tb.locate': 'Eigene Position (GPS)', 'tb.settings': 'Einstellungen', 'tb.help': 'Hilfe',
      'layer.std': 'Standard', 'layer.sea': 'Seekarte (Seezeichen)', 'layer.labels': 'Ortsnamen auf Satellitenbild', 'layer.osm': 'Häfen, Ankerplätze, Schleusen (OSM)', 'layer.pois': 'Eigene Orte', 'layer.wind': 'Windvorhersage mit Zeitregler',
      'opt.offline': 'Offline-Modus (nur gespeicherte Daten)', 'opt.autocache': 'Angesehene Karten automatisch speichern',
      'set.lang': 'Sprache', 'set.theme': 'Darstellung', 'set.theme.light': 'Hell', 'set.theme.dark': 'Dunkel', 'set.theme.night': 'Nachtmodus (rot, an Bord)', 'set.autoroute': 'Land automatisch umfahren (Routenvorschlag)', 'set.upwind': 'Am-Wind-Warnung unter … ° zum Wind',
      'net.online': 'Online', 'net.offline': 'Offline – gespeicherte Daten', 'net.offlineMode': 'Offline-Modus',
      'unit.nm': 'sm', 'unit.kn': 'kn', 'unit.h': 'h',
      'measure.start': 'Messen: in die Karte klicken (Entf = letzten Punkt löschen)', 'measure.last': 'letzte:', 'measure.startpt': 'Start',
      'search.ph': 'Ort, Hafen, Wegpunkt oder Koordinate (z. B. 43°30,5\' N 16°26,1\' E)', 'search.coord': 'Koordinate', 'search.ownPlace': 'Eigener Ort', 'search.wp': 'Wegpunkt {n} · {trip}',
      'search.online': 'Online nach Ortsnamen suchen (Enter)', 'search.offline': 'Offline – Online-Ortssuche nicht verfügbar', 'search.searching': 'Suche …', 'search.none': 'Keine Online-Treffer', 'search.failed': 'Online-Suche fehlgeschlagen',
      'gps.na': 'Standortbestimmung nicht verfügbar', 'gps.err': 'Position nicht verfügbar: {m}', 'gps.locating': 'Position wird bestimmt …',
      'msg.undone': 'Rückgängig gemacht', 'msg.nodb': 'Lokaler Speicher (IndexedDB) nicht verfügbar – Daten werden nicht gespeichert', 'msg.moduleMissing': 'Modul nicht geladen',
      'kind.marina': 'Hafen / Marina', 'kind.anchorage': 'Ankerplatz', 'kind.mooring': 'Bojenfeld', 'kind.fuel': 'Tankstelle', 'kind.lock': 'Schleuse',
      'help.title': 'Hilfe – Törnplaner',
      'help.body': `<ul>
        <li><b>Route planen</b> (Stecknadel mit +): Klicks setzen Wegpunkte; ziehen verschiebt, Klick auf eine Linie fügt einen Punkt ein, <kbd>Entf</kbd> löscht den letzten. Führt eine Strecke über Land, wird automatisch eine Route um das Land herum vorgeschlagen (auch auf Flüssen und Kanälen). Ist keine möglich, erscheint eine Meldung.</li>
        <li><b>Etappen</b>: ⚓ markiert Etappenziele (Übernachtung), ☕ Pausen. Pro Etappe lassen sich Geschwindigkeit, Motorfahrt, Liegegebühr und Ausweichhäfen festlegen. Warnungen erscheinen bei Ankunft nach Sonnenuntergang und bei Am-Wind-Kursen.</li>
        <li><b>Häfen, Ankerplätze, Schleusen</b> aus OpenStreetMap erscheinen ab Zoomstufe 9. Klick → „Zur Route“ oder „Infos“ mit Bildern, Beschreibung, Kosten und Ausstattung. Daten werden zwischengespeichert und wöchentlich aktualisiert.</li>
        <li><b>Wetter</b>: Windvorhersage auf der Karte (Zeitregler) und pro Schlag, Gezeiten und Strömung (Modelldaten, keine amtlichen Gezeitentafeln).</li>
        <li><b>Planung</b>: Kosten (Liegegebühren, Ausgaben, pro Person) und Checklisten. <b>Logbuch</b>: GPS-Track aufzeichnen, Einträge, Soll/Ist-Vergleich.</li>
        <li><b>Offline</b>: Karten, Routing-Daten, Häfen und Wetter für ein Gebiet oder entlang der Route herunterladen.</li>
        <li><b>Messen</b>: Lineal-Werkzeug für Distanz und Peilung. <b>Rückgängig</b>: ⌘/Strg+Z.</li>
        </ul><p class="small muted">Kurse rechtweisend (Loxodrome), ohne Missweisung und Abdrift. Kein Ersatz für amtliche Seekarten – nicht zur Navigation geeignet.</p>`,
    },
    en: {
      'app.title': 'Trip planner',
      'tab.trip': 'Trip', 'tab.plan': 'Planning', 'tab.log': 'Logbook', 'tab.places': 'Places', 'tab.trips': 'Trips', 'tab.offline': 'Offline',
      'act.ok': 'OK', 'act.cancel': 'Cancel', 'act.delete': 'Delete', 'act.save': 'Save', 'act.close': 'Close', 'act.done': 'Done', 'act.edit': 'Edit',
      'act.undo': 'Undo (⌘/Ctrl+Z)', 'act.redo': 'Redo (⌘/Ctrl+⇧+Z)', 'act.closeSidebar': 'Close sidebar', 'act.openSidebar': 'Open sidebar',
      'act.toRoute': 'Add to route', 'act.saveAsPlace': 'Save as place', 'act.add': 'Add', 'act.create': 'Create', 'act.import': 'Import', 'act.export': 'Export',
      'dlg.confirm': 'Please confirm',
      'tb.search': 'Search', 'tb.route': 'Plan route: click the map to add waypoints', 'tb.measure': 'Measure distance & bearing', 'tb.poi': 'Add own place',
      'tb.layers': 'Map layers', 'tb.wind': 'Wind forecast on the map', 'tb.locate': 'My position (GPS)', 'tb.settings': 'Settings', 'tb.help': 'Help',
      'layer.std': 'Standard', 'layer.sea': 'Nautical (seamarks)', 'layer.labels': 'Place names on satellite', 'layer.osm': 'Harbours, anchorages, locks (OSM)', 'layer.pois': 'Own places', 'layer.wind': 'Wind forecast with time slider',
      'opt.offline': 'Offline mode (stored data only)', 'opt.autocache': 'Automatically store viewed maps',
      'set.lang': 'Language', 'set.theme': 'Appearance', 'set.theme.light': 'Light', 'set.theme.dark': 'Dark', 'set.theme.night': 'Night mode (red, on board)', 'set.autoroute': 'Automatically route around land', 'set.upwind': 'Upwind warning below … ° to the wind',
      'net.online': 'Online', 'net.offline': 'Offline – stored data', 'net.offlineMode': 'Offline mode',
      'unit.nm': 'nm', 'unit.kn': 'kn', 'unit.h': 'h',
      'measure.start': 'Measure: click the map (Del = remove last point)', 'measure.last': 'last:', 'measure.startpt': 'Start',
      'search.ph': 'Place, harbour, waypoint or coordinate (e.g. 43°30.5\' N 16°26.1\' E)', 'search.coord': 'Coordinate', 'search.ownPlace': 'Own place', 'search.wp': 'Waypoint {n} · {trip}',
      'search.online': 'Search place names online (Enter)', 'search.offline': 'Offline – online search unavailable', 'search.searching': 'Searching …', 'search.none': 'No online results', 'search.failed': 'Online search failed',
      'gps.na': 'Geolocation not available', 'gps.err': 'Position unavailable: {m}', 'gps.locating': 'Getting position …',
      'msg.undone': 'Undone', 'msg.nodb': 'Local storage (IndexedDB) unavailable – data will not be saved', 'msg.moduleMissing': 'Module not loaded',
      'kind.marina': 'Harbour / marina', 'kind.anchorage': 'Anchorage', 'kind.mooring': 'Mooring buoys', 'kind.fuel': 'Fuel station', 'kind.lock': 'Lock',
      'help.title': 'Help – Trip planner',
      'help.body': `<ul>
        <li><b>Plan route</b> (pin with +): clicks add waypoints; drag to move, click a line to insert, <kbd>Del</kbd> removes the last one. If a leg crosses land, a route around it is suggested automatically (also on rivers and canals). If none is possible, a message appears.</li>
        <li><b>Stages</b>: ⚓ marks overnight stops, ☕ breaks. Per stage you can set speed, motoring, mooring fee and bail-out harbours. Warnings appear for arrivals after sunset and upwind legs.</li>
        <li><b>Harbours, anchorages, locks</b> from OpenStreetMap appear from zoom 9. Click → “Add to route” or “Info” with photos, description, costs and facilities. Data is cached and refreshed weekly.</li>
        <li><b>Weather</b>: wind forecast on the map (time slider) and per leg, tides and currents (model data, not official tide tables).</li>
        <li><b>Planning</b>: costs (mooring fees, expenses, per person) and checklists. <b>Logbook</b>: record GPS track, entries, plan vs. actual.</li>
        <li><b>Offline</b>: download maps, routing data, harbours and weather for an area or along the route.</li>
        <li><b>Measure</b>: ruler for distance and bearing. <b>Undo</b>: ⌘/Ctrl+Z.</li>
        </ul><p class="small muted">Courses are true (rhumb line), without variation and leeway. Not a replacement for official charts – not for navigation.</p>`,
    },
  });
})(window.TP);
