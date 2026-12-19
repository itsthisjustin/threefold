// glTF/GLB input normalisation: validate a model file —
// units, handedness, origin, pivot, bounds, normals, back faces, material
// slots, texture dependencies, complexity, hierarchy, anchors, collision fit —
// and write a normalised copy (uniform scale + pivot) without touching the
// immutable original. The original is never modified; the copy carries a
// wrapper node with the normalising transform, so meshes, materials and
// textures stay byte-identical.
//
//   threefold normalize assets/radio.glb --width 0.28 --pivot bottom-center

import * as THREE from 'three';

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

/** Split a GLB into its JSON and BIN chunks. Throws on anything else. */
export function splitGLB(buf) {
  const b = Buffer.from(buf);
  if (b.length < 12 || b.readUInt32LE(0) !== GLB_MAGIC) throw new Error('not a GLB file (missing "glTF" magic)');
  const version = b.readUInt32LE(4);
  if (version !== 2) throw new Error(`GLB version ${version}: only version 2 is supported`);
  const total = b.readUInt32LE(8);
  if (total > b.length) throw new Error(`GLB truncated: header says ${total} bytes, file has ${b.length}`);
  const chunks = [];
  let off = 12;
  while (off + 8 <= b.length) {
    const len = b.readUInt32LE(off), type = b.readUInt32LE(off + 4);
    if (off + 8 + len > b.length) throw new Error(`GLB chunk 0x${type.toString(16)} runs past the end of the file`);
    chunks.push({ type, data: b.subarray(off + 8, off + 8 + len) });
    off += 8 + len + ((4 - (len % 4)) % 4);
  }
  const jsonChunk = chunks.find((c) => c.type === JSON_CHUNK);
  if (!jsonChunk) throw new Error('GLB has no JSON chunk');
  const binChunk = chunks.find((c) => c.type === BIN_CHUNK);
  let json;
  try { json = JSON.parse(jsonChunk.data.toString('utf8')); } catch (e) { throw new Error(`GLB JSON chunk is not valid JSON: ${e.message}`); }
  return { json, bin: binChunk ? Buffer.from(binChunk.data) : null };
}

/** JSON (+ optional BIN) back to a GLB, padded per the spec. */
export function packGLB(json, bin) {
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  let binBuf = bin && bin.length ? Buffer.from(bin) : null;
  if (binBuf) binBuf = Buffer.concat([binBuf, Buffer.alloc((4 - (binBuf.length % 4)) % 4, 0)]);
  const chunk = (type, d) => {
    const h = Buffer.alloc(8); h.writeUInt32LE(d.length, 0); h.writeUInt32LE(type, 4);
    return Buffer.concat([h, d]);
  };
  const parts = [chunk(JSON_CHUNK, js)];
  if (binBuf) parts.push(chunk(BIN_CHUNK, binBuf));
  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0); header.writeUInt32LE(2, 4); header.writeUInt32LE(12 + body.length, 8);
  return Buffer.concat([header, body]);
}

const PIVOTS = ['origin', 'center', 'bottom-center', 'top-center'];

/**
 * Analyse a parsed glTF against the validation list. `scene` is the same file
 * loaded through Three.js (GLTFLoader), used for world-space bounds.
 */
export function analyzeGLB(json, scene) {
  const warnings = [];
  const nodes = json.nodes || [];
  const meshes = json.meshes || [];
  const materials = json.materials || [];
  const images = json.images || [];
  const skins = json.skins || [];
  const animations = json.animations || [];

  let triangles = 0, vertices = 0, morphs = 0, missingNormals = 0;
  for (const m of meshes) {
    for (const p of m.primitives || []) {
      const attrs = p.attributes || {};
      if (!attrs.NORMAL) missingNormals++;
      if (attrs.POSITION !== undefined) {
        const acc = json.accessors?.[attrs.POSITION];
        if (acc) vertices += acc.count;
      }
      const idx = p.indices !== undefined ? json.accessors?.[p.indices] : null;
      triangles += idx ? idx.count / 3 : (json.accessors?.[attrs.POSITION]?.count || 0) / 3;
      if (p.targets) morphs += p.targets.length;
    }
  }
  // degenerate (zero-area) triangles need positions; sample cheaply via the
  // accessor's byte stride — exact check happens at compile, here we report
  // what the file itself declares.

  let depth = 0, named = 0, mirrored = 0, unreachable = 0;
  const walk = (node, d) => {
    depth = Math.max(depth, d);
    if (node.name) named++;
    if (node.matrix) {
      // column-major; mirror if the linear part has negative determinant
      const m = new THREE.Matrix4().fromArray(node.matrix);
      if (m.determinant() < 0) mirrored++;
    } else if (node.scale && (node.scale[0] * node.scale[1] * node.scale[2]) < 0) mirrored++;
    for (const c of node.children || []) walk(json.nodes[c], d + 1);
  };
  const roots = json.scenes?.[json.scene || 0]?.nodes || [];
  const seen = new Set();
  const collect = (i) => { if (seen.has(i)) return; seen.add(i); for (const c of nodes[i]?.children || []) collect(c); };
  for (const i of roots) { collect(i); walk(nodes[i], 1); }
  unreachable = nodes.length - seen.size;

  const box = new THREE.Box3().setFromObject(scene);
  const size = box.getSize(new THREE.Vector3());
  const center = box.getCenter(new THREE.Vector3());

  const doubleSided = materials.filter((m) => m.doubleSided).length;
  const blend = materials.filter((m) => m.alphaMode === 'BLEND').length;
  const imageKinds = {};
  for (const im of images) {
    const mime = im.mimeType || (im.uri && /data:([^;,]+)/.exec(im.uri)?.[1]) || (/\.(png|jpe?g|webp|ktx2|basis)/i.exec(im.uri || '')?.[0] ?? 'unknown');
    imageKinds[mime] = (imageKinds[mime] || 0) + 1;
  }
  const external = images.filter((im) => im.uri && !im.uri.startsWith('data:')).length;

  const maxDim = Math.max(size.x, size.y, size.z);
  const units = maxDim > 100 ? `probably not meters (largest dimension ${maxDim.toFixed(1)}; a 1 m object exported as 100 units reads as centimetres)`
    : maxDim < 0.005 ? `probably not meters (largest dimension ${maxDim.toFixed(4)}; millimetres?)` : 'meters (plausible)';
  if (maxDim > 100 || maxDim < 0.005) warnings.push(`units: ${units}`);
  if (mirrored) warnings.push(`${mirrored} node(s) have a negative-determinant transform (mirrored; winding flips)`);
  if (unreachable) warnings.push(`${unreachable} node(s) are not reachable from the scene root and will not render`);
  if (missingNormals) warnings.push(`${missingNormals} primitive(s) have no NORMAL attribute`);
  const badImages = Object.entries(imageKinds).filter(([k]) => !/^(image\/png|image\/jpeg|image\/jpg)$/.test(k));
  if (badImages.length) warnings.push(`texture dependencies: ${badImages.map(([k, n]) => `${n} ${k}`).join(', ')} — Node decodes only PNG and JPEG; WebP/KTX2 fail at compile`);

  return {
    generator: json.asset?.generator || 'unknown',
    version: json.asset?.version,
    stats: {
      nodes: nodes.length, maxDepth: depth, meshes: meshes.length, skinnedMeshes: skins.length,
      triangles: Math.round(triangles), vertices, materials: materials.length, morphTargets: morphs,
      animations: animations.length, namedNodes: named, mirrored, doubleSided, blendMaterials: blend,
      images: images.length, externalImages: external,
    },
    bounds: {
      min: box.min.toArray().map((v) => +v.toFixed(4)),
      max: box.max.toArray().map((v) => +v.toFixed(4)),
      size: size.toArray().map((v) => +v.toFixed(4)),
      center: center.toArray().map((v) => +v.toFixed(4)),
    },
    units,
    collisionFit: `a single box of ${size.x.toFixed(2)} x ${size.y.toFixed(2)} x ${size.z.toFixed(2)} m covers the bounds; convex decomposition or per-part bodies come from the source's collision metadata`,
    anchors: named ? `${named} named node(s) can carry ids/anchors` : 'no named nodes',
    unreachable,
    warnings,
  };
}

/**
 * Normalised copy: a wrapper node with the uniform scale and pivot
 * translation. The original bytes are untouched; meshes/materials/textures
 * stay identical.
 */
export function normalizeGLB(json, bin, { width, pivot = 'bottom-center' }, bounds) {
  if (!PIVOTS.includes(pivot)) throw new Error(`unknown pivot '${pivot}'; known: ${PIVOTS.join(', ')}`);
  const [min, max, center] = [new THREE.Vector3().fromArray(bounds.min), new THREE.Vector3().fromArray(bounds.max), new THREE.Vector3().fromArray(bounds.center)];
  const size = max.clone().sub(min);
  let scale = 1;
  if (width !== undefined) {
    if (!(width > 0)) throw new Error(`--width must be positive, got ${width}`);
    scale = width / Math.max(size.x, size.z);
  }
  const P = {
    origin: new THREE.Vector3(0, 0, 0),
    center: center.clone(),
    'bottom-center': new THREE.Vector3(center.x, min.y, center.z),
    'top-center': new THREE.Vector3(center.x, max.y, center.z),
  }[pivot];
  const t = P.clone().multiplyScalar(-scale);
  const m = new THREE.Matrix4().makeTranslation(t.x, t.y, t.z).scale(new THREE.Vector3(scale, scale, scale));
  const wrapper = { name: 'threefold-normalized', matrix: m.toArray(), children: [...(json.scenes?.[json.scene || 0]?.nodes || [])] };
  const out = JSON.parse(JSON.stringify(json));
  const idx = (out.nodes || (out.nodes = [])).length;
  out.nodes.push(wrapper);
  for (const s of out.scenes || []) s.nodes = [idx];
  return { buffer: packGLB(out, bin), scale, pivot, translation: t.toArray(), wrapperIndex: idx };
}