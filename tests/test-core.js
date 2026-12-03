'use strict';
(() => {
  TEST.test('core: i18n Platzhalter & Fallback', () => {
    TP.i18n.add({ de: { 'x.test': 'Hallo {name}' }, en: { 'x.test': 'Hello {name}' } });
    const old = TP.i18n.lang;
    TP.i18n.lang = 'en'; TEST.eq(TP.t('x.test', { name: 'Ann' }), 'Hello Ann');
    TP.i18n.lang = 'de'; TEST.eq(TP.t('x.test', { name: 'Ann' }), 'Hallo Ann');
    TEST.eq(TP.t('gibt.es.nicht'), 'gibt.es.nicht'); TP.i18n.lang = old;
  });
  TEST.test('core: alle deutschen Texte haben englische Übersetzung', () => {
    const de = TP.i18n.keys('de'), en = new Set(TP.i18n.keys('en'));
    const missing = de.filter(k => !en.has(k) && !k.startsWith('x.'));
    TEST.ok(missing.length === 0, 'fehlend in en: ' + missing.slice(0, 15).join(', '));
  });
  TEST.test('core: IndexedDB put/get/prefix', async () => {
    if (!TP.db.db) return;
    await TP.db.put('kv', 'test:a', { v: 1 }); await TP.db.put('kv', 'test:b', { v: 2 });
    TEST.eq((await TP.db.get('kv', 'test:a')).v, 1); TEST.eq(await TP.db.countPrefix('kv', 'test:'), 2);
    await TP.db.deletePrefix('kv', 'test:'); TEST.eq(await TP.db.countPrefix('kv', 'test:'), 0);
  });
  TEST.test('core: net.cached nutzt frischen Cache ohne Loader', async () => {
    if (!TP.db.db) return;
    let calls = 0; const loader = async () => { calls++; return 42; };
    await TP.db.del('wx', 'test:c');
    const saved = TP.settings; TP.settings = { offlineMode: false };
    const a = await TP.net.cached('wx', 'test:c', 60000, loader); const b = await TP.net.cached('wx', 'test:c', 60000, loader);
    TEST.eq(a.data, 42); TEST.eq(b.fromCache, true); TEST.eq(calls, 1);
    TP.settings = { offlineMode: true }; const c = await TP.net.cached('wx', 'test:c', 0, loader); TEST.eq(c.stale, true); TEST.eq(calls, 1);
    TP.settings = saved; await TP.db.del('wx', 'test:c');
  });
})();
