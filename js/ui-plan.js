/* Törnplaner – Planung: Boot, Crew, Kosten & Kassenbuch, Wachplan, Checklisten. */
'use strict';
(function (TP) {
  const { $, esc, uid, fmtMoney, fmtNum, fmtDate, fmtTime } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app;
  const CATS = ['charter', 'mooring', 'fuel', 'food', 'transfer', 'other'];

  function render() {
    const el = $('#tab-plan'), t = St.active();
    if (!t) { el.innerHTML = `<div class="empty">${TP.t('trip.none')}</div>`; return; }
    const c = St.computeTrip(t), cur = t.currency || '€', w = t.waypoints;
    const byCat = {}; (t.expenses || []).forEach(e => (byCat[e.category || 'other'] = (byCat[e.category || 'other'] || 0) + (+e.amount || 0)));
    const stops = c.stages.map((s, si) => `<tr><td>${TP.t('trip.day')} ${si + 1}</td><td>${esc(w[s.to].name || TP.nav.fmtLatLng(w[s.to]))}</td>
      <td class="num"><input type="number" class="mini" min="0" step="1" data-f="cost" data-i="${s.to}" value="${+w[s.to].cost || ''}" placeholder="0"> ${esc(cur)}</td></tr>`).join('');
    const ms = t.members || [], mName = id => (ms.find(m => m.id === id) || {}).name || '?';
    const payerSel = e => ms.length ? `<select data-f="paidBy" title="${TP.t('cash.paidBy')}"><option value="">${TP.t('cash.nobody')}</option>${ms.map(m => `<option value="${m.id}" ${m.id === e.paidBy ? 'selected' : ''}>${esc(m.name || '?')}</option>`).join('')}</select>` : '';
    const exp = (t.expenses || []).map(e => `<tr data-id="${e.id}"><td><input type="text" data-f="label" value="${esc(e.label)}" placeholder="${TP.t('cash.labelPh')}"></td>
      <td><select data-f="category">${CATS.map(k => `<option value="${k}" ${k === e.category ? 'selected' : ''}>${TP.t('cost.cat.' + k)}</option>`).join('')}</select></td>
      ${ms.length ? `<td>${payerSel(e)}</td>` : ''}
      <td class="num"><input type="number" class="mini" step="0.01" data-f="amount" value="${e.amount}"></td>
      <td><button class="icon-btn" data-a="delExp" title="${TP.t('act.delete')}">✕</button></td></tr>`).join('');
    const b = { ...St.newBoat(), ...(t.boat || {}) };
    const boatFld = (k, step, unit) => `<label class="fld">${TP.t('boat.' + k)}<span class="row"><input type="number" class="grow" data-boat="${k}" min="0" step="${step}" value="${+b[k] || ''}" placeholder="–"><span class="small muted">${unit}</span></span></label>`;
    // Kassenbuch
    const st = St.settle(t);
    const cash = ms.length ? `<table class="tbl"><tr><th>${TP.t('cash.member')}</th><th class="num">${TP.t('cash.paid')}</th><th class="num">${TP.t('cash.share')}</th><th class="num">${TP.t('cash.balance')}</th></tr>
        ${st.rows.map(r => `<tr><td>${esc(r.name || '?')}</td><td class="num">${fmtMoney(r.paid, cur)}</td><td class="num">${fmtMoney(r.share, cur)}</td><td class="num ${r.balance < 0 ? 'neg' : r.balance > 0 ? 'pos' : ''}">${fmtMoney(r.balance, cur)}</td></tr>`).join('')}</table>
      ${st.transfers.length ? `<h4>${TP.t('cash.transfers')}</h4><ul class="transfers">${st.transfers.map(x => `<li>${TP.t('cash.pays', { from: esc(mName(x.from)), to: esc(mName(x.to)), amount: fmtMoney(x.amount, cur) })}</li>`).join('')}</ul>` : `<p class="small muted">${TP.t('cash.even')}</p>`}
      ${st.unassigned ? `<p class="small muted">${TP.t('cash.unassigned', { amount: fmtMoney(st.unassigned, cur) })}</p>` : ''}` : `<p class="small muted">${TP.t('cash.needMembers')}</p>`;
    // Wachplan
    const wset = { ...St.newWatch(), ...(t.watch || {}) }, wp = St.watchPlan(t, c);
    const watch = `<div class="grid2">
        <label class="fld">${TP.t('watch.hours')}<input type="number" data-watch="hours" min="1" max="8" step="0.5" value="${wset.hours}"></label>
        <label class="fld">${TP.t('watch.perWatch')}<input type="number" data-watch="perWatch" min="1" max="6" value="${wset.perWatch}"></label>
        <label class="fld">${TP.t('watch.from')}<input type="time" data-watch="from" value="${wset.from}" ${wset.allDay ? 'disabled' : ''}></label>
        <label class="fld">${TP.t('watch.to')}<input type="time" data-watch="to" value="${wset.to}" ${wset.allDay ? 'disabled' : ''}></label></div>
      <label class="switch"><input type="checkbox" data-watch="allDay" ${wset.allDay ? 'checked' : ''}><span></span> <i>${TP.t('watch.allDay')}</i></label>
      ${!ms.length ? `<p class="small muted">${TP.t('watch.needMembers')}</p>` : !wp.stages.length ? `<p class="small muted">${TP.t('watch.none')}</p>` : `
        <p class="small">${wp.groups.map((g, i) => `<b>${TP.t('watch.group')} ${String.fromCharCode(65 + i)}</b>: ${esc(g.join(', '))}`).join(' · ')}</p>
        ${wp.stages.map(x => `<h4>${TP.t('trip.day')} ${x.stage + 1} · ${fmtDate(c.stages[x.stage].etd)}</h4><table class="tbl watch">${x.blocks.map(bl => `<tr><td>${fmtDate(bl.start).split(',')[0]} ${fmtTime(bl.start)}–${fmtTime(bl.end)}</td><td><b>${String.fromCharCode(65 + bl.group)}</b> ${esc(wp.groups[bl.group].join(', '))}</td></tr>`).join('')}</table>`).join('')}`}`;
    const lists = (t.checklists || []).map(cl => {
      const done = cl.items.filter(i => i.done).length;
      return `<div class="card checklist" data-id="${cl.id}">
        <div class="row"><input type="text" class="grow cl-title" data-f="title" value="${esc(cl.title)}"><span class="small muted">${done}/${cl.items.length}</span>
          <button class="icon-btn" data-a="resetCl" title="${TP.t('cl.reset')}">↺</button><button class="icon-btn" data-a="delCl" title="${TP.t('act.delete')}">✕</button></div>
        <div class="progress"><div style="width:${cl.items.length ? done / cl.items.length * 100 : 0}%"></div></div>
        ${cl.items.map(i => `<label class="cl-item ${i.done ? 'done' : ''}" data-item="${i.id}"><input type="checkbox" ${i.done ? 'checked' : ''}> <span>${esc(i.text)}</span><button class="icon-btn" data-a="delItem" title="${TP.t('act.delete')}">✕</button></label>`).join('')}
        <form class="row cl-add" data-a="addItem"><input type="text" class="grow" name="text" placeholder="${TP.t('cl.newItem')}"><button class="btn sm">+</button></form>
      </div>`;
    }).join('');
    el.innerHTML = `
      <h3>${TP.t('boat.title')}</h3>
      <label class="fld" title="${esc(TP.t('boat.typeHint'))}">${TP.t('boat.name')}<input type="text" data-boat="name" value="${esc(b.name)}" placeholder="${TP.t('boat.namePh')}" ${TP.boats ? 'list="boatTypes" autocomplete="off"' : ''}></label>
      ${TP.boats ? `<datalist id="boatTypes">${TP.boats.list().map(x => `<option value="${esc(x.name)}">`).join('')}</datalist>` : ''}
      <div class="grid2">${boatFld('length', 0.1, 'm')}${boatFld('beam', 0.1, 'm')}${boatFld('draft', 0.1, 'm')}${boatFld('airDraft', 0.5, 'm')}${boatFld('depthMargin', 0.1, 'm')}${boatFld('tackAngle', 1, '°')}${boatFld('coastNm', 0.1, TP.t('unit.nm'))}</div>
      <p class="small muted">${TP.t('boat.hint')}</p>
      <h3 style="margin-top:18px">${TP.t('crew.title')}</h3>
      <div class="members">${ms.map(m => `<div class="row" data-mid="${m.id}"><input type="text" class="grow" data-f="mname" value="${esc(m.name)}" placeholder="${TP.t('crew.namePh')}"><button class="icon-btn" data-a="delMember" title="${TP.t('act.delete')}">✕</button></div>`).join('')}</div>
      <div class="btns"><button class="btn sm" data-a="addMember">+ ${TP.t('crew.add')}</button></div>
      <h3 style="margin-top:18px">${TP.t('cost.title')}</h3>
      <div class="grid2">${ms.length ? `<label class="fld">${TP.t('cost.crew')}<input type="number" value="${ms.length}" disabled title="${TP.t('crew.fromList')}"></label>` : `<label class="fld">${TP.t('cost.crew')}<input type="number" id="crew" min="1" max="30" value="${t.crew || 1}"></label>`}
        <label class="fld">${TP.t('cost.currency')}<input type="text" id="currency" maxlength="4" value="${esc(cur)}"></label></div>
      <div class="stats">
        <div class="stat"><b>${fmtMoney(c.totalCosts, cur)}</b><span>${TP.t('cost.total')}</span></div>
        <div class="stat"><b>${fmtMoney(c.perPerson, cur)}</b><span>${TP.t('cost.pp')}</span></div>
        <div class="stat"><b>${fmtMoney(c.mooringCosts, cur)}</b><span>${TP.t('cost.mooring')}</span></div>
      </div>
      ${c.stages.length ? `<h4>${TP.t('cost.mooringPerStop')}</h4><table class="tbl">${stops}</table>` : ''}
      <h4>${TP.t('cost.expenses')}</h4>
      ${exp ? `<table class="tbl">${exp}</table>` : `<p class="small muted">${TP.t('cost.noExp')}</p>`}
      <div class="btns" style="margin-top:6px"><button class="btn sm" data-a="addExp">+ ${TP.t('cost.addExp')}</button>
        ${c.motorNm ? `<button class="btn sm" data-a="fuelCalc">⛽ ${TP.t('cost.fuelCalc')}</button>` : ''}</div>
      ${Object.keys(byCat).length ? `<p class="small muted">${Object.entries(byCat).map(([k, v]) => `${TP.t('cost.cat.' + k)}: ${fmtMoney(v, cur)}`).join(' · ')}</p>` : ''}
      <h3 style="margin-top:18px">${TP.t('cash.title')}</h3>
      ${cash}
      <h3 style="margin-top:18px">${TP.t('watch.title')}</h3>
      ${watch}
      <h3 style="margin-top:18px">${TP.t('cl.title')}</h3>
      ${lists || `<p class="small muted">${TP.t('cl.none')}</p>`}
      <div class="btns"><select id="clTpl">${Object.entries(St.checklistTemplates()).map(([k, v]) => `<option value="${k}">${esc(v.title)}</option>`).join('')}<option value="">${TP.t('cl.custom')}</option></select>
        <button class="btn sm primary" data-a="addCl">+ ${TP.t('cl.add')}</button></div>`;
  }

  const el = $('#tab-plan');
  el.addEventListener('change', e => {
    const t = St.active(); if (!t) return;
    const f = e.target.dataset.f;
    const bk = e.target.dataset.boat, wk = e.target.dataset.watch;
    if (bk) {
      t.boat = { ...St.newBoat(), ...(t.boat || {}) };
      const prevName = t.boat.name;
      t.boat[bk] = bk === 'name' ? e.target.value : Math.max(0, +e.target.value || 0);
      // bekannter Bootstyp: Maße, Masthöhe und Wendewinkel als Richtwerte übernehmen – nur wenn sich der Typ ändert,
      // damit eine Namenskorrektur („bavaria 41“ → „Bavaria 41“) keine von Hand angepassten Werte überschreibt
      const type = bk === 'name' && TP.boats && TP.boats.match(e.target.value), prev = type && TP.boats.match(prevName);
      if (type && (!prev || prev.name !== type.name)) {
        t.boat = TP.boats.apply(t.boat, type);
        const notes = [TP.t(type.generic ? 'boat.typeGeneric' : 'boat.typeApplied', { name: type.name })];
        if (type.est.length) notes.push(TP.t('boat.typeEst', { fields: type.est.map(f => TP.t('boat.' + f)).join(', ') }));
        if (type.draftUp) notes.push(TP.t('boat.typeDraftUp', { d: fmtNum(type.draftUp, 2) }));
        TP.util.toast(notes.join(' '));
      }
      A.changed(); TP.emit('boat', t); return;
    }
    if (wk) { t.watch = { ...St.newWatch(), ...(t.watch || {}) }; t.watch[wk] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'time' ? e.target.value : Math.max(0.5, +e.target.value || 1); A.changed(); return; }
    if (f === 'mname') { const m = t.members.find(z => z.id === e.target.closest('[data-mid]').dataset.mid); m.name = e.target.value.trim(); A.changed(); return; }
    if (e.target.id === 'crew') t.crew = Math.max(1, +e.target.value || 1);
    else if (e.target.id === 'currency') t.currency = e.target.value.trim() || '€';
    else if (f === 'cost') t.waypoints[+e.target.dataset.i].cost = Math.max(0, +e.target.value || 0);
    else if (e.target.closest('tr[data-id]') && f) { const x = t.expenses.find(z => z.id === e.target.closest('tr').dataset.id); x[f] = f === 'amount' ? +e.target.value || 0 : f === 'paidBy' ? e.target.value || null : e.target.value; }
    else if (f === 'title') t.checklists.find(z => z.id === e.target.closest('.checklist').dataset.id).title = e.target.value;
    else if (e.target.type === 'checkbox' && e.target.closest('.cl-item')) {
      const cl = t.checklists.find(z => z.id === e.target.closest('.checklist').dataset.id);
      cl.items.find(i => i.id === e.target.closest('.cl-item').dataset.item).done = e.target.checked;
    } else return;
    A.changed();
  });
  // Auswahl aus der Typenliste sofort übernehmen (sonst erst beim Verlassen des Feldes)
  el.addEventListener('input', e => {
    if (e.target.dataset.boat === 'name' && (!e.inputType || e.inputType === 'insertReplacementText') && TP.boats && TP.boats.match(e.target.value)) e.target.dispatchEvent(new Event('change', { bubbles: true }));
  });
  el.addEventListener('submit', e => {
    e.preventDefault(); const t = St.active(), f = e.target;
    const text = f.text.value.trim(); if (!text) return;
    const cid = f.closest('.checklist').dataset.id;
    t.checklists.find(z => z.id === cid).items.push({ id: uid(), text, done: false });
    A.changed(); render(); const inp = $(`.checklist[data-id="${cid}"] input[name=text]`); inp && inp.focus();
  });
  el.addEventListener('click', async e => {
    const b = e.target.closest('[data-a]'); if (!b || b.tagName === 'FORM') return;
    const t = St.active(); if (!t) return;
    const cl = b.closest('.checklist') && t.checklists.find(z => z.id === b.closest('.checklist').dataset.id);
    switch (b.dataset.a) {
      case 'addMember': (t.members = t.members || []).push(St.newMember()); if (t.members.length === 1) t.crew = 1; A.changed(); setTimeout(() => { const ins = el.querySelectorAll('[data-f=mname]'); ins.length && ins[ins.length - 1].focus(); }); break;
      case 'delMember': { const id = b.closest('[data-mid]').dataset.mid; t.members = t.members.filter(m => m.id !== id); t.expenses.forEach(x => { if (x.paidBy === id) x.paidBy = null; if (x.shares) x.shares = x.shares.filter(s => s !== id); }); t.crew = Math.max(1, t.members.length || t.crew); A.changed(); break; }
      case 'addExp': t.expenses.push({ id: uid(), label: '', category: 'other', amount: 0, paidBy: null, shares: null }); A.changed(); setTimeout(() => { const ins = el.querySelectorAll('tr[data-id] input[data-f=label]'); ins.length && ins[ins.length - 1].focus(); }); break;
      case 'delExp': t.expenses = t.expenses.filter(x => x.id !== b.closest('tr').dataset.id); A.changed(); break;
      case 'fuelCalc': fuelCalc(t); break;
      case 'addCl': { const k = $('#clTpl').value; t.checklists.push(St.newChecklist(k)); A.changed(); break; }
      case 'delCl': if (await A.confirm(TP.t('cl.delQ', { name: esc(cl.title) }))) { t.checklists = t.checklists.filter(x => x !== cl); A.changed(); } break;
      case 'resetCl': cl.items.forEach(i => (i.done = false)); A.changed(); break;
      case 'delItem': e.preventDefault(); cl.items = cl.items.filter(i => i.id !== b.closest('.cl-item').dataset.item); A.changed(); break;
    }
  });

  async function fuelCalc(t) {
    const c = St.computeTrip(t);
    const motorH = c.stages.filter(s => s.motor).reduce((a, s) => a + s.sailHours, 0);
    const d = await A.dialog({
      title: TP.t('cost.fuelCalc'), ok: TP.t('cost.addExp'),
      body: `<p>${TP.t('cost.motorInfo', { nm: fmtNum(c.motorNm), h: fmtNum(motorH) })}</p>
        <div class="grid2"><label class="fld">${TP.t('cost.lph')}<input type="number" name="lph" step="0.1" value="3"></label>
        <label class="fld">${TP.t('cost.price')}<input type="number" name="price" step="0.01" value="1.80"></label></div>`,
    });
    if (!d) return;
    const amount = Math.round(motorH * (+d.lph || 0) * (+d.price || 0) * 100) / 100;
    t.expenses.push({ id: uid(), paidBy: null, shares: null, label: `${TP.t('cost.cat.fuel')} (${fmtNum(motorH)} h × ${d.lph} l/h)`, category: 'fuel', amount }); A.changed();
  }

  TP.on('trip', () => { if (A.currentTab() === 'plan') render(); });
  TP.on('tab', n => { if (n === 'plan') render(); });
  TP.on('rerender', () => { if (A.currentTab() === 'plan') render(); });

  TP.i18n.add({
    de: {
      'cost.title': 'Kosten', 'cost.crew': 'Crew (Personen)', 'cost.currency': 'Währung', 'cost.total': 'Gesamt', 'cost.pp': 'pro Person', 'cost.mooring': 'Liegegebühren',
      'cost.mooringPerStop': 'Liegegebühren je Etappenziel', 'cost.expenses': 'Weitere Ausgaben', 'cost.noExp': 'Noch keine Ausgaben (Charter, Diesel, Proviant …).', 'cost.addExp': 'Ausgabe',
      'cost.fuelCalc': 'Dieselbedarf schätzen', 'cost.motorInfo': 'Etappen unter Motor: {nm} sm, ca. {h} h.', 'cost.lph': 'Verbrauch (l/h)', 'cost.price': 'Preis pro Liter',
      'cost.cat.charter': 'Charter', 'cost.cat.mooring': 'Liegeplatz/Boje', 'cost.cat.fuel': 'Diesel', 'cost.cat.food': 'Proviant/Essen', 'cost.cat.transfer': 'Anreise', 'cost.cat.other': 'Sonstiges',
      'boat.title': 'Boot', 'boat.name': 'Name/Typ', 'boat.namePh': 'z. B. Bavaria 41', 'boat.length': 'Länge', 'boat.beam': 'Breite', 'boat.draft': 'Tiefgang',
      'boat.airDraft': 'Masthöhe über Wasser', 'boat.depthMargin': 'Sicherheit unter dem Kiel', 'boat.tackAngle': 'Wendewinkel zum Wind', 'boat.coastNm': 'Wunschabstand zur Küste',
      'boat.hint': 'Werden für Brückenhöhen, Schleusen, Wassertiefe, Schiffbarkeit und Kreuzschläge genutzt. Leer = nicht prüfen.',
      'boat.typeHint': 'Bootstyp aus der Liste wählen oder eintippen: Länge, Breite, Tiefgang, Masthöhe und Wendewinkel werden als Richtwerte ausgefüllt.',
      'boat.typeApplied': 'Richtwerte für {name} übernommen – bitte mit den Bootspapieren abgleichen.', 'boat.typeEst': 'Nicht vom Hersteller bestätigt: {fields}.',
      'boat.typeGeneric': 'Typische Werte für „{name}“ übernommen (kein bestimmtes Modell) – bitte an dein Boot anpassen.',
      'boat.typeDraftUp': 'Mit aufgeholtem Schwert nur ca. {d} m – für flache Reviere den Tiefgang von Hand eintragen.',
      'boatType.sail30': 'Segelyacht ~30 ft (9 m)', 'boatType.sail35': 'Segelyacht ~35 ft (11 m)', 'boatType.sail40': 'Segelyacht ~40 ft (12 m)',
      'boatType.sail45': 'Segelyacht ~45 ft (14 m)', 'boatType.sail50': 'Segelyacht ~50 ft (15 m)', 'boatType.cat40': 'Katamaran ~40 ft (12 m)', 'boatType.cat45': 'Katamaran ~45 ft (14 m)',
      'boatType.dinghyCruiser': 'Jollenkreuzer ~7 m (Schwert unten)', 'boatType.sail25': 'Segelyacht ~25 ft (8 m)', 'boatType.cat50': 'Katamaran ~50 ft (15 m)',
      'boatType.motorSmall': 'Motorboot ~6 m', 'boatType.trawler': 'Trawler ~13 m', 'boatType.penichette': 'Penichette/Kanalboot ~15 m',
      'boatType.motorPlaning': 'Motorboot, Gleiter ~9 m', 'boatType.motorDisp': 'Motoryacht, Verdränger ~12 m', 'boatType.houseboat': 'Hausboot ~11 m',
      'crew.title': 'Crew', 'crew.add': 'Person', 'crew.namePh': 'Name', 'crew.fromList': 'Aus der Crew-Liste',
      'cash.title': 'Kassenbuch', 'cash.paidBy': 'Bezahlt von', 'cash.nobody': '– Kasse/offen –', 'cash.labelPh': 'Wofür?', 'cash.member': 'Person', 'cash.paid': 'bezahlt', 'cash.share': 'Anteil', 'cash.balance': 'Saldo',
      'cash.transfers': 'Ausgleich', 'cash.pays': '{from} zahlt {amount} an {to}', 'cash.even': 'Alles ausgeglichen.', 'cash.unassigned': '{amount} ohne Zahler (nicht im Ausgleich).',
      'cash.needMembers': 'Crew-Mitglieder anlegen, um festzuhalten, wer was bezahlt hat.',
      'watch.title': 'Wachplan', 'watch.hours': 'Wachdauer (h)', 'watch.perWatch': 'Personen je Wache', 'watch.from': 'Wachen von', 'watch.to': 'bis', 'watch.allDay': 'Rund um die Uhr (auch tagsüber)',
      'watch.group': 'Wache', 'watch.none': 'Keine Etappe fällt ins Wachfenster (keine Nachtfahrt).', 'watch.needMembers': 'Crew-Mitglieder anlegen, um einen Wachplan zu erstellen.',
      'cl.title': 'Checklisten', 'cl.none': 'Noch keine Checklisten.', 'cl.add': 'Checkliste', 'cl.newItem': 'Neuer Punkt …', 'cl.reset': 'Alle Haken entfernen', 'cl.delQ': 'Checkliste „{name}“ löschen?',
    },
    en: {
      'cost.title': 'Costs', 'cost.crew': 'Crew (people)', 'cost.currency': 'Currency', 'cost.total': 'Total', 'cost.pp': 'per person', 'cost.mooring': 'Mooring fees',
      'cost.mooringPerStop': 'Mooring fees per stop', 'cost.expenses': 'Other expenses', 'cost.noExp': 'No expenses yet (charter, fuel, provisions …).', 'cost.addExp': 'Expense',
      'cost.fuelCalc': 'Estimate fuel', 'cost.motorInfo': 'Stages under engine: {nm} nm, approx. {h} h.', 'cost.lph': 'Consumption (l/h)', 'cost.price': 'Price per litre',
      'cost.cat.charter': 'Charter', 'cost.cat.mooring': 'Berth/buoy', 'cost.cat.fuel': 'Fuel', 'cost.cat.food': 'Provisions/food', 'cost.cat.transfer': 'Travel', 'cost.cat.other': 'Other',
      'boat.title': 'Boat', 'boat.name': 'Name/type', 'boat.namePh': 'e.g. Bavaria 41', 'boat.length': 'Length', 'boat.beam': 'Beam', 'boat.draft': 'Draft',
      'boat.airDraft': 'Air draft (mast height)', 'boat.depthMargin': 'Under-keel clearance', 'boat.tackAngle': 'Tacking angle to wind', 'boat.coastNm': 'Preferred distance off the coast',
      'boat.hint': 'Used for bridge clearances, locks, water depth, navigability and tacking. Empty = don’t check.',
      'boat.typeHint': 'Pick or type a boat type: length, beam, draft, air draft and tacking angle are filled in as typical values.',
      'boat.typeApplied': 'Typical values for {name} applied – please check against the boat’s papers.', 'boat.typeEst': 'Not confirmed by the builder: {fields}.',
      'boat.typeGeneric': 'Typical values for “{name}” applied (not a specific model) – please adjust to your boat.',
      'boat.typeDraftUp': 'With the board up only approx. {d} m – enter that draft by hand for shallow waters.',
      'boatType.sail30': 'Sailing yacht ~30 ft (9 m)', 'boatType.sail35': 'Sailing yacht ~35 ft (11 m)', 'boatType.sail40': 'Sailing yacht ~40 ft (12 m)',
      'boatType.sail45': 'Sailing yacht ~45 ft (14 m)', 'boatType.sail50': 'Sailing yacht ~50 ft (15 m)', 'boatType.cat40': 'Catamaran ~40 ft (12 m)', 'boatType.cat45': 'Catamaran ~45 ft (14 m)',
      'boatType.dinghyCruiser': 'Dinghy cruiser ~7 m (centreboard down)', 'boatType.sail25': 'Sailing yacht ~25 ft (8 m)', 'boatType.cat50': 'Catamaran ~50 ft (15 m)',
      'boatType.motorSmall': 'Motorboat ~6 m', 'boatType.trawler': 'Trawler ~13 m', 'boatType.penichette': 'Canal cruiser ~15 m',
      'boatType.motorPlaning': 'Motorboat, planing ~9 m', 'boatType.motorDisp': 'Motor yacht, displacement ~12 m', 'boatType.houseboat': 'Houseboat ~11 m',
      'crew.title': 'Crew', 'crew.add': 'Person', 'crew.namePh': 'Name', 'crew.fromList': 'From the crew list',
      'cash.title': 'Cash book', 'cash.paidBy': 'Paid by', 'cash.nobody': '– kitty/open –', 'cash.labelPh': 'What for?', 'cash.member': 'Person', 'cash.paid': 'paid', 'cash.share': 'share', 'cash.balance': 'balance',
      'cash.transfers': 'Settle up', 'cash.pays': '{from} pays {amount} to {to}', 'cash.even': 'All settled.', 'cash.unassigned': '{amount} without payer (not settled).',
      'cash.needMembers': 'Add crew members to record who paid what.',
      'watch.title': 'Watch schedule', 'watch.hours': 'Watch length (h)', 'watch.perWatch': 'People per watch', 'watch.from': 'Watches from', 'watch.to': 'until', 'watch.allDay': 'Around the clock (daytime too)',
      'watch.group': 'Watch', 'watch.none': 'No stage falls into the watch window (no night passage).', 'watch.needMembers': 'Add crew members to create a watch schedule.',
      'cl.title': 'Checklists', 'cl.none': 'No checklists yet.', 'cl.add': 'Checklist', 'cl.newItem': 'New item …', 'cl.reset': 'Uncheck all', 'cl.delQ': 'Delete checklist “{name}”?',
    },
  });
})(window.TP);
