// IR -> compiled scene: motion groups, semantic batches, collision, objects.
//
// Stages (each a plain function, testable on its own):
//   motionGroups   independent objects keep their own transform (a Defold game object)
//   batch          static geometry merged per material + zone + motion group (+ transparency)
//   collision      authored shapes moved into their motion group's space
//   objects        behaviour metadata for the runtime (interaction, container, ...)
//
// The output is backend-independent; backends/defold.mjs writes Defold files.

import * as THREE from 'three';
import { planInstances } from './instances.mjs';

export const COMPILER_VERSION = '0.1.0';

const M4 = (a) => new THREE.Matrix4().fromArray(a);
const r6 = (v) => Math.round(v * 1e6) / 1e6;

export function motionGroups(ir) {
  const byId = new Map(ir.nodes.map((n) => [n.id, n]));
  const groups = new Map();
  for (const n of ir.nodes) {
    if (n.group !== n.id) continue;
    const parentNode = n.parent ? byId.get(n.parent) : null;
    const parentGroup = parentNode ? parentNode.group : null;
    const world = M4(n.world);
    let local = world.clone();
    if (parentGroup) local = M4(byId.get(parentGroup).world).invert().multiply(world);
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    local.decompose(p, q, s);
    groups.set(n.id, {
      id: n.id, parent: parentGroup, zone: n.zone, node: n,
      position: p.toArray().map(r6), rotation: q.toArray().map(r6), scale: s.toArray().map(r6),
      world: n.world,
    });
  }
  return groups;
}

/** Merge static geometry per (motion group, zone, material). */
const srgbToLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export function batch(ir, groups, diag, selected = new Set()) {
  const batches = new Map();
  const v = new THREE.Vector3(), nn = new THREE.Vector3();
  for (const n of ir.nodes) {
    if (!n.mesh || selected.has(n.type === 'InstancedMesh.instance' ? n.parent : n.id)) continue;
    const g = ir.geometries[n.mesh.geometry];
    if (!g) continue;
    const group = groups.get(n.group);
    // a skinned mesh keeps its own (bind) space: the shader skins it straight to world
    const toGroup = n.skin ? new THREE.Matrix4() : M4(group.world).invert().multiply(M4(n.world));
    const SI = n.skin && g.attributes.skin_index?.array, SW = n.skin && g.attributes.skin_weight?.array;
    const normalM = new THREE.Matrix3().getNormalMatrix(toGroup);
    const flip = toGroup.determinant() < 0;
    // morph targets: the deltas, moved into group space like the vertices (once per mesh)
    let morph = null;
    if (n.morph && g.attributes.morph_position) {
      const T = n.morph.targets, nv = g.vertexCount;
      const lin = new THREE.Matrix3().setFromMatrix4(toGroup);
      const move = (src, m3) => {
        const out = new Float32Array(src.length), d = new THREE.Vector3();
        for (let i = 0; i < src.length; i += 3) { d.set(src[i], src[i + 1], src[i + 2]).applyMatrix3(m3); out[i] = d.x; out[i + 1] = d.y; out[i + 2] = d.z; }
        return out;
      };
      morph = { node: n.id, targets: T, vertices: nv, names: n.morph.names, weights: n.morph.weights,
        position: move(g.attributes.morph_position.array, lin), normal: g.attributes.morph_normal ? move(g.attributes.morph_normal.array, normalM) : null };
    }
    const P = g.attributes.position.array, N = g.attributes.normal?.array, UV = g.attributes.uv?.array, C = g.attributes.color?.array;
    const UV1 = g.attributes.uv1?.array;
    for (const grp of g.groups) {
      const matId = n.mesh.materials[grp.materialIndex] ?? n.mesh.materials[0];
      const mat = ir.materials[matId];
      // V1 baked texture transforms into kept UVs during normalization.
      const transform = ir.version >= 2 && mat.uv_transform;
      // zone only splits static world geometry; a moving part is its own unit
      const zone = n.group === ir.nodes[0].id ? (n.zone || '_') : '_';
      const key = `${n.group}|${zone}|${n.skin ? `skin:${n.id}|` : ''}${morph ? `morph:${n.id}|` : ''}${matId}`;
      let b = batches.get(key);
      if (!b) {
        b = { key, group: n.group, zone: zone === '_' ? null : zone, material: matId, transparent: mat.opacity < 1 || !!mat.blend, pos: [], nor: [], uv: [], col: [], sources: new Set(), cast_shadow: false };
        if (n.skin) Object.assign(b, { skin: n.id, si: [], sw: [] });
        if (morph) Object.assign(b, { morph, mv: [] });
        if (mat.light?.channel >= 1) b.uv1 = [];   // a light map on the second UV set
        if (mat.shader) {
          // a translated ShaderMaterial: the streams its vertex shader reads
          if (mat.shader.attributes.some((a) => a.stream === 'texcoord1')) b.uv1 = [];
          b.custom = {};
          for (const a of mat.shader.attributes) {
            if (['position', 'normal', 'texcoord0', 'texcoord1', 'color', 'skin_index', 'skin_weight'].includes(a.stream)) continue;
            b.custom[a.stream] = { size: { float: 1, vec2: 2, vec3: 3, vec4: 4, int: 1, ivec2: 2, ivec3: 3, ivec4: 4, uint: 1 }[a.type] ?? 4, data: [] };
          }
        }
        batches.set(key, b);
      }
      b.sources.add(n.type === 'InstancedMesh.instance' ? n.parent : n.id);
      // with a translated customDepthMaterial, that material casts the shadow (its own batch below)
      b.cast_shadow ||= n.cast_shadow !== false && !n.mesh.depth_material;
      if (n.in_viewmodel) b.viewmodel = n.in_viewmodel;
      const useColor = mat.vertex_colors && C;
      // Bake the instance multiplier into the existing colour stream, keeping one shared material.
      const tint = n.mesh.instance_color;
      const multiplier = tint && useColor ? new THREE.Color().fromArray(tint).convertSRGBToLinear() : null;
      const mixed = multiplier && new THREE.Color();
      // custom attributes for a translated shader (normalize keeps them as custom_<name>)
      const custom = b.custom ? Object.entries(b.custom).map(([name, c]) => {
        const src = g.attributes[`custom_${name}`];
        // gl_VertexID: the vertex's index in its own geometry, unless normalize wrote one (instances)
        if (!src && name === 'tf_vertex_id') return { c, src: null, k: 0, vid: true };
        if (!src && name === 'tf_instance_id') return { c, src: null, k: 0 };
        if (!src) diag('warning', 'shader-attribute', n.id, `material ${matId} reads attribute ${name}, which this geometry lacks; it reads 0`);
        else if (src.itemSize !== c.size) diag('warning', 'shader-attribute', n.id, `attribute ${name} has ${src.itemSize} components; the shader declares ${c.size}`);
        return { c, src: src?.array, k: src?.itemSize ?? 0 };
      }) : null;
      // Three.js hands a shader the vertex colours as stored (linear); the IR keeps sRGB
      const shaderColor = mat.shader && C;
      for (let t = grp.start; t + 2 < grp.start + grp.count; t += 3) {
        const tri = flip ? [g.index[t], g.index[t + 2], g.index[t + 1]] : [g.index[t], g.index[t + 1], g.index[t + 2]];
        for (const i of tri) {
          v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(toGroup);
          b.pos.push(v.x, v.y, v.z);
          if (N) nn.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(normalM).normalize(); else nn.set(0, 1, 0);
          b.nor.push(nn.x, nn.y, nn.z);
          const texU = UV ? UV[i * 2] : 0, texV = UV ? UV[i * 2 + 1] : 0;
          if (transform) {
            b.uv.push(transform[0] * texU + transform[3] * texV + transform[6],
              transform[1] * texU + transform[4] * texV + transform[7]);
          } else b.uv.push(texU, texV);
          if (shaderColor) b.col.push(srgbToLinear(C[i * 4]), srgbToLinear(C[i * 4 + 1]), srgbToLinear(C[i * 4 + 2]), C[i * 4 + 3]);
          else if (multiplier) {
            mixed.fromArray(C, i * 4).convertSRGBToLinear().multiply(multiplier).convertLinearToSRGB();
            b.col.push(mixed.r, mixed.g, mixed.b, C[i * 4 + 3]);
          } else if (tint) b.col.push(tint[0], tint[1], tint[2], 1);
          else if (useColor) b.col.push(C[i * 4], C[i * 4 + 1], C[i * 4 + 2], C[i * 4 + 3]); else b.col.push(1, 1, 1, 1);
          if (custom) for (const { c, src, k, vid } of custom) for (let j = 0; j < c.size; j++) c.data.push(src && j < k ? src[i * k + j] : vid ? i : 0);
          if (b.morph) b.mv.push(i);
          // a shader reading uv1 on a geometry without one gets uv (as the browser preview sets it)
          if (b.uv1) { const U = UV1 || (mat.shader ? UV : null); b.uv1.push(U ? U[i * 2] : 0, U ? U[i * 2 + 1] : 0); }
          if (b.skin) { b.si.push(SI[i * 4], SI[i * 4 + 1], SI[i * 4 + 2], SI[i * 4 + 3]); b.sw.push(SW[i * 4], SW[i * 4 + 1], SW[i * 4 + 2], SW[i * 4 + 3]); }
        }
      }
      if (!UV && mat.maps && Object.keys(mat.maps).length) diag('warning', 'uv-missing', n.id, `material ${matId} has textures but the geometry has no UVs`);
    }
    // a translated customDepthMaterial: the whole mesh again, drawn only in shadow passes
    const dm = n.mesh.depth_material && ir.materials[n.mesh.depth_material];
    if (dm && n.cast_shadow !== false) {
      const key = `${n.group}|depth:${n.id}|${n.mesh.depth_material}`;
      const b = { key, group: n.group, zone: null, material: n.mesh.depth_material, depth: true, transparent: false, pos: [], nor: [], uv: [], col: [], sources: new Set([n.id]), cast_shadow: true, custom: {} };
      if (n.skin) Object.assign(b, { skin: n.id, si: [], sw: [] });
      if (dm.shader.attributes.some((a) => a.stream === 'texcoord1')) b.uv1 = [];
      for (const a of dm.shader.attributes) {
        if (['position', 'normal', 'texcoord0', 'texcoord1', 'color', 'skin_index', 'skin_weight'].includes(a.stream)) continue;
        b.custom[a.stream] = { size: { float: 1, vec2: 2, vec3: 3, vec4: 4 }[a.type] ?? 4, data: [] };
      }
      const custom = Object.entries(b.custom).map(([name, c]) => ({ c, src: g.attributes[`custom_${name}`]?.array, k: g.attributes[`custom_${name}`]?.itemSize ?? 0, vid: name === 'tf_vertex_id' }));
      for (let t = 0; t + 2 < g.index.length; t += 3) {
        const tri = flip ? [g.index[t], g.index[t + 2], g.index[t + 1]] : [g.index[t], g.index[t + 1], g.index[t + 2]];
        for (const i of tri) {
          v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(toGroup);
          b.pos.push(v.x, v.y, v.z);
          if (N) nn.set(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(normalM).normalize(); else nn.set(0, 1, 0);
          b.nor.push(nn.x, nn.y, nn.z);
          b.uv.push(UV ? UV[i * 2] : 0, UV ? UV[i * 2 + 1] : 0);
          b.col.push(C ? srgbToLinear(C[i * 4]) : 1, C ? srgbToLinear(C[i * 4 + 1]) : 1, C ? srgbToLinear(C[i * 4 + 2]) : 1, C ? C[i * 4 + 3] : 1);
          if (b.uv1) { const U = UV1 || UV; b.uv1.push(U ? U[i * 2] : 0, U ? U[i * 2 + 1] : 0); }
          for (const { c, src, k, vid } of custom) for (let j = 0; j < c.size; j++) c.data.push(src && j < k ? src[i * k + j] : vid ? i : 0);
          if (b.skin) { b.si.push(SI[i * 4], SI[i * 4 + 1], SI[i * 4 + 2], SI[i * 4 + 3]); b.sw.push(SW[i * 4], SW[i * 4 + 1], SW[i * 4 + 2], SW[i * 4 + 3]); }
        }
      }
      batches.set(key, b);
    }
  }
  const out = [];
  let i = 0;
  for (const b of [...batches.values()].sort((x, y) => x.key.localeCompare(y.key))) {
    if (!b.pos.length) continue;
    const box = new THREE.Box3().setFromArray(b.pos);
    out.push({
      id: `b${i++}_${b.material.replace(/[^a-z0-9_]/gi, '_')}`.slice(0, 60),
      key: b.key, group: b.group, zone: b.zone, material: b.material, transparent: b.transparent, cast_shadow: b.cast_shadow, viewmodel: b.viewmodel, depth: b.depth || undefined,
      pass: ir.materials[b.material]?.shader?.pass,
      positions: Float32Array.from(b.pos), normals: Float32Array.from(b.nor), uvs: Float32Array.from(b.uv), colors: Float32Array.from(b.col),
      triangles: b.pos.length / 9, sources: [...b.sources].sort(),
      ...(b.skin ? { skin: b.skin, skin_index: Float32Array.from(b.si), skin_weight: Float32Array.from(b.sw) } : {}),
      ...(b.morph ? { morph: b.morph, morph_vertex: Float32Array.from(b.mv) } : {}),
      ...(b.uv1 ? { uv1: Float32Array.from(b.uv1) } : {}),
      ...(b.custom ? { custom: Object.fromEntries(Object.entries(b.custom).map(([k, c]) => [k, { size: c.size, data: Float32Array.from(c.data) }])) } : {}),
      bounds: { min: box.min.toArray().map(r6), max: box.max.toArray().map(r6) },
    });
  }
  return out;
}

/**
 * Points, Lines and Sprites, merged per (motion group, kind, material) into
 * unlit batches. Every vertex carries the object's anchor point in group
 * space plus an `offset` the vertex shader adds after the view transform, as
 * Three.js does: a point's corner (-1..1, scaled by the material's size), a
 * sprite's corner in view-space units. Lines are vertex pairs (1-pixel line
 * primitives).
 */
export function prims(ir, groups) {
  const batches = new Map();
  const v = new THREE.Vector3();
  const QUAD = [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]];
  for (const n of ir.nodes) {
    if (!n.prim) continue;
    const matId = n.prim.material;
    const m = ir.materials[matId];
    const toGroup = M4(groups.get(n.group).world).invert().multiply(M4(n.world));
    const key = `${n.group}|${n.prim.kind}|${matId}`;
    let b = batches.get(key);
    if (!b) {
      b = { key, group: n.group, kind: n.prim.kind, material: matId, transparent: m.opacity < 1 || !!m.blend, pos: [], uv: [], col: [], off: [], sources: [] };
      batches.set(key, b);
    }
    b.sources.push(n.id);
    const uvt = m.uv_transform && new THREE.Matrix3().fromArray(m.uv_transform);
    const uv = (x, y) => { if (!uvt) return [x, y]; const w = new THREE.Vector2(x, y).applyMatrix3(uvt); return [w.x, w.y]; };
    const P = n.prim.positions, C = n.prim.colors;
    const color = (i) => (C ? [C[i * 4], C[i * 4 + 1], C[i * 4 + 2], C[i * 4 + 3]] : [1, 1, 1, 1]);
    if (n.prim.kind === 'sprite') {
      v.set(0, 0, 0).applyMatrix4(toGroup);
      const O = n.prim.offsets, UV = [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { b.pos.push(v.x, v.y, v.z); b.off.push(O[k * 2], O[k * 2 + 1]); b.uv.push(...uv(...UV[k])); b.col.push(1, 1, 1, 1); }
    } else if (n.prim.kind === 'points') {
      for (let i = 0; i < P.length / 3; i++) {
        v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(toGroup);
        const c = color(i);
        for (const [x, y] of QUAD) { b.pos.push(v.x, v.y, v.z); b.off.push(x, y); b.uv.push(...uv((x + 1) / 2, (y + 1) / 2)); b.col.push(...c); }
      }
    } else {
      for (const i of n.prim.segments) {
        v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(toGroup);
        b.pos.push(v.x, v.y, v.z); b.off.push(0, 0); b.uv.push(0, 0); b.col.push(...color(i));
      }
    }
  }
  const out = [];
  let i = 0;
  for (const b of [...batches.values()].sort((x, y) => x.key.localeCompare(y.key))) {
    if (!b.pos.length) continue;
    const m = ir.materials[b.material];
    out.push({
      id: `u${i++}_${b.kind}_${b.material.replace(/[^a-z0-9_]/gi, '_')}`.slice(0, 60),
      key: b.key, group: b.group, kind: b.kind, material: b.material, transparent: b.transparent,
      positions: Float32Array.from(b.pos), uvs: Float32Array.from(b.uv), colors: Float32Array.from(b.col), offsets: Float32Array.from(b.off),
      vertices: b.pos.length / 3, sources: b.sources.sort(),
      // x = kind (0 lines, 1 points, 2 sprite), y = point size, z = size attenuation, w = unused
      params: [{ lines: 0, points: 1, sprite: 2 }[b.kind], m.unlit.size, m.unlit.size_attenuation ? 1 : 0, 0],
    });
  }
  return out;
}

// --- collision ---------------------------------------------------------------

const deg = THREE.MathUtils.degToRad;
function shapeMatrix(s) {
  const q = new THREE.Quaternion();
  if (s.rotation) {
    // ThreeFold rotation order: Y, then X, then Z
    const [rx, ry, rz] = s.rotation.map(deg);
    q.setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ'));
  }
  return new THREE.Matrix4().compose(new THREE.Vector3(...(s.position || [0, 0, 0])), q, new THREE.Vector3(1, 1, 1));
}

/** Bounds of a node's subtree geometry in the node's local space. */
export function subtreeBounds(ir, nodeId) {
  const byId = new Map(ir.nodes.map((n) => [n.id, n]));
  const inv = M4(byId.get(nodeId).world).invert();
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  const inTree = (n) => { for (let c = n; c; c = byId.get(c.parent)) if (c.id === nodeId) return true; return false; };
  const own = byId.get(nodeId).group;
  // a mesh made its own game object only to keep a shader's object space moves with its parent
  const sameGroup = (n) => {
    let g = n.group;
    while (g !== own && byId.get(g)?.object_space) g = byId.get(byId.get(g).parent)?.group;
    return g === own;
  };
  for (const n of ir.nodes) {
    // a static object's bounds exclude parts that move on their own
    if (!n.mesh || !inTree(n) || !sameGroup(n)) continue;
    const m = inv.clone().multiply(M4(n.world));
    const P = ir.geometries[n.mesh.geometry].attributes.position.array;
    for (let i = 0; i < P.length; i += 3) box.expandByPoint(v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m));
  }
  return box;
}

function shapesOf(ir, node, spec) {
  if (spec.type === 'compound') return spec.shapes.map((s) => ({ ...s }));
  if (spec.type === 'bounds') {
    const b = subtreeBounds(ir, node.id);
    if (b.isEmpty()) return [];
    const size = b.getSize(new THREE.Vector3()).addScalar((spec.padding || 0) * 2);
    return [{ type: 'box', size: size.toArray().map((x) => Math.max(0.002, x)), position: b.getCenter(new THREE.Vector3()).toArray() }];
  }
  return [{ type: spec.type, size: spec.size, radius: spec.radius, height: spec.height, position: spec.position, rotation: spec.rotation }];
}

/** Move shapes into the owning motion group's space. */
function placeShapes(ir, groups, node, shapes, diag) {
  const group = groups.get(node.group);
  const toGroup = M4(group.world).invert().multiply(M4(node.world));
  const out = [];
  for (const s of shapes) {
    const m = toGroup.clone().multiply(shapeMatrix(s));
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), sc = new THREE.Vector3();
    m.decompose(p, q, sc);
    const uniform = Math.abs(sc.x - sc.y) < 1e-4 && Math.abs(sc.y - sc.z) < 1e-4;
    const shape = { type: s.type, position: p.toArray().map(r6), rotation: q.toArray().map(r6) };
    if (s.type === 'box') shape.size = s.size.map((x, i) => r6(Math.abs(x * sc.getComponent(i))));
    else {
      if (!uniform) diag('warning', 'collision-scale', node.id, `${s.type} under non-uniform scale uses the largest axis`);
      const k = Math.max(sc.x, sc.y, sc.z);
      shape.radius = r6(s.radius * k);
      if (s.type === 'capsule') shape.height = r6((s.height || s.radius * 2) * k);
    }
    out.push(shape);
  }
  return out;
}

export function collision(ir, groups, diag) {
  const bodies = new Map(); // key -> body
  const rootId = ir.nodes[0].id;
  const add = (node, shapes, opts) => {
    const kind = opts.trigger ? 'trigger' : node.group === rootId ? 'static' : 'kinematic';
    const key = `${node.group}|${kind}|${opts.group}|${(opts.mask || []).join(',')}`;
    let b = bodies.get(key);
    if (!b) { b = { group: node.group, type: kind, collision_group: opts.group, mask: opts.mask, shapes: [], sources: [] }; bodies.set(key, b); }
    b.shapes.push(...placeShapes(ir, groups, node, shapes, diag));
    b.sources.push(node.id);
  };
  for (const n of ir.nodes) {
    if (n.collision) {
      const shapes = shapesOf(ir, n, n.collision);
      if (!shapes.length) diag('warning', 'collision-empty', n.id, 'collision: bounds found no geometry');
      else add(n, shapes, { group: n.collision.group || 'world', mask: n.collision.mask || ['player', 'world'], trigger: n.collision.trigger });
    }
    const interactive = n.script || n.interaction || n.collectible || n.inspectable;
    if (interactive) {
      const target = n.interaction?.target;
      const shapes = target ? [target] : shapesOf(ir, n, { type: 'bounds', padding: 0.005 });
      if (shapes.length) add(n, shapes, { group: 'interact', mask: ['player'] });
      else diag('warning', 'interact-empty', n.id, 'interactive object has no geometry and no interaction.target');
    }
  }
  return [...bodies.values()];
}

// The script an object runs. `script` names one (a .ts path relative to the
// source, or threefold:<name> from stdlib/); the older behaviour metadata maps
// onto the standard scripts, which is all it ever meant: collectible first,
// then interaction (hinge, slider, switch, anything else a button), then
// inspectable, each with the object's lock.
export function scriptFor(n) {
  const lock = n.lock ? { lock: n.lock } : {};
  if (n.script) return { script: n.script, props: n.props || {} };
  if (n.collectible) return { script: 'threefold:collectible', props: { ...n.collectible, ...lock } };
  const it = n.interaction;
  if (it) {
    const std = { hinge: 'threefold:hinge', slider: 'threefold:slider', switch: 'threefold:switch' }[it.type];
    const { target, prompt, ...rest } = it;
    return { script: std || 'threefold:button', props: std ? { ...rest, ...lock } : { ...rest, event: it.type, ...lock } };
  }
  if (n.inspectable) return { script: 'threefold:inspectable', props: { ...n.inspectable } };
  return {};
}

export function objects(ir) {
  const out = {};
  for (const n of ir.nodes) {
    if (n.group !== n.id || !n.parent) continue;
    const o = { id: n.id, zone: n.zone };
    for (const k of ['interaction', 'container', 'collectible', 'inspectable', 'lock', 'power', 'persistent', 'anchors', 'custom', 'spawnable']) if (n[k] !== undefined) o[k] = n[k];
    if (n.contract) { const { warnings, ...c } = n.contract; o.contract = c; }
    Object.assign(o, scriptFor(n));
    // the motion group it moves with (a drawer for its contents)
    const pg = n.parent && ir.nodes.find((x) => x.id === n.parent)?.group;
    if (pg && pg !== ir.nodes[0].id) o.parent = pg;
    out[n.id] = o;
  }
  return out;
}

// A factory instantiates a single rigid game object. Never silently drop
// separately bound components or child groups from its copies.
function planFactories(ir, groups, batches, unlit, bodies, diag) {
  const templates = new Map(ir.nodes.filter(n => n.spawnable).map(n => [n.id, n.spawnable.capacity ?? 0]));
  if (!templates.size) return {};
  const invalid = (id, message) => diag('error', 'spawnable', id, 'Spawnable objects require ' + message);
  for (const g of groups.values()) {
    if (templates.has(g.parent)) invalid(g.parent, 'a single motion group. Spawn and parent independent children separately.');
    if (templates.has(g.id)) {
      if (!g.parent) invalid(g.id, 'a child of the world root. Wrap the template in a group.');
      for (let p = g; p; p = groups.get(p.parent)) {
        if (p.scale.some(s => Math.abs(s - 1) > 1e-5)) {
          invalid(g.id, 'unit object and parent scales. Scale the geometry inside the group.');
          break;
        }
      }
    }
  }
  for (const n of ir.nodes) {
    if (!templates.has(n.group)) continue;
    if (n.in_viewmodel || n.audio || n.pass !== undefined || n.type?.endsWith('Light') || n.instances != null)
      invalid(n.group, 'ordinary world meshes without lights, audio emitters or instance sets.');
  }
  for (const clip of ir.animations ?? []) {
    for (const t of clip.tracks) if (templates.has(t.node)) invalid(t.node, 'a transform independent of animation clips.');
  }
  let spawn_capacity = 0, spawn_meshes = 0, spawn_bodies = 0;
  for (const cap of templates.values()) spawn_capacity += cap;
  if (2 * spawn_capacity + groups.size + 8 > 2 ** 20)
    diag('error', 'spawnable', ir.nodes[0].id, 'Spawn capacity exceeds the Defold collection limit including same-frame replacements.');
  for (const batch of [...batches, ...unlit]) {
    if (!templates.has(batch.group)) continue;
    if (batch.skin || batch.morph || batch.kind || batch.depth || ir.materials[batch.material]?.shader)
      invalid(batch.group, 'rigid meshes with standard materials.');
    spawn_meshes += templates.get(batch.group);
  }
  for (const body of bodies) spawn_bodies += templates.get(body.group) ?? 0;
  return { factories: templates.size, spawn_capacity, spawn_meshes, spawn_bodies };
}

/** Run every stage. Returns { ir, groups, batches, bodies, objects, stats, diagnostics }. */
export function compile(ir, options) {
  const diagnostics = [...ir.diagnostics];
  const diag = (level, code, node, message) => diagnostics.push({ level, code, node, message });
  const groups = motionGroups(ir);
  const instances = planInstances(ir, groups, diag, options);
  const batches = batch(ir, groups, diag, instances.selected).concat(instances.batches);
  const unlit = prims(ir, groups);
  const bodies = collision(ir, groups, diag);
  const objs = objects(ir);
  // the interaction box (in the object's own space) tells the runtime where a
  // player aims at the object: the middle of the face turned towards them
  for (const b of bodies) {
    if (b.collision_group !== 'interact' || !objs[b.group] || !b.shapes[0]) continue;
    const s = b.shapes[0];
    if (s.type === 'box') objs[b.group].target = { center: s.position, size: s.size, rotation: s.rotation };
  }
  const stats = {
    ...planFactories(ir, groups, batches, unlit, bodies, diag),
    nodes: ir.nodes.length,
    meshes: ir.nodes.filter((n) => n.mesh).length,
    motion_groups: groups.size,
    batches: batches.length,
    unlit_batches: unlit.length,
    model_batches: instances.batches.length,
    model_instances: instances.batches.reduce((s, b) => s + b.instances.length, 0),
    draw_calls: batches.length + unlit.length,
    triangles: batches.reduce((s, b) => s + b.triangles, 0),
    vertices: batches.reduce((s, b) => s + b.positions.length / 3, 0),
    collision_bodies: bodies.length,
    collision_shapes: bodies.reduce((s, b) => s + b.shapes.length, 0),
    materials: Object.keys(ir.materials).length,
    lights: ir.lights.length,
    zones: Object.keys(ir.zones).length,
  };
  return { ir, groups, batches, instancing: instances.report, prims: unlit, bodies, objects: objs, stats, diagnostics };
}
export { bakeInteriorAO } from './ao.mjs';
