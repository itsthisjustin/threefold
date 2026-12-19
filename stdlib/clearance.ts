// Ground-plane distances in metres. Yaw is a heading in radians from -Z toward +X.
export interface Footprint { halfWidth: number; halfDepth: number; forward: number }

/** Separating-axis test against an axis-aligned box. Touching edges are clear. */
export function overlapsBox(box: Footprint, x: number, z: number, yaw: number,
  bx: number, bz: number, w: number, d: number): boolean {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const dx = bx - x - box.forward * s, dz = bz - z + box.forward * c;
  const u = Math.abs(s), v = Math.abs(c);
  const width = box.halfWidth, depth = box.halfDepth;
  return Math.abs(dx) < w + width * v + depth * u && Math.abs(dz) < d + width * u + depth * v
    && Math.abs(dx * c + dz * s) < width + u * d + v * w
    && Math.abs(dx * s - dz * c) < depth + u * w + v * d;
}

/** Last clear distance before the first blocked sample, or undefined on a clear path.
 * Choose a step smaller than the narrowest obstacle along the path. */
export function pathClearance(limit: number, step: number,
  blocked: (this: void, distance: number) => boolean): number | undefined {
  if (!(step > 0) || !Number.isFinite(limit)) throw new Error('Expected a positive step and finite path length');
  const count = Math.ceil(limit / step);
  for (let i = 0; i <= count; i++) {
    let hi = Math.min(i * step, limit);
    if (!blocked(hi)) continue;
    if (i === 0) return 0;
    let lo = (i - 1) * step;
    for (let j = 0; j < 8; j++) {
      const mid = (lo + hi) * .5;
      if (blocked(mid)) hi = mid;
      else lo = mid;
    }
    return lo;
  }
}

/** A rotated obstacle in the XZ plane. cos/sin are computed once from a
 * Three.js Y rotation. The local X basis in world space is (cos, -sin). */
export interface GroundBox {
  x: number; z: number; halfX: number; halfZ: number; cos: number; sin: number
}

/** Minimum translation to clear one solid. Handles points inside the box,
 * parallel motion along a face, and the actual rounded corner of a disc. */
export function separateCircle(box: GroundBox, x: number, z: number, radius: number) {
  const dx = x - box.x, dz = z - box.z;
  const u = dx * box.cos - dz * box.sin, v = dx * box.sin + dz * box.cos;
  let a = u - Math.max(-box.halfX, Math.min(box.halfX, u));
  let b = v - Math.max(-box.halfZ, Math.min(box.halfZ, v));
  const d2 = a*a + b*b;
  if (d2 >= radius * radius) return undefined;
  if (d2 > 0) {
    const k = radius / Math.sqrt(d2) - 1;
    a *= k;
    b *= k;
  } else if (box.halfX - Math.abs(u) < box.halfZ - Math.abs(v)) {
    a = (u < 0 ? -1 : 1) * (box.halfX + radius) - u;
  } else {
    b = (v < 0 ? -1 : 1) * (box.halfZ + radius) - v;
  }
  return { x: a * box.cos + b * box.sin, z: b * box.cos - a * box.sin };
}

/** Segment/box entry fraction, including endpoints. Optional padding
 * expands the two half extents independently for conservative sight lines. */
export function segmentBox(box: GroundBox, x: number, z: number, endX: number, endZ: number, padding = 0) {
  const dx = x - box.x, dz = z - box.z;
  const u = dx * box.cos - dz * box.sin, v = dx * box.sin + dz * box.cos;
  const du = (endX - x) * box.cos - (endZ - z) * box.sin;
  const dv = (endX - x) * box.sin + (endZ - z) * box.cos;
  const w = box.halfX + padding, h = box.halfZ + padding;
  let first = 0, last = 1;
  if (Math.abs(du) < 1e-9) {
    if (Math.abs(u) > w) return undefined;
  } else {
    const a = (-w - u) / du, b = (w - u) / du;
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  if (Math.abs(dv) < 1e-9) {
    if (Math.abs(v) > h) return undefined;
  } else {
    const a = (-h - v) / dv, b = (h - v) / dv;
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  return first <= last ? first : undefined;
}

/** First waypoint around one oriented obstacle, or undefined on a clear
 * segment. Re-evaluate while steering. This is a local detour for isolated
 * props, not a route through a maze. Keep circle separation for contact. */
export function boxDetour(box: GroundBox, x: number, z: number, endX: number, endZ: number, radius: number) {
  // Discs can start against a face or rounded corner. Keep targets slightly
  // wider than the test box to allow a fixed simulation step past the edge.
  const inset = radius * .99;
  if (segmentBox(box, x, z, endX, endZ, inset) === undefined) return undefined;
  const u = (x - box.x) * box.cos - (z - box.z) * box.sin;
  const v = (x - box.x) * box.sin + (z - box.z) * box.cos;
  const a = (endX - box.x) * box.cos - (endZ - box.z) * box.sin;
  const b = (endX - box.x) * box.sin + (endZ - box.z) * box.cos;
  // The padded rectangle overestimates the four round corners. A
  // segment missing the solid is blocked only if a corner lies within
  // the swept radius (the caller separates the two endpoints).
  if (radius > 0 && segmentBox(box, x, z, endX, endZ) === undefined) {
    const du = a-u, dv = b-v;
    const length2 = du*du + dv*dv;
    if (length2 < 1e-10) return undefined;
    let clear = true;
    for (let i = 0; i < 4; i++) {
      const cu = (i < 2 ? -box.halfX : box.halfX) - u;
      const cv = (i % 2 === 0 ? -box.halfZ : box.halfZ) - v;
      const t = Math.max(0, Math.min(1, (cu*du + cv*dv) / length2));
      const ex = cu - t*du, ez = cv - t*dv;
      if (ex*ex + ez*ez < inset*inset) clear = false;
    }
    if (clear) return undefined;
  }
  const w = box.halfX + radius + .05, h = box.halfZ + radius + .05;
  let best = Infinity, firstX = 0, firstZ = 0;
  for (let i = 0; i < 4; i++) {
    const sx = i < 2 ? -1 : 1, sz = i % 2 === 0 ? -1 : 1;
    // A corner is reachable if the start lies outside either adjoining
    // face. When inside a padded corner we can also step straight out.
    if (sx*u < box.halfX + inset && sz*v < box.halfZ + inset &&
        !(sx*u >= box.halfX && sz*v >= box.halfZ)) continue;
    const dx = sx*w-u, dz = sz*h-v;
    if (dx*dx + dz*dz < .04*.04) continue;
    for (let j = 0; j < 4; j++) {
      const tx = j < 2 ? -1 : 1, tz = j % 2 === 0 ? -1 : 1;
      if (tx*a < box.halfX + inset && tz*b < box.halfZ + inset &&
          !(tx*a >= box.halfX && tz*b >= box.halfZ)) continue;
      const ax = tx*w-a, az = tz*h-b;
      const cost = Math.sqrt(dx*dx + dz*dz) + Math.abs(sx-tx)*w + Math.abs(sz-tz)*h + Math.sqrt(ax*ax + az*az);
      if (cost < best) {
        best = cost;
        firstX = sx*w;
        firstZ = sz*h;
      }
    }
  }
  if (best === Infinity) return undefined;
  return { x: box.x + firstX * box.cos + firstZ * box.sin, z: box.z + firstZ * box.cos - firstX * box.sin };
}
