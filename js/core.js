/* Törnplaner Offline – Kern: Namespace, Helfer, Übersetzung, Speicher (IndexedDB), Netz-Cache.
 * Alle Module sind klassische Skripte (kein ES-Module), damit die App auch per file:// läuft.
 * Jedes Modul hängt sich an das globale Objekt `TP`.
 */
'use strict';
window.TP = window.TP || {};

/* ======================= Helfer ======================= */
(function (TP) {
  const U = TP.util = {};
  U.$ = (s, r = document) => r.querySelector(s);
  U.$$ = (s, r = document) => [...r.querySelectorAll(s)];
  U.esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  U.uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  U.pad = n => String(n).padStart(2, '0');
  U.clone = o => JSON.parse(JSON.stringify(o));
  U.sleep = ms => new Promise(r => setTimeout(r, ms));
  U.debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
  U.locale = () => { const l = TP.i18n && TP.i18n.lang; const m = TP.i18n && (TP.i18n.LANGS || []).find(x => x.code === l); return m ? m.locale : l === 'en' ? 'en-GB' : 'de-DE'; };
  U.fmtNum = (n, d = 1) => (+n).toLocaleString(U.locale(), { minimumFractionDigits: d, maximumFractionDigits: d });
  U.fmtMoney = (n, cur = '€') => `${(+n || 0).toLocaleString(U.locale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
  U.fmtDur = h => { if (!isFinite(h)) return '–'; const m = Math.round(h * 60); if (m >= 48 * 60) return `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)}:${U.pad(m % 60)} h`; return `${Math.floor(m / 60)}:${U.pad(m % 60)} h`; };
  U.fmtTime = d => d && !isNaN(d) ? `${U.pad(d.getHours())}:${U.pad(d.getMinutes())}` : '–';
  U.fmtDate = d => d.toLocaleDateString(U.locale(), { weekday: 'short', day: '2-digit', month: '2-digit', year: 'numeric' });
  U.fmtDateTime = d => `${U.fmtDate(d)} ${U.fmtTime(d)}`;
  U.fmtBytes = b => b < 1024 ? b + ' B' : b < 1048576 ? U.fmtNum(b / 1024, 0) + ' KB' : b < 1073741824 ? U.fmtNum(b / 1048576, 1) + ' MB' : U.fmtNum(b / 1073741824, 2) + ' GB';
  U.fmtDeg = d => String(Math.round(((d % 360) + 360) % 360) % 360).padStart(3, '0') + '°';

  let toastTimer;
  U.toast = (msg, ms = 2800) => {
    const t = document.getElementById('toast'); if (!t) return console.log(msg);
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), ms);
  };
  U.download = (name, data, type = 'application/octet-stream') => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };
  /** Datei auswählen; asText=false liefert das File-Objekt */
  U.pickFile = (accept, asText = true) => new Promise(res => {
    const inp = document.getElementById('fileInput'); inp.value = ''; inp.accept = accept;
    inp.onchange = () => { const f = inp.files[0]; if (!f) return res(null); asText ? f.text().then(t => res({ name: f.name, text: t })) : res(f); };
    inp.click();
  });
  /** Bild verkleinern → JPEG-Blob */
  U.resizeImage = (file, max = 1280, q = 0.82) => new Promise((res, rej) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      c.toBlob(b => (b ? res(b) : rej(new Error('toBlob'))), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Bild konnte nicht gelesen werden')); };
    img.src = url;
  });
  /** Kleiner Event-Bus */
  const listeners = {};
  TP.on = (ev, fn) => (listeners[ev] = listeners[ev] || []).push(fn);
  TP.emit = (ev, data) => (listeners[ev] || []).forEach(fn => { try { fn(data); } catch (e) { console.error(e); } });
})(window.TP);

/* ======================= Übersetzung ======================= */
(function (TP) {
  const dicts = { de: {}, en: {} };
  const CODES = ['de', 'en', 'hr', 'it', 'nl', 'fr', 'es', 'pl'];
  const I = TP.i18n = {
    lang: (() => { let s = null; try { s = localStorage.getItem('tp-lang'); } catch { } return s || 'de'; /* Deutsch ist Standard; Englisch über Einstellungen */ })(),
    /** Module registrieren ihre Texte: TP.i18n.add({ de: {key: '…'}, en: {key: '…'} }) */
    add(d) { for (const l in d) Object.assign(dicts[l] = dicts[l] || {}, d[l]); },
    setLang(l) { I.lang = l; try { localStorage.setItem('tp-lang', l); } catch { } document.documentElement.lang = l; TP.emit('lang', l); },
    has: k => k in dicts.de || k in dicts.en,
    keys: l => Object.keys(dicts[l] || {}),
  };
  if (!CODES.includes(I.lang)) I.lang = 'de';
  I.codes = CODES;
  /** TP.t('key', {name: 'x'}) – Platzhalter {name}; fällt auf Deutsch, dann auf den Schlüssel zurück */
  TP.t = (k, p) => {
    // weitere Sprachen: fehlende Texte erst englisch, dann deutsch
    let s = (dicts[I.lang] && dicts[I.lang][k]) ?? (I.lang !== 'de' ? dicts.en[k] : undefined) ?? dicts.de[k] ?? k;
    if (p) s = s.replace(/\{(\w+)\}/g, (m, n) => (n in p ? p[n] : m));
    return s;
  };
  /** Statisches HTML übersetzen: data-i18n="key" (Text), data-i18n-title="key", data-i18n-ph="key" */
  I.apply = (root = document) => {
    root.querySelectorAll('[data-i18n]').forEach(e => (e.textContent = TP.t(e.dataset.i18n)));
    root.querySelectorAll('[data-i18n-title]').forEach(e => (e.title = TP.t(e.dataset.i18nTitle)));
    root.querySelectorAll('[data-i18n-ph]').forEach(e => (e.placeholder = TP.t(e.dataset.i18nPh)));
  };
})(window.TP);

/* ======================= Speicher (IndexedDB) ======================= */
(function (TP) {
  /* Stores:
   *  tiles  – Rasterkacheln (Blob), Schlüssel "quelle/z/x/y"
   *  kv     – App-Daten (trips, pois, settings, schema …)
   *  vt     – Vektorkacheln für das Wasser-Routing (ArrayBuffer), Schlüssel "z/x/y"
   *  osm    – OSM-Orte/Details ({ts, data}), Schlüssel frei je Modul
   *  wx     – Wetter-/Gezeitendaten ({ts, data})
   *  media  – Bilder (Blob): eigene Fotos, zwischengespeicherte Ortsbilder
   */
  const DB_VERSION = 2;
  const STORES = ['tiles', 'kv', 'vt', 'osm', 'wx', 'media'];
  const D = TP.db = {
    db: null,
    open() {
      return new Promise((res, rej) => {
        const r = indexedDB.open('toernplaner', DB_VERSION);
        r.onupgradeneeded = () => STORES.forEach(s => { if (!r.result.objectStoreNames.contains(s)) r.result.createObjectStore(s); });
        r.onsuccess = () => { D.db = r.result; D.db.onversionchange = () => D.db.close(); res(); };
        r.onerror = () => rej(r.error);
        r.onblocked = () => rej(new Error('IndexedDB blockiert – bitte andere Tabs der App schließen'));
      });
    },
    req(store, mode, fn) {
      return new Promise((res, rej) => {
        if (!D.db) return rej(new Error('DB nicht geöffnet'));
        const tx = D.db.transaction(store, mode); const r = fn(tx.objectStore(store));
        tx.oncomplete = () => res(r && r.result); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
      });
    },
    get: (s, k) => D.req(s, 'readonly', st => st.get(k)),
    put: (s, k, v) => D.req(s, 'readwrite', st => st.put(v, k)),
    del: (s, k) => D.req(s, 'readwrite', st => st.delete(k)),
    has: (s, k) => D.req(s, 'readonly', st => st.count(k)).then(n => n > 0),
    count: s => D.req(s, 'readonly', st => st.count()),
    keys: (s, prefix) => D.req(s, 'readonly', st => st.getAllKeys(prefix ? IDBKeyRange.bound(prefix, prefix + '￿') : undefined)),
    getAll: (s, prefix) => D.req(s, 'readonly', st => st.getAll(prefix ? IDBKeyRange.bound(prefix, prefix + '￿') : undefined)),
    countPrefix: (s, p) => D.req(s, 'readonly', st => st.count(IDBKeyRange.bound(p, p + '￿'))),
    deletePrefix: (s, p) => D.req(s, 'readwrite', st => st.delete(IDBKeyRange.bound(p, p + '￿'))),
    clear: s => D.req(s, 'readwrite', st => st.clear()),
  };
})(window.TP);

/* ======================= Netz ======================= */
(function (TP) {
  const N = TP.net = {};
  /** false, wenn der Browser offline ist oder der Offline-Modus aktiv ist */
  N.isOnline = () => !(TP.settings && TP.settings.offlineMode) && navigator.onLine !== false;
  N.fetchJSON = async (url, opts = {}) => {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), opts.timeout || 30000);
    if (opts.signal) opts.signal.addEventListener('abort', () => ctl.abort());
    try {
      const r = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctl.signal, method: opts.method || 'GET', body: opts.body, headers: opts.headers });
      if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.status = r.status; throw e; }
      return await r.json();
    } finally { clearTimeout(t); }
  };
  /**
   * Cache-first mit Ablaufzeit. Gespeichert wird {ts, data} in `store` unter `key`.
   * - frisch im Cache → Cache
   * - sonst online → loader() ausführen und speichern; bei Fehler alten Cache zurückgeben
   * - offline → Cache (auch abgelaufen) oder null
   * Rückgabe: {data, ts, fromCache, stale} oder null
   */
  N.cached = async (store, key, maxAgeMs, loader, { force = false } = {}) => {
    let c = null; try { c = await TP.db.get(store, key); } catch { }
    const fresh = c && Date.now() - c.ts < maxAgeMs;
    if (c && fresh && !force) return { data: c.data, ts: c.ts, fromCache: true, stale: false };
    if (N.isOnline()) {
      try {
        const data = await loader();
        const ts = Date.now();
        try { await TP.db.put(store, key, { ts, data }); } catch { }
        return { data, ts, fromCache: false, stale: false };
      } catch (e) { if (!c) throw e; }
    }
    return c ? { data: c.data, ts: c.ts, fromCache: true, stale: true } : null;
  };
})(window.TP);
