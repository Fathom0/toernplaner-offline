/* Törnplaner – Bootstypen: Richtwerte für die Bootsdaten.
   Modelle im Dezember 2026 mit Herstellerangaben abgeglichen (Website, Prospekt/Datenblatt, teils archiviert):
   Länge = größte Gesamtlänge (inkl. Bugspriet, falls angegeben), Breite max., Tiefgang Standardkiel,
   Masthöhe über Wasserlinie (Standardrigg). Widersprechen sich Herstellerquellen, gilt der größere Wert.
   Nicht vom Hersteller belegte Werte (Masthöhe fehlt oft; ausgelaufene Modelle nur aus zweiter Hand) stehen in `est`
   und werden beim Übernehmen genannt. Je nach Baujahr, Kiel und Rigg abweichend – immer mit den Bootspapieren prüfen. */
'use strict';
(function (TP) {
  const B = TP.boats = {};
  // [Name, Länge, Breite, Tiefgang, Masthöhe, Wendewinkel, Aliasse, nicht vom Hersteller belegte Felder, Tiefgang Schwert oben]
  const SAIL = 45, CAT = 50;
  const MODELS = [
    ['Bavaria Cruiser 33', 9.99, 3.42, 1.95, 14.90, SAIL, ['Bavaria 33'], []],
    ['Bavaria Cruiser 34', 10.67, 3.42, 2.04, 15.00, SAIL, ['Bavaria 34'], []],
    ['Bavaria Cruiser 37', 11.81, 3.67, 2.02, 17.20, SAIL, ['Bavaria 37'], []],
    ['Bavaria Cruiser 41', 12.35, 3.96, 2.09, 18.68, SAIL, ['Bavaria 41'], []],
    ['Bavaria Cruiser 46', 14.52, 4.35, 2.18, 21.20, SAIL, ['Bavaria 46'], []],
    ['Bavaria Cruiser 51', 15.60, 4.67, 2.25, 22.35, SAIL, ['Bavaria 51'], ['length']],
    ['Bavaria C38', 11.90, 3.98, 2.05, 18.75, SAIL, [], []],
    ['Bavaria C42', 12.40, 4.30, 2.10, 20.50, SAIL, [], []],
    ['Bavaria C45', 14.50, 4.70, 2.30, 22.05, SAIL, [], []],
    ['Bavaria C50', 15.98, 5.00, 2.30, 23.25, SAIL, [], []],
    ['Bavaria C57', 16.67, 5.28, 2.50, 24.26, SAIL, [], []],
    ['Jeanneau Sun Odyssey 349', 10.69, 3.44, 1.98, 16.00, SAIL, ['Sun Odyssey 349', 'SO 349'], ['airDraft']],
    ['Jeanneau Sun Odyssey 36i', 10.94, 3.59, 1.94, 16.60, SAIL, ['Sun Odyssey 36i', 'SO 36i'], ['beam', 'draft', 'airDraft']],
    ['Jeanneau Sun Odyssey 389', 11.75, 3.76, 1.98, 17.20, SAIL, ['Sun Odyssey 389', 'SO 389'], ['airDraft']],
    ['Jeanneau Sun Odyssey 410', 12.95, 3.99, 2.25, 18.40, SAIL, ['Sun Odyssey 410', 'SO 410'], ['airDraft']],
    ['Jeanneau Sun Odyssey 419', 12.76, 3.99, 2.10, 19.00, SAIL, ['Sun Odyssey 419', 'SO 419'], ['airDraft']],
    ['Jeanneau Sun Odyssey 440', 13.39, 4.29, 2.30, 20.10, SAIL, ['Sun Odyssey 440', 'SO 440'], ['airDraft']],
    ['Jeanneau Sun Odyssey 449', 13.76, 4.24, 2.20, 20.50, SAIL, ['Sun Odyssey 449', 'SO 449'], ['airDraft']],
    ['Jeanneau Sun Odyssey 490', 14.80, 4.49, 2.24, 22.00, SAIL, ['Sun Odyssey 490', 'SO 490'], ['airDraft']],
    ['Jeanneau Sun Odyssey 519', 15.75, 4.69, 2.28, 22.60, SAIL, ['Sun Odyssey 519', 'SO 519'], ['airDraft']],
    ['Beneteau Oceanis 30.1', 9.53, 2.99, 1.88, 13.66, SAIL, ['Oceanis 30.1', 'Oceanis 30'], []],
    ['Beneteau Oceanis 35.1', 10.45, 3.72, 1.94, 15.60, SAIL, ['Oceanis 35.1', 'Oceanis 35'], []],
    ['Beneteau Oceanis 38.1', 11.80, 3.99, 2.09, 16.88, SAIL, ['Oceanis 38.1', 'Oceanis 38'], []],
    ['Beneteau Oceanis 40.1', 12.87, 4.18, 2.17, 18.33, SAIL, ['Oceanis 40.1', 'Oceanis 40'], []],
    ['Beneteau Oceanis 41.1', 12.43, 4.20, 2.19, 18.86, SAIL, ['Oceanis 41.1', 'Oceanis 41'], []],
    ['Beneteau Oceanis 45', 13.94, 4.50, 2.27, 20.60, SAIL, ['Oceanis 45'], ['draft']],
    ['Beneteau Oceanis 46.1', 14.60, 4.50, 2.35, 20.31, SAIL, ['Oceanis 46.1', 'Oceanis 46'], []],
    ['Beneteau Oceanis 51.1', 15.94, 4.80, 2.36, 21.40, SAIL, ['Oceanis 51.1', 'Oceanis 51'], []],
    ['Dufour 360 Grand Large', 10.73, 3.54, 1.90, 16.50, SAIL, ['Dufour 360', 'Dufour 360 GL'], ['airDraft']],
    ['Dufour 390 Grand Large', 11.94, 3.99, 1.95, 17.00, SAIL, ['Dufour 390', 'Dufour 390 GL'], ['airDraft']],
    ['Dufour 412 Grand Large', 12.70, 4.20, 2.10, 18.50, SAIL, ['Dufour 412', 'Dufour 412 GL'], ['airDraft']],
    ['Dufour 430 Grand Large', 13.24, 4.30, 2.10, 19.00, SAIL, ['Dufour 430', 'Dufour 430 GL'], ['airDraft']],
    ['Dufour 460 Grand Large', 14.15, 4.50, 2.20, 21.00, SAIL, ['Dufour 460', 'Dufour 460 GL'], ['airDraft']],
    ['Hanse 348', 10.40, 3.55, 1.98, 16.25, SAIL, [], []],
    ['Hanse 388', 11.40, 3.90, 2.06, 17.60, SAIL, [], []],
    ['Hanse 418', 12.40, 4.17, 2.10, 19.60, SAIL, [], []],
    ['Hanse 458', 14.04, 4.38, 2.23, 20.60, SAIL, [], []],
    ['Elan Impression 40.1', 11.99, 3.91, 1.80, 17.60, SAIL, ['Elan Impression 40'], []],
    ['Elan Impression 45.1', 13.51, 4.18, 1.90, 19.50, SAIL, ['Elan Impression 45'], []],
    // Ovni (Alubat, Aluminium mit Hubkiel/Schwert): Tiefgang mit Schwert unten – aufgeholt nur ca. 0,6–1,05 m
    ['Ovni 365', 11.94, 3.92, 2.35, 17.00, SAIL, ['Alubat Ovni 365'], ['airDraft'], 0.77],
    ['Ovni 370', 11.95, 3.99, 3.08, 17.00, SAIL, ['Alubat Ovni 370'], [], 0.92],
    ['Ovni 395', 12.68, 4.10, 2.10, 18.30, SAIL, ['Alubat Ovni 395'], ['airDraft'], 0.58],
    ['Ovni 400', 12.90, 4.35, 2.88, 18.80, SAIL, ['Alubat Ovni 400'], ['airDraft'], 0.98],
    ['Ovni 430', 12.95, 4.36, 3.45, 18.50, SAIL, ['Alubat Ovni 430'], [], 0.98],
    ['Ovni 450', 13.98, 4.29, 2.90, 19.50, SAIL, ['Alubat Ovni 450'], ['length', 'airDraft'], 1.05],
    ['Lagoon 380', 11.55, 6.53, 1.15, 17.30, CAT, [], []],
    ['Lagoon 40', 12.75, 6.76, 1.35, 18.86, CAT, [], []],
    ['Lagoon 42', 13.22, 7.68, 1.26, 20.65, CAT, [], []],
    ['Lagoon 450', 13.96, 7.87, 1.30, 23.05, CAT, ['Lagoon 450 F', 'Lagoon 450 S'], []],
    ['Lagoon 46', 14.50, 7.96, 1.37, 23.21, CAT, [], []],
    ['Lagoon 50', 14.75, 8.10, 1.40, 26.51, CAT, [], []],
    ['Bali 4.0', 11.93, 6.72, 1.12, 17.85, CAT, [], ['length', 'beam', 'draft', 'airDraft']],
    ['Bali 4.1', 12.35, 6.72, 1.12, 17.85, CAT, [], ['airDraft']],
    ['Bali 4.5', 13.60, 7.42, 1.22, 20.80, CAT, [], ['length', 'beam', 'draft', 'airDraft']],
    ['Bali 4.6', 14.33, 7.66, 1.27, 22.00, CAT, [], ['airDraft']],
    ['Fountaine Pajot Lucia 40', 11.73, 6.63, 1.20, 19.30, CAT, ['Lucia 40'], ['length', 'beam', 'draft', 'airDraft']],
    ['Fountaine Pajot Isla 40', 11.93, 6.63, 1.22, 19.45, CAT, ['Isla 40'], ['length', 'beam', 'draft', 'airDraft']],
    ['Fountaine Pajot Astrea 42', 12.58, 7.20, 1.25, 20.65, CAT, ['Astrea 42'], ['length', 'beam', 'draft', 'airDraft']],
    ['Fountaine Pajot Saona 47', 13.94, 7.70, 1.30, 23.00, CAT, ['Saona 47'], ['length', 'beam', 'draft', 'airDraft']],
    ['Leopard 40', 11.99, 6.72, 1.35, 19.45, CAT, [], ['length', 'beam', 'draft', 'airDraft']],
    ['Leopard 42', 12.67, 7.04, 1.40, 20.70, CAT, [], ['length', 'beam', 'draft', 'airDraft']],
    ['Leopard 45', 13.72, 7.36, 1.50, 21.34, CAT, [], ['length', 'beam', 'draft', 'airDraft']],
    ['Excess 12', 11.80, 6.73, 1.35, 18.27, CAT, [], []],
    ['Nautitech 40 Open', 11.98, 6.91, 1.35, 19.50, CAT, ['Nautitech 40'], ['airDraft']],
  ];
  // allgemeine Typen (Name übersetzt, typische Werte ohne Hersteller → generic); Wendewinkel null = unverändert lassen (Motorboote)
  const GENERIC = [
    ['dinghyCruiser', 7.0, 2.3, 1.0, 9.5, SAIL], ['sail25', 7.6, 2.6, 1.4, 11.0, SAIL], ['sail30', 9.2, 3.2, 1.7, 13.5, SAIL], ['sail35', 10.7, 3.6, 1.9, 15.5, SAIL], ['sail40', 12.2, 4.0, 2.0, 18.0, SAIL],
    ['sail45', 13.7, 4.4, 2.15, 20.0, SAIL], ['sail50', 15.2, 4.7, 2.3, 22.5, SAIL],
    ['cat40', 12.0, 6.8, 1.25, 20.0, CAT], ['cat45', 13.7, 7.5, 1.35, 22.0, CAT], ['cat50', 15.0, 8.0, 1.45, 24.0, CAT],
    ['motorSmall', 6.0, 2.3, 0.5, 2.0, null], ['motorPlaning', 9.0, 3.0, 0.9, 3.5, null], ['motorDisp', 12.0, 4.0, 1.2, 5.0, null],
    ['trawler', 13.0, 4.4, 1.3, 6.0, null], ['houseboat', 11.0, 3.8, 0.9, 3.0, null], ['penichette', 15.0, 5.0, 1.1, 3.5, null],
  ];
  const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
  const mk = (name, r, aliases, est, generic) => ({ name, length: r[1], beam: r[2], draft: r[3], airDraft: r[4], tackAngle: r[5], est: est || [], draftUp: r[8] || null, generic: !!generic, keys: [name, ...aliases].map(norm) });

  /** Alle Typen in der aktuellen Sprache: Modelle, danach allgemeine Typen */
  B.list = () => MODELS.map(r => mk(r[0], r, r[6], r[7])).concat(GENERIC.map(r => mk(TP.t('boatType.' + r[0]), r, [], [], true)));
  /** Typ zur Eingabe (Name oder Alias, Groß-/Kleinschreibung, Leer- und Satzzeichen egal) oder null */
  B.match = text => { const q = norm(text); return q ? B.list().find(b => b.keys.includes(q)) || null : null; };
  /** Bootsdaten mit den Werten des Typs (Name, Sicherheit unter dem Kiel und Küstenabstand bleiben) */
  B.apply = (boat, type) => {
    const out = { ...boat, length: type.length, beam: type.beam, draft: type.draft, airDraft: type.airDraft };
    if (type.tackAngle != null) out.tackAngle = type.tackAngle;
    return out;
  };
})(window.TP);
