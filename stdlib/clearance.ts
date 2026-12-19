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
