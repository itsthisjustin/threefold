// Swingverse's Manhattan (github.com/earthtojake/swingverse, MIT), in Defold.
//
// Nothing of the city is rewritten here. Its own code builds it: the island
// module streams the tiles through its workers, and its builders make the
// buildings, facades, roofs, streets, trees and river walk from NYC Open Data
// tiles. Its own material factory gives every surface its `wash`
// ShaderMaterial and its own render setup the shared uniforms. A bake step
// (tools/swingverse/bake.mjs) runs that code in Node, from one camera, and
// writes what is in view: geometry in world space, each material's GLSL,
// defines and uniform values, its textures. This scene rebuilds those Three.js
// objects; ThreeFold translates them like any other.
//
// His frame is drawn as he draws it, as declared passes (export const passes,
// recorded from one call of his own render()): the three sun shadow maps
// (depth from the sun's skewed orthographic cameras, once), the rivers'
// mirrored silhouettes, the city into a half-float target, his six-level blur
// pyramid, the scatter pass (two outputs) and his finish pass to the screen.
// Shadow casters are his, drawn with his MeshDepthMaterial; the bake keeps the
// triangles that can shade something in view.
//
//   node tools/swingverse/bake.mjs <swingverse checkout>    (writes .cache/swingverse/city/)
//   bin/threefold compare scenes/swingverse_city.js --views shot
import * as THREE from 'three';

const BAKE = new URL('../.cache/swingverse/city/', import.meta.url);
async function read(name, as) {
  if (typeof window === 'undefined') {
    const fs = await import('node:fs');
    const url = new URL(name, BAKE);
    if (!fs.existsSync(url)) throw new Error(`no bake at ${url.pathname}: run node tools/swingverse/bake.mjs <swingverse checkout>`);
    const b = fs.readFileSync(url);
    return as === 'json' ? JSON.parse(b.toString('utf8')) : b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }
  const r = await fetch(new URL(name, BAKE));
  return as === 'json' ? r.json() : r.arrayBuffer();
}
const bake = await read('city.json', 'json');

export const id = 'swingverse_city';
export const description = "Swingverse's Manhattan, built by its own code and drawn by its own shaders, translated.";
export const stage = false;
export const views = {
  shot: { eye: bake.view.eye, target: bake.view.target, fov: bake.view.fov, near: bake.view.near, far: bake.view.far },
};

// his render targets, as he makes them (sizes relative to the window where his resize() does that)
const TARGETS = bake.targets.map((t) => {
  const [w, h] = t.size.fixed || [1, 1];
  const opt = (x) => ({ type: x.type, format: x.format, minFilter: x.minFilter, magFilter: x.magFilter, wrapS: x.wrapS, wrapT: x.wrapT, generateMipmaps: x.generateMipmaps, colorSpace: x.colorSpace });
  const rt = new THREE.WebGLRenderTarget(w, h, { ...opt(t.textures[0]), count: t.count, samples: t.samples, depthBuffer: t.depthBuffer });
  rt.textures.forEach((tex, k) => Object.assign(tex, opt(t.textures[k])));
  if (t.depth) {
    const d = new THREE.DepthTexture(w, h, t.depth.type);
    d.compareFunction = t.depth.compare;
    d.minFilter = t.depth.minFilter; d.magFilter = t.depth.magFilter;
    d.name = t.depth.name;
    rt.depthTexture = d;
  }
  if (t.size.share) rt.userData = { threefold: { size: { share: t.size.share, round: t.size.round } } };
  return rt;
});
const targetTexture = (t) => (t.attachment === 'depth' ? TARGETS[t.target].depthTexture : TARGETS[t.target].textures[t.attachment]);

// a camera of one of his passes, from its matrices
function passCamera(c) {
  const cam = new THREE.Camera();
  new THREE.Matrix4().fromArray(c.view).invert().decompose(cam.position, cam.quaternion, cam.scale);
  cam.projectionMatrix.fromArray(c.projection);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
  cam.updateMatrixWorld(true);
  return cam;
}


const TYPED = { Uint8Array, Int8Array, Uint16Array, Int16Array, Uint32Array, Int32Array, Float32Array, Float64Array };

export default async function swingverseCity() {
  const bin = await read('city.bin');
  const typed = (t) => new TYPED[t.dataType](bin, t.data, t.length);

  // textures as baked; his render targets' textures are the passes' own
  const textures = bake.textures.map((t) => {
    if (t.kind === 'target') return targetTexture(t);
    if (t.skip) {
      const s = new THREE.DataTexture(new Uint8Array([128, 128, 140, 255]), 1, 1);
      s.needsUpdate = true;
      return s;
    }
    const tex = t.kind === 'array'
      ? new THREE.DataArrayTexture(typed(t), t.width, t.height, t.depth)
      : new THREE.DataTexture(typed(t), t.width, t.height, t.format, t.type);
    if (t.kind !== 'array') tex.format = t.format;
    tex.type = t.type;
    for (const k of ['wrapS', 'wrapT', 'magFilter', 'minFilter', 'colorSpace', 'flipY', 'generateMipmaps', 'name', 'anisotropy']) if (t[k] !== undefined) tex[k] = t[k];
    tex.repeat.fromArray(t.repeat); tex.offset.fromArray(t.offset);
    tex.needsUpdate = true;
    return tex;
  });
  const value = (v) => {
    if (v == null || typeof v !== 'object') return v;
    if ('texture' in v) return textures[v.texture];
    if (v.color) return new THREE.Color(...v.color);
    if (v.v2) return new THREE.Vector2().fromArray(v.v2);
    if (v.v3) return new THREE.Vector3().fromArray(v.v3);
    if (v.v4) return new THREE.Vector4().fromArray(v.v4);
    if (v.q) return new THREE.Quaternion().fromArray(v.q);
    if (v.m3) return new THREE.Matrix3().fromArray(v.m3);
    if (v.m4) return new THREE.Matrix4().fromArray(v.m4);
    if (v.array) return v.array.map(value);
    if (v.typed) return Float32Array.from(v.typed);
    return null;
  };
  const materials = bake.materials.map((m, i) => m.type === 'MeshDepthMaterial' ? new THREE.MeshDepthMaterial({
    side: m.side, colorWrite: m.colorWrite, polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor,
    polygonOffsetUnits: m.polygonOffsetUnits, alphaTest: m.alphaTest, depthPacking: m.depthPacking, map: m.map == null ? null : textures[m.map],
  }) : new THREE.ShaderMaterial({
    name: m.name || `swingverse_${i}`, vertexShader: m.vertexShader, fragmentShader: m.fragmentShader, defines: m.defines,
    side: m.side, transparent: m.transparent, depthWrite: m.depthWrite, depthTest: m.depthTest, blending: m.blending,
    vertexColors: m.vertexColors, alphaTest: m.alphaTest, glslVersion: m.glslVersion,
    uniforms: Object.fromEntries(Object.entries(m.uniforms).map(([k, v]) => [k, { value: value(v) }])),
  }));

  const attribute = (a, Kind = THREE.BufferAttribute) => {
    const attr = new Kind(new Float32Array(bin, a.data, a.count * a.size), a.size);
    if (a.meshPerAttribute) attr.meshPerAttribute = a.meshPerAttribute;
    return attr;
  };
  // shared geometries, whole (instanced meshes; shaders that index vertices by gl_VertexID)
  const geometries = bake.geometries.map((g) => {
    const geo = g.instanceBuffer ? new THREE.InstancedBufferGeometry() : new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) geo.setAttribute(name, attribute(a, a.instanced ? THREE.InstancedBufferAttribute : THREE.BufferAttribute));
    if (g.index !== null) geo.setIndex(new THREE.BufferAttribute(new Uint32Array(bin, g.index, g.indexCount), 1));
    geo.setDrawRange(g.drawRange[0], g.drawRange[1] < 0 ? Infinity : g.drawRange[1]);
    for (const grp of g.groups) geo.addGroup(grp.start, grp.count, grp.materialIndex);
    if (g.instanceBuffer) geo.instanceCount = g.instanceCount < 0 ? Infinity : g.instanceCount;
    return geo;
  });

  const build = (meshList, root) => {
  const pick = (list) => (list.length === 1 ? materials[list[0]] : list.map((k) => materials[k]));
  // his instanced meshes, as InstancedMesh: the instances in view, their matrices in world space
  for (const m of meshList.filter((x) => x.kind === 'instanced')) {
    const base = geometries[m.geometry];
    let geo = base;
    if (Object.keys(m.perInstance).length) {     // per-instance attributes of the kept instances
      geo = base.clone();
      for (const [name, a] of Object.entries(m.perInstance)) geo.setAttribute(name, attribute(a, THREE.InstancedBufferAttribute));
    }
    const mesh = new THREE.InstancedMesh(geo, pick(m.materials), m.count);
    mesh.instanceMatrix.array.set(new Float32Array(bin, m.matrices, m.count * 16));
    if (m.colors !== null) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(bin, m.colors, m.count * 3).slice(), 3);
    mesh.name = m.name;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  // whole meshes, placed as they were (an InstancedBufferGeometry drawing no instances draws nothing)
  for (const m of meshList.filter((x) => x.kind === 'whole')) {
    const geo = geometries[m.geometry];
    if (geo.isInstancedBufferGeometry && geo.instanceCount === 0) continue;
    const mesh = new THREE.Mesh(geo, pick(m.materials));
    new THREE.Matrix4().fromArray(m.matrix).decompose(mesh.position, mesh.quaternion, mesh.scale);
    mesh.name = m.name;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  // everything else: the triangles in view, in world space, one mesh per material
  const groups = new Map();
  for (const mesh of meshList.filter((x) => x.kind === 'cut')) {
    const key = `${mesh.material}|${Object.keys(mesh.attributes).sort().join(',')}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(mesh);
  }
  for (const [, list] of groups) {
    const names = Object.keys(list[0].attributes);
    const geo = new THREE.BufferGeometry();
    for (const name of names) {
      const size = list[0].attributes[name].size;
      const out = new Float32Array(list.reduce((n, m) => n + m.attributes[name].count * size, 0));
      let at = 0;
      for (const m of list) { const a = m.attributes[name]; out.set(new Float32Array(bin, a.data, a.count * size), at); at += a.count * size; }
      geo.setAttribute(name, new THREE.BufferAttribute(out, size));
    }
    const index = new Uint32Array(list.reduce((n, m) => n + m.indexCount, 0));
    let at = 0, base = 0;
    for (const m of list) {
      const src = new Uint32Array(bin, m.index, m.indexCount);
      for (let i = 0; i < src.length; i++) index[at + i] = src[i] + base;
      at += src.length; base += m.attributes.position.count;
    }
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    const mesh = new THREE.Mesh(geo, materials[list[0].material]);
    mesh.name = `${mesh.material.name} (${list.length})`;
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  // shadow casters: triangles in world space, depth only
  for (const m of meshList.filter((x) => x.kind === 'soup')) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(bin, m.position, m.count * 3), 3));
    const mesh = new THREE.Mesh(geo, materials[m.material]);
    mesh.name = 'casters';
    mesh.frustumCulled = false;
    root.add(mesh);
  }
  return root;
  };

  const root = build(bake.meshes, new THREE.Group());
  root.name = 'swingverse_city';
  // his passes, in his order (returned with the root: the same as export const passes)
  const passes = [];
  for (const [i, p] of bake.passes.entries()) {
    const pass = { name: p.name || `pass ${i}`, target: p.target === null ? null : TARGETS[p.target], clear: p.clear, once: p.once };
    if (p.quad !== undefined) pass.material = materials[p.quad];
    else if (p.scene === 'main') pass.scene = 'main';
    else {
      const sc = new THREE.Scene();
      sc.name = bake.scenes[p.scene].name;
      build(bake.scenes[p.scene].meshes, sc);
      pass.scene = sc;
      pass.camera = p.camera === 'main' ? 'main' : passCamera(p.camera);
    }
    passes.push(pass);
  }
  return { root, passes };
}
