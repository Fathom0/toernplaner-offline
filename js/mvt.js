/* Törnplaner – minimaler Decoder für Mapbox-Vektorkacheln (Protobuf, MVT 2.x).
 * TP.mvt.decode(arrayBuffer, {layers?: ['water', …]}) →
 *   { [layerName]: { extent, features: [{ type: 1|2|3, properties: {…}, geometry: [[[x,y],…],…] }] } }
 * type 1 = Punkt (jede Teilgeometrie ein Punkt), 2 = Linie, 3 = Polygon (Ringe, geschlossen; Außenring + Löcher).
 * Koordinaten in Kachel-Einheiten (0…extent, Puffer kann darüber hinausgehen).
 */
'use strict';
(function (TP) {
  /** Protobuf-Leser */
  function Reader(buf) {
    this.b = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    this.p = 0;
  }
  Reader.prototype.varint = function () {
    const b = this.b; let res = 0, mul = 1, byte;
    do {
      if (this.p >= b.length) throw new Error('MVT: unerwartetes Ende');
      byte = b[this.p++];
      res += (byte & 0x7f) * mul; mul *= 128;
    } while (byte & 0x80);
    return res;                                  // bis 2^53 exakt
  };
  /** signed int64 als Zweierkomplement (negativ → 10 Byte) */
  Reader.prototype.int64 = function () {
    const b = this.b; let lo = 0, hi = 0, sh = 0, byte;
    do {
      byte = b[this.p++];
      if (sh < 28) lo |= (byte & 0x7f) << sh;
      else if (sh === 28) { lo |= (byte & 0x0f) << 28; hi |= (byte & 0x7f) >> 4; }
      else hi |= (byte & 0x7f) << (sh - 32);
      sh += 7;
    } while (byte & 0x80 && sh < 70);
    if (hi & 0x80000000) return -((~hi >>> 0) * 4294967296 + (~lo >>> 0) + 1);
    return (hi >>> 0) * 4294967296 + (lo >>> 0);
  };
  Reader.prototype.sint = function () { const v = this.varint(); return v % 2 === 1 ? -(v + 1) / 2 : v / 2; };
  Reader.prototype.bytes = function () { const n = this.varint(); const s = this.p; this.p += n; return this.b.subarray(s, this.p); };
  Reader.prototype.skip = function (wt) {
    if (wt === 0) this.varint();
    else if (wt === 1) this.p += 8;
    else if (wt === 2) { const n = this.varint(); this.p += n; }
    else if (wt === 5) this.p += 4;
    else throw new Error('MVT: unbekannter Wire-Typ ' + wt);
  };
  const td = typeof TextDecoder !== 'undefined' ? new TextDecoder('utf-8') : null;
  const str = u8 => td ? td.decode(u8) : String.fromCharCode.apply(null, u8);
  const f32 = u8 => new DataView(u8.buffer, u8.byteOffset, 4).getFloat32(0, true);
  const f64 = u8 => new DataView(u8.buffer, u8.byteOffset, 8).getFloat64(0, true);

  function readValue(r) {
    const end = r.varint() + r.p; let v = null;
    while (r.p < end) {
      const tag = r.varint(), f = tag >> 3, wt = tag & 7;
      if (f === 1) v = str(r.bytes());
      else if (f === 2) { v = f32(r.b.subarray(r.p, r.p + 4)); r.p += 4; }
      else if (f === 3) { v = f64(r.b.subarray(r.p, r.p + 8)); r.p += 8; }
      else if (f === 4) v = r.int64();
      else if (f === 5) v = r.varint();
      else if (f === 6) v = r.sint();
      else if (f === 7) v = !!r.varint();
      else r.skip(wt);
    }
    r.p = end; return v;
  }

  function packed(r) { const end = r.varint() + r.p; const out = []; while (r.p < end) out.push(r.varint()); return out; }

  /** Geometrie-Befehle → Liste von Teilgeometrien */
  function geometry(cmds, type) {
    const parts = []; let cur = null, x = 0, y = 0, i = 0;
    while (i < cmds.length) {
      const ci = cmds[i++], id = ci & 7, cnt = ci >> 3;
      if (id === 1 || id === 2) {
        for (let k = 0; k < cnt; k++) {
          const dx = cmds[i++], dy = cmds[i++];
          x += (dx >>> 1) ^ -(dx & 1); y += (dy >>> 1) ^ -(dy & 1);
          if (id === 1) { if (cur && (type !== 1)) parts.push(cur); if (type === 1) parts.push([[x, y]]); else cur = [[x, y]]; }
          else if (cur) cur.push([x, y]);
        }
      } else if (id === 7) { if (cur && cur.length) cur.push([cur[0][0], cur[0][1]]); }
      else break;
    }
    if (cur && type !== 1) parts.push(cur);
    return parts;
  }

  function readFeature(r, keys, vals) {
    const end = r.varint() + r.p; let type = 0, tags = [], cmds = [];
    while (r.p < end) {
      const tag = r.varint(), f = tag >> 3, wt = tag & 7;
      if (f === 2 && wt === 2) tags = packed(r);
      else if (f === 3) type = r.varint();
      else if (f === 4 && wt === 2) cmds = packed(r);
      else r.skip(wt);
    }
    r.p = end;
    const properties = {};
    for (let i = 0; i + 1 < tags.length; i += 2) properties[keys[tags[i]]] = vals[tags[i + 1]];
    return { type, properties, geometry: geometry(cmds, type) };
  }

  function readLayer(r, want) {
    const end = r.varint() + r.p;
    // Erst Kopf (Name, Schlüssel, Werte, extent) lesen, Feature-Positionen merken
    let name = '', extent = 4096; const keys = [], vals = [], fpos = [];
    while (r.p < end) {
      const tag = r.varint(), f = tag >> 3, wt = tag & 7;
      if (f === 1) { name = str(r.bytes()); if (want && !want.includes(name)) { r.p = end; return null; } }
      else if (f === 2 && wt === 2) { fpos.push(r.p); r.skip(2); }
      else if (f === 3) keys.push(str(r.bytes()));
      else if (f === 4) vals.push(readValue(r));
      else if (f === 5) extent = r.varint();
      else r.skip(wt);
    }
    r.p = end;
    if (want && !want.includes(name)) return null;
    const save = r.p, features = [];
    for (const p of fpos) { r.p = p; features.push(readFeature(r, keys, vals)); }
    r.p = save;
    return { name, extent, features };
  }

  function decode(buf, opts = {}) {
    const r = new Reader(buf), out = {};
    const want = opts.layers || null;
    while (r.p < r.b.length) {
      const tag = r.varint(), f = tag >> 3, wt = tag & 7;
      if (f === 3 && wt === 2) { const l = readLayer(r, want); if (l) out[l.name] = { extent: l.extent, features: l.features }; }
      else r.skip(wt);
    }
    return out;
  }

  /** Nur die gewünschten Layer behalten (Bytes werden unverändert kopiert, keine Neukodierung) → ArrayBuffer */
  function filterLayers(buf, names) {
    const r = new Reader(buf), parts = []; let total = 0;
    while (r.p < r.b.length) {
      const start = r.p, tag = r.varint(), f = tag >> 3, wt = tag & 7;
      if (f === 3 && wt === 2) {
        const len = r.varint(), body = r.p, end = body + len;
        // Name des Layers suchen (Feld 1)
        let name = null; r.p = body;
        while (r.p < end) {
          const t2 = r.varint();
          if ((t2 >> 3) === 1 && (t2 & 7) === 2) { name = str(r.bytes()); break; }
          r.skip(t2 & 7);
        }
        r.p = end;
        if (names.includes(name)) { parts.push(r.b.subarray(start, end)); total += end - start; }
      } else r.skip(wt);
    }
    const out = new Uint8Array(total); let o = 0;
    for (const p of parts) { out.set(p, o); o += p.length; }
    return out.buffer;
  }

  TP.mvt = { decode, filterLayers, _Reader: Reader };
})(window.TP = window.TP || {});
