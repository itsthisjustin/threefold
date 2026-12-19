/** Traverse a centred XZ grid in ray order. The start cell is skipped.
 * Return true from visit to stop. Corner ties cross X first to keep the
 * visited cells edge-connected. Direction need not be normalised. */
export function gridRay(x: number, z: number, dx: number, dz: number, size: number, limit: number,
  visit: (this: void, column: number, row: number, stepX: number, stepZ: number, t: number) => boolean): void {
  if (!(size > 0) || !Number.isFinite(limit) || (!dx && !dz)) return;
  let a = Math.floor(x / size + .5), b = Math.floor(z / size + .5);
  const sx = dx < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1;
  const tx = dx === 0 ? Infinity : size / Math.abs(dx);
  const tz = dz === 0 ? Infinity : size / Math.abs(dz);
  let nextX = dx === 0 ? Infinity : ((a + sx * .5) * size - x) / dx;
  let nextZ = dz === 0 ? Infinity : ((b + sz * .5) * size - z) / dz;
  for (let i = 0; i < limit; i++) {
    if (nextX <= nextZ) {
      a += sx;
      if (visit(a, b, sx, 0, nextX)) return;
      nextX += tx;
    } else {
      b += sz;
      if (visit(a, b, 0, sz, nextZ)) return;
      nextZ += tz;
    }
  }
}
