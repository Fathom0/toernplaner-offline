#!/usr/bin/env python3
"""
Erzeugt den mitgelieferten Orte-Bestand (Häfen, Ankerplätze, Bojenfelder, Tankstellen, Schleusen)
aus OpenStreetMap-Rohdaten (Geofabrik-Extrakte, gefiltert mit osmium-tool) als JS-Kacheln unter data/places/.

Voraussetzungen: Python 3 (nur Standardbibliothek), osmium-tool, curl.

  python3 tools/build_places.py                         # weltweit (alle Geofabrik-Kontinente, ~85 GB Download)
  python3 tools/build_places.py --pbf croatia.pbf --partial   # lokale Datei(en) testen
  python3 tools/build_places.py --region europe/croatia --partial
  # verteilt (GitHub-Workflow): je Kontinent ein Teilergebnis, große Kontinente in Länderdateien
  python3 tools/build_places.py --region europe --split --save part-europe.json
  python3 tools/build_places.py --region europe --split --chunk 0/4 --save part-europe-0.json   # Teil 1 von 4
  python3 tools/build_places.py --merge part-*.json --complete

Ablauf je Region: Download → osmium tags-filter → osmium export (GeoJSON-Seq) → Auswahl wie die Overpass-Abfrage
in js/osm.js → Datei löschen. Danach werden die Kacheln geschrieben:

  data/places/index.js     window.TP_PLACES_META = {date, tile, cell, count, complete, tiles:{"45_10": n, …}}
  data/places/p_45_10.js   window.TP_PLACES_TILE("45_10", [["n123", lat, lng, {tags}], …])

Im selben Durchlauf: betonnte Fahrwasser, empfohlene Kurse und Leitlinien (seamark:type=fairway,
recommended_track, navigation_line) für das Routing (js/fairways.js):

  data/fairways/index.js   window.TP_FAIRWAYS_META = {date, tile, count, complete, tiles:{…}}
  data/fairways/f_45_10.js window.TP_FAIRWAYS_TILE("45_10", [["w123", "f"|"r"|"n", [[lat,lng], …]], …])

Kacheln: 5° × 5° (20 × 20 Zellen à 0,25° wie in js/osm.js), geladen per <script>, damit es auch über file:// geht.
Die Einordnung (Hafen/Anker/…) macht die App selbst (TP.osm.classify).
Läuft monatlich im GitHub-Workflow .github/workflows/places.yml.
"""
import argparse, datetime, json, math, os, re, shutil, subprocess, sys, tempfile, time

# Sammelregionen, die sich mit anderen Unterregionen überschneiden (beim --split überspringen)
COMPOSITE = {'alps', 'britain-and-ireland', 'dach', 'united-kingdom', 'sea'}
GEOFABRIK_INDEX = 'https://download.geofabrik.de/index-v1-nogeom.json'
REGIONS = ['africa', 'antarctica', 'asia', 'australia-oceania', 'central-america', 'europe', 'north-america', 'russia', 'south-america']
GEOFABRIK = 'https://download.geofabrik.de/{}-latest.osm.pbf'
TILE = 5            # Grad
CELL = 0.25         # wie js/osm.js

# Grobfilter für osmium (Feinauswahl in selected())
FILTERS = [
    'nwr/leisure=marina,anchorage,mooring',
    'nwr/seamark:type=harbour,anchorage,anchor_berth,mooring,lock_basin,lock_basin_part,gate',
    'nwr/harbour=yes', 'nwr/anchorage=yes', 'nwr/mooring=buoy',
    'nwr/waterway=fuel,lock_gate', 'nwr/amenity=fuel', 'nwr/seamark:small_craft_facility:category',
    'w/lock=yes',
    'wr/seamark:type=fairway,recommended_track,navigation_line',
]

# Tags, die für die App keine Rolle spielen → weglassen (hält den Bestand klein)
DROP_RE = re.compile(
    r'^(source|note|fixme|FIXME|created_by|check_date|survey|attribution|import|is_in|tiger:|gnis:|osak:|nhd:|'
    r'building|roof|height$|min_height|level|layer$|area$|old_name|alt_name|loc_name|short_name|official_name|'
    r'seamark:light|seamark:topmark|seamark:fog_signal|seamark:radar|seamark:buoy_|seamark:beacon_|seamark:daymark|'
    r'seamark:information|seamark:status$|seamark:reflectivity|seamark:radio|description:)'
)
KEEP_NAME_LANGS = {'de', 'en', 'hr', 'it', 'nl', 'fr', 'es'}


def log(*a):
    print(*a, file=sys.stderr, flush=True)


def selected(t, typ):
    """Entspricht der Overpass-Abfrage overpassQuery() in js/osm.js."""
    g = t.get
    st = g('seamark:type', '')
    return bool(
        g('leisure') in ('marina', 'anchorage', 'mooring')
        or st in ('harbour', 'anchorage', 'anchor_berth')
        or (g('harbour') == 'yes' and g('name'))
        or g('anchorage') == 'yes'
        or (st == 'mooring' and 'buoy' in g('seamark:mooring:category', ''))
        or g('mooring') == 'buoy'
        or g('waterway') in ('fuel', 'lock_gate')
        or (g('amenity') == 'fuel' and g('boat') == 'yes')
        or 'fuel_station' in g('seamark:small_craft_facility:category', '')
        or (typ == 'w' and g('lock') == 'yes' and g('waterway'))
        or st.startswith('lock_basin')
        or 'lock' in g('seamark:gate:category', '')
    )


def keep_tag(k):
    if DROP_RE.match(k):
        return False
    m = re.match(r'^name:([a-zA-Z_-]+)$', k)
    return not (m and m.group(1) not in KEEP_NAME_LANGS)


def bbox_centre(geom):
    """Mittelpunkt der Umgebungsbox (wie Overpass 'out center')."""
    s = w = math.inf
    n = e = -math.inf

    def walk(c):
        nonlocal s, w, n, e
        if c and isinstance(c[0], (int, float)):
            w, e, s, n = min(w, c[0]), max(e, c[0]), min(s, c[1]), max(n, c[1])
        else:
            for x in c:
                walk(x)
    walk(geom['coordinates'])
    return (s + n) / 2, (w + e) / 2


FW_TYPES = {'fairway': 'f', 'recommended_track': 'r', 'navigation_line': 'n'}
FW_TOL = 0.00015    # Vereinfachung (°, ~15 m)


def simplify(pts, tol=FW_TOL):
    """Douglas-Peucker (iterativ) auf [[lat,lng], …]"""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (ay, ax), (by, bx) = pts[i], pts[j]
        dx, dy = bx - ax, by - ay; L = math.hypot(dx, dy)
        best, bk = -1.0, -1
        for k in range(i + 1, j):
            py, px = pts[k]
            d = abs((px - ax) * dy - (py - ay) * dx) / L if L > 0 else math.hypot(px - ax, py - ay)
            if d > best:
                best, bk = d, k
        if best > tol:
            keep[bk] = True; stack += [(i, bk), (bk, j)]
    return [p for p, k in zip(pts, keep) if k]


def fairway_recs(key, code, geom):
    """GeoJSON-Geometrie → Datensätze [id, code, [[lat,lng], …]] (Flächen: Außenring)"""
    t, c = geom.get('type'), geom.get('coordinates') or []
    lines = []
    if t == 'LineString':
        lines = [c]
    elif t == 'MultiLineString':
        lines = c
    elif t == 'Polygon':
        lines = c[:1]
    elif t == 'MultiPolygon':
        lines = [poly[0] for poly in c if poly]
    out = []
    for n, ln in enumerate(lines):
        pts = simplify([[round(p[1], 5), round(p[0], 5)] for p in ln if len(p) >= 2])
        if len(pts) >= 2:
            out.append([key if len(lines) == 1 else f'{key}:{n}', code, pts])
    return out


def run(cmd):
    log('  $ ' + ' '.join(cmd))
    subprocess.run(cmd, check=True)


def process_pbf(pbf, work, out, fw=None):
    filt = os.path.join(work, 'filtered.osm.pbf')
    seq = os.path.join(work, 'filtered.geojsonseq')
    run(['osmium', 'tags-filter', '--overwrite', '-o', filt, pbf] + FILTERS)
    run(['osmium', 'export', '--overwrite', '-f', 'geojsonseq', '--add-unique-id=type_id',
         '--geometry-types=point,linestring,polygon', '-o', seq, filt])
    added = 0
    with open(seq, encoding='utf-8') as fh:
        for line in fh:
            line = line.strip('\x1e \n')
            if not line:
                continue
            f = json.loads(line)
            key = str(f.get('id') or '')
            if not re.match(r'^[nwr]\d+$', key) or key in out:
                continue
            tags = f.get('properties') or {}
            st = tags.get('seamark:type')
            if fw is not None and st in FW_TYPES and key[0] in 'wr':
                for r in fairway_recs(key, FW_TYPES[st], f['geometry']):
                    fw[r[0]] = r
                continue
            if not selected(tags, key[0]):
                continue
            lat, lng = bbox_centre(f['geometry'])
            if not (math.isfinite(lat) and math.isfinite(lng)):
                continue
            out[key] = [key, round(lat, 6), round(lng, 6), {k: v for k, v in tags.items() if keep_tag(k)}]
            added += 1
    for p in (filt, seq):
        if os.path.exists(p):
            os.remove(p)
    return added


def tile_key(lat, lng):
    per = int(TILE / CELL)
    ci, cj = math.floor(lat / CELL + 1e-9), math.floor(lng / CELL + 1e-9)
    return f'{(ci // per) * TILE}_{(cj // per) * TILE}'


def write(out, outdir, complete, source_date):
    os.makedirs(outdir, exist_ok=True)
    tiles = {}
    for key in sorted(out, key=lambda k: (k[0], int(k[1:]))):
        rec = out[key]
        tiles.setdefault(tile_key(rec[1], rec[2]), []).append(rec)
    for f in os.listdir(outdir):   # alte Kacheln entfernen
        if re.match(r'^p_-?\d+_-?\d+\.js$', f) and (complete or f[2:-3] in tiles) and f[2:-3] not in tiles:
            os.remove(os.path.join(outdir, f))
    for tk, recs in tiles.items():
        lines = [json.dumps(r, ensure_ascii=False, separators=(',', ':'), sort_keys=True) for r in recs]
        with open(os.path.join(outdir, f'p_{tk}.js'), 'w', encoding='utf-8') as fh:
            fh.write(f'window.TP_PLACES_TILE("{tk}",[\n' + ',\n'.join(lines) + '\n]);\n')
    # Namensindex für die Offline-Suche: je Kachel alle Namen, mit \n getrennt
    names = {}
    for tk, recs in sorted(tiles.items()):
        ns = sorted({v for r in recs for k, v in r[3].items() if k in ('name', 'lock_name', 'name:en', 'name:de') and v})
        if ns:
            names[tk] = '\n'.join(ns)
    with open(os.path.join(outdir, 'names.js'), 'w', encoding='utf-8') as fh:
        fh.write('window.TP_PLACES_NAMES=' + json.dumps(names, ensure_ascii=False, separators=(',', ':')) + ';\n')
    meta = {'date': source_date, 'tile': TILE, 'cell': CELL, 'count': len(out), 'complete': complete,
            'tiles': {k: len(v) for k, v in sorted(tiles.items())}}
    with open(os.path.join(outdir, 'index.js'), 'w', encoding='utf-8') as fh:
        fh.write('/* Erzeugt von tools/build_places.py – Daten © OpenStreetMap-Mitwirkende, ODbL 1.0 */\n')
        fh.write('window.TP_PLACES_META=' + json.dumps(meta, separators=(',', ':')) + ';\n')
    return meta


def write_fairways(fw, outdir, complete, source_date):
    """Fahrwasser-Kacheln: ein Objekt steht in jeder Kachel, die sein Rechteck berührt"""
    os.makedirs(outdir, exist_ok=True)
    tiles = {}
    for key in sorted(fw):
        rec = fw[key]
        lats = [p[0] for p in rec[2]]; lngs = [p[1] for p in rec[2]]
        for la in range(math.floor(min(lats) / TILE) * TILE, math.floor(max(lats) / TILE) * TILE + 1, TILE):
            for lo in range(math.floor(min(lngs) / TILE) * TILE, math.floor(max(lngs) / TILE) * TILE + 1, TILE):
                tiles.setdefault(f'{la}_{lo}', []).append(rec)
    for f in os.listdir(outdir):
        if re.match(r'^f_-?\d+_-?\d+\.js$', f) and (complete or f[2:-3] in tiles) and f[2:-3] not in tiles:
            os.remove(os.path.join(outdir, f))
    for tk, recs in tiles.items():
        lines = [json.dumps(r, separators=(',', ':')) for r in recs]
        with open(os.path.join(outdir, f'f_{tk}.js'), 'w', encoding='utf-8') as fh:
            fh.write(f'window.TP_FAIRWAYS_TILE("{tk}",[\n' + ',\n'.join(lines) + '\n]);\n')
    meta = {'date': source_date, 'tile': TILE, 'count': len(fw), 'complete': complete,
            'tiles': {k: len(v) for k, v in sorted(tiles.items())}}
    with open(os.path.join(outdir, 'index.js'), 'w', encoding='utf-8') as fh:
        fh.write('/* Erzeugt von tools/build_places.py – Daten © OpenStreetMap-Mitwirkende (OpenSeaMap), ODbL 1.0 */\n')
        fh.write('window.TP_FAIRWAYS_META=' + json.dumps(meta, separators=(',', ':')) + ';\n')
    return meta


def children(region):
    """Direkte Geofabrik-Unterregionen (ohne überlappende Sammelregionen) → Liste von Pfaden wie 'europe/germany'."""
    import urllib.request
    with urllib.request.urlopen(GEOFABRIK_INDEX, timeout=120) as r:
        idx = json.loads(r.read().decode('utf-8'))
    out = []
    for f in idx['features']:
        p = f['properties']
        if p.get('parent') == region.split('/')[-1] and p['id'] not in COMPOSITE and p.get('urls', {}).get('pbf'):
            url = p['urls']['pbf']
            out.append(url.split('download.geofabrik.de/', 1)[1].replace('-latest.osm.pbf', ''))
    return sorted(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--region', action='append', help='Geofabrik-Region, z. B. europe oder europe/croatia (mehrfach möglich)')
    ap.add_argument('--pbf', action='append', help='lokale .osm.pbf-Datei(en) statt Download')
    ap.add_argument('--partial', action='store_true', help='kein vollständiger Weltbestand (App lädt fehlende Gebiete weiter online)')
    ap.add_argument('--split', action='store_true', help='Regionen in ihre Geofabrik-Unterregionen zerlegen (kleinere Downloads)')
    ap.add_argument('--chunk', help='mit --split: nur Teil K von N der Unterregionen, z. B. 0/4 (große Kontinente auf mehrere Jobs verteilen)')
    ap.add_argument('--save', help='Teilergebnis als JSON speichern statt Kacheln zu schreiben')
    ap.add_argument('--merge', nargs='+', help='Teilergebnisse (JSON) zusammenführen und Kacheln schreiben')
    ap.add_argument('--complete', action='store_true', help='mit --merge: Ergebnis ist der vollständige Weltbestand')
    ap.add_argument('--work', help='Arbeitsverzeichnis für Downloads (Standard: temporär)')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'places'))
    ap.add_argument('--fw-out', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'fairways'))
    a = ap.parse_args()
    if a.merge:
        out, fw = {}, {}
        for f in a.merge:
            with open(f, encoding='utf-8') as fh:
                part = json.load(fh)
            if 'places' in part and isinstance(part.get('places'), dict):
                fw.update(part.get('fairways') or {}); part = part['places']
            out.update(part)
            log(f'{f}: {len(part)} Orte (gesamt {len(out)}), Fahrwasser gesamt {len(fw)}')
        date = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d')
        meta = write(out, os.path.abspath(a.out), a.complete, date)
        fmeta = write_fairways(fw, os.path.abspath(a.fw_out), a.complete, date)
        log(f'Fertig: {meta["count"]} Orte in {len(meta["tiles"])} Kacheln, {fmeta["count"]} Fahrwasser in {len(fmeta["tiles"])} Kacheln')
        return
    if not shutil.which('osmium'):
        sys.exit('osmium-tool fehlt (brew install osmium-tool / apt install osmium-tool)')
    work = a.work or tempfile.mkdtemp(prefix='places-')
    os.makedirs(work, exist_ok=True)
    out, fw, t0 = {}, {}, time.time()
    regions = a.region or ([] if a.pbf else REGIONS)
    if a.split:
        regions = [c for r in regions for c in (children(r) or [r])]
        if a.chunk:
            k, n = (int(x) for x in a.chunk.split('/'))
            regions = regions[k::n]   # verschränkt, damit große Länder sich verteilen
        log(f'{len(regions)} Unterregionen: {" ".join(regions)}')
    sources = [('pbf', p) for p in (a.pbf or [])] + [('region', r) for r in regions]
    for kind, src in sources:
        t1 = time.time()
        if kind == 'pbf':
            pbf = src
        else:
            pbf = os.path.join(work, src.replace('/', '_') + '.osm.pbf')
            run(['curl', '-fsSL', '--retry', '5', '--retry-delay', '30', '-o', pbf, GEOFABRIK.format(src)])
        n = process_pbf(pbf, work, out, fw)
        if kind == 'region':
            os.remove(pbf)
        log(f'{src}: {n} Orte, {(time.time() - t1) / 60:.1f} min (gesamt {len(out)}, Fahrwasser {len(fw)})')
    if a.save:
        with open(a.save, 'w', encoding='utf-8') as fh:
            json.dump({'places': out, 'fairways': fw}, fh, ensure_ascii=False, separators=(',', ':'))
        log(f'Teilergebnis {a.save}: {len(out)} Orte, {(time.time() - t0) / 60:.1f} min')
        return
    date = datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d')
    complete = not a.partial and not a.pbf and not a.region
    meta = write(out, os.path.abspath(a.out), complete, date)
    fmeta = write_fairways(fw, os.path.abspath(a.fw_out), complete, date)
    log(f'Fertig: {meta["count"]} Orte in {len(meta["tiles"])} Kacheln, {fmeta["count"]} Fahrwasser, {(time.time() - t0) / 60:.1f} min')


if __name__ == '__main__':
    main()
