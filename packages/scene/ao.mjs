// Local ambient occlusion, baked per vertex.
//
// For every vertex, cosine-weighted rays over the hemisphere around its normal
// look for geometry within `radius`; the closer the hit, the more occluded.
// It is local: a moving part is occluded only by its own geometry (its
// surroundings change as it moves), static geometry by all static geometry.
// The result darkens only ambient and environment light (not the sun or point
// lights), in Defold through the `ao` vertex stream and in the browser
// preview through Three.js's own ambient-occlusion term.
//
// Pure JS with no Node or browser APIs: the compiler and the browser preview
// run exactly this code, so both targets bake the same values.

export const AO_DEFAULTS = { radius: 0.35, samples: 32, strength: 1.0, bias: 0.002, maxEdge: null };
// maxEdge (default 4 x radius): triangles with a longer edge get no AO. Per-vertex
// AO on a two-triangle wall smears its corners' occlusion across the whole
// wall; large surfaces need per-texel AO (lightmaps), not this.

// --- a small bounding-volume hierarchy over triangles -----------------------

/** tris: Float32Array, 9 floats per triangle (world or group space). */
export function buildBVH(tris) {
  const n = tris.length / 9;
  const order = new Uint32Array(n);
  const cx = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    for (let k = 0; k < 3; k++) cx[i * 3 + k] = (tris[i * 9 + k] + tris[i * 9 + 3 + k] + tris[i * 9 + 6 + k]) / 3;
  }
  const nodes = []; // { min, max, left, right, start, count }
  function bounds(start, count) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < start + count; i++) {
      const t = order[i] * 9;
      for (let v = 0; v < 3; v++) for (let k = 0; k < 3; k++) {
        const x = tris[t + v * 3 + k];
        if (x < min[k]) min[k] = x;
        if (x > max[k]) max[k] = x;
      }
    }
    return { min, max };
  }
  function build(start, count) {
    const b = bounds(start, count);
    const id = nodes.length;
    nodes.push({ ...b, start, count, left: -1, right: -1 });
    if (count <= 4) return id;
    const ext = [0, 1, 2].map((k) => b.max[k] - b.min[k]);
    const axis = ext.indexOf(Math.max(...ext));
    const slice = Array.from(order.subarray(start, start + count)).sort((a, c) => cx[a * 3 + axis] - cx[c * 3 + axis]);
    order.set(slice, start);
    const half = count >> 1;
    nodes[id].left = build(start, half);
    nodes[id].right = build(start + half, count - half);
    nodes[id].count = 0;
    return id;
  }
  if (n) build(0, n);
  return { tris, order, nodes };
}

function hitBox(node, o, inv, tmax) {
  let t0 = 0, t1 = tmax;
  for (let k = 0; k < 3; k++) {
    let a = (node.min[k] - o[k]) * inv[k], b = (node.max[k] - o[k]) * inv[k];
    if (a > b) { const s = a; a = b; b = s; }
    if (a > t0) t0 = a;
    if (b < t1) t1 = b;
    if (t0 > t1) return false;
  }
  return true;
}

/** Nearest hit distance along d (unit) within tmax, or Infinity. After the
 *  call, raycast.back says whether that hit was a back face (the ray started
 *  inside a solid) and raycast.tri which triangle it was (its index in tris / 9). */
export function raycast(bvh, o, d, tmax) {
  raycast.back = false;
  raycast.tri = -1;
  const { tris, order, nodes } = bvh;
  if (!nodes.length) return Infinity;
  const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
  let best = tmax;
  const stack = [0];
  while (stack.length) {
    const node = nodes[stack.pop()];
    if (!hitBox(node, o, inv, best)) continue;
    if (node.left >= 0) { stack.push(node.left, node.right); continue; }
    for (let i = node.start; i < node.start + node.count; i++) {
      const t = order[i] * 9;
      // Moller-Trumbore, both faces
      const e1x = tris[t + 3] - tris[t], e1y = tris[t + 4] - tris[t + 1], e1z = tris[t + 5] - tris[t + 2];
      const e2x = tris[t + 6] - tris[t], e2y = tris[t + 7] - tris[t + 1], e2z = tris[t + 8] - tris[t + 2];
      const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
      const det = e1x * px + e1y * py + e1z * pz;
      if (Math.abs(det) < 1e-12) continue;
      const id = 1 / det;
      const sx = o[0] - tris[t], sy = o[1] - tris[t + 1], sz = o[2] - tris[t + 2];
      const u = (sx * px + sy * py + sz * pz) * id;
      if (u < 0 || u > 1) continue;
      const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
      const v = (d[0] * qx + d[1] * qy + d[2] * qz) * id;
      if (v < 0 || u + v > 1) continue;
      const dist = (e2x * qx + e2y * qy + e2z * qz) * id;
      if (dist > 1e-6 && dist < best) {
        best = dist;
        raycast.tri = order[i];
        // geometric normal e1 x e2 (counter-clockwise front): back if it faces along d
        const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x;
        raycast.back = nx * d[0] + ny * d[1] + nz * d[2] > 0;
      }
    }
  }
  return best < tmax ? best : Infinity;
}

// --- the bake ----------------------------------------------------------------

/** A fixed cosine-weighted hemisphere set (Hammersley), around +Z. */
function hemisphere(samples) {
  const out = [];
  for (let i = 0; i < samples; i++) {
    let bits = i, rad = 0, f = 0.5;
    while (bits) { if (bits & 1) rad += f; bits >>= 1; f /= 2; }
    const u = (i + 0.5) / samples, phi = 2 * Math.PI * rad;
    const r = Math.sqrt(u);
    out.push([r * Math.cos(phi), r * Math.sin(phi), Math.sqrt(Math.max(0, 1 - u))]);
  }
  return out;
}

/**
 * AO for points with normals (Float32Array, 3 per vertex) against a BVH.
 * Returns Float32Array: 1 = open sky, lower = occluded. Identical
 * position + normal pairs are computed once.
 */
export function bakeAO(points, normals, bvh, opts = {}) {
  const { radius, samples, strength, bias } = { ...AO_DEFAULTS, ...opts };
  const maxEdge = opts.maxEdge ?? 4 * radius;
  const H = hemisphere(samples);
  const n = points.length / 3;
  const out = new Float32Array(n);
  const cache = new Map();
  const q = (x) => Math.round(x * 1e4);
  // non-indexed input (3 corners per triangle): large triangles get no AO
  const big = new Uint8Array(n);
  if (n % 3 === 0) {
    for (let t = 0; t < n; t += 3) {
      const e = (a, b) => Math.hypot(points[a * 3] - points[b * 3], points[a * 3 + 1] - points[b * 3 + 1], points[a * 3 + 2] - points[b * 3 + 2]);
      if (Math.max(e(t, t + 1), e(t + 1, t + 2), e(t + 2, t)) > maxEdge) big[t] = big[t + 1] = big[t + 2] = 1;
    }
  }
  for (let i = 0; i < n; i++) {
    if (big[i]) { out[i] = 1; continue; }
    const p = [points[i * 3], points[i * 3 + 1], points[i * 3 + 2]];
    let N = [normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]];
    const len = Math.hypot(...N) || 1; N = N.map((x) => x / len);
    const key = `${q(p[0])},${q(p[1])},${q(p[2])},${q(N[0])},${q(N[1])},${q(N[2])}`;
    const hit = cache.get(key);
    if (hit !== undefined) { out[i] = hit; continue; }
    // tangent frame around N
    const up = Math.abs(N[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let T = [up[1] * N[2] - up[2] * N[1], up[2] * N[0] - up[0] * N[2], up[0] * N[1] - up[1] * N[0]];
    const tl = Math.hypot(...T); T = T.map((x) => x / tl);
    const B = [N[1] * T[2] - N[2] * T[1], N[2] * T[0] - N[0] * T[2], N[0] * T[1] - N[1] * T[0]];
    const o = [p[0] + N[0] * bias, p[1] + N[1] * bias, p[2] + N[2] * bias];
    let occ = 0, inside = 0;
    for (const h of H) {
      const d = [T[0] * h[0] + B[0] * h[1] + N[0] * h[2], T[1] * h[0] + B[1] * h[1] + N[1] * h[2], T[2] * h[0] + B[2] * h[1] + N[2] * h[2]];
      const t = raycast(bvh, o, d, radius);
      if (t === Infinity) continue;
      if (raycast.back) inside++;                  // started inside a solid: not occlusion
      else occ += 1 - t / radius;                  // linear falloff: touching = 1, at the radius = 0
    }
    // a vertex embedded in another solid (overlapping boxes) is hidden: no AO,
    // or its triangles would carry the darkness onto visible faces
    const ao = inside * 2 > samples ? 1 : Math.max(0, 1 - strength * occ / Math.max(1, samples - inside));
    cache.set(key, ao);
    out[i] = ao;
  }
  return out;
}

/** Triangles of a non-indexed position array (9 floats per triangle). */
export function trianglesOf(positions) { return positions instanceof Float32Array ? positions : Float32Array.from(positions); }
