'use strict';
(() => {
  if (!TP.state) return;
  const St = TP.state;
  const mk = () => {
    const t = St.newTrip('Test'); t.departure = '2026-07-01T09:00'; t.speed = 6; t.dayStart = '08:00';
    t.waypoints = [
      St.newWaypoint({ lat: 43.0, lng: 16.0 }),
      St.newWaypoint({ lat: 43.1, lng: 16.0 }, { pause: 60 }),          // 6 sm, 1 h Pause
      St.newWaypoint({ lat: 43.2, lng: 16.0 }, { stop: true, cost: 80 }), // 6 sm → Etappenende
      St.newWaypoint({ lat: 43.5, lng: 16.0 }, { stop: true, cost: 40, stay: 1 }),
    ];
    t.waypoints[2].speed = 3; // Etappe 2 langsamer
    return t;
  };
  TEST.test('state: Etappen, Pausen, Geschwindigkeit pro Etappe', () => {
    const c = St.computeTrip(mk());
    TEST.eq(c.stages.length, 2);
    TEST.close(c.stages[0].dist, 12, 0.05); TEST.close(c.stages[0].hours, 3, 0.02, 'Etappe 1 = 2 h fahren + 1 h Pause');
    TEST.eq(c.stages[0].eta.getHours(), 12);
    TEST.eq(c.stages[1].etd.getDate(), 2); TEST.eq(c.stages[1].etd.getHours(), 8);
    TEST.close(c.stages[1].sailHours, 6, 0.02, '18 sm bei 3 kn');
    TEST.close(c.mooringCosts, 120, 1e-9);
    TEST.eq(c.days, 3, 'inkl. Liegetag');
  });
  TEST.test('state: Kosten pro Person', () => {
    const t = mk(); t.crew = 4; t.expenses = [{ id: 'e', label: 'Diesel', amount: 100 }];
    const c = St.computeTrip(t); TEST.close(c.totalCosts, 220, 1e-9); TEST.close(c.perPerson, 55, 1e-9);
  });
  TEST.test('state: Migration v1 → aktuell', () => {
    const d = St.migrate({ trips: [{ id: 'a', name: 'Alt', waypoints: [{ id: 'w', lat: 1, lng: 2, name: 'X', stop: true }] }], pois: [{ id: 'p', name: 'P', lat: 1, lng: 2 }] });
    TEST.eq(d.schema, St.SCHEMA); TEST.eq(d.trips[0].waypoints[0].name, 'X'); TEST.eq(d.trips[0].waypoints[0].pause, 0);
    TEST.ok(Array.isArray(d.trips[0].expenses) && Array.isArray(d.trips[0].checklists) && d.trips[0].log.tracks);
    TEST.eq(d.pois[0].rating, 0);
  });
  TEST.test('state: Undo/Redo', () => {
    const saveT = TP.S.trips, saveA = TP.S.activeId;
    const t = mk(); TP.S.trips = [t]; TP.S.activeId = t.id; St.resetHistory();
    St.active().name = 'A'; St.record(); St.active().name = 'B'; St.record();
    TEST.ok(St.undo()); TEST.eq(St.active().name, 'A'); TEST.ok(St.undo()); TEST.eq(St.active().name, 'Test');
    TEST.ok(!St.undo()); TEST.ok(St.redo()); TEST.eq(St.active().name, 'A');
    St.active().name = 'C'; St.record(); TEST.ok(!St.canRedo());
    TP.S.trips = saveT; TP.S.activeId = saveA;
  });
  TEST.test('state: Checklisten-Vorlagen', () => { const cl = St.newChecklist('safety'); TEST.ok(cl.items.length > 5); TEST.ok(cl.items.every(i => !i.done)); });
  TEST.test('state: Tracklänge', () => TEST.close(St.trackLength({ points: [[50, 10, 0], [51, 10, 1]] }), 60, 0.05));

  TEST.test('state: Migration v2 → v3 (Boot, Crew, Zahler)', () => {
    const d = St.migrate({ schema: 2, trips: [{ id: 'x', name: 'Alt', waypoints: [], expenses: [{ id: 'e', amount: 5 }] }] });
    TEST.eq(d.schema, 3); TEST.ok(d.trips[0].boat && d.trips[0].boat.draft > 0, 'Bootsdaten');
    TEST.ok(Array.isArray(d.trips[0].members)); TEST.eq(d.trips[0].expenses[0].paidBy, null); TEST.ok(d.trips[0].watch.hours > 0);
  });
  TEST.test('state: Kassenbuch-Ausgleich', () => {
    const t = St.newTrip('K'); t.members = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }, { id: 'c', name: 'C' }];
    t.expenses = [{ amount: 300, paidBy: 'a' }, { amount: 60, paidBy: 'b', shares: ['b', 'c'] }, { amount: 10, paidBy: null }];
    const r = St.settle(t), by = Object.fromEntries(r.rows.map(x => [x.id, x]));
    TEST.close(by.a.balance, 200, 1e-9); TEST.close(by.b.balance, -100 + 30, 1e-9); TEST.close(by.c.balance, -130, 1e-9);
    TEST.close(r.unassigned, 10, 1e-9);
    const sum = r.transfers.reduce((s2, x) => s2 + x.amount, 0); TEST.close(sum, 200, 0.011, 'alles an A');
    TEST.ok(r.transfers.every(x => x.to === 'a'));
    TEST.eq(St.crewSize(t), 3);
  });
  TEST.test('state: Wachplan nachts, rotierend', () => {
    const t = St.newTrip('W'); t.departure = '2026-07-01T18:00'; t.speed = 5;
    t.waypoints = [St.newWaypoint({ lat: 43.0, lng: 16.0 }), St.newWaypoint({ lat: 44.0, lng: 16.0 }, { stop: true })]; // 60 sm = 12 h → bis 06:00
    t.members = ['A', 'B', 'C', 'D'].map(n => ({ id: n, name: n })); t.watch = { hours: 3, perWatch: 2, from: '20:00', to: '08:00', allDay: false };
    const wp = St.watchPlan(t);
    TEST.eq(wp.groups.length, 2); TEST.eq(wp.stages.length, 1);
    const b = wp.stages[0].blocks; TEST.eq(b[0].start.getHours(), 20); TEST.eq(b[b.length - 1].end.getHours(), 6);
    TEST.ok(b.every((x, i) => i === 0 || x.group !== b[i - 1].group), 'Gruppen wechseln sich ab');
    t.watch.allDay = true; TEST.eq(St.watchPlan(t).stages[0].blocks[0].start.getHours(), 18);
  });
  TEST.test('state: legAdjust (Faktor + Zuschlag)', () => {
    const t = mk(); const before = St.computeTrip(t).stages[0].hours;
    St.legAdjust = (tt, k) => (k === 0 ? { factor: 1.5, extraMin: 30, notes: ['x'] } : null);
    try {
      const c = St.computeTrip(t);
      TEST.close(c.legs[0].hours, 1 * 1.5 + 0.5, 0.01); TEST.close(c.stages[0].hours, before + 1, 0.02); TEST.eq(c.legs[0].notes[0], 'x');
    } finally { St.legAdjust = null; }
  });
})();
(() => {
  if (!TP.boats) return;
  TEST.test('boats: Typ erkennen (Name, Alias, Schreibweise) und Werte übernehmen', () => {
    const b = TP.boats;
    TEST.eq(b.match('Bavaria Cruiser 41').name, 'Bavaria Cruiser 41');
    TEST.eq(b.match('bavaria 41').name, 'Bavaria Cruiser 41', 'Alias ohne „Cruiser“');
    TEST.eq(b.match(' SO-410 ').name, 'Jeanneau Sun Odyssey 410', 'Satz-/Leerzeichen egal');
    TEST.eq(b.match('Seeschwalbe'), null, 'eigener Bootsname → kein Typ');
    TEST.eq(b.match(''), null);
    const boat = { ...TP.state.newBoat(), name: 'Lagoon 42', depthMargin: 1.5, coastNm: 1 };
    const out = b.apply(boat, b.match('Lagoon 42'));
    TEST.close(out.beam, 7.68, 1e-9); TEST.eq(b.match('Lagoon 42').est.length, 0, 'Herstellerwerte'); TEST.eq(out.tackAngle, 50); TEST.eq(out.depthMargin, 1.5, 'Sicherheit bleibt'); TEST.eq(out.coastNm, 1); TEST.eq(out.name, 'Lagoon 42');
    const motor = b.list().find(x => x.tackAngle == null);
    TEST.ok(motor, 'Motorboot-Typ vorhanden'); TEST.eq(b.apply({ tackAngle: 40 }, motor).tackAngle, 40, 'Motorboot lässt Wendewinkel');
    TEST.ok(b.match('Sun Odyssey 349').est.includes('airDraft'), 'Masthöhe nicht vom Hersteller → markiert');
    TEST.ok(b.list().filter(x => x.generic).length >= 10 && !b.match('Lagoon 42').generic, 'allgemeine Typen gekennzeichnet');
    TEST.close(b.match('Ovni 430').draftUp, 0.98, 1e-9); TEST.eq(b.match('Lagoon 42').draftUp, null, 'Schwert-oben-Tiefgang nur bei Ovni');
    TEST.ok(b.list().every(x => x.est.every(f => ['length', 'beam', 'draft', 'airDraft'].includes(f))), 'est nur bekannte Felder');
    b.list().forEach(x => TEST.ok(x.length > x.beam && x.draft > 0 && x.airDraft > 0, 'plausibel: ' + x.name));
  });
})();
