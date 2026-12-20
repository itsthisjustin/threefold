// Lossless compiler equivalence: semantic batching must
// not change what is drawn. This is an independent oracle: it re-derives the
// world-space triangle-corner stream of every mesh straight from the IR
// (nodes, world matrices, indexed geometry, material groups) and compares it
// with the world-space stream reconstructed from the compiled batches (group
// transform applied). Positions, normals, UVs, colours, material and winding
// are all compared; triangle order and corner rotation are canonicalised,
// because batching legitimately reorders them. It also checks that the
// emitted Defold .buffer and Model .glb files decode back to the batches.

import fs from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import * as THREE from 'three';
import { splitGLB } from '../scene/glb.mjs';
import { localMatrix } from './instances.mjs';

const TOL = { position: 1e-4, normal: 1e-3, uv: 1e-4, color: 1e-3 };

const M4 = (a) => new THREE.Matrix4().fromArray(a);

// one corner: [px, py, pz, nx, ny, nz, u, v, r, g, b, a]
function corner(P, N, UV, C, i, m, nm, useColor, transform, tint) {
  const p = new THREE.Vector3(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]).applyMatrix4(m);
  const n = N ? new THREE.Vector3(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]).applyMatrix3(nm).normalize() : new THREE.Vector3(0, 1, 0);
  const uv = new THREE.Vector2(UV ? UV[i * 2] : 0, UV ? UV[i * 2 + 1] : 0);
  if (transform) uv.applyMatrix3(transform);
  const rgba = useColor && C ? [C[i * 4], C[i * 4 + 1], C[i * 4 + 2], C[i * 4 + 3]] : [1, 1, 1, 1];
  if (tint) {
    const rgb = new THREE.Color().setRGB(...tint, THREE.SRGBColorSpace);
    rgb.multiply(new THREE.Color().setRGB(rgba[0], rgba[1], rgba[2], THREE.SRGBColorSpace));
    rgb.getRGB(rgb, THREE.SRGBColorSpace);
    rgb.toArray(rgba);
  }
  return [p.x, p.y, p.z, n.x, n.y, n.z, uv.x, uv.y, ...rgba];
}

const keyOf = (c) => `${c[0].toFixed(3)},${c[1].toFixed(3)},${c[2].toFixed(3)}`;

// rotate a triangle so its smallest corner comes first (keeps the winding)
function canonical(tri) {
  let k = 0;
  for (let i = 1; i < 3; i++) if (keyOf(tri[i]) < keyOf(tri[k])) k = i;
  return [tri[k], tri[(k + 1) % 3], tri[(k + 2) % 3]];
}

const triKey = (mat, t) => `${mat}|${t.map(keyOf).join('|')}`;

/** World-space triangles from the IR, per material: [{ mat, corners: [c0, c1, c2] }]. */
export function trianglesFromIR(ir, shared = new Set()) {
  const out = [];
  for (const n of ir.nodes) {
    if (!n.mesh || shared.has(n.type === 'InstancedMesh.instance' ? n.parent : n.id)) continue;
    const g = ir.geometries[n.mesh.geometry];
    if (!g) continue;
    const m = M4(n.world), nm = new THREE.Matrix3().getNormalMatrix(m);
    const mirrored = m.determinant() < 0;
    const P = g.attributes.position.array, N = g.attributes.normal?.array, UV = g.attributes.uv?.array, C = g.attributes.color?.array;
    for (const grp of g.groups) {
      const mat = n.mesh.materials[grp.materialIndex] ?? n.mesh.materials[0];
      const useColor = ir.materials[mat]?.vertex_colors;
      const matrix = ir.version >= 2 && ir.materials[mat]?.uv_transform;
      const transform = matrix && new THREE.Matrix3().fromArray(matrix);
      for (let t = grp.start; t + 2 < grp.start + grp.count; t += 3) {
        // a mirrored transform reverses the winding; the drawn triangle is the re-wound one
        const ids = mirrored ? [g.index[t], g.index[t + 2], g.index[t + 1]] : [g.index[t], g.index[t + 1], g.index[t + 2]];
        out.push({ mat, corners: canonical(ids.map((i) => corner(P, N, UV, C, i, m, nm, useColor, transform, n.mesh.instance_color))) });
      }
    }
  }
  return out;
}

/** World-space triangles reconstructed from compiled batches. */
export function trianglesFromBatches(batches, groups) {
  const out = [];
  for (const b of batches) {
    const base = M4(groups.get(b.group).world);
    if (b.instances) base.multiply(localMatrix(b.base));
    for (const copy of b.instances ?? [null]) {
      const m = copy ? base.clone().multiply(localMatrix(copy)) : base;
      const nm = new THREE.Matrix3().getNormalMatrix(m);
      const n = b.indices?.length ?? b.positions.length / 3;
      for (let t = 0; t < n; t += 3) {
        out.push({ mat: b.material, corners: canonical([t, t + 1, t + 2].map(i =>
          corner(b.positions, b.normals, b.uvs, b.colors, b.indices?.[i] ?? i, m, nm, true, null, copy?.color))) });
      }
    }
  }
  return out;
}

function cornerDifference(x, y) {
  for (let k = 0; k < x.length; k++) {
    const field = k < 3 ? 'position' : k < 6 ? 'normal' : k < 8 ? 'uv' : 'color';
    if (!(Math.abs(x[k] - y[k]) <= TOL[field])) return field;
  }
  return null;
}

function close(a, b, offset = 0) {
  for (let i = 0; i < 3; i++) {
    const difference = cornerDifference(a[i], b[(i + offset) % 3]);
    if (difference) return difference;
  }
  return null;
}

// Verify the indexed shape once and the world transforms and tints in
// source order. Expanding a large field into two complete corner streams
// would defeat the memory savings, and also miss swapped gameplay indices.
function checkModels({ ir, groups, batches }, problems) {
  const shared = new Set(), sets = new Map();
  for (const b of batches) if (b.instances) {
    const nodes = [];
    for (const id of b.sources) {
      if (shared.has(id)) problems.push(b.id + ': duplicate instance set');
      shared.add(id);
      sets.set(id, nodes);
    }
  }
  // Reconstruct source order independently of the batch's copy order.
  for (const n of ir.nodes) {
    if (n.type === 'InstancedMesh.instance') sets.get(n.parent)?.push(n);
    else if (n.mesh) sets.get(n.id)?.push(n);
  }
  let triangles = 0;
  const same = (a, b, tol) => a?.length === b?.length && (!a || a.every((v, i) => Math.abs(v - b[i]) <= tol));
  for (const b of batches) if (b.instances) {
    const nodes = sets.get(b.sources[0]);
    if (!nodes?.length || nodes.length !== b.instances.length) {
      problems.push(b.id + ': instance count differs');
      continue;
    }
    const geometry = nodes[0].mesh.geometry;
    const g = ir.geometries[geometry], mat = ir.materials[b.material];
    triangles += g.index.length / 3 * nodes.length;
    if (!mat || !same(g.index, b.indices, 0) || b.triangles !== g.index.length / 3 * nodes.length) {
      problems.push(b.id + ': material, triangle count or indices differ');
      continue;
    }
    const a = g.attributes;
    const uv = mat.uv_transform && ir.version >= 2 ? new THREE.Matrix3().fromArray(mat.uv_transform) : null;
    const m = new THREE.Matrix4(), nm = new THREE.Matrix3();
    if (!same(mat.light?.channel >= 1 ? a.uv1?.array : undefined, b.uv1, TOL.uv))
      problems.push(b.id + ': second UV set differs');
    for (const i of new Set(g.index)) {
      const src = corner(a.position.array, a.normal?.array, a.uv?.array, a.color?.array, i, m, nm, mat.vertex_colors, uv);
      const dst = corner(b.positions, b.normals, b.uvs, b.colors, i, m, nm, true);
      const difference = cornerDifference(src, dst);
      if (difference) { problems.push(b.id + ': vertex ' + i + ' ' + difference + ' differs'); break; }
    }
    const base = M4(groups.get(b.group).world).multiply(localMatrix(b.base));
    for (const [i, n] of nodes.entries()) {
      const pose = b.instances[i], world = base.clone().multiply(localMatrix(pose));
      if ((b.repeated && (n.id !== b.sources[i] || n.group !== b.group || n.zone !== b.zone)) ||
          (n.mesh.geometry !== geometry && !isDeepStrictEqual(ir.geometries[n.mesh.geometry], g)) ||
          n.mesh.materials[0] !== b.material ||
          n.cast_shadow !== b.cast_shadow || !same(n.world, world.elements, TOL.position) ||
          !same(n.mesh.instance_color, pose.color, TOL.color)) {
        problems.push(b.id + ': instance ' + i + ' geometry, material, shadow, transform or color differs');
        break;
      }
    }
  }
  return { shared, triangles };
}

/**
 * Compare the IR's triangles with the batches'. Returns { ok, triangles,
 * problems: [...] } where problems name the material and what differs.
 */
export function checkBatchEquivalence(compiled) {
  const problems = [];
  const { shared, triangles } = checkModels(compiled, problems);
  const A = trianglesFromIR(compiled.ir, shared);
  const B = trianglesFromBatches(compiled.batches.filter(b => !b.instances), compiled.groups);
  if (A.length !== B.length) problems.push(`triangle count: IR ${A.length}, batches ${B.length}`);
  // bucket by quantised key, then match within tolerance (robust to rounding at bucket edges)
  const buckets = new Map();
  for (const t of B) { const k = triKey(t.mat, t.corners); (buckets.get(k) || buckets.set(k, []).get(k)).push(t); }
  const unmatched = [];
  for (const t of A) {
    const list = buckets.get(triKey(t.mat, t.corners));
    const i = list ? list.findIndex((u) => !close(t.corners, u.corners)) : -1;
    if (i >= 0) list.splice(i, 1); else unmatched.push(t);
  }
  const leftovers = [...buckets.values()].flat();
  // Float32 rounding at a bucket edge can also change the first corner
  // chosen by canonical(). Try cyclic shifts only, preserving winding.
  for (const t of [...unmatched]) {
    const i = leftovers.findIndex((u) => u.mat === t.mat &&
      [0, 1, 2].some(offset => !close(t.corners, u.corners, offset)));
    if (i >= 0) { leftovers.splice(i, 1); unmatched.splice(unmatched.indexOf(t), 1); }
  }
  const byMat = (list) => list.reduce((acc, t) => ((acc[t.mat] = (acc[t.mat] || 0) + 1), acc), {});
  if (unmatched.length) {
    const t = unmatched[0];
    const near = leftovers.find((u) => u.mat === t.mat && keyOf(u.corners[0]) === keyOf(t.corners[0]));
    problems.push(`${unmatched.length} source triangle(s) missing or changed in the batches (${JSON.stringify(byMat(unmatched))})` +
      `; first at [${t.corners[0].slice(0, 3).map((v) => v.toFixed(4)).join(', ')}]${near ? ` (${close(t.corners, near.corners)} differs)` : ''}`);
  }
  if (leftovers.length) problems.push(`${leftovers.length} batch triangle(s) with no source (${JSON.stringify(byMat(leftovers))})`);
  return { ok: problems.length === 0, triangles: triangles + A.length, problems };
}

function checkModelFile(b, projectDir, sources) {
  const file = sources[b.id]?.glb;
  if (!/^\/main\/render\/\w+\.glb$/.test(file)) throw Error('missing shared geometry reference');
  const model = fs.readFileSync(path.join(projectDir, 'main/render', b.id + '.model'), 'utf8');
  if (!model.includes('mesh: "' + file + '"')) throw Error('Model references the wrong GLB');
  const { json, bin } = splitGLB(fs.readFileSync(path.join(projectDir, file)));
  const primitive = json.meshes[0].primitives[0];
  const streams = [
    ['POSITION', b.positions, 3], ['NORMAL', b.normals, 3], ['TEXCOORD_0', b.uvs, 2],
    ['COLOR_0', b.colors, 4], ['indices', b.indices, 1],
  ];
  if (b.uv1) streams.push(['TEXCOORD_1', b.uv1, 2]);
  for (const [name, arr, size] of streams) {
    const a = json.accessors[size === 1 ? primitive.indices : primitive.attributes[name]];
    const view = json.bufferViews[a?.bufferView];
    if (!a || !view || view.buffer !== 0 || a.componentType !== (size === 1 ? 5123 : 5126) ||
        a.type !== (size === 1 ? 'SCALAR' : 'VEC' + size) || a.count * size !== arr.length ||
        view.byteLength !== arr.byteLength || a.byteOffset || view.byteStride) throw Error(name + ' layout differs');
    for (let i = 0; i < arr.length; i++) {
      const offset = (view.byteOffset ?? 0) + arr.BYTES_PER_ELEMENT * i;
      const got = size === 1 ? bin.readUInt16LE(offset) : bin.readFloatLE(offset);
      const expected = size === 2 && i % 2 ? Math.fround(1 - arr[i]) : arr[i];
      if (got !== expected) throw Error(name + '[' + i + '] differs');
    }
  }
  return file;
}

/**
 * The emitted .buffer files decode back to the batches (6-decimal text,
 * optional UV swap for materials whose grain runs vertically).
 */
export function checkBuffers(compiled, projectDir, uvSwapFor = () => false) {
  const problems = [], models = new Set();
  let buffers = 0, sources;
  for (const b of compiled.batches) {
    if (b.instances) {
      try {
        sources ??= JSON.parse(fs.readFileSync(path.join(projectDir, 'main/generated/sources.json'), 'utf8')).batches;
        models.add(checkModelFile(b, projectDir, sources));
      } catch (e) { problems.push(b.id + '.glb: ' + e.message); }
      continue;
    }
    buffers++;
    const file = path.join(projectDir, 'main/render', `${b.id}.buffer`);
    if (!fs.existsSync(file)) { problems.push(`${b.id}.buffer: missing`); continue; }
    const streams = Object.fromEntries(JSON.parse(fs.readFileSync(file, 'utf8')).map((s) => [s.name, s.data]));
    const swap = uvSwapFor(b);
    const want = { position: b.positions, normal: b.normals, texcoord0: swap ? b.uvs.map((_, i) => b.uvs[i ^ 1]) : b.uvs, color: b.colors };
    for (const [name, arr] of Object.entries(want)) {
      const got = streams[name];
      if (!got || got.length !== arr.length) { problems.push(`${b.id}.buffer: ${name} has ${got?.length ?? 0} values, expected ${arr.length}`); continue; }
      for (let i = 0; i < arr.length; i++) if (Math.abs(got[i] - arr[i]) > 2e-6) { problems.push(`${b.id}.buffer: ${name}[${i}] = ${got[i]}, expected ${arr[i]}`); break; }
    }
  }
  return { ok: problems.length === 0, buffers, models: models.size, problems };
}
