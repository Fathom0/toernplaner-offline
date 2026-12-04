#!/usr/bin/env python3
"""
Erzeugt data/climate/wind.js: mittlerer Wind je Monat (Klimanormal 1991–2020) weltweit für das Klima-/Passatrouting.

Quelle: NCEP/NCAR Reanalysis 1, Monthly Long Term Means, 10 m Wind (u, v, skalare Geschwindigkeit),
Gauß-Raster T62 (94 × 192, ~1,9°), NOAA PSL – über OPeNDAP (ASCII), nur Python-Standardbibliothek.
Daten: NOAA PSL, Boulder, Colorado, USA, https://psl.noaa.gov – frei nutzbar (public domain, Quellenangabe erbeten).

  python3 tools/build_climate.py

Format (window.TP_CLIMATE_WIND):
  lat[94] (Nord→Süd), lon0 0, dlon 1.875, nlat, nlon,
  u, v: Int8 base64, Wert·4 (m/s) – vektorielles Mittel (Richtung, Beständigkeit)
  s:    Uint8 base64, Wert·10 (m/s) – skalares Mittel (typische Windstärke)
  Reihenfolge [Monat 0–11][lat][lon].
Die Daten ändern sich nicht (Klimanormal) – einmal erzeugen und committen.
"""
import base64, json, os, re, sys, urllib.request

BASE = 'https://psl.noaa.gov/thredds/dodsC/Datasets/ncep.reanalysis/Monthlies/surface_gauss/{}.10m.mon.ltm.1991-2020.nc.ascii?{}'
UA = 'toernplaner-climate-builder/1.0'


def get(var, sel):
    req = urllib.request.Request(BASE.format(var, sel), headers={'User-Agent': UA})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read().decode('utf-8')


def floats(text):
    return [float(x) for x in re.findall(r'-?\d+(?:\.\d+)?(?:[eE][-+]?\d+)?', text)]


def grid(var):
    """[12][94][192] als flache Liste (Monat, Breite, Länge)."""
    txt = get(var, var + '.' + var)
    out = []
    # Zeilen der Form "[m][j], v0, v1, …" (Index-Präfix entfernen)
    for line in txt.splitlines():
        m = re.match(r'^\[(\d+)\]\[(\d+)\],\s*(.*)$', line.strip())
        if m:
            vals = floats(m.group(3))
            out.extend(vals)
    if len(out) != 12 * 94 * 192:
        sys.exit(f'{var}: unerwartete Anzahl Werte {len(out)}')
    return out


def main():
    lat_txt = get('uwnd', 'lat')
    lat = floats(lat_txt.split('lat[94]', 1)[1])[:94]
    lon = floats(get('uwnd', 'lon').split('lon[192]', 1)[1])[:192]
    assert len(lat) == 94 and len(lon) == 192 and abs(lon[1] - lon[0] - 1.875) < 1e-6, (len(lat), len(lon))
    u, v, s = grid('uwnd'), grid('vwnd'), grid('wspd')
    i8 = lambda vals, k: bytes((max(-127, min(127, round(x * k))) & 0xFF) for x in vals)
    u8 = lambda vals, k: bytes(max(0, min(255, round(x * k))) for x in vals)
    data = {
        'src': 'NCEP/NCAR Reanalysis 1, 10 m wind, monthly long term mean 1991-2020 (NOAA PSL)',
        'lat': [round(x, 4) for x in lat], 'lon0': lon[0], 'dlon': 1.875, 'nlat': 94, 'nlon': 192,
        'uvScale': 4, 'sScale': 10,
        'u': base64.b64encode(i8(u, 4)).decode(), 'v': base64.b64encode(i8(v, 4)).decode(), 's': base64.b64encode(u8(s, 10)).decode(),
    }
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'climate', 'wind.js')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'w', encoding='utf-8') as fh:
        fh.write('/* Erzeugt von tools/build_climate.py – NCEP/NCAR Reanalysis 1 (NOAA PSL, https://psl.noaa.gov), Monatsmittel 1991–2020 */\n')
        fh.write('window.TP_CLIMATE_WIND=' + json.dumps(data, separators=(',', ':')) + ';\n')
    print(f'{out}: {os.path.getsize(out) // 1024} KB')


if __name__ == '__main__':
    main()
