// Lossless compiler equivalence: semantic batching must
// not change what is drawn. This is an independent oracle: it re-derives the
// world-space triangle-corner stream of every mesh straight from the IR
// (nodes, world matrices, indexed geometry, material groups) and compares it
// with the world-space stream reconstructed from the compiled batches (group
// transform applied). Positions, normals, UVs, colours, material and winding
// are all compared; triangle order and corner rotation are canonicalised,
// because batching legitimately reorders them. It also checks that the
// emitted Defold .buffer files decode back to the batches.

import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';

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
export function trianglesFromIR(ir) {
  const out = [];
  for (const n of ir.nodes) {
    if (!n.mesh) continue;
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
    const m = M4(groups.get(b.group).world), nm = new THREE.Matrix3().getNormalMatrix(m);
    const n = b.positions.length / 3;
    const idx = Array.from({ length: n }, (_, i) => i);
    for (let t = 0; t < n; t += 3) {
      out.push({ mat: b.material, corners: canonical([t, t + 1, t + 2].map((i) => corner(b.positions, b.normals, b.uvs, b.colors, idx[i], m, nm, true))) });
    }
  }
  return out;
}

function close(a, b, offset = 0) {
  for (let i = 0; i < 3; i++) {
    const x = a[i], y = b[(i + offset) % 3];
    for (let k = 0; k < 3; k++) if (Math.abs(x[k] - y[k]) > TOL.position) return `position ${k}`;
    for (let k = 3; k < 6; k++) if (Math.abs(x[k] - y[k]) > TOL.normal) return 'normal';
    for (let k = 6; k < 8; k++) if (Math.abs(x[k] - y[k]) > TOL.uv) return 'uv';
    for (let k = 8; k < 12; k++) if (Math.abs(x[k] - y[k]) > TOL.color) return 'color';
  }
  return null;
}

/**
 * Compare the IR's triangles with the batches'. Returns { ok, triangles,
 * problems: [...] } where problems name the material and what differs.
 */
export function checkBatchEquivalence(compiled) {
  const A = trianglesFromIR(compiled.ir), B = trianglesFromBatches(compiled.batches, compiled.groups);
  const problems = [];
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
  return { ok: problems.length === 0, triangles: A.length, problems };
}

/**
 * The emitted .buffer files decode back to the batches (6-decimal text,
 * optional UV swap for materials whose grain runs vertically).
 */
export function checkBuffers(compiled, projectDir, uvSwapFor = () => false) {
  const problems = [];
  for (const b of compiled.batches) {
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
  return { ok: problems.length === 0, buffers: compiled.batches.length, problems };
}
