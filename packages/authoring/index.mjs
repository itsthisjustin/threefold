// ThreeFold authoring helpers. Optional: plain Three.js works without them.
// Everything here returns ordinary Three.js objects with userData.threefold
// metadata, so the compiler, the browser preview and any other Three.js tool
// see standard scene graphs.
//
//   import * as THREE from 'three';
//   import { builder, meta, rng } from 'threefold/authoring';
//   const b = builder();                       // b.root is a THREE.Group
//   const oak = new THREE.MeshStandardMaterial({ color: 0x8c6642, roughness: 0.78 });
//   const steel = new THREE.MeshStandardMaterial({ color: 0x9ea1a6, roughness: 0.35, metalness: 0.9 });
//   b.zone('kitchen', () => {
//     b.at([1, 0, 2], 90, () => {             // position, Y rotation (deg) or [x,y,z]
//       b.box(oak, [0, 0.75, 0], 1.2, 0.04, 0.6, { bevel: 0.004, solid: true });
//       b.rod(steel, [0, 0, 0], [0, 0.73, 0], 0.02);
//     });
//   });

import * as THREE from 'three';
import { noteFile } from './gltf.mjs';
export { loadGLTF } from './gltf.mjs';
export { sound } from './audio.mjs';
export { canvas } from './canvas.mjs';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const DEG = Math.PI / 180;

/** Merge ThreeFold metadata into obj.userData.threefold. Returns obj. */
export function meta(obj, data) {
  obj.userData.threefold = { ...(obj.userData.threefold || {}), ...data };
  return obj;
}

/**
 * An image texture from a PNG file, usable in both the compiler (Node) and the
 * browser preview. Pass a URL relative to your module, or a path relative to
 * the project root:
 *   texture(new URL('./sign.png', import.meta.url))
 *   texture('assets/textures/label.png', { colorSpace: 'linear' })   // data maps
 * colorSpace: 'srgb' (default; colour maps) or 'linear' (normal, roughness, ...).
 * Exported to the native game as PNG; see packages/scene/textures.mjs.
 */
export function texture(src, { colorSpace = 'srgb', repeat, offset, rotation, wrap = 'repeat', name } = {}) {
  const href = src instanceof URL ? src.href : String(src);
  let t;
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const url = /^(https?:|file:|\/)/.test(href) ? href : `/src/${href}`;
    t = new THREE.TextureLoader().load(url);
  } else {
    t = new THREE.Texture();
    let file = href;
    if (/^file:/.test(href)) file = decodeURIComponent(new URL(href).pathname);
    else if (!href.startsWith('/')) file = `${(globalThis.process?.env?.THREEFOLD_ROOT || globalThis.process?.cwd?.() || '.')}/${href}`;
    t.userData.threefold = { file };
    noteFile(file);
  }
  t.name = name || href.split('/').pop();
  t.colorSpace = colorSpace === 'srgb' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  const W = { repeat: THREE.RepeatWrapping, clamp: THREE.ClampToEdgeWrapping, mirror: THREE.MirroredRepeatWrapping }[wrap] ?? THREE.RepeatWrapping;
  t.wrapS = t.wrapT = W;
  if (repeat) t.repeat.set(...[].concat(repeat, repeat).slice(0, 2));
  if (offset) t.offset.set(...offset);
  if (rotation) t.rotation = rotation;
  return t;
}

/** Deterministic random numbers (Mulberry32). Same seed, same sequence. */
// Algorithm by Tommy Ettinger, JavaScript implementation by bryc.
// https://github.com/bryc/code/blob/master/jshash/PRNGs.md#mulberry32
export function rng(seed = 1) {
  let a = seed >>> 0;
  const next = () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    float: next,
    range: (lo, hi) => lo + (hi - lo) * next(),
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
    child: (salt) => rng((seed * 2654435761 + hashString(String(salt))) >>> 0),
  };
}
function hashString(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }

const v3 = (p) => new THREE.Vector3(...(p || [0, 0, 0]));
function rot(r) {
  if (r === undefined || r === null) return new THREE.Euler();
  if (typeof r === 'number') return new THREE.Euler(0, r * DEG, 0, 'YXZ');
  return new THREE.Euler(r[0] * DEG, r[1] * DEG, r[2] * DEG, 'YXZ');
}

/**
 * A scene builder with a current parent: at(), zone(), group() and moving()
 * nest real THREE.Group nodes, so local coordinates compose naturally.
 */
export function builder(root = new THREE.Group()) {
  let parent = root;
  const scope = (obj, fn) => {
    parent.add(obj);
    if (fn) { const prev = parent; parent = obj; try { fn(obj); } finally { parent = prev; } }
    return obj;
  };
  const place = (obj, pos, r) => { obj.position.copy(v3(pos)); obj.rotation.copy(rot(r)); return obj; };
  const mesh = (geom, mat, pos, r, opts = {}) => {
    const m = place(new THREE.Mesh(geom, mat), pos, r);
    if (opts.name) m.name = opts.name;
    if (opts.meta) meta(m, opts.meta);
    m.castShadow = opts.shadow !== false;
    if (opts.shadow === false) meta(m, { shadow: false });
    m.receiveShadow = true;
    return scope(m);
  };

  const b = {
    root,
    get parent() { return parent; },
    /** Nested local frame: position, rotation (Y degrees or [x,y,z] degrees). */
    at(pos, r, fn) { if (typeof r === 'function') { fn = r; r = 0; } return scope(place(new THREE.Group(), pos, r), fn); },
    /** A named group (optionally with metadata). */
    group(name, data, fn) { if (typeof data === 'function') { fn = data; data = null; } const g = new THREE.Group(); g.name = name; if (data) meta(g, data); return scope(g, fn); },
    /** A spatial zone: room, floor, street section. Batching, culling, lighting and acoustics follow it. */
    zone(id, data, fn) { if (typeof data === 'function') { fn = data; data = {}; } const g = new THREE.Group(); g.name = id; meta(g, { zone: id, ...data }); return scope(g, fn); },
    /** An independently moving part (door, drawer, lever). Its origin is the pivot. */
    moving(id, pos, data, fn) {
      if (typeof data === 'function') { fn = data; data = {}; }
      const g = place(new THREE.Group(), pos, data.rotation); delete data.rotation;
      g.name = id; meta(g, { id, motion: 'independent', ...data });
      return scope(g, fn);
    },
    /** Box: center position, width (x), height (y), depth (z). opts: bevel, bevelSegments (1..8), solid, name, meta, rotation. */
    box(mat, pos, w, h, d, opts = {}) {
      const bevel = Math.min(opts.bevel || 0, Math.min(w, h, d) / 2 - 1e-4);
      const geom = bevel > 0 ? new RoundedBoxGeometry(w, h, d, Math.max(1, Math.min(8, Math.floor(opts.bevelSegments ?? 1))), bevel) : new THREE.BoxGeometry(w, h, d);
      const m = mesh(geom, mat, pos, opts.rotation, opts);
      if (opts.solid) meta(m, { collision: { type: 'box', size: [w, h, d], ...(typeof opts.solid === 'object' ? opts.solid : {}) } });
      return m;
    },
    /** Flat panel (plane) facing +Z in the local frame. */
    panel(mat, pos, w, h, opts = {}) { return mesh(new THREE.PlaneGeometry(w, h), mat, pos, opts.rotation, opts); },
    /** Cylinder between two points. r2 tapers the far end. */
    rod(mat, a, bpt, r, opts = {}) {
      const A = v3(a), B = v3(bpt), len = A.distanceTo(B);
      const geom = new THREE.CylinderGeometry(opts.r2 ?? r, r, len, opts.segments || Math.max(8, Math.min(32, Math.round(r * 400))));
      const m = new THREE.Mesh(geom, mat);
      m.position.copy(A.clone().add(B).multiplyScalar(0.5));
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize());
      m.castShadow = opts.shadow !== false;
      if (opts.shadow === false) meta(m, { shadow: false });
      if (opts.meta) meta(m, opts.meta);
      return scope(m);
    },
    /** Tube along a smooth curve through points (cables, pipes with bends). */
    wire(mat, points, r, opts = {}) {
      const curve = new THREE.CatmullRomCurve3(points.map(v3), false, 'centripetal');
      const geom = new THREE.TubeGeometry(curve, opts.segments || points.length * 12, r, opts.sides || 8, false);
      return mesh(geom, mat, [0, 0, 0], 0, opts);
    },
    /** Torus in the local XY plane. */
    loop(mat, pos, r, tube, opts = {}) { return mesh(new THREE.TorusGeometry(r, tube, opts.sides || 8, opts.segments || 24), mat, pos, opts.rotation, opts); },
    /** Ellipsoid with full extents w, h, d. */
    oval(mat, pos, w, h, d, opts = {}) { const m = mesh(new THREE.SphereGeometry(0.5, opts.segments || 20, opts.rings || 14), mat, pos, opts.rotation, opts); m.scale.set(w, h, d); return m; },
    /** Extrude a 2D outline [[x,y],...] along local +Z by depth. */
    extrude(mat, pos, outline, depth, opts = {}) {
      const shape = new THREE.Shape(outline.map(([x, y]) => new THREE.Vector2(x, y)));
      const geom = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: !!opts.bevel, bevelSize: opts.bevel || 0, bevelThickness: opts.bevel || 0, bevelSegments: 1 });
      geom.translate(0, 0, -depth / 2);
      return mesh(geom, mat, pos, opts.rotation, opts);
    },
    /**
     * A straight wall from a to b (floor points [x, z]) with rectangular
     * openings { at: distance along the wall to the opening's centre, width,
     * bottom, height }. Built from boxes around the openings, with collision.
     */
    wall(mat, a, bpt, height, thickness, opts = {}) {
      const A = new THREE.Vector2(...a), B = new THREE.Vector2(...bpt);
      const len = A.distanceTo(B), angle = Math.atan2(B.y - A.y, B.x - A.x);
      const y0 = opts.base || 0;
      return b.at([A.x, y0, A.y], -angle / DEG, () => {
        const ops = [...(opts.openings || [])].sort((p, q) => p.at - q.at);
        const piece = (x0, x1, yb, yt) => {
          if (x1 - x0 < 1e-3 || yt - yb < 1e-3) return;
          b.box(mat, [(x0 + x1) / 2, (yb + yt) / 2, 0], x1 - x0, yt - yb, thickness, { solid: true, name: opts.name });
        };
        let x = 0;
        for (const o of ops) {
          const l = o.at - o.width / 2, r = o.at + o.width / 2, bot = o.bottom || 0, top = bot + o.height;
          piece(x, l, 0, height);
          piece(l, r, 0, bot);            // under a window
          piece(l, r, top, height);       // lintel
          x = r;
        }
        piece(x, len, 0, height);
      });
    },
    /** Horizontal slab: rect [x0, z0, x1, z1], top surface at y. */
    floor(mat, rect, y = 0, thickness = 0.1, opts = {}) {
      const [x0, z0, x1, z1] = rect;
      return b.box(mat, [(x0 + x1) / 2, y - thickness / 2, (z0 + z1) / 2], Math.abs(x1 - x0), thickness, Math.abs(z1 - z0), { solid: true, ...opts });
    },
    /** A collision-only shape (no visual), in the current frame. */
    solid(size, pos, opts = {}) {
      const o = place(new THREE.Object3D(), pos, opts.rotation);
      o.name = opts.name || 'solid';
      meta(o, { collision: { type: 'box', size, ...(opts.collision || {}) } });
      return scope(o);
    },
    /** Point light (meters). opts: group, dynamic, decay. */
    light(pos, color, intensity, range, opts = {}) {
      const L = place(new THREE.PointLight(color, intensity, range, opts.decay ?? 2), pos);
      L.name = opts.name || 'light';
      if (opts.id) meta(L, { id: opts.id });
      meta(L, { light: { group: opts.group, dynamic: !!opts.dynamic } });
      L.castShadow = !!opts.shadow;
      return scope(L);
    },
    /** Add any Three.js object to the current frame. */
    add(obj) { return scope(obj); },
  };
  return b;
}
export { rig } from './rig.mjs';
export { convertThin, pointsObject, linesObject, spriteObject } from './thin.mjs';
export { functional, setVisualMode, visualMode } from './functional.mjs';
export { probeGrid, bakeProbes, ProbeGrid } from './probes.mjs';
