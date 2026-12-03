/* Törnplaner – Planung: Kosten (Liegegebühren, Ausgaben, pro Person) und Checklisten. */
'use strict';
(function (TP) {
  const { $, esc, uid, fmtMoney, fmtNum, fmtDate } = TP.util;
  const S = TP.S, St = TP.state, A = TP.app;
  const CATS = ['charter', 'mooring', 'fuel', 'food', 'transfer', 'other'];

  function render() {
    const el = $('#tab-plan'), t = St.active();
    if (!t) { el.innerHTML = `<div class="empty">${TP.t('trip.none')}</div>`; return; }
    const c = St.computeTrip(t), cur = t.currency || '€', w = t.waypoints;
    const byCat = {}; (t.expenses || []).forEach(e => (byCat[e.category || 'other'] = (byCat[e.category || 'other'] || 0) + (+e.amount || 0)));
    const stops = c.stages.map((s, si) => `<tr><td>${TP.t('trip.day')} ${si + 1}</td><td>${esc(w[s.to].name || TP.nav.fmtLatLng(w[s.to]))}</td>
      <td class="num"><input type="number" class="mini" min="0" step="1" data-f="cost" data-i="${s.to}" value="${+w[s.to].cost || ''}" placeholder="0"> ${esc(cur)}</td></tr>`).join('');
    const exp = (t.expenses || []).map(e => `<tr data-id="${e.id}"><td><input type="text" data-f="label" value="${esc(e.label)}"></td>
      <td><select data-f="category">${CATS.map(k => `<option value="${k}" ${k === e.category ? 'selected' : ''}>${TP.t('cost.cat.' + k)}</option>`).join('')}</select></td>
      <td class="num"><input type="number" class="mini" step="0.01" data-f="amount" value="${e.amount}"></td>
      <td><button class="icon-btn" data-a="delExp" title="${TP.t('act.delete')}">✕</button></td></tr>`).join('');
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
      <h3>${TP.t('cost.title')}</h3>
      <div class="grid2"><label class="fld">${TP.t('cost.crew')}<input type="number" id="crew" min="1" max="30" value="${t.crew || 1}"></label>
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
      <h3 style="margin-top:18px">${TP.t('cl.title')}</h3>
      ${lists || `<p class="small muted">${TP.t('cl.none')}</p>`}
      <div class="btns"><select id="clTpl">${Object.entries(St.checklistTemplates()).map(([k, v]) => `<option value="${k}">${esc(v.title)}</option>`).join('')}<option value="">${TP.t('cl.custom')}</option></select>
        <button class="btn sm primary" data-a="addCl">+ ${TP.t('cl.add')}</button></div>`;
  }

  const el = $('#tab-plan');
  el.addEventListener('change', e => {
    const t = St.active(); if (!t) return;
    const f = e.target.dataset.f;
    if (e.target.id === 'crew') t.crew = Math.max(1, +e.target.value || 1);
    else if (e.target.id === 'currency') t.currency = e.target.value.trim() || '€';
    else if (f === 'cost') t.waypoints[+e.target.dataset.i].cost = Math.max(0, +e.target.value || 0);
    else if (e.target.closest('tr[data-id]') && f) { const x = t.expenses.find(z => z.id === e.target.closest('tr').dataset.id); x[f] = f === 'amount' ? +e.target.value || 0 : e.target.value; }
    else if (f === 'title') t.checklists.find(z => z.id === e.target.closest('.checklist').dataset.id).title = e.target.value;
    else if (e.target.type === 'checkbox' && e.target.closest('.cl-item')) {
      const cl = t.checklists.find(z => z.id === e.target.closest('.checklist').dataset.id);
      cl.items.find(i => i.id === e.target.closest('.cl-item').dataset.item).done = e.target.checked;
    } else return;
    A.changed();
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
      case 'addExp': t.expenses.push({ id: uid(), label: '', category: 'other', amount: 0 }); A.changed(); setTimeout(() => { const ins = el.querySelectorAll('tr[data-id] input[data-f=label]'); ins.length && ins[ins.length - 1].focus(); }); break;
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
    t.expenses.push({ id: uid(), label: `${TP.t('cost.cat.fuel')} (${fmtNum(motorH)} h × ${d.lph} l/h)`, category: 'fuel', amount }); A.changed();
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
      'cl.title': 'Checklisten', 'cl.none': 'Noch keine Checklisten.', 'cl.add': 'Checkliste', 'cl.newItem': 'Neuer Punkt …', 'cl.reset': 'Alle Haken entfernen', 'cl.delQ': 'Checkliste „{name}“ löschen?',
    },
    en: {
      'cost.title': 'Costs', 'cost.crew': 'Crew (people)', 'cost.currency': 'Currency', 'cost.total': 'Total', 'cost.pp': 'per person', 'cost.mooring': 'Mooring fees',
      'cost.mooringPerStop': 'Mooring fees per stop', 'cost.expenses': 'Other expenses', 'cost.noExp': 'No expenses yet (charter, fuel, provisions …).', 'cost.addExp': 'Expense',
      'cost.fuelCalc': 'Estimate fuel', 'cost.motorInfo': 'Stages under engine: {nm} nm, approx. {h} h.', 'cost.lph': 'Consumption (l/h)', 'cost.price': 'Price per litre',
      'cost.cat.charter': 'Charter', 'cost.cat.mooring': 'Berth/buoy', 'cost.cat.fuel': 'Fuel', 'cost.cat.food': 'Provisions/food', 'cost.cat.transfer': 'Travel', 'cost.cat.other': 'Other',
      'cl.title': 'Checklists', 'cl.none': 'No checklists yet.', 'cl.add': 'Checklist', 'cl.newItem': 'New item …', 'cl.reset': 'Uncheck all', 'cl.delQ': 'Delete checklist “{name}”?',
    },
  });
})(window.TP);
