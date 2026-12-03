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
  TEST.test('state: Migration v1 → v2', () => {
    const d = St.migrate({ trips: [{ id: 'a', name: 'Alt', waypoints: [{ id: 'w', lat: 1, lng: 2, name: 'X', stop: true }] }], pois: [{ id: 'p', name: 'P', lat: 1, lng: 2 }] });
    TEST.eq(d.schema, 2); TEST.eq(d.trips[0].waypoints[0].name, 'X'); TEST.eq(d.trips[0].waypoints[0].pause, 0);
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
})();
