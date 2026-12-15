/* Törnplaner – Datenmodell, Migration, Berechnung von Etappen/Zeiten, Rückgängig/Wiederholen. Ohne DOM. */
'use strict';
(function (TP) {
  const { uid, clone, pad } = TP.util;
  const St = TP.state = {};
  St.SCHEMA = 3;

  /* ---------- Zustand ---------- */
  const S = TP.S = {
    trips: [], pois: [], activeId: null,
    /** Eigene Notizen/Bewertung/Fotos zu OSM-Orten: { 'node/123': {rating, notes, photos:[mediaKey]} } */
    placeExtras: {},
    settings: {
      base: 'sat', sea: true, labels: false, depth: false, depthOpacity: 0.55, showPois: true, showOsm: true, showWind: false,
      offlineMode: false, autoCache: true, autoRoute: true, view: null, theme: 'light', lang: null, upwindAngle: 45,
    },
    mode: null,
  };
  TP.settings = S.settings;
  St.active = () => S.trips.find(t => t.id === S.activeId) || null;

  /* ---------- Fabriken ---------- */
  St.newWaypoint = (ll, extra = {}) => ({
    id: uid(), lat: +(+ll.lat).toFixed(6), lng: +(+ll.lng).toFixed(6), name: '', notes: '',
    stop: false,      // Etappenziel / Übernachtung
    stay: 0,          // zusätzliche Liegetage nach Ankunft
    pause: 0,         // Pause in Minuten (Badestopp, Mittag) ohne Etappenende
    speed: null,      // abweichende Ø-Fahrt (kn) für die Etappe, die hier beginnt
    motor: false,     // Etappe ab hier unter Motor
    cost: 0,          // Liegegebühr/Boje am Etappenziel
    alternatives: [], // Ausweichhäfen für die Etappe, die hier endet: [{id,name,lat,lng}]
    auto: false,      // vom Wasser-Routing eingefügter Zwischenpunkt
    etd: null,        // feste Abfahrt (ISO "YYYY-MM-DDTHH:MM") für die Etappe, die hier beginnt (sonst Tagesbeginn)
    ...extra,
  });
  St.newTrip = name => {
    const d = new Date(); d.setDate(d.getDate() + 1);
    return {
      id: uid(), name: name || TP.t('trip.new'), created: Date.now(), speed: 5, dayStart: '09:00',
      departure: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T09:00`,
      waypoints: [], notes: '', crew: 4, currency: '€', expenses: [], checklists: [],
      log: { tracks: [], entries: [] },
      boat: St.newBoat(), members: [], watch: St.newWatch(),
    };
  };
  /** Bootsdaten (m). 0/leer = unbekannt → zugehörige Prüfung entfällt */
  St.newBoat = () => ({ name: '', length: 12, beam: 4, draft: 1.9, airDraft: 17, depthMargin: 1, tackAngle: 45, coastNm: 0.5 });
  /** Wachplan: Wachen à `hours` Stunden zwischen `from` und `to` (nachts) bzw. immer (allDay) */
  St.newWatch = () => ({ hours: 3, perWatch: 2, from: '20:00', to: '08:00', allDay: false });
  St.newMember = name => ({ id: uid(), name: name || '' });

  /* ---------- Migration ---------- */
  /** Hebt gespeicherte Daten auf das aktuelle Schema. Gibt {trips, pois, placeExtras, schema} zurück. */
  St.migrate = data => {
    const d = { trips: data.trips || [], pois: data.pois || [], placeExtras: data.placeExtras || {}, schema: data.schema || 1 };
    if (d.schema < 2) {
      d.trips = d.trips.map(t => ({
        crew: 4, currency: '€', expenses: [], checklists: [], log: { tracks: [], entries: [] }, notes: '', dayStart: '09:00', speed: 5,
        ...t,
        waypoints: (t.waypoints || []).map(w => ({ ...St.newWaypoint(w), ...w, alternatives: w.alternatives || [] })),
      }));
      d.pois = d.pois.map(p => ({ rating: 0, photos: [], ...p }));
      d.schema = 2;
    }
    if (d.schema < 3) {
      // v3: Bootsdaten, Crew-Mitglieder (Kassenbuch, Wachplan), Zahler je Ausgabe
      d.trips = d.trips.map(t => ({
        ...t, boat: { ...St.newBoat(), ...(t.boat || {}) }, members: t.members || [], watch: { ...St.newWatch(), ...(t.watch || {}) },
        expenses: (t.expenses || []).map(e => ({ paidBy: null, shares: null, ...e })),
      }));
      d.schema = 3;
    }
    return d;
  };

  /* ---------- Berechnung ---------- */
  /**
   * Schläge, Etappen und Zeiten.
   * legs[i]: Schlag von w[i] nach w[i+1] {dist, brg, speed, hours, start, end, stage}
   * stages[k]: {from, to, dist, hours, sailHours, etd, eta, speed, motor, pauses, sun:{start,end}, darkArrival, darkDeparture, cost}
   */
  /**
   * Optionaler Haken für Zuschläge je Schlag (Kreuzen, Schleusen): St.legAdjust(t, k, leg) → {factor, extraMin, notes:[…]} | null.
   * leg = {dist, brg, speed, motor, start:Date, hours} (Grundwerte). Wird von der Oberfläche gesetzt.
   */
  St.legAdjust = null;
  St.computeTrip = t => {
    const w = t.waypoints, legs = [], stages = [], eta = [], etd = [];
    const baseSpeed = Math.max(0.1, +t.speed || 5);
    let dep = new Date(t.departure); if (isNaN(dep)) dep = new Date();
    const [dh, dm] = String(t.dayStart || '09:00').split(':').map(Number);
    let start = 0, total = 0, totalH = 0, motorNm = 0, costs = 0;
    for (let i = 1; i < w.length; i++) {
      if (!w[i].stop && i !== w.length - 1) continue;
      if (start > 0 && w[start].etd) { const fx = new Date(w[start].etd); if (!isNaN(fx) && fx >= (eta[start] || 0)) dep = fx; }
      const speed = Math.max(0.1, +w[start].speed || baseSpeed);
      const motor = !!w[start].motor;
      let cur = new Date(dep), dist = 0, pauses = 0; etd[start] = new Date(dep);
      for (let k = start; k < i; k++) {
        const r = TP.nav.rhumb(w[k], w[k + 1]);
        const base = r.dist / speed;
        let adj = null;
        if (St.legAdjust) { try { adj = St.legAdjust(t, k, { ...r, speed, motor, start: new Date(cur), hours: base }); } catch (e) { console.error(e); } }
        const factor = adj && adj.factor > 0 ? adj.factor : 1, extraMin = adj && adj.extraMin > 0 ? adj.extraMin : 0;
        const h = base * factor + extraMin / 60;
        const lStart = new Date(cur), lEnd = new Date(cur.getTime() + h * 3600e3);
        legs[k] = { ...r, speed, hours: h, baseHours: base, factor, extraMin, notes: (adj && adj.notes) || [], start: lStart, end: lEnd, stage: stages.length, motor };
        dist += r.dist; cur = lEnd; eta[k + 1] = new Date(cur);
        if (k + 1 < i && +w[k + 1].pause > 0) { pauses += +w[k + 1].pause; cur = new Date(cur.getTime() + w[k + 1].pause * 60e3); etd[k + 1] = new Date(cur); }
      }
      const s = {
        from: start, to: i, dist, speed, motor, pauses, etd: etd[start], eta: new Date(cur),
        sailHours: legs.slice(start, i).reduce((a, l) => a + (l ? l.hours : 0), 0), hours: (cur - etd[start]) / 3600e3, cost: +w[i].cost || 0,
      };
      const a = w[start], b = w[i];
      s.sun = { start: TP.nav.sunTimes(s.etd, a.lat, a.lng), end: TP.nav.sunTimes(s.eta, b.lat, b.lng) };
      s.darkDeparture = TP.nav.isDark(s.etd, a.lat, a.lng);
      s.darkArrival = TP.nav.isDark(s.eta, b.lat, b.lng);
      s.alternatives = (b.alternatives || []).map(alt => {
        // Ausweichziel: von der Abfahrt der Etappe direkt (Luftlinie) – grobe Orientierung
        const r = TP.nav.rhumb(a, alt); return { ...alt, dist: r.dist, brg: r.brg, hours: r.dist / speed };
      });
      stages.push(s);
      total += dist; totalH += s.sailHours; if (motor) motorNm += dist; costs += s.cost;
      dep = new Date(cur); dep.setDate(dep.getDate() + 1 + (+b.stay || 0)); dep.setHours(dh || 0, dm || 0, 0, 0);
      start = i;
    }
    if (w.length) { eta[0] = eta[0] || null; etd[0] = etd[0] || new Date(t.departure); }
    const last = stages[stages.length - 1];
    let days = 0;
    if (last) {
      const end = new Date(last.eta); end.setDate(end.getDate() + (+w[w.length - 1].stay || 0));
      const d0 = new Date(stages[0].etd); d0.setHours(0, 0, 0, 0); end.setHours(0, 0, 0, 0);
      days = Math.round((end - d0) / 864e5) + 1;
    }
    const expenses = (t.expenses || []).reduce((s2, e) => s2 + (+e.amount || 0), 0);
    const crew = St.crewSize(t);
    return { legs, stages, eta, etd, total, totalH, days, motorNm, mooringCosts: costs, expenses, totalCosts: costs + expenses, perPerson: (costs + expenses) / crew };
  };
  St.crewSize = t => Math.max(1, (t.members && t.members.length) || +t.crew || 1);

  /* ---------- Kassenbuch ---------- */
  /**
   * Wer hat wie viel bezahlt, wer schuldet wem? Nur Ausgaben mit Zahler (paidBy) zählen;
   * aufgeteilt gleichmäßig auf `shares` (Mitglieder-IDs) oder alle Mitglieder.
   * → {rows:[{id,name,paid,share,balance}], transfers:[{from,to,amount}], unassigned}
   */
  St.settle = t => {
    const ms = t.members || [], rows = ms.map(m => ({ id: m.id, name: m.name, paid: 0, share: 0, balance: 0 }));
    const byId = Object.fromEntries(rows.map(r => [r.id, r]));
    let unassigned = 0;
    for (const e of t.expenses || []) {
      const amt = +e.amount || 0; if (!amt) continue;
      if (!e.paidBy || !byId[e.paidBy]) { unassigned += amt; continue; }
      byId[e.paidBy].paid += amt;
      const who = (e.shares && e.shares.length ? e.shares.filter(id => byId[id]) : rows.map(r => r.id));
      const part = amt / Math.max(1, who.length); who.forEach(id => (byId[id].share += part));
    }
    rows.forEach(r => (r.balance = Math.round((r.paid - r.share) * 100) / 100));
    // Ausgleich: größter Schuldner zahlt an größten Gläubiger (minimiert Anzahl der Überweisungen näherungsweise)
    const deb = rows.filter(r => r.balance < -0.004).map(r => ({ id: r.id, v: -r.balance })).sort((a, b) => b.v - a.v);
    const cre = rows.filter(r => r.balance > 0.004).map(r => ({ id: r.id, v: r.balance })).sort((a, b) => b.v - a.v);
    const transfers = [];
    let i = 0, j = 0;
    while (i < deb.length && j < cre.length) {
      const x = Math.min(deb[i].v, cre[j].v);
      if (x > 0.004) transfers.push({ from: deb[i].id, to: cre[j].id, amount: Math.round(x * 100) / 100 });
      deb[i].v -= x; cre[j].v -= x;
      if (deb[i].v < 0.005) i++;
      if (cre[j].v < 0.005) j++;
    }
    return { rows, transfers, unassigned };
  };

  /* ---------- Wachplan ---------- */
  /** Minuten seit Mitternacht für "HH:MM" */
  const hm = s => { const [h, m] = String(s || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  /** Liegt Zeitpunkt d im Wachfenster from–to (über Mitternacht möglich)? */
  const inWindow = (d, from, to) => { const x = d.getHours() * 60 + d.getMinutes(), a = hm(from), b = hm(to); return a <= b ? x >= a && x < b : x >= a || x < b; };
  /**
   * Wachen für alle Etappen. Wachgruppen = Mitglieder reihum zu je `perWatch` Personen.
   * → {groups:[[name…]], stages:[{stage, blocks:[{start,end,group}]}]}  (nur Etappen mit Wachen)
   */
  St.watchPlan = (t, c) => {
    const wp = { ...St.newWatch(), ...(t.watch || {}) }, ms = (t.members || []).filter(m => m.name);
    const per = Math.max(1, Math.min(+wp.perWatch || 1, ms.length || 1));
    const nG = Math.max(1, Math.floor((ms.length || 1) / per));
    const groups = Array.from({ length: nG }, (_, g) => ms.filter((_, i) => i % nG === g).map(m => m.name));
    const stepMs = Math.max(0.5, +wp.hours || 3) * 3600e3, out = [];
    let g = 0;
    (c || St.computeTrip(t)).stages.forEach((s, si) => {
      const blocks = []; const end = +s.eta;
      for (let x = +s.etd; x < end;) {
        const d = new Date(x);
        if (wp.allDay || inWindow(d, wp.from, wp.to)) {
          const b = { start: d, end: new Date(Math.min(end, x + stepMs)), group: g % nG };
          blocks.push(b); g++; x = +b.end;
        } else x += 15 * 60e3; // bis zum Beginn des Wachfensters vorrücken
      }
      // benachbarte Blöcke derselben Gruppe sind durch die Rotation ausgeschlossen; kurze Restblöcke (< 30 min) anhängen
      if (blocks.length > 1 && blocks[blocks.length - 1].end - blocks[blocks.length - 1].start < 30 * 60e3) { const last = blocks.pop(); blocks[blocks.length - 1].end = last.end; g--; }
      if (blocks.length) out.push({ stage: si, blocks });
    });
    return { groups, stages: out };
  };

  /* ---------- Rückgängig / Wiederholen ---------- */
  const H = St.history = { undo: [], redo: [], last: null, lastId: null, max: 100 };
  /** Logbuch ist nicht Teil des Verlaufs (sonst würde „Rückgängig“ aufgezeichnete Tracks verwerfen) */
  const snapOf = t => JSON.stringify(t, (k, v) => (k === 'log' ? undefined : v));
  /** Nach jeder Änderung aufrufen: legt den vorherigen Stand auf den Undo-Stapel, falls sich etwas geändert hat */
  St.record = () => {
    const t = St.active(); if (!t) return;
    const snap = snapOf(t);
    if (H.lastId !== t.id) { H.undo = []; H.redo = []; H.last = snap; H.lastId = t.id; return; }
    if (snap === H.last) return;
    H.undo.push(H.last); if (H.undo.length > H.max) H.undo.shift();
    H.redo = []; H.last = snap;
  };
  St.resetHistory = () => { const t = St.active(); H.undo = []; H.redo = []; H.last = t ? snapOf(t) : null; H.lastId = t ? t.id : null; };
  const restore = snap => { const i = S.trips.findIndex(x => x.id === S.activeId); if (i >= 0) { const log = S.trips[i].log; S.trips[i] = JSON.parse(snap); S.trips[i].log = log; } H.last = snap; };
  St.undo = () => { if (!H.undo.length) return false; H.redo.push(H.last); restore(H.undo.pop()); return true; };
  St.redo = () => { if (!H.redo.length) return false; H.undo.push(H.last); restore(H.redo.pop()); return true; };
  St.canUndo = () => H.undo.length > 0;
  St.canRedo = () => H.redo.length > 0;

  /* ---------- Checklisten-Vorlagen ---------- */
  St.checklistTemplates = () => ({
    handover: { title: TP.t('cl.handover'), items: TP.t('cl.handover.items').split('|') },
    safety: { title: TP.t('cl.safety'), items: TP.t('cl.safety.items').split('|') },
    provisions: { title: TP.t('cl.provisions'), items: TP.t('cl.provisions.items').split('|') },
    departure: { title: TP.t('cl.departure'), items: TP.t('cl.departure.items').split('|') },
  });
  St.newChecklist = key => {
    const tpl = St.checklistTemplates()[key];
    return { id: uid(), title: tpl ? tpl.title : TP.t('cl.custom'), items: (tpl ? tpl.items : []).map(text => ({ id: uid(), text, done: false })) };
  };

  /* ---------- Logbuch ---------- */
  /** Länge eines Tracks in sm */
  St.trackLength = tr => TP.nav.pathLength((tr.points || []).map(p => ({ lat: p[0], lng: p[1] })));

  TP.i18n.add({
    de: {
      'trip.new': 'Neuer Törn',
      'cl.handover': 'Übernahme Charteryacht',
      'cl.handover.items': 'Rumpf & Unterwasserschiff auf Schäden prüfen|Segel, Schoten, Fallen, Reffeinrichtung|Motor: Öl, Kühlwasser, Keilriemen, Betriebsstunden|Dieseltank voll, Wassertanks voll|Ankergeschirr & Ankerwinsch testen|Bilgepumpen (elektrisch & manuell)|Batterien, Ladegerät, Landstromkabel|Navigation: Plotter, Funk (UKW), Instrumente|Beiboot & Außenborder|Inventarliste & Schäden im Übergabeprotokoll',
      'cl.safety': 'Sicherheitseinweisung Crew',
      'cl.safety.items': 'Rettungswesten anpassen, Lifebelts & Lifelines|Mann-über-Bord-Manöver & MOB-Taste|Rettungsinsel, EPIRB/PLB, Notsignale|Feuerlöscher & Löschdecke|Gas: Haupthahn schließen|Seeventile & Lecksicherung|UKW-Notruf (Mayday) erklären|Erste-Hilfe-Kasten|Lage von Lenzpumpen und Notpinne',
      'cl.provisions': 'Proviant',
      'cl.provisions.items': 'Trinkwasser|Kaffee, Tee|Brot, Müsli|Obst & Gemüse|Nudeln, Reis|Konserven|Getränke|Snacks|Gewürze, Öl, Salz|Spülmittel, Müllbeutel, Küchenrolle|Sonnencreme',
      'cl.departure': 'Vor dem Ablegen',
      'cl.departure.items': 'Wetterbericht geprüft|Route & Ausweichhäfen besprochen|Luken und Fenster geschlossen|Lose Gegenstände gesichert|Landstrom getrennt|Motor-Kühlwasser fließt|Fender und Leinen klar',
      'cl.custom': 'Eigene Liste',
    },
    en: {
      'trip.new': 'New trip',
      'cl.handover': 'Charter yacht check-in',
      'cl.handover.items': 'Check hull & underwater body for damage|Sails, sheets, halyards, reefing|Engine: oil, coolant, V-belt, engine hours|Fuel tank full, water tanks full|Test anchor gear & windlass|Bilge pumps (electric & manual)|Batteries, charger, shore power cable|Navigation: plotter, VHF radio, instruments|Dinghy & outboard|Inventory list & damages in check-in report',
      'cl.safety': 'Crew safety briefing',
      'cl.safety.items': 'Fit life jackets, harnesses & jacklines|Man overboard procedure & MOB button|Life raft, EPIRB/PLB, flares|Fire extinguishers & fire blanket|Gas: close main valve|Seacocks & leak plugs|Explain VHF distress call (Mayday)|First aid kit|Location of bilge pumps and emergency tiller',
      'cl.provisions': 'Provisions',
      'cl.provisions.items': 'Drinking water|Coffee, tea|Bread, cereals|Fruit & vegetables|Pasta, rice|Canned food|Drinks|Snacks|Spices, oil, salt|Dish soap, bin bags, paper towels|Sunscreen',
      'cl.departure': 'Before casting off',
      'cl.departure.items': 'Weather forecast checked|Route & bail-out harbours discussed|Hatches and windows closed|Loose items stowed|Shore power disconnected|Engine cooling water flowing|Fenders and lines ready',
      'cl.custom': 'Custom list',
    },
  });
})(window.TP);
