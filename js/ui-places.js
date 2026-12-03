/* Törnplaner – Orte: eigene Orte (Karte, Liste, Dialog), Fotos & Bewertungen, Info-Ansicht für OSM-Häfen/Ankerplätze/Schleusen. */
'use strict';
(function (TP) {
  const { $, $$, esc, uid, toast, fmtDate } = TP.util;
  const S = TP.S, A = TP.app, map = A.map;
  const POI_TYPES = { marina: '⛵', anchor: '⚓', buoy: '◉', fuel: '⛽', lock: '⫴', other: '★' };
  const typeName = k => TP.t('ptype.' + (k in POI_TYPES ? k : 'other'));
  const kindOfType = { marina: 'marina', anchor: 'anchorage', buoy: 'mooring', fuel: 'fuel', lock: 'lock', other: 'other' };

  /* ======================= Fotos & Bewertung (gemeinsam) ======================= */
  const urlCache = new Map();
  async function photoUrl(key) {
    if (urlCache.has(key)) return urlCache.get(key);
    const b = await TP.db.get('media', key).catch(() => null); if (!b) return null;
    const u = URL.createObjectURL(b); urlCache.set(key, u); return u;
  }
  const stars = (n, editable) => `<span class="stars ${editable ? 'edit' : ''}">${[1, 2, 3, 4, 5].map(i => `<span data-star="${i}" class="${i <= n ? 'on' : ''}">★</span>`).join('')}</span>`;
  /** Bereich „Eigene Notizen/Bewertung/Fotos“. obj = eigenes POI oder placeExtras-Eintrag */
  function extrasHtml(obj, withNotes = true) {
    return `<div class="extras">
      <div class="row"><b>${TP.t('pl.yourRating')}</b> ${stars(obj.rating || 0, true)}</div>
      ${withNotes ? `<label class="fld">${TP.t('pl.yourNotes')}<textarea data-f="notes" placeholder="${TP.t('pl.notesPh')}">${esc(obj.notes || '')}</textarea></label>` : ''}
      <div class="photos">${(obj.photos || []).map(k => `<div class="ph" data-key="${k}"><img alt=""><button class="icon-btn" data-a="delPhoto" title="${TP.t('act.delete')}">✕</button></div>`).join('')}
        <button class="btn sm ph-add" data-a="addPhoto">📷 ${TP.t('pl.addPhoto')}</button></div>
    </div>`;
  }
  function bindExtras(root, obj, onChange) {
    $$('.ph', root).forEach(async d => { const u = await photoUrl(d.dataset.key); if (u) { $('img', d).src = u; $('img', d).onclick = () => A.lightbox(u); } });
    root.addEventListener('click', async e => {
      const st = e.target.closest('[data-star]');
      if (st && st.closest('.stars.edit')) { const n = +st.dataset.star; obj.rating = obj.rating === n ? 0 : n; $$('[data-star]', st.parentNode).forEach(s => s.classList.toggle('on', +s.dataset.star <= obj.rating)); onChange(); return; }
      const b = e.target.closest('[data-a]'); if (!b) return;
      if (b.dataset.a === 'addPhoto') {
        const f = await TP.util.pickFile('image/*', false); if (!f) return;
        try {
          const blob = await TP.util.resizeImage(f); const key = 'photo:' + uid();
          await TP.db.put('media', key, blob); (obj.photos = obj.photos || []).push(key); onChange(true);
        } catch (err) { toast(err.message); }
      }
      if (b.dataset.a === 'delPhoto' && await A.confirm(TP.t('pl.delPhotoQ'))) {
        const key = b.closest('.ph').dataset.key; obj.photos = obj.photos.filter(k => k !== key);
        TP.db.del('media', key).catch(() => { }); onChange(true);
      }
    });
    root.addEventListener('change', e => { if (e.target.dataset.f === 'notes') { obj.notes = e.target.value; onChange(); } });
  }

  /* ======================= Eigene Orte auf der Karte ======================= */
  function poiIcon(p) {
    const t = p.type in POI_TYPES ? p.type : 'other';
    return L.divIcon({ className: '', html: `<div class="poi-icon poi-${t}">${POI_TYPES[t]}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  }
  function renderPois() {
    A.poiLayer.clearLayers();
    S.pois.forEach(p => {
      const m = L.marker(p, { icon: poiIcon(p), bubblingMouseEvents: false }).addTo(A.poiLayer);
      m.bindTooltip(esc(p.name) + (p.rating ? ' ' + '★'.repeat(p.rating) : ''), { direction: 'top', offset: [0, -14] });
      m.on('click', () => {
        if (S.mode === 'route') return A.addPlaceToRoute({ ...p, kind: kindOfType[p.type] || 'other' });
        if (S.mode === 'alt') return A.altPick && A.altPick(p);
        A.openPoiPopup(p);
      });
    });
  }
  A.openPoiPopup = p => {
    const det = [p.vhf && `UKW ${esc(p.vhf)}`, p.phone && `☎ ${esc(p.phone)}`, p.depth && `${TP.t('pl.depth')} ${esc(p.depth)} m`, p.price && `${TP.t('pl.price')} ${esc(p.price)}`].filter(Boolean).join(' · ');
    const html = `<h4>${POI_TYPES[p.type] || '★'} ${esc(p.name)} ${p.rating ? `<span class="stars">${'★'.repeat(p.rating)}</span>` : ''}</h4><div class="small muted">${typeName(p.type)}</div>
      <div class="pp-coord">${TP.nav.fmtLatLng(p)}</div>${det ? `<div class="small">${det}</div>` : ''}
      ${p.photos && p.photos.length ? '<img class="pp-photo" alt="">' : ''}
      ${p.notes ? `<div class="pp-notes">${esc(p.notes)}</div>` : ''}
      <div class="btns"><button class="btn sm primary" data-a="route">+ ${TP.t('act.toRoute')}</button>
      <button class="btn sm" data-a="info">${TP.t('pl.details')}</button><button class="btn sm" data-a="alt">${TP.t('alt.title')}</button></div>`;
    const pop = L.popup({ offset: [0, -10] }).setLatLng(p).setContent(html).openOn(map);
    if (p.photos && p.photos.length) photoUrl(p.photos[0]).then(u => { const im = $('.pp-photo', pop.getElement()); if (u && im) { im.src = u; pop.update(); } });
    pop.getElement().addEventListener('click', e => {
      const a = e.target.dataset.a; if (!a) return; map.closePopup();
      if (a === 'route') A.addPlaceToRoute({ ...p, kind: kindOfType[p.type] || 'other' });
      if (a === 'info') showOwnInfo(p);
      if (a === 'alt') A.addAsAlternative(p);
    });
  };
  A.registerMode('poi', {
    banner: () => TP.t('pl.banner'),
    async click(e) {
      const ll = e.latlng.wrap(); A.setMode(null);
      await A.editPoi({ id: uid(), lat: +ll.lat.toFixed(6), lng: +ll.lng.toFixed(6), name: '', type: 'anchor', notes: '', rating: 0, photos: [] }, true);
      if (!S.settings.showPois) { S.settings.showPois = true; A.applyLayers(); A.save(); }
    },
  });

  A.editPoi = async (p, isNew = false) => {
    const d = await A.dialog({
      title: isNew ? TP.t('pl.new') : TP.t('pl.edit'), ok: TP.t('act.save'),
      body: `<label class="fld">${TP.t('f.name')}<input type="text" name="name" value="${esc(p.name)}" required></label>
        <label class="fld">${TP.t('pl.type')}<select name="type">${Object.keys(POI_TYPES).map(k => `<option value="${k}" ${k === p.type ? 'selected' : ''}>${POI_TYPES[k]} ${typeName(k)}</option>`).join('')}</select></label>
        <label class="fld">${TP.t('f.position')}<input type="text" name="coord" value="${esc(TP.nav.fmtLatLng(p))}"></label>
        <div class="grid2"><label class="fld">${TP.t('pl.vhf')}<input type="text" name="vhf" value="${esc(p.vhf || '')}"></label>
        <label class="fld">${TP.t('pl.phone')}<input type="text" name="phone" value="${esc(p.phone || '')}"></label>
        <label class="fld">${TP.t('pl.depth')} (m)<input type="text" name="depth" value="${esc(p.depth || '')}"></label>
        <label class="fld">${TP.t('pl.price')}<input type="text" name="price" value="${esc(p.price || '')}" placeholder="${TP.t('pl.pricePh')}"></label></div>
        <label class="fld">${TP.t('f.notes')}<textarea name="notes" placeholder="${TP.t('pl.notesPh')}">${esc(p.notes || '')}</textarea></label>`,
    });
    if (!d) return false;
    const ll = TP.nav.parseCoord(d.coord);
    Object.assign(p, { name: d.name.trim() || TP.t('pl.place'), type: d.type, vhf: d.vhf, phone: d.phone, depth: d.depth, price: d.price, notes: d.notes });
    if (ll) { p.lat = ll.lat; p.lng = ll.lng; } else toast(TP.t('pl.coordBad'));
    if (isNew) S.pois.push(p);
    S.trips.forEach(t => t.waypoints.forEach(w => { if (w.poiId === p.id || w.osmId === p.id) { w.name = p.name; w.lat = p.lat; w.lng = p.lng; } }));
    A.save(); TP.emit('pois'); TP.emit('trip');
    return true;
  };

  /* ======================= Info-Ansicht (Seitenleiste) ======================= */
  let infoBack = 'pois';
  function openInfoTab() { const cur = A.currentTab(); if (cur !== 'info') infoBack = cur; A.showTab('info'); }
  function infoHeader(title) {
    return `<div class="info-head"><button class="btn sm" data-a="back">← ${TP.t('pl.back')}</button><b class="grow">${esc(title)}</b></div>`;
  }
  $('#tab-info').addEventListener('click', e => { if (e.target.closest('[data-a=back]')) A.showTab(infoBack); });

  function showOwnInfo(p) {
    openInfoTab();
    const el = $('#tab-info');
    el.innerHTML = `${infoHeader(p.name)}
      <div class="small muted">${POI_TYPES[p.type] || ''} ${typeName(p.type)} · ${TP.nav.fmtLatLng(p)}</div>
      <div class="btns" style="margin:8px 0"><button class="btn sm primary" data-x="route">+ ${TP.t('act.toRoute')}</button><button class="btn sm" data-x="alt">${TP.t('alt.title')}</button>
        <button class="btn sm" data-x="edit">${TP.t('act.edit')}</button><button class="btn sm" data-x="zoom">${TP.t('wp.showOnMap')}</button><button class="btn sm danger" data-x="del">${TP.t('act.delete')}</button></div>
      <table class="tbl">${[[TP.t('pl.vhf'), p.vhf], [TP.t('pl.phone'), p.phone], [TP.t('pl.depth'), p.depth && p.depth + ' m'], [TP.t('pl.price'), p.price]].filter(r => r[1]).map(r => `<tr><td>${r[0]}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>
      <div class="extras-wrap">${extrasHtml(p)}</div>`;
    bindExtras($('.extras-wrap', el), p, rerender => { A.save(); TP.emit('pois'); if (rerender) showOwnInfo(p); });
    el.onclick = async e => {
      const x = e.target.dataset.x; if (!x) return;
      if (x === 'route') A.addPlaceToRoute({ ...p, kind: kindOfType[p.type] || 'other' });
      if (x === 'alt') A.addAsAlternative(p);
      if (x === 'edit' && await A.editPoi(p)) showOwnInfo(p);
      if (x === 'zoom') map.setView(p, Math.max(map.getZoom(), 14));
      if (x === 'del' && await A.confirm(TP.t('pl.delQ', { name: esc(p.name) }))) { S.pois = S.pois.filter(z => z !== p); (p.photos || []).forEach(k => TP.db.del('media', k)); A.save(); TP.emit('pois'); A.showTab('pois'); }
    };
  }

  /** OSM-Ort (Hafen, Ankerplatz, Schleuse …) */
  A.showPlaceInfo = async (place, force = false) => {
    openInfoTab();
    const el = $('#tab-info');
    el.onclick = null;
    el.innerHTML = `${infoHeader(TP.osm.displayName(place))}<p class="muted"><span class="spinner"></span> ${TP.t('pl.loading')}</p>`;
    let det = null;
    try { det = TP.osm && TP.osm.details ? await TP.osm.details(place, { force }) : null; } catch (e) { console.error(e); }
    if (A.currentTab() !== 'info') return;
    const actions = `<div class="btns" style="margin:8px 0"><button class="btn sm primary" data-x="route">+ ${TP.t('act.toRoute')}</button><button class="btn sm" data-x="alt">${TP.t('alt.title')}</button><button class="btn sm" data-x="zoom">${TP.t('wp.showOnMap')}</button><button class="btn sm" data-x="save">${TP.t('pl.copyOwn')}</button></div>`;
    el.innerHTML = infoHeader(TP.osm.displayName(place)) + actions;
    if (det && TP.osm.renderInfo) {
      const node = TP.osm.renderInfo(place, det); el.appendChild(node);
    } else el.insertAdjacentHTML('beforeend', `<p class="muted">${TP.t('pl.noDetails')}</p>`);
    const ex = S.placeExtras[place.id] = S.placeExtras[place.id] || { rating: 0, notes: '', photos: [] };
    const slot = $('.osm-user-extras', el) || el.appendChild(document.createElement('div'));
    slot.innerHTML = `<h4>${TP.t('pl.yours')}</h4>` + extrasHtml(ex);
    bindExtras(slot, ex, rerender => { if (!ex.rating && !ex.notes && !(ex.photos || []).length) delete S.placeExtras[place.id]; else S.placeExtras[place.id] = ex; A.save(); if (rerender) A.showPlaceInfo(place); });
    el.onclick = e => {
      const x = e.target.dataset.x; if (!x) return;
      if (x === 'route') A.addPlaceToRoute(place);
      if (x === 'alt') A.addAsAlternative({ name: place.name, lat: place.lat, lng: place.lng });
      if (x === 'zoom') map.setView([place.lat, place.lng], Math.max(map.getZoom(), 15));
      if (x === 'save') {
        const type = Object.keys(kindOfType).find(k => kindOfType[k] === place.kind) || 'other';
        const p = { id: uid(), lat: place.lat, lng: place.lng, name: TP.osm.displayName(place), type, notes: ex.notes || '', rating: ex.rating || 0, photos: [...(ex.photos || [])], osmRef: place.id };
        S.pois.push(p); A.save(); TP.emit('pois'); toast(TP.t('pl.copied'));
      }
    };
  };

  /* ======================= Orte-Tab ======================= */
  function renderPoisTab() {
    const el = $('#tab-pois'), q = ($('#poiFilter') && $('#poiFilter').value || '').toLowerCase();
    const list = S.pois.filter(p => !q || p.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name));
    const rows = list.map(p => `<div class="poi-item" data-id="${p.id}"><div class="poi-icon poi-${p.type in POI_TYPES ? p.type : 'other'}">${POI_TYPES[p.type] || '★'}</div>
      <div class="grow"><b>${esc(p.name)}</b> ${p.rating ? `<span class="stars">${'★'.repeat(p.rating)}</span>` : ''}<div class="small muted">${typeName(p.type)}${(p.photos || []).length ? ` · 📷 ${p.photos.length}` : ''}</div></div></div>`).join('');
    const hadFocus = document.activeElement && document.activeElement.id === 'poiFilter';
    el.innerHTML = `<p class="small muted" style="margin-top:0">${TP.t('pl.intro')}</p>
      <div class="btns" style="margin-bottom:10px"><button class="btn primary" data-a="add">+ ${TP.t('pl.addOnMap')}</button><button class="btn" data-a="import">${TP.t('pl.importGpx')}</button>
      <button class="btn" data-a="export" ${S.pois.length ? '' : 'disabled'}>${TP.t('pl.exportGpx')}</button></div>
      <input type="search" id="poiFilter" placeholder="${TP.t('pl.filter')}" value="${esc(q)}">
      <div style="margin-top:6px">${rows || `<div class="empty">${S.pois.length ? TP.t('pl.noHits') : TP.t('pl.none')}</div>`}</div>`;
    if (hadFocus) { const f = $('#poiFilter'); f.focus(); f.setSelectionRange(f.value.length, f.value.length); }
  }
  const tab = $('#tab-pois');
  tab.addEventListener('input', e => { if (e.target.id === 'poiFilter') renderPoisTab(); });
  tab.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'), item = e.target.closest('.poi-item');
    if (item) { const p = S.pois.find(x => x.id === item.dataset.id); map.setView(p, Math.max(map.getZoom(), 13)); if (!S.settings.showPois) { S.settings.showPois = true; A.applyLayers(); } showOwnInfo(p); return; }
    if (!b) return;
    if (b.dataset.a === 'add') A.setMode('poi');
    if (b.dataset.a === 'import') A.importPoisGpx();
    if (b.dataset.a === 'export') TP.util.download('places.gpx', poisToGpx(S.pois), 'application/gpx+xml');
  });
  const poisToGpx = pois => `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Toernplaner Offline" xmlns="http://www.topografix.com/GPX/1/1">
${pois.map(p => `  <wpt lat="${p.lat}" lon="${p.lng}"><name>${A.xmlEsc(p.name)}</name>${p.notes ? `<desc>${A.xmlEsc(p.notes)}</desc>` : ''}<type>${p.type}</type></wpt>`).join('\n')}
</gpx>`;

  TP.on('pois', () => { renderPois(); renderPoisTab(); });
  TP.on('rerender', () => { renderPoisTab(); if (A.currentTab() === 'info') A.showTab(infoBack); });

  TP.i18n.add({
    de: {
      'ptype.marina': 'Hafen / Marina', 'ptype.anchor': 'Ankerplatz', 'ptype.buoy': 'Bojenfeld', 'ptype.fuel': 'Tankstelle', 'ptype.lock': 'Schleuse', 'ptype.other': 'Sonstiges',
      'pl.banner': 'Klicke in die Karte, um einen Ort anzulegen', 'pl.new': 'Neuer Ort', 'pl.edit': 'Ort bearbeiten', 'pl.type': 'Typ', 'pl.vhf': 'UKW-Kanal', 'pl.phone': 'Telefon',
      'pl.depth': 'Wassertiefe', 'pl.price': 'Preis', 'pl.pricePh': 'z. B. 65 €/Nacht', 'pl.notesPh': 'Liegeplätze, Grund, Schutz bei Wind aus …, Restaurant …', 'pl.place': 'Ort',
      'pl.coordBad': 'Koordinate nicht erkannt – Position unverändert', 'pl.details': 'Details', 'pl.back': 'Zurück', 'pl.loading': 'Infos werden geladen …',
      'pl.noDetails': 'Keine weiteren Informationen verfügbar (offline nicht gespeichert?).', 'pl.copyOwn': 'In eigene Orte übernehmen', 'pl.copied': 'Als eigener Ort gespeichert',
      'pl.yours': 'Deine Notizen, Bewertung & Fotos', 'pl.yourRating': 'Bewertung', 'pl.yourNotes': 'Eigene Notizen', 'pl.addPhoto': 'Foto hinzufügen', 'pl.delPhotoQ': 'Foto löschen?',
      'pl.delQ': 'Ort „{name}“ löschen?', 'pl.intro': 'Eigene Häfen, Ankerplätze, Bojenfelder usw. mit Notizen, Bewertung und Fotos – alles offline gespeichert. Häfen, Ankerplätze und Schleusen aus OpenStreetMap erscheinen zusätzlich direkt auf der Karte.',
      'pl.addOnMap': 'Ort auf Karte setzen', 'pl.importGpx': 'GPX importieren', 'pl.exportGpx': 'Als GPX exportieren', 'pl.filter': 'Filtern …', 'pl.noHits': 'Keine Treffer.', 'pl.none': 'Noch keine eigenen Orte.',
    },
    en: {
      'ptype.marina': 'Harbour / marina', 'ptype.anchor': 'Anchorage', 'ptype.buoy': 'Mooring buoys', 'ptype.fuel': 'Fuel station', 'ptype.lock': 'Lock', 'ptype.other': 'Other',
      'pl.banner': 'Click the map to add a place', 'pl.new': 'New place', 'pl.edit': 'Edit place', 'pl.type': 'Type', 'pl.vhf': 'VHF channel', 'pl.phone': 'Phone',
      'pl.depth': 'Depth', 'pl.price': 'Price', 'pl.pricePh': 'e.g. €65/night', 'pl.notesPh': 'Berths, holding, shelter from …, restaurant …', 'pl.place': 'Place',
      'pl.coordBad': 'Coordinate not recognised – position unchanged', 'pl.details': 'Details', 'pl.back': 'Back', 'pl.loading': 'Loading info …',
      'pl.noDetails': 'No further information available (not stored offline?).', 'pl.copyOwn': 'Copy to own places', 'pl.copied': 'Saved as own place',
      'pl.yours': 'Your notes, rating & photos', 'pl.yourRating': 'Rating', 'pl.yourNotes': 'Your notes', 'pl.addPhoto': 'Add photo', 'pl.delPhotoQ': 'Delete photo?',
      'pl.delQ': 'Delete place “{name}”?', 'pl.intro': 'Your own harbours, anchorages, buoy fields etc. with notes, rating and photos – all stored offline. Harbours, anchorages and locks from OpenStreetMap also appear directly on the map.',
      'pl.addOnMap': 'Place on map', 'pl.importGpx': 'Import GPX', 'pl.exportGpx': 'Export as GPX', 'pl.filter': 'Filter …', 'pl.noHits': 'No matches.', 'pl.none': 'No own places yet.',
    },
  });
})(window.TP);
