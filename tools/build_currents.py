#!/usr/bin/env python3
"""
Erzeugt data/climate/currents.js: mittlere Oberflächenströmung je Monat weltweit für das Klimarouting
(Golfstrom, Kanarenstrom, Nord-/Südäquatorialstrom, Agulhas …).

Quelle: NCEP GODAS (Global Ocean Data Assimilation System), Monatsmittel u/v der Strömung in 5 m Tiefe,
Raster 1° × 1/3°, NOAA PSL – über OPeNDAP (ASCII), nur Python-Standardbibliothek. Gemittelt über YEARS,
ausgedünnt auf 1° × 1°.
Daten: NOAA PSL, Boulder, Colorado, USA, https://psl.noaa.gov – frei nutzbar (public domain, Quellenangabe erbeten).

  python3 tools/build_currents.py

Format (window.TP_CLIMATE_CURRENT):
  lat0, dlat, nlat (Süd→Nord), lon0, dlon, nlon,
  u, v: Int8 base64, Wert·20 (m/s), Land/keine Daten = 0. Reihenfolge [Monat 0–11][lat][lon].
Klimamittel – ändert sich praktisch nicht; einmal erzeugen und committen.
"""
import base64, json, os, re, sys, urllib.request

BASE = 'https://psl.noaa.gov/thredds/dodsC/Datasets/godas/{}.{}.nc.ascii?{}'
UA = 'toernplaner-climate-builder/1.0'
YEARS = range(2016, 2026)
LAT_STRIDE = 3          # 1/3° → 1°
SCALE = 20              # 0,05 m/s Auflösung
MISSING = -9.0e30


def get(var, year, sel):
    req = urllib.request.Request(BASE.format(var, year, sel), headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=600) as r:
        return r.read().decode('utf-8')


def floats(text):
    return [float(x) for x in re.findall(r'-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?', text)]


def grid(var, year, nlat, nlon):
    txt = get(var, year, f'{var}[0:11][0:0][0:{LAT_STRIDE}:417][0:1:359]')
    out = []
    for line in txt.splitlines():
        m = re.match(r'^\[(\d+)\]\[(\d+)\]\[(\d+)\],\s*(.*)$', line.strip())
        if m:
            out.extend(floats(m.group(4)))
    if len(out) != 12 * nlat * nlon:
        sys.exit(f'{var} {year}: unerwartete Anzahl Werte {len(out)}')
    return out


def main():
    y0 = YEARS[0]
    axis = lambda sel: floats(get('ucur', y0, sel).split('-' * 20, 1)[1].split('\n', 2)[2])
    lat, lon = axis(f'lat[0:{LAT_STRIDE}:417]'), axis('lon[0:1:359]')
    nlat, nlon = len(lat), len(lon)
    assert nlon == 360 and abs(lon[1] - lon[0] - 1) < 1e-4, (nlat, nlon)
    n = 12 * nlat * nlon
    acc = {'ucur': [0.0] * n, 'vcur': [0.0] * n}
    cnt = {'ucur': [0] * n, 'vcur': [0] * n}
    for var in ('ucur', 'vcur'):
        for y in YEARS:
            vals = grid(var, y, nlat, nlon)
            a, c = acc[var], cnt[var]
            for i, x in enumerate(vals):
                if x > MISSING and abs(x) < 50:
                    a[i] += x; c[i] += 1
            print(var, y, 'ok', file=sys.stderr)
    mean = {k: [acc[k][i] / cnt[k][i] if cnt[k][i] else 0.0 for i in range(n)] for k in acc}
    i8 = lambda vals: bytes((max(-127, min(127, round(x * SCALE))) & 0xFF) for x in vals)
    data = {
        'src': f'NCEP GODAS, ocean current 5 m, monthly mean {YEARS[0]}-{YEARS[-1]} (NOAA PSL)',
        'lat0': round(lat[0], 3), 'dlat': round((lat[-1] - lat[0]) / (nlat - 1), 5), 'nlat': nlat,
        'lon0': round(lon[0], 3), 'dlon': 1, 'nlon': nlon, 'scale': SCALE,
        'u': base64.b64encode(i8(mean['ucur'])).decode(), 'v': base64.b64encode(i8(mean['vcur'])).decode(),
    }
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'climate', 'currents.js')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write(f'/* Erzeugt von tools/build_currents.py – NCEP GODAS (NOAA PSL, https://psl.noaa.gov), Monatsmittel {YEARS[0]}–{YEARS[-1]} */\n')
        fh.write('window.TP_CLIMATE_CURRENT=' + json.dumps(data, separators=(',', ':')) + ';\n')
    print(f'{out}: {os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    main()
