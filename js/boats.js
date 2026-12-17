/* Törnplaner – Bootstypen: Richtwerte für die Bootsdaten (Länge über alles, Breite, Tiefgang Standardkiel,
   Masthöhe über Wasser inkl. Antenne, Wendewinkel). Werte gerundet nach Herstellerangaben – je nach Baujahr,
   Kiel- und Riggvariante abweichend, daher immer prüfen. */
'use strict';
(function (TP) {
  const B = TP.boats = {};
  // [Name, Länge, Breite, Tiefgang, Masthöhe, Wendewinkel, Aliasse]
  const SAIL = 45, CAT = 50;
  const MODELS = [
    ['Bavaria Cruiser 33', 10.10, 3.42, 1.95, 15.3, SAIL, ['Bavaria 33']],
    ['Bavaria Cruiser 34', 10.38, 3.55, 1.95, 15.6, SAIL, ['Bavaria 34']],
    ['Bavaria Cruiser 37', 11.30, 3.87, 1.95, 17.3, SAIL, ['Bavaria 37']],
    ['Bavaria Cruiser 41', 12.35, 3.99, 2.02, 18.6, SAIL, ['Bavaria 41']],
    ['Bavaria Cruiser 46', 14.27, 4.35, 2.10, 20.6, SAIL, ['Bavaria 46']],
    ['Bavaria Cruiser 51', 15.60, 4.65, 2.25, 22.6, SAIL, ['Bavaria 51']],
    ['Bavaria C42', 12.84, 4.29, 2.10, 19.7, SAIL, []],
    ['Bavaria C45', 13.99, 4.49, 2.13, 20.9, SAIL, []],
    ['Bavaria C50', 15.36, 4.75, 2.23, 22.9, SAIL, []],
    ['Jeanneau Sun Odyssey 349', 10.34, 3.44, 1.98, 16.0, SAIL, ['Sun Odyssey 349', 'SO 349']],
    ['Jeanneau Sun Odyssey 389', 11.34, 3.76, 1.98, 17.2, SAIL, ['Sun Odyssey 389', 'SO 389']],
    ['Jeanneau Sun Odyssey 410', 12.34, 3.99, 2.10, 18.4, SAIL, ['Sun Odyssey 410', 'SO 410']],
    ['Jeanneau Sun Odyssey 440', 13.39, 4.29, 2.20, 20.1, SAIL, ['Sun Odyssey 440', 'SO 440']],
    ['Jeanneau Sun Odyssey 490', 14.99, 4.60, 2.30, 22.0, SAIL, ['Sun Odyssey 490', 'SO 490']],
    ['Beneteau Oceanis 38.1', 11.50, 3.99, 2.05, 17.4, SAIL, ['Oceanis 38.1', 'Oceanis 38']],
    ['Beneteau Oceanis 40.1', 12.43, 4.20, 2.18, 18.6, SAIL, ['Oceanis 40.1', 'Oceanis 40']],
    ['Beneteau Oceanis 46.1', 14.60, 4.50, 2.35, 21.3, SAIL, ['Oceanis 46.1', 'Oceanis 46']],
    ['Beneteau Oceanis 51.1', 15.94, 4.80, 2.60, 23.4, SAIL, ['Oceanis 51.1', 'Oceanis 51']],
    ['Dufour 390 Grand Large', 11.24, 3.92, 1.90, 17.0, SAIL, ['Dufour 390', 'Dufour 390 GL']],
    ['Dufour 430 Grand Large', 12.65, 4.30, 2.10, 19.0, SAIL, ['Dufour 430', 'Dufour 430 GL']],
    ['Hanse 388', 11.40, 3.88, 1.99, 17.6, SAIL, []],
    ['Hanse 418', 12.40, 4.17, 2.10, 19.0, SAIL, []],
    ['Lagoon 40', 11.74, 6.76, 1.35, 20.4, CAT, []],
    ['Lagoon 42', 12.80, 7.70, 1.25, 21.6, CAT, []],
    ['Lagoon 46', 13.97, 7.96, 1.35, 23.5, CAT, []],
    ['Bali 4.1', 12.10, 6.77, 1.10, 19.5, CAT, []],
    ['Bali 4.6', 13.94, 7.40, 1.20, 22.0, CAT, []],
    ['Fountaine Pajot Lucia 40', 11.73, 6.63, 1.20, 19.3, CAT, ['Lucia 40']],
    ['Fountaine Pajot Isla 40', 11.93, 6.63, 1.25, 19.5, CAT, ['Isla 40']],
    ['Leopard 45', 13.72, 7.32, 1.55, 21.5, CAT, []],
  ];
  // allgemeine Typen (Name übersetzt); Wendewinkel null = unverändert lassen (Motorboote)
  const GENERIC = [
    ['sail30', 9.2, 3.2, 1.7, 13.5, SAIL], ['sail35', 10.7, 3.6, 1.9, 15.5, SAIL], ['sail40', 12.2, 4.0, 2.0, 18.0, SAIL],
    ['sail45', 13.7, 4.4, 2.15, 20.0, SAIL], ['sail50', 15.2, 4.7, 2.3, 22.5, SAIL],
    ['cat40', 12.0, 6.8, 1.25, 20.0, CAT], ['cat45', 13.7, 7.5, 1.35, 22.0, CAT],
    ['motorPlaning', 9.0, 3.0, 0.9, 3.5, null], ['motorDisp', 12.0, 4.0, 1.2, 5.0, null], ['houseboat', 11.0, 3.8, 0.9, 3.0, null],
  ];
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const mk = (name, r, aliases) => ({ name, length: r[1], beam: r[2], draft: r[3], airDraft: r[4], tackAngle: r[5], keys: [name, ...aliases].map(norm) });

  /** Alle Typen in der aktuellen Sprache: Modelle, danach allgemeine Typen */
  B.list = () => MODELS.map(r => mk(r[0], r, r[6])).concat(GENERIC.map(r => mk(TP.t('boatType.' + r[0]), r, [])));
  /** Typ zur Eingabe (Name oder Alias, Groß-/Kleinschreibung, Leer- und Satzzeichen egal) oder null */
  B.match = text => { const q = norm(text); return q ? B.list().find(b => b.keys.includes(q)) || null : null; };
  /** Bootsdaten mit den Werten des Typs (Name, Sicherheit unter dem Kiel und Küstenabstand bleiben) */
  B.apply = (boat, type) => {
    const out = { ...boat, length: type.length, beam: type.beam, draft: type.draft, airDraft: type.airDraft };
    if (type.tackAngle != null) out.tackAngle = type.tackAngle;
    return out;
  };
})(window.TP);
