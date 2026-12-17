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
    ['Bavaria C38', 11.65, 3.99, 1.95, 18.0, SAIL, []],
    ['Bavaria C57', 17.15, 5.15, 2.55, 26.0, SAIL, []],
    ['Jeanneau Sun Odyssey 349', 10.34, 3.44, 1.98, 16.0, SAIL, ['Sun Odyssey 349', 'SO 349']],
    ['Jeanneau Sun Odyssey 389', 11.34, 3.76, 1.98, 17.2, SAIL, ['Sun Odyssey 389', 'SO 389']],
    ['Jeanneau Sun Odyssey 410', 12.34, 3.99, 2.10, 18.4, SAIL, ['Sun Odyssey 410', 'SO 410']],
    ['Jeanneau Sun Odyssey 440', 13.39, 4.29, 2.20, 20.1, SAIL, ['Sun Odyssey 440', 'SO 440']],
    ['Jeanneau Sun Odyssey 490', 14.99, 4.60, 2.30, 22.0, SAIL, ['Sun Odyssey 490', 'SO 490']],
    ['Jeanneau Sun Odyssey 36i', 10.97, 3.75, 1.95, 16.6, SAIL, ['Sun Odyssey 36i', 'SO 36i']],
    ['Jeanneau Sun Odyssey 419', 12.84, 3.99, 2.10, 19.0, SAIL, ['Sun Odyssey 419', 'SO 419']],
    ['Jeanneau Sun Odyssey 449', 13.70, 4.29, 2.20, 20.5, SAIL, ['Sun Odyssey 449', 'SO 449']],
    ['Jeanneau Sun Odyssey 519', 15.75, 4.69, 2.30, 22.6, SAIL, ['Sun Odyssey 519', 'SO 519']],
    ['Beneteau Oceanis 38.1', 11.50, 3.99, 2.05, 17.4, SAIL, ['Oceanis 38.1', 'Oceanis 38']],
    ['Beneteau Oceanis 40.1', 12.43, 4.20, 2.18, 18.6, SAIL, ['Oceanis 40.1', 'Oceanis 40']],
    ['Beneteau Oceanis 46.1', 14.60, 4.50, 2.35, 21.3, SAIL, ['Oceanis 46.1', 'Oceanis 46']],
    ['Beneteau Oceanis 51.1', 15.94, 4.80, 2.60, 23.4, SAIL, ['Oceanis 51.1', 'Oceanis 51']],
    ['Beneteau Oceanis 30.1', 9.70, 3.48, 1.95, 14.5, SAIL, ['Oceanis 30.1', 'Oceanis 30']],
    ['Beneteau Oceanis 35.1', 10.45, 3.71, 2.05, 15.9, SAIL, ['Oceanis 35.1', 'Oceanis 35']],
    ['Beneteau Oceanis 41.1', 12.43, 4.20, 2.18, 18.8, SAIL, ['Oceanis 41.1', 'Oceanis 41']],
    ['Beneteau Oceanis 45', 14.15, 4.48, 2.27, 20.7, SAIL, ['Oceanis 45']],
    ['Dufour 390 Grand Large', 11.24, 3.92, 1.90, 17.0, SAIL, ['Dufour 390', 'Dufour 390 GL']],
    ['Dufour 430 Grand Large', 12.65, 4.30, 2.10, 19.0, SAIL, ['Dufour 430', 'Dufour 430 GL']],
    ['Dufour 360 Grand Large', 10.95, 3.58, 1.90, 16.5, SAIL, ['Dufour 360', 'Dufour 360 GL']],
    ['Dufour 412 Grand Large', 12.35, 4.20, 2.10, 18.5, SAIL, ['Dufour 412', 'Dufour 412 GL']],
    ['Dufour 460 Grand Large', 14.00, 4.50, 2.25, 21.0, SAIL, ['Dufour 460', 'Dufour 460 GL']],
    ['Hanse 388', 11.40, 3.88, 1.99, 17.6, SAIL, []],
    ['Hanse 418', 12.40, 4.17, 2.10, 19.0, SAIL, []],
    ['Hanse 348', 10.40, 3.55, 1.97, 15.9, SAIL, []],
    ['Hanse 458', 13.98, 4.48, 2.27, 21.0, SAIL, []],
    ['Elan Impression 40', 12.18, 3.92, 1.95, 18.2, SAIL, []],
    ['Elan Impression 45.1', 14.10, 4.42, 2.10, 20.8, SAIL, ['Elan Impression 45']],
    ['Lagoon 40', 11.74, 6.76, 1.35, 20.4, CAT, []],
    ['Lagoon 42', 12.80, 7.70, 1.25, 21.6, CAT, []],
    ['Lagoon 46', 13.97, 7.96, 1.35, 23.5, CAT, []],
    // Ovni (Alubat, Aluminium mit Hubkiel/Schwert): Tiefgang mit Schwert unten – aufgeholt deutlich weniger (ca. 0,7–1 m)
    ['Ovni 365', 11.40, 3.89, 2.20, 17.0, SAIL, ['Alubat Ovni 365']],
    ['Ovni 370', 11.80, 4.00, 2.30, 17.5, SAIL, ['Alubat Ovni 370']],
    ['Ovni 395', 12.40, 4.07, 2.50, 18.3, SAIL, ['Alubat Ovni 395']],
    ['Ovni 400', 12.80, 4.13, 2.55, 18.8, SAIL, ['Alubat Ovni 400']],
    ['Ovni 430', 13.40, 4.20, 2.70, 19.8, SAIL, ['Alubat Ovni 430']],
    ['Ovni 450', 14.40, 4.40, 2.85, 21.0, SAIL, ['Alubat Ovni 450']],
    ['Lagoon 380', 11.55, 6.53, 1.15, 18.5, CAT, []],
    ['Lagoon 450', 13.96, 7.84, 1.30, 23.0, CAT, []],
    ['Lagoon 50', 14.75, 8.06, 1.45, 25.0, CAT, []],
    ['Bali 4.1', 12.10, 6.77, 1.10, 19.5, CAT, []],
    ['Bali 4.6', 13.94, 7.40, 1.20, 22.0, CAT, []],
    ['Bali 4.0', 11.97, 6.50, 1.10, 19.0, CAT, []],
    ['Bali 4.5', 13.40, 7.40, 1.10, 21.5, CAT, []],
    ['Fountaine Pajot Lucia 40', 11.73, 6.63, 1.20, 19.3, CAT, ['Lucia 40']],
    ['Fountaine Pajot Isla 40', 11.93, 6.63, 1.25, 19.5, CAT, ['Isla 40']],
    ['Fountaine Pajot Astrea 42', 12.58, 7.25, 1.25, 20.5, CAT, ['Astrea 42']],
    ['Fountaine Pajot Saona 47', 13.94, 7.54, 1.30, 22.0, CAT, ['Saona 47']],
    ['Leopard 45', 13.72, 7.32, 1.55, 21.5, CAT, []],
    ['Leopard 40', 12.02, 6.50, 1.24, 19.0, CAT, []],
    ['Leopard 42', 12.67, 6.81, 1.47, 20.5, CAT, []],
    ['Excess 12', 11.73, 6.61, 1.25, 18.8, CAT, []],
    ['Nautitech 40 Open', 11.98, 6.91, 1.35, 19.5, CAT, ['Nautitech 40']],
  ];
  // allgemeine Typen (Name übersetzt); Wendewinkel null = unverändert lassen (Motorboote)
  const GENERIC = [
    ['dinghyCruiser', 7.0, 2.3, 1.0, 9.5, SAIL], ['sail25', 7.6, 2.6, 1.4, 11.0, SAIL], ['sail30', 9.2, 3.2, 1.7, 13.5, SAIL], ['sail35', 10.7, 3.6, 1.9, 15.5, SAIL], ['sail40', 12.2, 4.0, 2.0, 18.0, SAIL],
    ['sail45', 13.7, 4.4, 2.15, 20.0, SAIL], ['sail50', 15.2, 4.7, 2.3, 22.5, SAIL],
    ['cat40', 12.0, 6.8, 1.25, 20.0, CAT], ['cat45', 13.7, 7.5, 1.35, 22.0, CAT], ['cat50', 15.0, 8.0, 1.45, 24.0, CAT],
    ['motorSmall', 6.0, 2.3, 0.5, 2.0, null], ['motorPlaning', 9.0, 3.0, 0.9, 3.5, null], ['motorDisp', 12.0, 4.0, 1.2, 5.0, null],
    ['trawler', 13.0, 4.4, 1.3, 6.0, null], ['houseboat', 11.0, 3.8, 0.9, 3.0, null], ['penichette', 15.0, 5.0, 1.1, 3.5, null],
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
