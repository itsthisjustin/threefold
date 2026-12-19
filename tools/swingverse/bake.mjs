// Bake Swingverse's Manhattan (github.com/earthtojake/swingverse, MIT) for scenes/swingverse_city.js.
//
//   git clone https://github.com/earthtojake/swingverse <dir>      (tested at 9642bc5d)
//   node tools/swingverse/bake.mjs <dir> [--eye x,y,z --target x,y,z --time s]
//
// Runs his own code in Node: makeStage() (camera, shared uniforms, materials), island() (the
// tiles, streamed and built by his workers from his NYC Open Data files in data/), then his
// per-frame ticks from the chosen camera, so the uniforms they drive (tone, mist, ...) have his
// values. Writes what is in view to .cache/swingverse/city/ (git-ignored): geometry (the
// triangles in view in world space; instanced meshes as their instances in view; geometry his
// shaders index by gl_VertexID whole), each ShaderMaterial's GLSL, defines, state and uniform
// values, and the textures. His sun shadow maps are passes of his own, not baked: sunlit()
// becomes full sun, which is what his shaders compute while the maps are inactive.
import './register.mjs';
import path from 'node:path';
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
if (!args[0] || args[0].startsWith('--')) { console.error('usage: node tools/swingverse/bake.mjs <swingverse checkout> [--eye x,y,z --target x,y,z --time s]'); process.exit(2); }
process.env.SWINGVERSE = path.resolve(args[0]);
await import('./env.mjs');
import * as T from 'three';
const SV = process.env.SWINGVERSE;
const gl = new Proxy({}, { get: (t, k) => (k === 'getParameter' ? () => 4096 : k === 'getExtension' ? () => null : typeof k === 'string' && /^[A-Z_0-9]+$/.test(k) ? 0 : () => 0) });
// A renderer that draws nothing and records what his code asks it to draw: every render(scene,
// camera) with the target, the clears before it and, for a full-screen quad, its material's
// uniform values at that moment. Running his own frame through it gives his passes as data.
const W = 1280, H = 720;
const calls = [];
const state = { target: null, clearColor: new T.Color(0, 0, 0), clearAlpha: 1, clears: [] };
const snapshot = (v) => (v?.isTexture || v == null || typeof v !== 'object' ? v : Array.isArray(v) ? v.map(snapshot) : v.clone ? v.clone() : v);
const base = {
  domElement: { width: W, height: H, addEventListener() {}, style: {} },
  info: { autoReset: true, render: {}, memory: {}, programs: [], reset() {} },
  capabilities: { reversedDepthBuffer: false, isWebGL2: true, maxTextureSize: 8192, maxSamples: 4, getMaxAnisotropy: () => 4 },
  state: { buffers: { depth: { setReversed() {}, setClear() {} } } },
  getContext: () => gl, getPixelRatio: () => 1, setPixelRatio() {}, setSize() {}, getSize: (v) => v.set(W, H),
  getDrawingBufferSize: (v) => v.set(W, H),
  extensions: { has: (n) => n === 'EXT_color_buffer_float', get: () => null }, properties: { get: () => ({}) },
  autoClear: true,
  getRenderTarget: () => state.target,
  setRenderTarget: (t) => { state.target = t ?? null; },
  getActiveCubeFace: () => 0, getActiveMipmapLevel: () => 0,
  setClearColor: (c, a) => { state.clearColor.set(c); if (a !== undefined) state.clearAlpha = a; },
  getClearColor: (c) => c.copy(state.clearColor), getClearAlpha: () => state.clearAlpha,
  clear: (color = true, depth = true) => { state.clears.push({ color, depth }); },
  clearDepth: () => { state.clears.push({ color: false, depth: true }); },
  clearColor: () => { state.clears.push({ color: true, depth: false }); },
  compile: () => {}, compileAsync: async () => {},
  render(scene, camera) {
    camera.updateMatrixWorld?.();
    const t = state.target;
    const clears = base.autoClear ? [{ color: true, depth: true }] : state.clears;
    calls.push({ scene, target: t, depthTexture: t?.depthTexture ?? null, textures: t?.textures?.slice(),
      clear: { color: clears.some((c) => c.color), depth: clears.some((c) => c.depth), value: [...state.clearColor.toArray(), state.clearAlpha] },
      view: camera.matrixWorldInverse.toArray(), projection: camera.projectionMatrix.toArray(), camera,
      material: scene.isMesh ? scene.material : null,
      uniforms: scene.isMesh && scene.material?.uniforms ? Object.fromEntries(Object.entries(scene.material.uniforms).map(([k, u]) => [k, snapshot(u.value)])) : null });
    state.clears = [];
  },
};
const renderer = new Proxy(base, { get: (t, k) => (k in t ? t[k] : typeof k === 'string' ? () => undefined : undefined) });
const sky = new T.DataTexture(new Uint8Array([120, 90, 160, 255]), 1, 1);
const { makeStage } = await import(`${SV}/src/render/index.js`);
const ctx = makeStage(renderer, { sky });
const { island } = await import(`${SV}/src/island/index.js`);
console.log('building the island with his code ...');
await island(ctx, () => {});

// ---- the view, his per-frame updates, then the bake ----
import fs from 'node:fs';
const OUT = new URL('../../.cache/swingverse/city/', import.meta.url).pathname;
const EYE = new T.Vector3(...(opt('eye', '60,240,520')).split(',').map(Number));
const TARGET = new T.Vector3(...(opt('target', '-60,170,-300')).split(',').map(Number));
const TIME = Number(opt('time', 30));
const cam = ctx.camera;
cam.aspect = 16 / 9; cam.position.copy(EYE); cam.lookAt(TARGET); cam.updateMatrixWorld(); cam.updateProjectionMatrix();
const player = new T.Vector3(0, -19.2, 0);
for (let f = 0; f < 3; f++) {
  ctx.u.time.value = TIME + f / 60;
  ctx.u.sunRay.value.copy(ctx.u.sun.value).transformDirection(cam.matrixWorldInverse);
  for (const fn of ctx.ticks) { try { fn?.(TIME + f / 60, 1 / 60, cam, player); } catch (e) { if (f === 0) console.warn('tick failed:', e.message.split('\n')[0]); } }
}
// his frame: the ticks (the river's reflection among them), the light pass, the finish chain
ctx.resize(W, H);
ctx.prime?.();
const frameStart = calls.length;
try { ctx.render(TIME + 3 / 60, 1 / 60, player, undefined); } catch (e) { console.warn('his frame failed:', e.stack.split('\n').slice(0, 4).join(' | ')); }
// ---- his passes, from the recorded calls ----
// The sun maps are bakes his code draws when the light or the player's district changes, with
// their own cameras: the last drawing of each, run once. The frame's own calls follow in order.
const isMap = (c) => c.depthTexture?.name?.startsWith('solar_');
const frameCalls = calls.slice(frameStart);
const maps = [...new Set(calls.filter(isMap).map((c) => c.depthTexture))].map((d) => calls.findLast((c) => c.depthTexture === d));
let candidates = [...maps.map((c) => ({ ...c, once: true })), ...frameCalls.filter((c) => !isMap(c)).map((c) => ({ ...c, once: false }))];
// what a pass's materials read
const readsOf = (c) => {
  const out = new Set(), mats = new Set();
  const root = c.scene === ctx.scene ? ctx.scene : c.scene;
  if (c.scene.isMesh) mats.add(c.material); else root.traverseVisible((o) => { if (o.isMesh) for (const m of [].concat(o.material)) mats.add(m); });
  for (const m of mats) for (const [k, u] of Object.entries(m.uniforms || {})) {
    const v = c.scene.isMesh && c.uniforms ? c.uniforms[k] : u.value;
    for (const t of [].concat(v)) if (t?.isTexture) out.add(t);
  }
  return out;
};
// live passes, backwards from the screen: a pass is kept when a later kept pass (or the screen)
// reads what it draws; a full clear ends what earlier passes drew into the same target
const ownerOf = new Map();   // texture -> its target
for (const c of candidates) if (c.target) { for (const t of c.textures ?? [c.target.texture]) ownerOf.set(t, c.target); if (c.depthTexture) ownerOf.set(c.depthTexture, c.target); }
const needed = new Set([null]); const kept = [];
for (const c of [...candidates].reverse()) {
  if (!needed.has(c.target)) continue;
  kept.unshift(c);
  if (c.clear.color && c.clear.depth || (c.target && c.clear.depth && !c.clear.color && isMap(c))) needed.delete(c.target);
  for (const t of readsOf(c)) if (ownerOf.has(t)) needed.add(ownerOf.get(t));
}
// targets: their size rule from his resize at two more sizes (fixed, or a share of the screen)
const targets = [...new Set(kept.map((c) => c.target).filter(Boolean))];
const sizes = new Map(targets.map((t) => [t, [[t.width, t.height]]]));
for (const [w, h] of [[1001, 563], [1600, 900]]) { ctx.resize(w, h); for (const t of targets) sizes.get(t).push([t.width, t.height]); }
ctx.resize(W, H);
const screens = [[W, H], [1001, 563], [1600, 900]];
function sizeRule(t) {
  const s = sizes.get(t);
  if (s.every(([w, h]) => w === s[0][0] && h === s[0][1])) return { fixed: s[0] };
  const rule = [0, 1].map((axis) => {
    // the measured share, or an exact fraction (w >> n is a floor of 1/2^n)
    const shares = [...Array.from({ length: 8 }, (_, k) => 2 ** -k), ...Array.from({ length: 128 }, (_, k) => 1 / (k + 1)), s[0][axis] / screens[0][axis]];
    for (const share of shares) for (const round of ['floor', 'ceil', 'round']) if (s.every((d, i) => Math.max(1, Math[round](screens[i][axis] * share)) === d[axis])) return { share, round };
    // a power of two shift (w >> n) is a floor of a share; anything else is reported
    throw new Error(`target ${t.texture?.name}: size ${JSON.stringify(s)} is not a share of the screen`);
  });
  return { share: [rule[0].share, rule[1].share], round: [rule[0].round, rule[1].round] };
}
const TARGET_TEXTURE = (t) => ({ name: t.name, type: t.type, format: t.format, minFilter: t.minFilter, magFilter: t.magFilter, wrapS: t.wrapS, wrapT: t.wrapT, colorSpace: t.colorSpace, generateMipmaps: t.generateMipmaps });
const targetList = targets.map((t) => {
  const d = kept.find((c) => c.target === t && c.depthTexture)?.depthTexture ?? t.depthTexture;
  return { size: sizeRule(t), count: t.textures.length, textures: t.textures.map(TARGET_TEXTURE), samples: t.samples, depthBuffer: t.depthBuffer,
    depth: d ? { name: d.name, type: d.type, compare: d.compareFunction ?? null, minFilter: d.minFilter, magFilter: d.magFilter } : null };
});
const targetRef = new Map();   // texture -> { target, attachment }
targets.forEach((t, i) => {
  for (const c of kept.filter((x) => x.target === t)) {
    (c.textures ?? [t.texture]).forEach((tex, k) => targetRef.set(tex, { target: i, attachment: k }));
    if (c.depthTexture) targetRef.set(c.depthTexture, { target: i, attachment: 'depth' });
  }
});

// ---- the main view and what is in it ----
const FAR = cam.far;
const view = new T.PerspectiveCamera(cam.fov, W / H, cam.near, cam.far); view.position.copy(EYE); view.lookAt(TARGET); view.updateMatrixWorld(); view.updateProjectionMatrix();
const frustum = new T.Frustum().setFromProjectionMatrix(new T.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse));
// a little wider than the shot, so triangles that cross its edge stay whole
for (const p of frustum.planes) p.constant += 4;

const bin = []; let offset = 0;
const put = (typed) => { const b = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength); const at = offset; bin.push(b); offset += b.length; const pad = (4 - (offset % 4)) % 4; if (pad) { bin.push(Buffer.alloc(pad)); offset += pad; } return at; };
const textures = new Map(), texList = [];
function texture(t) {
  if (textures.has(t)) return textures.get(t);
  let entry = null;
  const base = { name: t.name, wrapS: t.wrapS, wrapT: t.wrapT, magFilter: t.magFilter, minFilter: t.minFilter, colorSpace: t.colorSpace, flipY: t.flipY, generateMipmaps: t.generateMipmaps,
    repeat: t.repeat.toArray(), offset: t.offset.toArray(), anisotropy: t.anisotropy };
  if (targetRef.has(t)) entry = { kind: 'target', ...targetRef.get(t) };
  else if (t.isRenderTargetTexture || t.isDepthTexture) entry = { kind: 'data', ...base, width: 1, height: 1, format: T.RGBAFormat, type: T.UnsignedByteType, data: put(new Uint8Array(4)), dataType: 'Uint8Array', length: 4, unwritten: true };   // a target nothing in the frame draws into reads as zero
  else if (t.isDataArrayTexture) entry = { ...base, kind: 'array', width: t.image.width, height: t.image.height, depth: t.image.depth, format: t.format, type: t.type, data: put(t.image.data), dataType: t.image.data.constructor.name, length: t.image.data.length };
  else if (t.isDataTexture) entry = { ...base, kind: 'data', width: t.image.width, height: t.image.height, format: t.format, type: t.type, data: put(t.image.data), dataType: t.image.data.constructor.name, length: t.image.data.length };
  else if (t.image?.getContext) { const c = t.image, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; entry = { ...base, kind: 'data', width: c.width, height: c.height, format: T.RGBAFormat, type: T.UnsignedByteType, data: put(new Uint8Array(d)), dataType: 'Uint8Array', length: d.length }; }
  else if (t.image?.data && t.image.width) entry = { ...base, kind: 'data', width: t.image.width, height: t.image.height, format: t.format, type: t.type, data: put(t.image.data), dataType: t.image.data.constructor.name, length: t.image.data.length };
  else throw new Error(`texture ${t.name}: unsupported image ${t.image?.constructor?.name}`);
  const id = texList.length; texList.push(entry); textures.set(t, id); return id;
}
function value(v) {
  if (v == null || typeof v === 'number' || typeof v === 'boolean') return v;
  if (v.isTexture) return { texture: texture(v) };
  if (v.isColor) return { color: [v.r, v.g, v.b] };
  if (v.isVector2 || v.isVector3 || v.isVector4 || v.isQuaternion) return { [v.isVector2 ? 'v2' : v.isVector3 ? 'v3' : v.isVector4 ? 'v4' : 'q']: v.toArray() };
  if (v.isMatrix3 || v.isMatrix4) return { [v.isMatrix3 ? 'm3' : 'm4']: v.toArray() };
  if (Array.isArray(v)) return { array: v.map(value) };
  if (ArrayBuffer.isView(v)) return { typed: Array.from(v) };
  throw new Error(`uniform value ${v?.constructor?.name}`);
}
const materials = new Map(), matList = [];
// snapshot: a quad pass's uniform values when he drew it (its own copy of the material)
function material(m, snapshot) {
  if (!snapshot && materials.has(m)) return materials.get(m);
  let entry;
  if (m.isMeshDepthMaterial) entry = { type: 'MeshDepthMaterial', name: m.name, side: m.side, colorWrite: m.colorWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits, alphaTest: m.alphaTest, map: m.map ? texture(m.map) : null, depthPacking: m.depthPacking };
  else if (m.isShaderMaterial) entry = { name: m.name, type: m.type, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: m.defines, side: m.side, transparent: m.transparent,
    depthWrite: m.depthWrite, depthTest: m.depthTest, blending: m.blending, vertexColors: m.vertexColors, alphaTest: m.alphaTest, glslVersion: m.glslVersion, extensions: m.extensions,
    uniforms: Object.fromEntries(Object.entries(m.uniforms).map(([k, u]) => [k, value(snapshot ? snapshot[k] : u.value)])) };
  else throw new Error(`material ${m.type} (${m.name})`);
  const id = matList.length; matList.push(entry); if (!snapshot) materials.set(m, id); return id;
}
// an attribute's value as the GPU sees it: getX..getW decode half floats and normalized
// integers (reading a component directly gives the stored integers)
const GET = ['getX', 'getY', 'getZ', 'getW'];
const read = (attr, v, j) => attr[GET[j]](v);
const usesVertexId = (m) => /\bgl_VertexID\b/.test(m.vertexShader || '');
const a = new T.Vector3(), b = new T.Vector3(), c3 = new T.Vector3(), box = new T.Box3(), sphere = new T.Sphere();
// a shared geometry, whole (instanced meshes and shaders that index vertices by gl_VertexID)
const geometries = new Map(), geoList = [];
function geometry(g) {
  if (geometries.has(g)) return geometries.get(g);
  const attrs = {};
  for (const [name, attr] of Object.entries(g.attributes)) {
    const size = attr.itemSize, out = new Float32Array(attr.count * size);
    for (let v = 0; v < attr.count; v++) for (let j = 0; j < size; j++) out[v * size + j] = read(attr, v, j);
    attrs[name] = { size, data: put(out), count: attr.count, instanced: attr.isInstancedBufferAttribute || undefined, meshPerAttribute: attr.meshPerAttribute };
  }
  const index = g.index ? Uint32Array.from(g.index.array) : null;
  const entry = { attributes: attrs, index: index ? put(index) : null, indexCount: index?.length ?? 0, drawRange: [g.drawRange.start, g.drawRange.count === Infinity ? -1 : g.drawRange.count],
    groups: g.groups, instanceBuffer: g.isInstancedBufferGeometry || undefined, instanceCount: g.isInstancedBufferGeometry ? (g.instanceCount === Infinity ? -1 : g.instanceCount) : undefined };
  const id = geoList.length; geoList.push(entry); geometries.set(g, id);
  if (!g.boundingSphere) g.computeBoundingSphere();
  return id;
}
// each triangle of a mesh (and of each instance) in world space
function eachTriangle(o, g, fn) {
  const P = g.attributes.position, idx = g.index;
  const n = (idx ? idx.count : P.count) / 3;
  const start = g.drawRange.start / 3, end = Math.min(n, g.drawRange.count === Infinity ? n : (g.drawRange.start + g.drawRange.count) / 3);
  const count = o.isInstancedMesh ? o.count : 1, im = new T.Matrix4(), w = new T.Matrix4();
  for (let k = 0; k < count; k++) {
    w.copy(o.matrixWorld); if (o.isInstancedMesh) { o.getMatrixAt(k, im); w.multiply(im); }
    for (let t = start; t < end; t++) {
      const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
      a.fromBufferAttribute(P, i0).applyMatrix4(w); b.fromBufferAttribute(P, i1).applyMatrix4(w); c3.fromBufferAttribute(P, i2).applyMatrix4(w);
      fn(a, b, c3, t, i0, i1, i2, k);
    }
  }
}

// main scene: the triangles in view, in world space; instanced meshes as their instances in
// view; meshes their shaders place or index (InstancedBufferGeometry, gl_VertexID) whole.
// receivers: points of what is in view, for the casters below
const receivers = [];
function collectMain(root) {
  const meshes = [];
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    if (!o.isMesh || o.material?.visible === false) return;
    const g = o.geometry, P = g.attributes.position; if (!P) return;
    const mats = [].concat(o.material);
    if (o.isInstancedMesh) {
      if (!g.boundingSphere) g.computeBoundingSphere();
      const im = new T.Matrix4(), keep = [], cols = [], ks = [];
      const r = Math.max(g.boundingSphere.radius, 40);
      for (let k = 0; k < o.count; k++) {
        o.getMatrixAt(k, im); const w = o.matrixWorld.clone().multiply(im);
        sphere.set(g.boundingSphere.center.clone().applyMatrix4(w), r * w.getMaxScaleOnAxis());
        if (!frustum.intersectsSphere(sphere) || sphere.center.distanceTo(EYE) - sphere.radius > FAR) continue;
        keep.push(...w.elements); ks.push(k);
        receivers.push(sphere.center.clone());
        if (o.instanceColor) { const cc = new T.Color(); o.getColorAt(k, cc); cols.push(cc.r, cc.g, cc.b); }
      }
      if (!ks.length) return;
      const perInstance = {};
      for (const [name, attr] of Object.entries(g.attributes)) {
        if (!attr.isInstancedBufferAttribute) continue;
        const per = attr.meshPerAttribute || 1, out = new Float32Array(ks.length * attr.itemSize);
        ks.forEach((k, n) => { for (let j = 0; j < attr.itemSize; j++) out[n * attr.itemSize + j] = read(attr, Math.floor(k / per), j); });
        perInstance[name] = { size: attr.itemSize, data: put(out), count: ks.length };
      }
      meshes.push({ kind: 'instanced', name: o.name, materials: mats.map((m) => material(m)), geometry: geometry(g), count: ks.length, matrices: put(new Float32Array(keep)),
        colors: o.instanceColor ? put(new Float32Array(cols)) : null, perInstance, castShadow: o.castShadow });
      return;
    }
    if (g.isInstancedBufferGeometry || mats.some(usesVertexId)) {
      meshes.push({ kind: 'whole', name: o.name, materials: mats.map((m) => material(m)), geometry: geometry(g), matrix: o.matrixWorld.toArray() });
      return;
    }
    const world = o.matrixWorld, normalM = new T.Matrix3().getNormalMatrix(world);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: Infinity, materialIndex: 0 }];
    const byGroup = groups.map(() => []);
    eachTriangle(o, g, (pa, pb, pc, t, i0, i1, i2) => {
      box.makeEmpty().expandByPoint(pa).expandByPoint(pb).expandByPoint(pc);
      if (!frustum.intersectsBox(box) || box.distanceToPoint(EYE) > FAR) return;
      const gi = groups.findIndex((grp) => t * 3 >= grp.start && t * 3 < grp.start + grp.count);
      if (gi >= 0) { byGroup[gi].push(i0, i1, i2); receivers.push(pa.clone(), pb.clone(), pc.clone()); }
    });
    groups.forEach((grp, gi) => {
      const keep = byGroup[gi], mat = mats[grp.materialIndex ?? 0];
      if (!keep.length || !mat || mat.visible === false) return;
      const remap = new Map(), order = [], index = new Uint32Array(keep.length);
      keep.forEach((v, n) => { if (!remap.has(v)) { remap.set(v, order.length); order.push(v); } index[n] = remap.get(v); });
      const attrs = {};
      for (const [name, attr] of Object.entries(g.attributes)) {
        const size = attr.itemSize, out = new Float32Array(order.length * size);
        order.forEach((v, n) => { for (let j = 0; j < size; j++) out[n * size + j] = read(attr, v, j); });
        if (name === 'position') for (let n = 0; n < order.length; n++) a.fromArray(out, n * 3).applyMatrix4(world).toArray(out, n * 3);
        if (name === 'normal' && size === 3) for (let n = 0; n < order.length; n++) a.fromArray(out, n * 3).applyMatrix3(normalM).normalize().toArray(out, n * 3);
        attrs[name] = { size, data: put(out), count: order.length };
      }
      meshes.push({ kind: 'cut', name: o.name, material: material(mat), index: put(index), indexCount: index.length, attributes: attrs });
    });
  });
  return meshes;
}

// casters of a sun map: the triangles that can shade something in view. In the map's clip space
// a grid holds, per cell, the farthest point in view; a caster triangle is kept when it covers a
// cell with something in view at or behind it (position only: a depth material reads nothing else).
const GRID = 512;
function collectCasters(call) {
  const clip = new T.Matrix4().fromArray(call.projection).multiply(new T.Matrix4().fromArray(call.view));
  const far = new Float32Array(GRID * GRID).fill(-Infinity), q = new T.Vector3();
  const cell = (x) => Math.max(0, Math.min(GRID - 1, Math.floor((x * 0.5 + 0.5) * GRID)));
  for (const p of receivers) {
    q.copy(p).applyMatrix4(clip);
    if (Math.abs(q.x) > 1 || Math.abs(q.y) > 1) continue;
    const k = cell(q.y) * GRID + cell(q.x);
    if (q.z > far[k]) far[k] = q.z;
  }
  // receivers are sampled at vertices: spread each cell's depth to its neighbours (a wall's
  // middle lies between its corners)
  const spread = far.slice();
  for (let y = 0; y < GRID; y++) for (let x = 0; x < GRID; x++) for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
    const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= GRID || Y >= GRID) continue;
    const v = far[Y * GRID + X]; if (v > spread[y * GRID + x]) spread[y * GRID + x] = v;
  }
  const byMat = new Map(); let total = 0, keptTris = 0;
  call.scene.traverseVisible((o) => {
    if (!o.isMesh) return;
    const m = [].concat(o.material)[0], key = material(m);
    if (!byMat.has(key)) byMat.set(key, []);
    const out = byMat.get(key);
    const pa = new T.Vector3(), pb = new T.Vector3(), pc = new T.Vector3();
    eachTriangle(o, o.geometry, (A, B, C) => {
      total++;
      pa.copy(A).applyMatrix4(clip); pb.copy(B).applyMatrix4(clip); pc.copy(C).applyMatrix4(clip);
      const x0 = Math.min(pa.x, pb.x, pc.x), x1 = Math.max(pa.x, pb.x, pc.x), y0 = Math.min(pa.y, pb.y, pc.y), y1 = Math.max(pa.y, pb.y, pc.y);
      if (x1 < -1 || x0 > 1 || y1 < -1 || y0 > 1) return;
      const z = Math.min(pa.z, pb.z, pc.z);
      for (let y = cell(y0); y <= cell(y1); y++) for (let x = cell(x0); x <= cell(x1); x++) {
        if (spread[y * GRID + x] >= z) { out.push(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z); keptTris++; return; }
      }
    });
  });
  const meshes = [];
  for (const [mat, pos] of byMat) if (pos.length) meshes.push({ kind: 'soup', material: mat, position: put(new Float32Array(pos)), count: pos.length / 3 });
  console.log(`  ${call.depthTexture.name}: ${keptTris} of ${total} caster triangles shade what is in view`);
  return meshes;
}

const mainMeshes = collectMain(ctx.scene);
const scenes = [], sceneIndex = new Map();
const passList = kept.map((c, n) => {
  const p = { once: c.once, target: c.target ? targets.indexOf(c.target) : null,
    clear: { color: c.clear.color ? c.clear.value : null, depth: c.clear.depth } };
  if (c.scene === ctx.scene) p.scene = 'main';
  else if (c.scene.isMesh) { p.quad = material(c.material, c.uniforms); }
  else {
    if (!sceneIndex.has(c)) { sceneIndex.set(c, scenes.length); scenes.push({ name: c.scene.name || c.depthTexture?.name || `scene ${n}`, meshes: isMap(c) ? collectCasters(c) : collectMain(c.scene) }); }
    p.scene = sceneIndex.get(c);
  }
  p.camera = c.camera === ctx.camera ? 'main' : c.scene.isMesh ? null : { view: c.view, projection: c.projection };
  p.name = c.depthTexture?.name || (c.target ? c.target.texture?.name : '') || (c.scene.isMesh ? matList[p.quad].name : '') || `pass ${n}`;
  return p;
});
for (const p of passList) console.log(`  pass ${p.name}: ${p.scene === 'main' ? 'world' : p.quad !== undefined ? 'quad' : 'scene ' + p.scene} -> ${p.target === null ? 'screen' : JSON.stringify(targetList[p.target].size)}${p.once ? ' (once)' : ''}`);

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(`${OUT}city.bin`, Buffer.concat(bin));
fs.writeFileSync(`${OUT}city.json`, JSON.stringify({ source: 'earthtojake/swingverse', version: 2,
  view: { eye: EYE.toArray(), target: TARGET.toArray(), fov: cam.fov, near: cam.near, far: cam.far, width: W, height: H }, time: TIME,
  materials: matList, textures: texList, geometries: geoList, meshes: mainMeshes, scenes, targets: targetList, passes: passList }));
console.log(`baked ${mainMeshes.length} meshes in view, ${scenes.length} pass scenes, ${targetList.length} targets, ${passList.length} passes, ${matList.length} materials, ${texList.length} textures; ${(offset / 1e6).toFixed(0)} MB`);
process.exit(0);
