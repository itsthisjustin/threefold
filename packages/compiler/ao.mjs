// Compile stage: bake local AO into the batches (optional; a source opts in
// with `export const ao = true | { radius, samples, strength }`, and
// THREEFOLD_NO_AO=1 turns it off for a build).
//
// Batches of one motion group share a frame, so each group is baked against
// its own triangles: the static world against the static world, a drawer
// against itself. Transparent batches (glass) don't occlude.

import { AO_DEFAULTS, buildBVH, bakeAO } from '../scene/ao.mjs';
import { instancesAffectAO } from './instances.mjs';

function requireExpanded(batches) {
  if (batches.some(b => b.instances))
    throw Error('Baking AO needs individual vertices. Use compile(ir, { bakedAO: true }).');
}

export function bakeBatchesAO(batches, opts = {}) {
  requireExpanded(batches);
  const o = { ...AO_DEFAULTS, ...opts };
  const t0 = performance.now();
  const groups = new Map();
  for (const b of batches) { if (!groups.has(b.group)) groups.set(b.group, []); groups.get(b.group).push(b); }
  let vertices = 0, sum = 0;
  for (const list of groups.values()) {
    const occluders = list.filter((b) => !b.transparent);
    const total = occluders.reduce((s, b) => s + b.positions.length, 0);
    const tris = new Float32Array(total);
    let at = 0;
    for (const b of occluders) { tris.set(b.positions, at); at += b.positions.length; }
    const bvh = buildBVH(tris);
    for (const b of list) {
      b.ao = bakeAO(b.positions, b.normals, bvh, o);
      vertices += b.ao.length;
      for (const v of b.ao) sum += v;
    }
  }
  return { ...o, vertices, mean: vertices ? Math.round((sum / vertices) * 1000) / 1000 : 1, ms: Math.round(performance.now() - t0) };
}

// Restrict the static-world bake to indoor volumes. Keep whole triangles
// crossing each box and a radius of neighbours for rays near its boundary.
export function bakeInteriorAO(compiled, volumes, options = {}) {
  const batches = compiled.batches.filter(b => b.group === compiled.ir.nodes[0].id && !b.transparent && !b.skin && !b.morph);
  return bakeStaticAO(batches, volumes, options);
}

export function bakeStaticAO(batches, volumes, options = {}) {
  const radius = options.radius ?? AO_DEFAULTS.radius;
  if (!Array.isArray(volumes) || !volumes.length) throw Error('ao.volumes must be a nonempty array');
  const boxes = volumes.map(({ position, size }) => {
    if (position?.length !== 3 || size?.length !== 3 || !position.every(Number.isFinite) ||
        !size.every(x => Number.isFinite(x) && x > 0)) throw Error('Expected an AO volume with position and positive size');
    return { lo: position.map((v,i) => v-size[i]/2), hi: position.map((v,i) => v+size[i]/2) };
  });
  function intersects(p, i, margin) {
    for (const {lo, hi} of boxes) {
      let axis = 0;
      for (; axis < 3; axis++) {
        const k = i+axis;
        if (Math.min(p[k],p[k+3],p[k+6]) > hi[axis]+margin ||
            Math.max(p[k],p[k+3],p[k+6]) < lo[axis]-margin) break;
      }
      if (axis === 3) return true;
    }
    return false;
  }
  const receivers = [], triangles = [];
  for (const batch of batches) {
    if (batch.instances) {
      if (instancesAffectAO(batch, volumes, radius)) requireExpanded([batch]);
      continue;
    }
    const p = batch.positions, indices = [];
    for (let i = 0; i < p.length; i += 9) {
      if (!intersects(p, i, radius)) continue;
      for (let j = 0; j < 9; j++) triangles.push(p[i+j]);
      if (intersects(p, i, 0)) indices.push(i);
    }
    if (indices.length) receivers.push({batch, indices});
  }
  const bvh = buildBVH(new Float32Array(triangles));
  let vertices = 0, shaded = 0;
  for (const {batch, indices} of receivers) {
    const select = values => {
      const data = new Float32Array(indices.length*9);
      indices.forEach((start,i) => {
        for (let j=0; j<9; j++) data[i*9+j] = values[start+j];
      });
      return data;
    };
    const ao = bakeAO(select(batch.positions), select(batch.normals), bvh, options);
    batch.ao ??= new Float32Array(batch.positions.length/3).fill(1);
    indices.forEach((start,i) => {
      for (let j=0; j<3; j++) {
        const k = start/3+j;
        if (!boxes.some(({lo,hi}) => lo.every((v,a) => batch.positions[3*k+a]>=v && batch.positions[3*k+a]<=hi[a]))) continue;
        batch.ao[k] = ao[i*3+j];
        vertices++;
        if (batch.ao[k]<.99) shaded++;
      }
    });
  }
  return { vertices, shaded };
}
