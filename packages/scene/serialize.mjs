// IR <-> files: <name>.json (everything but vertex data) + <name>.bin
// (little-endian typed arrays). Geometry attributes become
// { itemSize, type, byteOffset, length } records pointing into the .bin.

export function serialize(ir) {
  const chunks = [];
  let offset = 0;
  const put = (ta) => {
    const pad = (4 - (offset % 4)) % 4;
    if (pad) { chunks.push(new Uint8Array(pad)); offset += pad; }
    const bytes = new Uint8Array(ta.buffer, ta.byteOffset, ta.byteLength);
    chunks.push(bytes);
    const rec = { type: ta.constructor.name, byteOffset: offset, length: ta.length };
    offset += bytes.byteLength;
    return rec;
  };
  const geometries = {};
  for (const [id, g] of Object.entries(ir.geometries)) {
    const attributes = {};
    for (const [k, a] of Object.entries(g.attributes)) attributes[k] = { itemSize: a.itemSize, ...put(a.array) };
    geometries[id] = { ...g, attributes, index: put(g.index) };
  }
  const textures = {};
  for (const [id, t] of Object.entries(ir.textures || {})) textures[id] = { ...t, data: put(t.data) };
  const json = JSON.stringify({ ...ir, geometries, textures }, null, 1);
  const bin = new Uint8Array(offset);
  let o = 0;
  for (const c of chunks) { bin.set(c, o); o += c.byteLength; }
  return { json, bin };
}

const TYPES = { Float32Array, Uint32Array, Uint16Array, Int16Array, Int8Array, Uint8Array };
export function deserialize(json, bin) {
  const ir = typeof json === 'string' ? JSON.parse(json) : json;
  const buf = bin.buffer ? bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) : bin;
  const get = (r) => new TYPES[r.type](buf, r.byteOffset, r.length);
  for (const g of Object.values(ir.geometries)) {
    for (const a of Object.values(g.attributes)) { a.array = get(a); delete a.type; delete a.byteOffset; delete a.length; }
    g.index = get(g.index);
  }
  for (const t of Object.values(ir.textures || {})) t.data = get(t.data);
  return ir;
}
