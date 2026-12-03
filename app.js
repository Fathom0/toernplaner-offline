/* Törnplaner Offline – Segeltörn-Planung mit Offline-Satellitenkarten
 * Alle Daten (Törns, Orte, Kartenkacheln) liegen lokal im Browser (IndexedDB).
 */
'use strict';

/* ======================= Helpers ======================= */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const fmtNum = (n, d = 1) => n.toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
const pad = n => String(n).padStart(2, '0');
function fmtDur(h) { if (!isFinite(h)) return '–'; const m = Math.round(h * 60); return `${Math.floor(m / 60)}:${pad(m % 60)} h`; }
function fmtTime(d) { return `${pad(d.getHours())}:${pad(d.getMinutes())}`; }
function fmtDate(d) { return d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' }); }
function fmtBytes(b) { if (b < 1024) return b + ' B'; if (b < 1048576) return fmtNum(b / 1024, 0) + ' KB'; if (b < 1073741824) return fmtNum(b / 1048576, 1) + ' MB'; return fmtNum(b / 1073741824, 2) + ' GB'; }
function fmtCoordPart(v, pos, neg, degW) {
  const h = v >= 0 ? pos : neg; v = Math.abs(v);
  let d = Math.floor(v), m = (v - d) * 60;
  if (Math.round(m * 1000) / 1000 >= 60) { d += 1; m = 0; }
  return `${String(d).padStart(degW, '0')}°${m.toFixed(3).replace('.', ',').padStart(6, '0')}' ${h}`;
}
const fmtLatLng = ll => `${fmtCoordPart(ll.lat, 'N', 'S', 2)}  ${fmtCoordPart(ll.lng, 'E', 'W', 3)}`;

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
}
function download(name, text, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
function pickFile(accept) {
  return new Promise(res => {
    const inp = $('#fileInput'); inp.value = ''; inp.accept = accept;
    inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); f.text().then(t => res({ name: f.name, text: t })); };
    inp.click();
  });
}

/* ======================= Navigation maths ======================= */
const R_NM = 3440.065;
const rad = d => d * Math.PI / 180, deg = r => r * 180 / Math.PI;
/** Loxodrome (Kurs über Grund, konstanter Kurs) – Distanz in sm und rechtweisender Kurs */
function rhumb(a, b) {
  const φ1 = rad(a.lat), φ2 = rad(b.lat), Δφ = φ2 - φ1;
  let Δλ = rad(b.lng - a.lng);
  if (Math.abs(Δλ) > Math.PI) Δλ = Δλ > 0 ? -(2 * Math.PI - Δλ) : 2 * Math.PI + Δλ;
  const Δψ = Math.log(Math.tan(Math.PI / 4 + φ2 / 2) / Math.tan(Math.PI / 4 + φ1 / 2));
  const q = Math.abs(Δψ) > 1e-12 ? Δφ / Δψ : Math.cos(φ1);
  const dist = Math.sqrt(Δφ * Δφ + q * q * Δλ * Δλ) * R_NM;
  const brg = (deg(Math.atan2(Δλ, Δψ)) + 360) % 360;
  return { dist, brg };
}

/** Koordinaten-Parser: 43.5 16.4 | 43,5 16,4 | 43°30,5' N 16°26,1' E | N 43 30.5 E 16 26.1 */
function parseCoord(input) {
  let s = input.trim().toUpperCase().replace(/(\d),(\d)/g, '$1.$2').replace(/[,;]/g, ' ').replace(/[°'′"″]/g, ' ').replace(/\s+/g, ' ').trim();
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
  function valid(lat, lng) { return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? L.latLng(lat, lng) : null; }
}

/* ======================= IndexedDB ======================= */
const DB = {
  db: null,
  open() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('toernplaner', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('tiles'); r.result.createObjectStore('kv'); };
      r.onsuccess = () => { this.db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  },
  req(store, mode, fn) {
    return new Promise((res, rej) => {
      const tx = this.db.transaction(store, mode); const r = fn(tx.objectStore(store));
      tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
    });
  },
  get(store, key) { return this.req(store, 'readonly', s => s.get(key)); },
  put(store, key, val) { return this.req(store, 'readwrite', s => s.put(val, key)); },
  has(store, key) { return this.req(store, 'readonly', s => s.count(key)).then(n => n > 0); },
  countPrefix(store, p) { return this.req(store, 'readonly', s => s.count(IDBKeyRange.bound(p, p + '￿'))); },
  deletePrefix(store, p) { return this.req(store, 'readwrite', s => s.delete(IDBKeyRange.bound(p, p + '￿'))); },
};

/* ======================= Karten-Quellen ======================= */
const SOURCES = {
  sat: {
    name: 'Satellit', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxNative: 18, attr: 'Satellitenbild © Esri, Maxar, Earthstar Geographics', avgKB: 22, bulk: true,
  },
  osm: {
    name: 'Standard (OSM)', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxNative: 19, attr: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>-Mitwirkende', avgKB: 12, bulk: false,
  },
  labels: {
    name: 'Ortsnamen', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
    maxNative: 18, attr: 'Beschriftung © Esri', avgKB: 4, bulk: true, overlay: true,
  },
  sea: {
    name: 'Seezeichen (OpenSeaMap)', url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
    maxNative: 18, attr: 'Seezeichen © <a href="https://www.openseamap.org">OpenSeaMap</a>', avgKB: 3, bulk: true, overlay: true,
  },
};
const tileUrl = (src, z, x, y) => SOURCES[src].url.replace('{z}', z).replace('{x}', x).replace('{y}', y);
const tileKey = (src, z, x, y) => `${src}/${z}/${x}/${y}`;

/** null = Kachel existiert nicht (404); wirft bei Netzwerkfehler */
async function fetchTile(src, z, x, y) {
  const r = await fetch(tileUrl(src, z, x, y), { mode: 'cors', credentials: 'omit' });
  if (!r.ok) return null;
  return await r.blob();
}

function isOnline() { return !S.settings.offlineMode && navigator.onLine !== false; }

async function loadTile(src, z, x, y) {
  const key = tileKey(src, z, x, y);
  let blob = await DB.get('tiles', key).catch(() => null);
  if (blob) return { blob };
  let netFailed = !isOnline();
  if (!netFailed) {
    try {
      blob = await fetchTile(src, z, x, y);
      if (blob) { if (S.settings.autoCache) DB.put('tiles', key, blob).catch(() => {}); return { blob }; }
      return null; // existiert nicht
    } catch { netFailed = true; }
  }
  // Offline: gröbere, gespeicherte Kachel hochskalieren
  if (netFailed && !SOURCES[src].overlay) {
    for (let dz = 1; dz <= 10 && z - dz >= 0; dz++) {
      const px = x >> dz, py = y >> dz;
      const b = await DB.get('tiles', tileKey(src, z - dz, px, py)).catch(() => null);
      if (b) return { blob: b, dz, ox: x - (px << dz), oy: y - (py << dz) };
    }
  }
  return null;
}

const CachedLayer = L.GridLayer.extend({
  initialize(src, opts) {
    this._src = src;
    L.GridLayer.prototype.initialize.call(this, Object.assign({
      maxNativeZoom: SOURCES[src].maxNative, maxZoom: 20, attribution: SOURCES[src].attr, keepBuffer: 3,
    }, opts));
    this.on('tileunload', e => { if (e.tile._obj) URL.revokeObjectURL(e.tile._obj); });
  },
  createTile(c, done) {
    const tile = document.createElement('div'); tile.className = 'ctile';
    loadTile(this._src, c.z, c.x, c.y).then(res => {
      if (!res) return done(null, tile);
      const img = document.createElement('img'); img.alt = ''; img.draggable = false;
      tile._obj = img.src = URL.createObjectURL(res.blob);
      if (res.dz) {
        const s = 256 * 2 ** res.dz;
        Object.assign(img.style, { width: s + 'px', height: s + 'px', left: -res.ox * 256 + 'px', top: -res.oy * 256 + 'px' });
      }
      img.onload = img.onerror = () => done(null, tile);
      tile.appendChild(img);
    }, () => done(null, tile));
    return tile;
  },
});

/* ======================= State ======================= */
const S = {
  trips: [], pois: [], activeId: null,
  settings: { base: 'sat', sea: true, labels: false, showPois: true, offlineMode: false, autoCache: true, view: null },
  mode: null, // 'route' | 'poi' | 'rect'
};
const POI_TYPES = {
  marina: { name: 'Hafen / Marina', sym: '⛵' },
  anchor: { name: 'Ankerplatz', sym: '⚓' },
  buoy: { name: 'Bojenfeld', sym: '◉' },
  fuel: { name: 'Tankstelle', sym: '⛽' },
  other: { name: 'Sonstiges', sym: '★' },
};
const activeTrip = () => S.trips.find(t => t.id === S.activeId) || null;

let saveTimer;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    DB.put('kv', 'trips', S.trips); DB.put('kv', 'pois', S.pois);
    DB.put('kv', 'settings', S.settings); DB.put('kv', 'activeId', S.activeId);
  }, 250);
}

function newTrip(name) {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0);
  const t = {
    id: uid(), name: name || 'Neuer Törn', created: Date.now(), speed: 5, dayStart: '09:00',
    departure: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`, waypoints: [], notes: '',
  };
  S.trips.push(t); S.activeId = t.id; save(); return t;
}

/** Etappen, Schläge und Zeiten berechnen */
function computeTrip(t) {
  const w = t.waypoints, legs = [], stages = [], eta = [], etd = [];
  for (let i = 0; i < w.length - 1; i++) legs.push(rhumb(w[i], w[i + 1]));
  const speed = Math.max(0.1, +t.speed || 5);
  let dep = new Date(t.departure); if (isNaN(dep)) dep = new Date();
  let start = 0, total = 0, totalH = 0;
  if (w.length) eta[0] = new Date(dep);
  for (let i = 1; i < w.length; i++) {
    if (!w[i].stop && i !== w.length - 1) continue;
    let dist = 0; const tEtd = new Date(dep); etd[start] = tEtd;
    let cur = new Date(dep);
    for (let k = start; k < i; k++) {
      dist += legs[k].dist;
      cur = new Date(cur.getTime() + legs[k].dist / speed * 3600e3);
      eta[k + 1] = cur;
    }
    const hours = dist / speed;
    stages.push({ from: start, to: i, dist, hours, etd: tEtd, eta: cur });
    total += dist; totalH += hours;
    // Nächste Abfahrt: Folgetag (+ Liegetage) zur Tagesstart-Zeit
    const [hh, mm] = (t.dayStart || '09:00').split(':').map(Number);
    dep = new Date(cur); dep.setDate(dep.getDate() + 1 + (+w[i].stay || 0)); dep.setHours(hh || 0, mm || 0, 0, 0);
    if (w[i].stop) eta[i] = cur;
    start = i;
  }
  const end = stages.length ? new Date(stages[stages.length - 1].eta) : null;
  if (end) end.setDate(end.getDate() + (+w[w.length - 1].stay || 0));
  const days = stages.length ? Math.round((new Date(end).setHours(0, 0, 0, 0) - new Date(stages[0].etd).setHours(0, 0, 0, 0)) / 864e5) + 1 : 0;
  return { legs, stages, eta, etd, total, totalH, days };
}

/* ======================= Map ======================= */
const map = L.map('map', { zoomControl: true, worldCopyJump: true, attributionControl: true, maxZoom: 20 });
map.zoomControl.setPosition('bottomright');
map.attributionControl.setPrefix('<a href="https://leafletjs.com">Leaflet</a> · Nicht zur Navigation geeignet');
L.control.scale({ imperial: false, position: 'bottomleft' }).addTo(map);

// Seemeilen-Maßstab
const NmScale = L.Control.extend({
  options: { position: 'bottomleft' },
  onAdd() { this._d = L.DomUtil.create('div', 'nm-scale'); map.on('load moveend zoomend', this._upd, this); return this._d; },
  _upd() {
    if (!map._loaded) return;
    const y = map.getSize().y / 2, a = map.containerPointToLatLng([0, y]), b = map.containerPointToLatLng([100, y]);
    const nm = a.distanceTo(b) / 1852; const p = 10 ** Math.floor(Math.log10(nm)); const n = [1, 2, 5].map(k => k * p).filter(v => v <= nm).pop() || p;
    this._d.style.width = Math.round(100 * n / nm) + 'px'; this._d.textContent = `${n >= 1 ? n : fmtNum(n, 2)} sm`;
  },
});
new NmScale().addTo(map);

const layers = {
  sat: new CachedLayer('sat', { zIndex: 1 }), osm: new CachedLayer('osm', { zIndex: 1 }),
  labels: new CachedLayer('labels', { zIndex: 5 }), sea: new CachedLayer('sea', { zIndex: 6 }),
};
const routeLayer = L.layerGroup().addTo(map);
const poiLayer = L.layerGroup();
const helperLayer = L.layerGroup().addTo(map);

function applyLayers() {
  const st = S.settings;
  for (const k of ['sat', 'osm']) (st.base === k ? map.addLayer(layers[k]) : map.removeLayer(layers[k]));
  st.sea ? map.addLayer(layers.sea) : map.removeLayer(layers.sea);
  st.labels ? map.addLayer(layers.labels) : map.removeLayer(layers.labels);
  st.showPois ? map.addLayer(poiLayer) : map.removeLayer(poiLayer);
  $$('input[name=base]').forEach(r => (r.checked = r.value === st.base));
  $('#ovSea').checked = st.sea; $('#ovLabels').checked = st.labels; $('#ovPois').checked = st.showPois;
  $('#optOffline').checked = st.offlineMode; $('#optAutoCache').checked = st.autoCache;
  updateNet();
}
function redrawTiles() { Object.values(layers).forEach(l => map.hasLayer(l) && l.redraw()); }

/* ---------- Route rendering ---------- */
const STAGE_COLORS = ['#f0a020', '#ff5a5f', '#38d39f', '#b18cff', '#4fc3f7', '#ffd54f'];
let legLines = [], wpMarkers = [];

function wpIcon(i, w, n) {
  const cls = i === 0 ? 'start' : w.stop || i === n - 1 ? 'stop' : '';
  const sz = cls === 'stop' ? 28 : 22;
  return L.divIcon({ className: '', html: `<div class="wp-icon ${cls}">${i + 1}</div>`, iconSize: [sz, sz], iconAnchor: [sz / 2, sz / 2] });
}

function renderRoute() {
  routeLayer.clearLayers(); legLines = []; wpMarkers = [];
  const t = activeTrip(); if (!t) return;
  const w = t.waypoints, c = computeTrip(t);
  let stageIdx = 0;
  c.legs.forEach((lg, i) => {
    while (c.stages[stageIdx] && i >= c.stages[stageIdx].to) stageIdx++;
    const col = STAGE_COLORS[stageIdx % STAGE_COLORS.length];
    const halo = L.polyline([w[i], w[i + 1]], { color: '#0b1a30', weight: 7, opacity: .45, interactive: false }).addTo(routeLayer);
    const line = L.polyline([w[i], w[i + 1]], { color: col, weight: 4, className: 'leg-line', bubblingMouseEvents: false }).addTo(routeLayer);
    line.bindTooltip(legTip(lg, t), { sticky: true, className: 'leg-tip' });
    line.on('click', e => { L.DomEvent.stop(e); if (S.mode === 'route') insertWaypoint(i + 1, e.latlng); });
    legLines.push([halo, line]);
  });
  w.forEach((p, i) => {
    const m = L.marker(p, { icon: wpIcon(i, p, w.length), draggable: true, zIndexOffset: 1000, autoPan: true }).addTo(routeLayer);
    m.bindTooltip(esc(p.name || `WP ${i + 1}`), { direction: 'top', offset: [0, -12] });
    m.on('drag', e => {
      const ll = e.target.getLatLng(); p.lat = ll.lat; p.lng = ll.lng;
      if (legLines[i - 1]) legLines[i - 1].forEach(l => l.setLatLngs([w[i - 1], p]));
      if (legLines[i]) legLines[i].forEach(l => l.setLatLngs([p, w[i + 1]]));
    });
    m.on('dragend', () => { p.lat = +p.lat.toFixed(6); p.lng = +p.lng.toFixed(6); changed(); });
    m.on('click', () => openWaypointPopup(i));
    wpMarkers.push(m);
  });
}
const legTip = (lg, t) => `${fmtNum(lg.dist)} sm · ${String(Math.round(lg.brg) % 360).padStart(3, '0')}° · ${fmtDur(lg.dist / (+t.speed || 5))}`;

function openWaypointPopup(i) {
  const t = activeTrip(), p = t.waypoints[i];
  const html = `<h4>${i + 1}. ${esc(p.name || 'Wegpunkt')}</h4><div class="pp-coord">${fmtLatLng(L.latLng(p))}</div>
    ${p.notes ? `<div class="pp-notes">${esc(p.notes)}</div>` : ''}
    <div class="btns"><button class="btn sm" data-a="edit">Bearbeiten</button>
    <button class="btn sm" data-a="stop">${p.stop ? 'Kein Etappenziel' : 'Etappenziel'}</button>
    <button class="btn sm danger" data-a="del">Löschen</button></div>`;
  const pop = L.popup({ offset: [0, -8] }).setLatLng(p).setContent(html).openOn(map);
  pop.getElement().addEventListener('click', e => {
    const a = e.target.dataset.a; if (!a) return;
    map.closePopup();
    if (a === 'edit') editWaypoint(i);
    if (a === 'stop') { p.stop = !p.stop; changed(); }
    if (a === 'del') { t.waypoints.splice(i, 1); changed(); }
  });
}

function addWaypoint(latlng, extra = {}) {
  let t = activeTrip(); if (!t) t = newTrip();
  t.waypoints.push({ id: uid(), lat: +latlng.lat.toFixed(6), lng: +latlng.lng.toFixed(6), name: '', stop: false, stay: 0, notes: '', ...extra });
  changed();
}
function insertWaypoint(idx, latlng) {
  const t = activeTrip();
  t.waypoints.splice(idx, 0, { id: uid(), lat: +latlng.lat.toFixed(6), lng: +latlng.lng.toFixed(6), name: '', stop: false, stay: 0, notes: '' });
  changed(); toast(`Wegpunkt ${idx + 1} eingefügt`);
}
function changed() { save(); renderRoute(); renderTripTab(); renderTripsTab(); }

/* ---------- POI rendering ---------- */
function poiIcon(p) {
  const ty = POI_TYPES[p.type] || POI_TYPES.other;
  return L.divIcon({ className: '', html: `<div class="poi-icon poi-${p.type in POI_TYPES ? p.type : 'other'}">${ty.sym}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
}
function renderPois() {
  poiLayer.clearLayers();
  S.pois.forEach(p => {
    const m = L.marker(p, { icon: poiIcon(p), bubblingMouseEvents: false }).addTo(poiLayer);
    m.bindTooltip(esc(p.name), { direction: 'top', offset: [0, -14] });
    m.on('click', e => {
      if (S.mode === 'route') { addWaypoint(p, { name: p.name, stop: ['marina', 'anchor', 'buoy'].includes(p.type), poiId: p.id }); return; }
      openPoiPopup(p);
    });
  });
}
function openPoiPopup(p) {
  const ty = POI_TYPES[p.type] || POI_TYPES.other;
  const det = [p.vhf && `UKW: ${esc(p.vhf)}`, p.phone && `Tel.: ${esc(p.phone)}`, p.depth && `Tiefe: ${esc(p.depth)} m`].filter(Boolean).join(' · ');
  const html = `<h4>${ty.sym} ${esc(p.name)}</h4><div class="small muted">${ty.name}</div>
    <div class="pp-coord">${fmtLatLng(L.latLng(p))}</div>${det ? `<div class="small">${det}</div>` : ''}
    ${p.notes ? `<div class="pp-notes">${esc(p.notes)}</div>` : ''}
    <div class="btns"><button class="btn sm primary" data-a="route">+ Zur Route</button>
    <button class="btn sm" data-a="edit">Bearbeiten</button><button class="btn sm danger" data-a="del">Löschen</button></div>`;
  const pop = L.popup({ offset: [0, -10] }).setLatLng(p).setContent(html).openOn(map);
  pop.getElement().addEventListener('click', async e => {
    const a = e.target.dataset.a; if (!a) return;
    map.closePopup();
    if (a === 'route') { addWaypoint(p, { name: p.name, stop: ['marina', 'anchor', 'buoy'].includes(p.type), poiId: p.id }); toast(`„${p.name}“ zur Route hinzugefügt`); }
    if (a === 'edit') editPoi(p);
    if (a === 'del' && await confirmDlg(`Ort „${p.name}“ löschen?`)) { S.pois = S.pois.filter(x => x !== p); save(); renderPois(); renderPoisTab(); }
  });
}

/* ======================= Dialogs ======================= */
function dialog({ title, body, ok = 'OK', cancel = 'Abbrechen', danger = false, onOpen }) {
  return new Promise(res => {
    const dlg = $('#dlg'), form = $('#dlgForm');
    form.innerHTML = `<div class="dlg-head">${title}</div><div class="dlg-body">${body}</div>
      <div class="dlg-foot">${cancel ? `<button class="btn" value="cancel" formnovalidate>${cancel}</button>` : ''}
      <button class="btn ${danger ? 'danger' : 'primary'}" value="ok">${ok}</button></div>`;
    dlg.onclose = () => {
      if (dlg.returnValue !== 'ok') return res(null);
      const data = {}; new FormData(form).forEach((v, k) => (data[k] = v));
      $$('input[type=checkbox]', form).forEach(c => (data[c.name] = c.checked));
      res(data);
    };
    dlg.returnValue = ''; dlg.showModal(); onOpen && onOpen(form);
    const first = $('input,select,textarea', form); first && first.focus();
  });
}
const confirmDlg = (msg, ok = 'Löschen') => dialog({ title: 'Bitte bestätigen', body: `<p>${msg}</p>`, ok, danger: true }).then(Boolean);
const typeSelect = sel => Object.entries(POI_TYPES).map(([k, v]) => `<option value="${k}" ${k === sel ? 'selected' : ''}>${v.sym} ${v.name}</option>`).join('');
const coordField = ll => `<label class="fld">Position<input type="text" name="coord" value="${esc(fmtLatLng(L.latLng(ll)))}"></label>`;

async function editPoi(p, isNew = false) {
  const d = await dialog({
    title: isNew ? 'Neuer Ort' : 'Ort bearbeiten', ok: 'Speichern',
    body: `<label class="fld">Name<input type="text" name="name" value="${esc(p.name)}" required></label>
      <label class="fld">Typ<select name="type">${typeSelect(p.type)}</select></label>${coordField(p)}
      <div class="grid2"><label class="fld">UKW-Kanal<input type="text" name="vhf" value="${esc(p.vhf || '')}"></label>
      <label class="fld">Telefon<input type="text" name="phone" value="${esc(p.phone || '')}"></label></div>
      <label class="fld">Wassertiefe (m)<input type="text" name="depth" value="${esc(p.depth || '')}"></label>
      <label class="fld">Notizen (Liegeplätze, Grund, Schutz bei Wind aus …)<textarea name="notes">${esc(p.notes || '')}</textarea></label>`,
  });
  if (!d) return false;
  const ll = parseCoord(d.coord);
  Object.assign(p, { name: d.name.trim() || 'Ort', type: d.type, vhf: d.vhf, phone: d.phone, depth: d.depth, notes: d.notes });
  if (ll) { p.lat = ll.lat; p.lng = ll.lng; } else toast('Koordinate nicht erkannt – Position unverändert');
  if (isNew) S.pois.push(p);
  // verknüpfte Wegpunkte mitziehen
  S.trips.forEach(t => t.waypoints.forEach(w => { if (w.poiId === p.id) { w.name = p.name; w.lat = p.lat; w.lng = p.lng; } }));
  save(); renderPois(); renderPoisTab(); renderRoute(); renderTripTab();
  return true;
}

async function editWaypoint(i) {
  const t = activeTrip(), p = t.waypoints[i];
  const d = await dialog({
    title: `Wegpunkt ${i + 1}`, ok: 'Speichern',
    body: `<label class="fld">Name<input type="text" name="name" value="${esc(p.name)}"></label>${coordField(p)}
      <div class="checks"><label><input type="checkbox" name="stop" ${p.stop ? 'checked' : ''}> Etappenziel (Übernachtung im Hafen / vor Anker)</label></div>
      <label class="fld">Zusätzliche Liegetage<input type="number" name="stay" min="0" max="30" value="${+p.stay || 0}"></label>
      <label class="fld">Notizen<textarea name="notes">${esc(p.notes || '')}</textarea></label>`,
  });
  if (!d) return;
  const ll = parseCoord(d.coord);
  Object.assign(p, { name: d.name.trim(), stop: d.stop, stay: Math.max(0, +d.stay || 0), notes: d.notes });
  if (ll) { p.lat = ll.lat; p.lng = ll.lng; }
  changed();
}

/* ======================= Sidebar: Törn ======================= */
function renderTripTab() {
  const el = $('#tab-trip'), t = activeTrip();
  if (!t) {
    el.innerHTML = `<div class="empty"><p>Noch kein Törn ausgewählt.</p><button class="btn primary" data-a="new">+ Neuen Törn anlegen</button></div>`;
    return;
  }
  const c = computeTrip(t), w = t.waypoints;
  let list = '';
  if (w.length === 0) list = `<div class="empty">Aktiviere <b>Route planen</b> (Stecknadel-Symbol rechts) und klicke in die Karte, um Wegpunkte zu setzen. Ein Klick auf einen eigenen Ort übernimmt ihn als Etappenziel.</div>`;
  else if (w.length === 1) list = wpRowsHtml(t, c, 0, 0) + `<p class="muted small">Setze einen weiteren Wegpunkt.</p>`;
  else c.stages.forEach((s, si) => {
    list += `<div class="stage-head" style="border-left:6px solid ${STAGE_COLORS[si % STAGE_COLORS.length]}"><span>Tag ${si + 1} · ${fmtDate(s.etd)}</span>
      <small>${fmtNum(s.dist)} sm · ${fmtDur(s.hours)} · ${fmtTime(s.etd)}–${fmtTime(s.eta)}</small></div>
      <div class="stage-body">${wpRowsHtml(t, c, s.from, s.to)}</div>`;
  });
  el.innerHTML = `
    <div class="row"><input type="text" class="grow" id="tripName" value="${esc(t.name)}" style="font-weight:700;font-size:15px"></div>
    <div class="grid2" style="margin-top:8px">
      <label class="fld">Abfahrt<input type="datetime-local" id="tripDep" value="${esc(t.departure)}"></label>
      <label class="fld">Ø Fahrt über Grund (kn)<input type="number" id="tripSpeed" min="0.5" max="40" step="0.5" value="${t.speed}"></label>
      <label class="fld">Tägliche Abfahrt<input type="time" id="tripDay" value="${esc(t.dayStart)}"></label>
      <label class="fld">&nbsp;<button class="btn ${S.mode === 'route' ? 'primary' : ''}" data-a="route">${S.mode === 'route' ? '✓ Route planen aktiv' : '✎ Route planen'}</button></label>
    </div>
    <div class="stats">
      <div class="stat"><b>${fmtNum(c.total)}</b><span>Seemeilen</span></div>
      <div class="stat"><b>${c.days}</b><span>Tage · ${c.stages.length} ${c.stages.length === 1 ? 'Etappe' : 'Etappen'}</span></div>
      <div class="stat"><b>${fmtDur(c.totalH).replace(' h', '')}</b><span>Std. unter Segeln</span></div>
    </div>
    <div class="btns">
      <button class="btn sm" data-a="fit">Auf Route zoomen</button>
      <button class="btn sm" data-a="reverse">Umkehren</button>
      <button class="btn sm" data-a="print">Drucken</button>
      <button class="btn sm" data-a="gpx">GPX-Export</button>
      <button class="btn sm danger" data-a="clear">Route leeren</button>
    </div>
    ${list}
    <h3 style="margin-top:16px">Notizen zum Törn</h3>
    <textarea id="tripNotes" placeholder="Crew, Charter, Proviant, Wetter …">${esc(t.notes || '')}</textarea>`;
}
function wpRowsHtml(t, c, from, to) {
  let h = '';
  for (let i = from; i <= to; i++) {
    const p = t.waypoints[i], n = t.waypoints.length;
    const isStop = p.stop || i === n - 1;
    const eta = c.eta[i];
    h += `<div class="wp-row" data-i="${i}">
      <span class="wp-num ${isStop && i ? 'stop' : ''}" data-a="zoom" title="Auf Karte zeigen">${i + 1}</span>
      <input type="text" class="grow" data-f="name" value="${esc(p.name)}" placeholder="${fmtLatLng(L.latLng(p))}">
      <span class="wp-eta">${i === from && c.etd[i] ? 'ab ' + fmtTime(c.etd[i]) : eta && i ? 'an ' + fmtTime(eta) : ''}</span>
      <span class="wp-tools">
        <button class="icon-btn ${p.stop ? 'on' : ''}" data-a="stop" title="Etappenziel (Übernachtung)">⚓</button>
        <button class="icon-btn" data-a="edit" title="Bearbeiten">✎</button>
        <button class="icon-btn" data-a="up" title="Nach oben">▲</button>
        <button class="icon-btn" data-a="down" title="Nach unten">▼</button>
        <button class="icon-btn" data-a="del" title="Löschen">✕</button>
      </span></div>`;
    if (i < to && c.legs[i]) h += `<div class="leg"><span>${legTip(c.legs[i], t)}</span></div>`;
  }
  return h;
}

$('#tab-trip').addEventListener('change', e => {
  const t = activeTrip(); if (!t) return;
  if (e.target.id === 'tripName') t.name = e.target.value.trim() || 'Törn';
  else if (e.target.id === 'tripDep') t.departure = e.target.value;
  else if (e.target.id === 'tripSpeed') t.speed = Math.max(0.5, +e.target.value || 5);
  else if (e.target.id === 'tripDay') t.dayStart = e.target.value || '09:00';
  else if (e.target.id === 'tripNotes') { t.notes = e.target.value; save(); return; }
  if (e.target.dataset.f === 'name') t.waypoints[+e.target.closest('.wp-row').dataset.i].name = e.target.value.trim();
  if (e.target.dataset.f === 'name' || e.target.id === 'tripName') { save(); renderRoute(); renderTripsTab(); return; }
  changed();
});
$('#tab-trip').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a, t = activeTrip();
  if (a === 'new') { newTrip(); changed(); return; }
  if (!t) return;
  const row = b.closest('.wp-row'), i = row ? +row.dataset.i : -1, w = t.waypoints;
  switch (a) {
    case 'route': setMode(S.mode === 'route' ? null : 'route'); break;
    case 'fit': fitTrip(); break;
    case 'reverse': w.reverse(); changed(); break;
    case 'print': printTrip(t); break;
    case 'gpx': download(`${t.name.replace(/[^\wäöüÄÖÜß -]/g, '_')}.gpx`, tripToGpx(t), 'application/gpx+xml'); break;
    case 'clear': if (w.length && await confirmDlg('Alle Wegpunkte dieses Törns entfernen?', 'Leeren')) { t.waypoints = []; changed(); } break;
    case 'zoom': map.setView(w[i], Math.max(map.getZoom(), 13)); openWaypointPopup(i); break;
    case 'stop': w[i].stop = !w[i].stop; changed(); break;
    case 'edit': editWaypoint(i); break;
    case 'up': if (i > 0) { [w[i - 1], w[i]] = [w[i], w[i - 1]]; changed(); } break;
    case 'down': if (i < w.length - 1) { [w[i + 1], w[i]] = [w[i], w[i + 1]]; changed(); } break;
    case 'del': w.splice(i, 1); changed(); break;
  }
});
function fitTrip() {
  const t = activeTrip(); if (!t || !t.waypoints.length) return;
  map.fitBounds(L.latLngBounds(t.waypoints.map(p => [p.lat, p.lng])).pad(0.15), { maxZoom: 13 });
}

/* ======================= Sidebar: Törns ======================= */
function renderTripsTab() {
  const el = $('#tab-trips');
  const items = [...S.trips].sort((a, b) => b.created - a.created).map(t => {
    const c = computeTrip(t);
    return `<div class="card trip-item ${t.id === S.activeId ? 'active' : ''}" data-id="${t.id}">
      <div class="grow" data-a="open"><b>${esc(t.name)}</b><span class="small muted">${t.departure ? fmtDate(new Date(t.departure)) : ''} · ${fmtNum(c.total)} sm · ${c.stages.length} Etappen · ${t.waypoints.length} WP</span></div>
      <button class="icon-btn" data-a="dup" title="Duplizieren">⧉</button>
      <button class="icon-btn" data-a="del" title="Löschen">✕</button></div>`;
  }).join('');
  el.innerHTML = `<div class="btns" style="margin-bottom:10px"><button class="btn primary" data-a="new">+ Neuer Törn</button>
      <button class="btn" data-a="importGpx">GPX importieren</button></div>
    ${items || '<div class="empty">Noch keine Törns gespeichert.</div>'}
    <h3>Datensicherung</h3>
    <p class="small muted">Alle Törns und Orte werden lokal in diesem Browser gespeichert. Erstelle regelmäßig eine Sicherung.</p>
    <div class="btns"><button class="btn" data-a="backup">Sicherung exportieren (JSON)</button><button class="btn" data-a="restore">Sicherung importieren</button></div>`;
}
$('#tab-trips').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const id = b.closest('[data-id]')?.dataset.id, t = S.trips.find(x => x.id === id);
  switch (b.dataset.a) {
    case 'new': { const d = await dialog({ title: 'Neuer Törn', ok: 'Anlegen', body: `<label class="fld">Name<input type="text" name="name" placeholder="z. B. Kornaten 2027"></label>` }); if (d) { newTrip(d.name.trim()); changed(); showTab('trip'); setMode('route'); } break; }
    case 'open': S.activeId = id; changed(); showTab('trip'); fitTrip(); break;
    case 'dup': { const c = JSON.parse(JSON.stringify(t)); c.id = uid(); c.name += ' (Kopie)'; c.created = Date.now(); S.trips.push(c); changed(); break; }
    case 'del': if (await confirmDlg(`Törn „${t.name}“ löschen?`)) { S.trips = S.trips.filter(x => x !== t); if (S.activeId === id) S.activeId = S.trips[0]?.id || null; changed(); } break;
    case 'importGpx': importGpx(); break;
    case 'backup': download(`toernplaner-sicherung-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify({ app: 'toernplaner', version: 1, trips: S.trips, pois: S.pois }, null, 1), 'application/json'); break;
    case 'restore': restoreBackup(); break;
  }
});

/* ======================= Sidebar: Orte ======================= */
function renderPoisTab() {
  const el = $('#tab-pois'), q = ($('#poiFilter')?.value || '').toLowerCase();
  const list = S.pois.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, 'de'));
  const rows = list.map(p => `<div class="poi-item" data-id="${p.id}"><div class="poi-icon poi-${p.type in POI_TYPES ? p.type : 'other'}">${(POI_TYPES[p.type] || POI_TYPES.other).sym}</div>
      <div class="grow"><b>${esc(p.name)}</b><div class="small muted">${(POI_TYPES[p.type] || POI_TYPES.other).name}</div></div></div>`).join('');
  const hadFocus = document.activeElement?.id === 'poiFilter';
  el.innerHTML = `<p class="small muted" style="margin-top:0">Eigene Häfen, Ankerplätze, Bojenfelder usw. – komplett offline gespeichert. Tipp: Im Modus „Route planen“ übernimmt ein Klick auf einen Ort ihn als Etappenziel.</p>
    <div class="btns" style="margin-bottom:10px"><button class="btn primary" data-a="add">+ Ort auf Karte setzen</button><button class="btn" data-a="import">GPX-Wegpunkte importieren</button>
    <button class="btn" data-a="export" ${S.pois.length ? '' : 'disabled'}>Als GPX exportieren</button></div>
    <input type="search" id="poiFilter" placeholder="Filtern …" value="${esc(q)}">
    <div style="margin-top:6px">${rows || `<div class="empty">${S.pois.length ? 'Keine Treffer.' : 'Noch keine Orte angelegt.'}</div>`}</div>`;
  if (hadFocus) { const f = $('#poiFilter'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
}
$('#tab-pois').addEventListener('input', e => { if (e.target.id === 'poiFilter') renderPoisTab(); });
$('#tab-pois').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'), item = e.target.closest('.poi-item');
  if (item) { const p = S.pois.find(x => x.id === item.dataset.id); map.setView(p, Math.max(map.getZoom(), 13)); if (!S.settings.showPois) { S.settings.showPois = true; applyLayers(); } openPoiPopup(p); return; }
  if (!b) return;
  if (b.dataset.a === 'add') setMode('poi');
  if (b.dataset.a === 'import') importPoisGpx();
  if (b.dataset.a === 'export') download('orte.gpx', poisToGpx(S.pois), 'application/gpx+xml');
});

/* ======================= GPX / Backup ======================= */
const xmlEsc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]));
function tripToGpx(t) {
  const c = computeTrip(t);
  const wpts = t.waypoints.map((p, i) => ({ p, i })).filter(({ p, i }) => p.stop || i === 0 || i === t.waypoints.length - 1)
    .map(({ p, i }) => `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.name || `WP${i + 1}`)}</name>${p.notes ? `<desc>${xmlEsc(p.notes)}</desc>` : ''}<sym>Anchor</sym></wpt>`).join('\n');
  const rtepts = t.waypoints.map((p, i) => `    <rtept lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.name || `WP${String(i + 1).padStart(3, '0')}`)}</name></rtept>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Toernplaner Offline" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xmlEsc(t.name)}</name><desc>${fmtNum(c.total)} sm, ${c.stages.length} Etappen</desc></metadata>
${wpts}
  <rte><name>${xmlEsc(t.name)}</name>
${rtepts}
  </rte>
</gpx>`;
}
function poisToGpx(pois) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Toernplaner Offline" xmlns="http://www.topografix.com/GPX/1/1">
${pois.map(p => `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${xmlEsc(p.name)}</name>${p.notes ? `<desc>${xmlEsc(p.notes)}</desc>` : ''}<type>${p.type}</type></wpt>`).join('\n')}
</gpx>`;
}
function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('Keine gültige GPX-Datei');
  const pt = el => ({ lat: +el.getAttribute('lat'), lng: +el.getAttribute('lon'), name: el.querySelector(':scope > name')?.textContent?.trim() || '', notes: (el.querySelector(':scope > desc') || el.querySelector(':scope > cmt'))?.textContent?.trim() || '', type: el.querySelector(':scope > type')?.textContent?.trim() || '' });
  const name = doc.querySelector('metadata > name, rte > name, trk > name')?.textContent?.trim();
  return {
    name, wpts: [...doc.getElementsByTagName('wpt')].map(pt),
    rte: [...doc.getElementsByTagName('rtept')].map(pt), trk: [...doc.getElementsByTagName('trkpt')].map(pt),
  };
}
async function importGpx() {
  const f = await pickFile('.gpx,application/gpx+xml'); if (!f) return;
  try {
    const g = parseGpx(f.text);
    let pts = g.rte.length ? g.rte : g.trk.length ? g.trk : g.wpts;
    if (g.trk.length && !g.rte.length && pts.length > 300) { const step = Math.ceil(pts.length / 300); pts = pts.filter((_, i) => i % step === 0 || i === g.trk.length - 1); }
    if (!pts.length) throw new Error('Keine Punkte gefunden');
    const t = newTrip(g.name || f.name.replace(/\.gpx$/i, ''));
    const stopNames = new Set(g.wpts.map(w => w.name).filter(Boolean));
    t.waypoints = pts.filter(p => isFinite(p.lat) && isFinite(p.lng)).map(p => ({ id: uid(), lat: p.lat, lng: p.lng, name: p.name, notes: p.notes, stop: g.rte.length > 0 && stopNames.has(p.name), stay: 0 }));
    changed(); showTab('trip'); fitTrip(); toast(`${t.waypoints.length} Wegpunkte importiert`);
  } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 4000); }
}
async function importPoisGpx() {
  const f = await pickFile('.gpx,application/gpx+xml'); if (!f) return;
  try {
    const g = parseGpx(f.text); if (!g.wpts.length) throw new Error('Keine Wegpunkte (wpt) gefunden');
    g.wpts.forEach(w => S.pois.push({ id: uid(), lat: w.lat, lng: w.lng, name: w.name || 'Ort', notes: w.notes, type: w.type in POI_TYPES ? w.type : /anker|anchor/i.test(w.name + w.type) ? 'anchor' : /marina|hafen|harbou?r|port|aci/i.test(w.name + w.type) ? 'marina' : 'other' }));
    save(); renderPois(); renderPoisTab(); toast(`${g.wpts.length} Orte importiert`);
  } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 4000); }
}
async function restoreBackup() {
  const f = await pickFile('.json,application/json'); if (!f) return;
  try {
    const d = JSON.parse(f.text); if (!Array.isArray(d.trips)) throw new Error('Unbekanntes Format');
    const ok = await dialog({ title: 'Sicherung importieren', ok: 'Zusammenführen', body: `<p>${d.trips.length} Törns und ${(d.pois || []).length} Orte gefunden. Vorhandene Einträge mit gleicher ID werden überschrieben.</p>` });
    if (!ok) return;
    const merge = (arr, add) => { add.forEach(x => { const i = arr.findIndex(y => y.id === x.id); i >= 0 ? (arr[i] = x) : arr.push(x); }); };
    merge(S.trips, d.trips); merge(S.pois, d.pois || []);
    if (!S.activeId && S.trips[0]) S.activeId = S.trips[0].id;
    changed(); renderPois(); renderPoisTab(); toast('Sicherung importiert');
  } catch (err) { toast('Import fehlgeschlagen: ' + err.message, 4000); }
}

function printTrip(t) {
  const c = computeTrip(t), w = t.waypoints;
  const rows = c.stages.map((s, si) => {
    const legs = [];
    for (let i = s.from; i < s.to; i++) legs.push(`<tr><td>${i + 1} → ${i + 2}</td><td>${esc(w[i].name || '')} → ${esc(w[i + 1].name || '')}</td><td>${String(Math.round(c.legs[i].brg) % 360).padStart(3, '0')}°</td><td>${fmtNum(c.legs[i].dist)} sm</td><td>${c.eta[i + 1] ? fmtTime(c.eta[i + 1]) : ''}</td></tr>`);
    return `<h2>Tag ${si + 1} – ${fmtDate(s.etd)}: ${esc(w[s.from].name || 'WP ' + (s.from + 1))} → ${esc(w[s.to].name || 'WP ' + (s.to + 1))}</h2>
      <p>${fmtNum(s.dist)} sm · ${fmtDur(s.hours)} · Abfahrt ${fmtTime(s.etd)} · Ankunft ${fmtTime(s.eta)}${w[s.to].stay ? ` · ${w[s.to].stay} Liegetag(e)` : ''}</p>
      <table><tr><th>Schlag</th><th>Von → Nach</th><th>Kurs</th><th>Distanz</th><th>ETA</th></tr>${legs.join('')}</table>`;
  }).join('');
  const wps = w.map((p, i) => `<tr><td>${i + 1}</td><td>${esc(p.name || '')}</td><td style="font-family:monospace">${fmtLatLng(L.latLng(p))}</td><td>${esc(p.notes || '')}</td></tr>`).join('');
  const win = window.open('', '_blank');
  if (!win) return toast('Pop-up blockiert – bitte Pop-ups erlauben');
  win.document.write(`<!doctype html><html lang="de"><head><meta charset="utf-8"><title>${esc(t.name)}</title><style>
    body{font-family:-apple-system,Segoe UI,Roboto,sans-serif;margin:24px;color:#111}h1{margin:0 0 4px}h2{font-size:16px;margin:20px 0 2px;color:#173a6b}
    table{border-collapse:collapse;width:100%;font-size:12px;margin-top:6px}td,th{border:1px solid #ccc;padding:4px 6px;text-align:left}th{background:#eef2f7}
    .sum{color:#555}.warn{font-size:11px;color:#777;margin-top:24px}pre{white-space:pre-wrap;font-family:inherit}</style></head><body>
    <h1>${esc(t.name)}</h1><div class="sum">${fmtNum(c.total)} sm · ${c.stages.length} Etappen · ${c.days} Tage · Ø ${fmtNum(+t.speed)} kn</div>
    ${t.notes ? `<pre>${esc(t.notes)}</pre>` : ''}${rows}<h2>Wegpunktliste</h2><table><tr><th>#</th><th>Name</th><th>Position</th><th>Notiz</th></tr>${wps}</table>
    <p class="warn">Kurse rechtweisend (Loxodrome), ohne Missweisung, Strom und Abdrift. Nicht zur Navigation geeignet – amtliche Seekarten verwenden.</p>
    <script>setTimeout(()=>print(),300)<\/script></body></html>`);
  win.document.close();
}

/* ======================= Sidebar: Offline ======================= */
const DL = { running: false, cancel: false, rect: null, rectLayer: null };
function tilesForBounds(b, z, set) {
  const n = 2 ** z, clamp = v => Math.max(0, Math.min(n - 1, v));
  const nw = map.project(b.getNorthWest(), z).divideBy(256).floor(), se = map.project(b.getSouthEast(), z).divideBy(256).floor();
  for (let x = clamp(nw.x); x <= clamp(se.x); x++) for (let y = clamp(nw.y); y <= clamp(se.y); y++) set.add(`${z}/${x}/${y}`);
}
function downloadArea(opts) {
  const z0 = +opts.zmin, z1 = +opts.zmax, set = new Set();
  if (opts.area === 'route') {
    const t = activeTrip(); if (!t || t.waypoints.length < 1) return null;
    const bufDeg = (+opts.buffer || 3) / 60;
    const pts = t.waypoints;
    const samples = [];
    for (let i = 0; i < pts.length; i++) {
      samples.push(L.latLng(pts[i]));
      if (i < pts.length - 1) {
        const steps = Math.ceil(rhumb(pts[i], pts[i + 1]).dist / Math.max(0.5, (+opts.buffer || 3) / 2));
        for (let k = 1; k < steps; k++) samples.push(L.latLng(pts[i].lat + (pts[i + 1].lat - pts[i].lat) * k / steps, pts[i].lng + (pts[i + 1].lng - pts[i].lng) * k / steps));
      }
    }
    for (let z = z0; z <= z1; z++) samples.forEach(s => {
      const dLng = bufDeg / Math.max(0.2, Math.cos(rad(s.lat)));
      tilesForBounds(L.latLngBounds([s.lat - bufDeg, s.lng - dLng], [s.lat + bufDeg, s.lng + dLng]), z, set);
    });
  } else {
    const b = opts.area === 'rect' ? DL.rect : map.getBounds(); if (!b) return null;
    for (let z = z0; z <= z1; z++) tilesForBounds(b, z, set);
  }
  return [...set];
}
const MAX_TILES = 60000;

async function renderOfflineTab() {
  const el = $('#tab-offline');
  if (DL.running) return;
  const prev = el.querySelector('form') ? Object.fromEntries(new FormData(el.querySelector('form'))) : null;
  const z = Math.round(map.getZoom());
  const o = prev || { area: activeTrip()?.waypoints.length ? 'route' : 'view', zmin: Math.max(1, Math.min(z, 8)), zmax: Math.min(15, Math.max(z + 3, 13)), buffer: 3 };
  const srcSel = prev ? Object.keys(SOURCES).filter(k => prev['src_' + k]) : ['sat', 'sea'];
  const zOpts = sel => Array.from({ length: 19 }, (_, i) => `<option ${+sel === i ? 'selected' : ''}>${i}</option>`).join('');
  el.innerHTML = `
    <p class="small muted" style="margin-top:0">Lade Satellitenbilder und Seezeichen für dein Revier herunter, solange du Internet hast. Danach funktioniert die Karte auch ohne Verbindung (an Bord, im Flugmodus).</p>
    <form id="dlForm" onsubmit="return false">
    <h3>1. Kartenebenen</h3>
    <div class="checks">${Object.entries(SOURCES).map(([k, s]) => `<label><input type="checkbox" name="src_${k}" ${srcSel.includes(k) ? 'checked' : ''} ${s.bulk ? '' : 'disabled'}> ${s.name}${s.bulk ? '' : ' <span class="small muted">– Massen-Download laut OSM-Richtlinie nicht erlaubt; wird beim Ansehen gespeichert</span>'}</label>`).join('')}</div>
    <h3>2. Gebiet</h3>
    <div class="checks">
      <label><input type="radio" name="area" value="route" ${o.area === 'route' ? 'checked' : ''}> Korridor entlang der aktuellen Route</label>
      <label style="padding-left:22px" class="small">Breite links/rechts: <input type="number" name="buffer" min="0.5" max="30" step="0.5" value="${o.buffer}" style="width:70px"> sm</label>
      <label><input type="radio" name="area" value="view" ${o.area === 'view' ? 'checked' : ''}> Aktueller Kartenausschnitt</label>
      <label><input type="radio" name="area" value="rect" ${o.area === 'rect' ? 'checked' : ''}> Eigenes Rechteck <button type="button" class="btn sm" data-a="drawRect">${DL.rect ? 'Neu zeichnen' : 'Auf Karte zeichnen'}</button></label>
    </div>
    <h3>3. Zoomstufen</h3>
    <div class="row"><label class="fld grow">von<select name="zmin">${zOpts(o.zmin)}</select></label><label class="fld grow">bis<select name="zmax">${zOpts(o.zmax)}</select></label></div>
    <p class="small muted">Aktuelle Zoomstufe: ${z}. Für Ansteuerungen/Buchten sind 15–16 sinnvoll, für die Übersicht reichen 8–12. Jede Stufe mehr ≈ 4× so viele Kacheln.</p>
    <div class="notice" id="dlEstimate">…</div>
    <div class="btns" style="margin-top:10px"><button type="button" class="btn primary" data-a="start">Herunterladen</button><button type="button" class="btn" data-a="preview">Gebiet anzeigen</button></div>
    </form>
    <div id="dlProgress" hidden><div class="progress"><div></div></div><div class="small" id="dlText"></div><button class="btn sm danger" data-a="cancel" style="margin-top:6px">Abbrechen</button></div>
    <h3>Gespeicherte Karten</h3>
    <div id="cacheStats" class="small muted">Wird berechnet …</div>`;
  updateEstimate(); updateCacheStats();
}
function dlOptions() { const f = $('#dlForm'); if (!f) return null; const o = Object.fromEntries(new FormData(f)); o.srcs = Object.keys(SOURCES).filter(k => o['src_' + k] && SOURCES[k].bulk); return o; }
function updateEstimate() {
  const o = dlOptions(), el = $('#dlEstimate'); if (!o || !el) return;
  if (+o.zmin > +o.zmax) { el.textContent = 'Die Start-Zoomstufe muss kleiner/gleich der End-Zoomstufe sein.'; return; }
  if (o.area === 'rect' && !DL.rect) { el.textContent = 'Bitte zuerst ein Rechteck auf der Karte zeichnen.'; return; }
  if (o.area === 'route' && !(activeTrip()?.waypoints.length)) { el.textContent = 'Der aktuelle Törn hat noch keine Route.'; return; }
  if (!o.srcs.length) { el.textContent = 'Bitte mindestens eine Kartenebene wählen.'; return; }
  const n = downloadArea(o)?.length || 0, total = n * o.srcs.length;
  const kb = n * o.srcs.reduce((s, k) => s + SOURCES[k].avgKB, 0);
  el.innerHTML = `<b>${total.toLocaleString('de-DE')} Kacheln</b> (≈ ${fmtBytes(kb * 1024)}, bereits gespeicherte werden übersprungen)` + (total > MAX_TILES ? `<br><b style="color:var(--danger)">Zu viele Kacheln (max. ${MAX_TILES.toLocaleString('de-DE')}). Bitte Gebiet oder Zoomstufe verkleinern.</b>` : '');
}
async function updateCacheStats() {
  const el = $('#cacheStats'); if (!el) return;
  const counts = await Promise.all(Object.keys(SOURCES).map(k => DB.countPrefix('tiles', k + '/')));
  let est = ''; try { const e = await navigator.storage.estimate(); est = `Belegter Speicher: ${fmtBytes(e.usage || 0)} von ca. ${fmtBytes(e.quota || 0)} verfügbar.`; } catch { }
  let pers = ''; try { pers = (await navigator.storage.persisted()) ? ' Dauerhafte Speicherung: aktiv ✓' : ' <button class="btn sm" data-a="persist">Dauerhafte Speicherung anfordern</button>'; } catch { }
  if (!$('#cacheStats')) return;
  el.innerHTML = `<table style="width:100%;border-collapse:collapse">${Object.keys(SOURCES).map((k, i) => `<tr><td>${SOURCES[k].name}</td><td style="text-align:right">${counts[i].toLocaleString('de-DE')} Kacheln</td><td style="text-align:right"><button class="btn sm danger" data-a="clear" data-src="${k}" ${counts[i] ? '' : 'disabled'}>Löschen</button></td></tr>`).join('')}</table>
    <p>${est}${pers}</p>`;
}
$('#tab-offline').addEventListener('change', updateEstimate);
$('#tab-offline').addEventListener('input', updateEstimate);
$('#tab-offline').addEventListener('click', async e => {
  const b = e.target.closest('[data-a]'); if (!b) return;
  const a = b.dataset.a;
  if (a === 'drawRect') { $('input[name=area][value=rect]').checked = true; setMode('rect'); }
  if (a === 'preview') previewArea();
  if (a === 'start') startDownload();
  if (a === 'cancel') DL.cancel = true;
  if (a === 'persist') { try { await navigator.storage.persist(); } catch { } updateCacheStats(); }
  if (a === 'clear' && await confirmDlg(`Alle gespeicherten Kacheln „${SOURCES[b.dataset.src].name}“ löschen?`)) { await DB.deletePrefix('tiles', b.dataset.src + '/'); updateCacheStats(); redrawTiles(); }
});
function previewArea() {
  const o = dlOptions(); helperLayer.clearLayers();
  const keys = downloadArea({ ...o, zmin: o.zmin, zmax: o.zmin }) || [];
  const z = +o.zmin; const bounds = [];
  keys.forEach(k => {
    const [, x, y] = k.split('/').map(Number);
    const nw = map.unproject([x * 256, y * 256], z), se = map.unproject([(x + 1) * 256, (y + 1) * 256], z);
    bounds.push(nw, se);
    L.rectangle([nw, se], { color: '#f0a020', weight: 1, fillOpacity: .12, interactive: false }).addTo(helperLayer);
  });
  if (bounds.length) map.fitBounds(L.latLngBounds(bounds), { padding: [20, 20] });
  setTimeout(() => helperLayer.clearLayers(), 8000);
}
async function startDownload() {
  const o = dlOptions(); if (!o || !o.srcs.length) return;
  if (!navigator.onLine) return toast('Keine Internetverbindung');
  if (+o.zmin > +o.zmax) return toast('Zoomstufen prüfen');
  const area = downloadArea(o); if (!area) return toast('Kein Gebiet ausgewählt');
  const jobs = []; o.srcs.forEach(src => area.forEach(k => jobs.push(src + '/' + k)));
  if (jobs.length > MAX_TILES) return toast('Zu viele Kacheln – Gebiet oder Zoom verkleinern', 4000);
  try { await navigator.storage.persist(); } catch { }
  DL.running = true; DL.cancel = false;
  $('#dlForm').hidden = true; $('#dlProgress').hidden = false;
  const bar = $('#dlProgress .progress > div'), txt = $('#dlText');
  let idx = 0, done = 0, got = 0, skipped = 0, failed = 0, bytes = 0;
  const upd = () => { bar.style.width = (done / jobs.length * 100).toFixed(1) + '%'; txt.textContent = `${done.toLocaleString('de-DE')} / ${jobs.length.toLocaleString('de-DE')} · neu: ${got} (${fmtBytes(bytes)}) · vorhanden: ${skipped} · Fehler: ${failed}`; };
  async function worker() {
    while (!DL.cancel && idx < jobs.length) {
      const key = jobs[idx++]; const [src, z, x, y] = key.split('/');
      try {
        if (await DB.has('tiles', key)) skipped++;
        else {
          let blob = null;
          for (let attempt = 0; attempt < 2 && !blob; attempt++) { try { blob = await fetchTile(src, z, x, y); break; } catch (err) { if (attempt) throw err; await new Promise(r => setTimeout(r, 800)); } }
          if (blob) { await DB.put('tiles', key, blob); got++; bytes += blob.size; }
        }
      } catch { failed++; }
      done++; if (done % 10 === 0 || done === jobs.length) upd();
    }
  }
  upd();
  await Promise.all(Array.from({ length: 6 }, worker));
  DL.running = false;
  toast(DL.cancel ? 'Download abgebrochen' : `Fertig: ${got} neue Kacheln gespeichert${failed ? `, ${failed} Fehler` : ''}`, 4000);
  renderOfflineTab(); redrawTiles();
}

/* ---------- Rechteck zeichnen ---------- */
let rectStart = null, rectTmp = null;
map.on('mousedown', e => {
  if (S.mode !== 'rect') return;
  rectStart = e.latlng;
  rectTmp = L.rectangle([rectStart, rectStart], { color: '#f0a020', weight: 2, dashArray: '6 4' }).addTo(helperLayer);
});
map.on('mousemove', e => {
  if (rectStart && rectTmp) rectTmp.setBounds([rectStart, e.latlng]);
  $('#cursorPos').textContent = fmtLatLng(e.latlng.wrap());
});
map.on('mouseup', e => {
  if (S.mode !== 'rect' || !rectStart) return;
  const b = L.latLngBounds(rectStart, e.latlng); rectStart = null;
  if (DL.rectLayer) helperLayer.removeLayer(DL.rectLayer);
  DL.rect = b; DL.rectLayer = rectTmp; rectTmp = null;
  setMode(null); showTab('offline'); toast('Gebiet gewählt');
});

/* ======================= Modes ======================= */
function setMode(m) {
  if (S.mode === 'rect' && m !== 'rect') { map.dragging.enable(); if (rectTmp) helperLayer.removeLayer(rectTmp); rectStart = rectTmp = null; }
  if (m === 'rect') map.dragging.disable();
  S.mode = m;
  $('#map').className = m ? 'mode-' + m : '';
  $('[data-act=route]').classList.toggle('on', m === 'route');
  $('[data-act=poi]').classList.toggle('on', m === 'poi');
  const ban = $('#modeBanner');
  const txt = { route: 'Route planen: Klick = Wegpunkt · Klick auf Linie = einfügen · Ziehen = verschieben', poi: 'Klicke in die Karte, um einen Ort anzulegen', rect: 'Rechteck mit gedrückter Maustaste aufziehen' }[m];
  ban.hidden = !m; if (m) ban.innerHTML = `<span>${txt}</span><button class="btn sm">Fertig</button>`;
  if (m === 'route' && !activeTrip()) { newTrip(); changed(); }
  renderTripTab();
}
$('#modeBanner').addEventListener('click', e => { if (e.target.closest('button')) setMode(null); });
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && S.mode && !$('#dlg').open) setMode(null);
  if ((e.key === 'Backspace' || e.key === 'Delete') && S.mode === 'route' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const t = activeTrip(); if (t?.waypoints.length) { t.waypoints.pop(); changed(); }
  }
});
map.on('click', async e => {
  if (S.mode === 'route') addWaypoint(e.latlng.wrap());
  else if (S.mode === 'poi') {
    const ll = e.latlng.wrap(); setMode(null);
    await editPoi({ id: uid(), lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), name: '', type: 'anchor', notes: '' }, true);
    if (!S.settings.showPois) { S.settings.showPois = true; applyLayers(); save(); }
  }
});

/* ======================= Suche ======================= */
let searchSel = -1, searchItems = [];
function runSearch(q, online = false) {
  const box = $('#searchResults'); q = q.trim(); searchItems = [];
  if (!q) { box.innerHTML = ''; return; }
  const ll = parseCoord(q);
  if (ll) searchItems.push({ label: 'Koordinate', sub: fmtLatLng(ll), ll, zoom: 14, coord: true });
  const lq = q.toLowerCase();
  S.pois.filter(p => p.name.toLowerCase().includes(lq)).slice(0, 15).forEach(p => searchItems.push({ label: `${(POI_TYPES[p.type] || POI_TYPES.other).sym} ${p.name}`, sub: 'Eigener Ort', ll: L.latLng(p), zoom: 14, poi: p }));
  S.trips.forEach(t => t.waypoints.forEach((w, i) => { if (w.name && w.name.toLowerCase().includes(lq)) searchItems.push({ label: w.name, sub: `Wegpunkt ${i + 1} · ${t.name}`, ll: L.latLng(w), zoom: 14, trip: t.id }); }));
  searchItems = searchItems.slice(0, 30);
  if (!online) searchItems.push({ label: isOnline() ? '🌐 Online nach Ortsnamen suchen (Enter)' : 'Offline – Online-Ortssuche nicht verfügbar', sub: 'OpenStreetMap Nominatim', online: true });
  drawResults();
}
function drawResults() {
  $('#searchResults').innerHTML = searchItems.map((r, i) => `<div class="sr ${i === searchSel ? 'sel' : ''}" data-i="${i}">${esc(r.label)}<small>${esc(r.sub)}</small></div>`).join('');
}
async function onlineSearch(q) {
  if (!isOnline()) return toast('Keine Internetverbindung');
  $('#searchResults').innerHTML = '<div class="sr">Suche …</div>';
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=10&accept-language=de&q=${encodeURIComponent(q)}`);
    const data = await r.json();
    runSearch(q, true);
    searchItems = searchItems.concat(data.map(d => ({ label: d.name || d.display_name.split(',')[0], sub: d.display_name, ll: L.latLng(+d.lat, +d.lon), zoom: 13, online: false, place: true })));
    if (!data.length) searchItems.push({ label: 'Keine Online-Treffer', sub: '' });
    drawResults();
  } catch { toast('Online-Suche fehlgeschlagen'); }
}
function pickResult(i) {
  const r = searchItems[i]; if (!r) return;
  if (r.online) return onlineSearch($('#searchInput').value);
  if (!r.ll) return;
  if (r.trip && r.trip !== S.activeId) { S.activeId = r.trip; changed(); }
  map.setView(r.ll, r.zoom);
  if (r.poi) openPoiPopup(r.poi);
  else {
    const p = L.popup().setLatLng(r.ll).setContent(`<h4>${esc(r.label)}</h4><div class="pp-coord">${fmtLatLng(r.ll)}</div>
      <div class="btns"><button class="btn sm primary" data-a="wp">+ Zur Route</button><button class="btn sm" data-a="poi">Als Ort speichern</button></div>`).openOn(map);
    p.getElement().addEventListener('click', e => {
      const a = e.target.dataset.a; if (!a) return; map.closePopup();
      if (a === 'wp') addWaypoint(r.ll, { name: r.coord ? '' : r.label });
      if (a === 'poi') editPoi({ id: uid(), lat: r.ll.lat, lng: r.ll.lng, name: r.coord ? '' : r.label, type: 'marina', notes: '' }, true);
    });
  }
  $('#searchBox').hidden = true; $('[data-act=search]').classList.remove('on');
}
$('#searchInput').addEventListener('input', e => { searchSel = -1; runSearch(e.target.value); });
$('#searchInput').addEventListener('keydown', e => {
  if (e.key === 'ArrowDown') { searchSel = Math.min(searchItems.length - 1, searchSel + 1); drawResults(); e.preventDefault(); }
  else if (e.key === 'ArrowUp') { searchSel = Math.max(0, searchSel - 1); drawResults(); e.preventDefault(); }
  else if (e.key === 'Enter') { if (searchSel >= 0) pickResult(searchSel); else if (searchItems[0] && searchItems[0].ll) pickResult(0); else onlineSearch(e.target.value); }
  else if (e.key === 'Escape') { $('#searchBox').hidden = true; $('[data-act=search]').classList.remove('on'); }
});
$('#searchResults').addEventListener('click', e => { const r = e.target.closest('.sr'); if (r && r.dataset.i) pickResult(+r.dataset.i); });

/* ======================= GPS ======================= */
let watchId = null, posMarker = null, posCircle = null, firstFix = false;
function toggleLocate() {
  const btn = $('[data-act=locate]');
  if (watchId !== null) { navigator.geolocation.clearWatch(watchId); watchId = null; btn.classList.remove('on'); posMarker && map.removeLayer(posMarker); posCircle && map.removeLayer(posCircle); posMarker = posCircle = null; return; }
  if (!navigator.geolocation) return toast('Standortbestimmung nicht verfügbar');
  btn.classList.add('on'); firstFix = true; toast('Position wird bestimmt …');
  watchId = navigator.geolocation.watchPosition(p => {
    const ll = L.latLng(p.coords.latitude, p.coords.longitude);
    if (!posMarker) {
      posMarker = L.marker(ll, { icon: L.divIcon({ className: '', html: '<div class="pos-icon"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), zIndexOffset: 2000, interactive: false }).addTo(map);
      posCircle = L.circle(ll, { radius: p.coords.accuracy, color: '#1e88ff', weight: 1, fillOpacity: .08, interactive: false }).addTo(map);
    } else { posMarker.setLatLng(ll); posCircle.setLatLng(ll).setRadius(p.coords.accuracy); }
    const sog = p.coords.speed != null ? ` · ${fmtNum(p.coords.speed * 1.94384)} kn` : '';
    posMarker.bindTooltip(fmtLatLng(ll) + sog);
    if (firstFix) { map.setView(ll, Math.max(map.getZoom(), 13)); firstFix = false; }
  }, err => { toast('Position nicht verfügbar: ' + err.message, 4000); toggleLocate(); }, { enableHighAccuracy: true, maximumAge: 5000 });
}

/* ======================= UI wiring ======================= */
function showTab(name) {
  $('#sidebar').classList.add('open');
  $$('.tabs button').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
  $$('.tab-body').forEach(s => (s.hidden = s.id !== 'tab-' + name));
  if (name === 'offline') renderOfflineTab();
  setTimeout(() => map.invalidateSize(), 220);
}
$$('.tabs button').forEach(b => b.addEventListener('click', () => showTab(b.dataset.tab)));
$('#sbClose').onclick = () => { $('#sidebar').classList.remove('open'); setTimeout(() => map.invalidateSize(), 220); };
$('#sbOpen').onclick = () => showTab($('.tabs button.active').dataset.tab);

$('#toolbar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  switch (b.dataset.act) {
    case 'search': { const box = $('#searchBox'); box.hidden = !box.hidden; b.classList.toggle('on', !box.hidden); if (!box.hidden) { $('#searchInput').focus(); $('#searchInput').select(); runSearch($('#searchInput').value); } break; }
    case 'trips': showTab('trips'); break;
    case 'route': setMode(S.mode === 'route' ? null : 'route'); if (S.mode === 'route') showTab('trip'); break;
    case 'poi': setMode(S.mode === 'poi' ? null : 'poi'); break;
    case 'layers': { const p = $('#layersPanel'); p.hidden = !p.hidden; b.classList.toggle('on', !p.hidden); break; }
    case 'locate': toggleLocate(); break;
    case 'offline': showTab('offline'); break;
    case 'help': showHelp(); break;
  }
});
$('#layersPanel [data-close]').onclick = () => { $('#layersPanel').hidden = true; $('[data-act=layers]').classList.remove('on'); };
$('#layersPanel').addEventListener('change', e => {
  const st = S.settings, t = e.target;
  if (t.name === 'base') st.base = t.value;
  if (t.id === 'ovSea') st.sea = t.checked;
  if (t.id === 'ovLabels') st.labels = t.checked;
  if (t.id === 'ovPois') st.showPois = t.checked;
  if (t.id === 'optOffline') { st.offlineMode = t.checked; redrawTiles(); }
  if (t.id === 'optAutoCache') st.autoCache = t.checked;
  applyLayers(); save();
});

function updateNet() {
  const el = $('#netState'), on = isOnline();
  el.className = 'pill ' + (on ? 'on' : 'off');
  el.textContent = S.settings.offlineMode ? 'Offline-Modus' : navigator.onLine === false ? 'Offline – gespeicherte Karten' : 'Online';
}
window.addEventListener('online', () => { updateNet(); redrawTiles(); });
window.addEventListener('offline', updateNet);
map.on('moveend', () => { S.settings.view = { c: map.getCenter(), z: map.getZoom() }; save(); if (!$('#tab-offline').hidden && !DL.running) updateEstimate(); });

function showHelp() {
  dialog({
    title: 'Hilfe – Törnplaner Offline', cancel: null, ok: 'Schließen',
    body: `<ul>
      <li><b>Route planen</b> (Stecknadel mit +): Klicks in die Karte setzen Wegpunkte. Wegpunkte lassen sich ziehen, ein Klick auf eine Linie fügt einen Punkt ein. <kbd>Entf</kbd> löscht den letzten Punkt, <kbd>Esc</kbd> beendet den Modus.</li>
      <li><b>Etappen</b>: Markiere Wegpunkte mit ⚓ als Etappenziel (Übernachtung). Daraus ergeben sich Tagesetappen mit Distanz, Dauer, Abfahrt und ETA – berechnet aus Abfahrtszeit und Ø-Geschwindigkeit.</li>
      <li><b>Eigene Orte</b>: Häfen, Ankerplätze, Bojenfelder mit Notizen, UKW-Kanal usw. anlegen oder per GPX importieren.</li>
      <li><b>Offline-Karten</b>: Satellitenbilder und Seezeichen für ein Gebiet oder entlang der Route herunterladen. Ohne Internet zeigt die Karte die gespeicherten Kacheln; fehlt eine Zoomstufe, wird die nächstgröbere hochskaliert.</li>
      <li><b>Suche</b>: Eigene Orte, Wegpunkte und Koordinaten (z. B. <code>43°30,5' N 16°26,1' E</code> oder <code>43.508 16.435</code>) offline; Ortsnamen online.</li>
      <li><b>Export</b>: GPX (für Plotter/Navionics/OpenCPN), Druckansicht, JSON-Sicherung aller Daten.</li>
      </ul><p class="small muted">Kurse sind rechtweisend (Loxodrome), ohne Missweisung, Strom und Abdrift. Kein Ersatz für amtliche Seekarten – nicht zur Navigation geeignet.</p>`,
  });
}

/* ======================= Start ======================= */
(async function init() {
  try { await DB.open(); } catch (e) { toast('Lokaler Speicher (IndexedDB) nicht verfügbar – Daten werden nicht gespeichert', 6000); }
  if (DB.db) {
    const [trips, pois, settings, activeId] = await Promise.all(['trips', 'pois', 'settings', 'activeId'].map(k => DB.get('kv', k).catch(() => null)));
    S.trips = trips || []; S.pois = pois || []; Object.assign(S.settings, settings || {}); S.activeId = activeId || S.trips[0]?.id || null;
  }
  const v = S.settings.view;
  if (v && v.c) map.setView([v.c.lat, v.c.lng], v.z); else map.setView([43.7, 15.9], 8); // Mitteldalmatien
  applyLayers(); renderPois(); renderRoute(); renderTripTab(); renderTripsTab(); renderPoisTab();
  if (window.innerWidth < 700) $('#sidebar').classList.remove('open');
  setTimeout(() => map.invalidateSize(), 50);
})();
