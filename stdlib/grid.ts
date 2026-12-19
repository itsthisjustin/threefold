// Amanatides–Woo traversal. Coordinates are in cells, time is in the
// caller's units. Return true from visit to stop at the first solid cell.
export type VisitCell = (this: void, x: number, y: number, z: number, enter: number, exit: number) => boolean | void

/** Visit the nonempty intervals of origin + t * velocity, 0 <= t < limit.
 * At an edge or corner advance every tied axis. A stationary axis belongs
 * to floor(origin), including when the origin is exactly on a grid plane. */
export function walkGrid(
  x: number, y: number, z: number, dx: number, dy: number, dz: number,
  limit: number, visit: VisitCell,
): boolean {
  if (!(limit > 0 && limit < Infinity)) return false
  if (!(Math.max(Math.abs(x), Math.abs(y), Math.abs(z), Math.abs(dx), Math.abs(dy), Math.abs(dz)) < Infinity)) return false
  const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz)
  let i = dx < 0 ? Math.ceil(x) - 1 : Math.floor(x)
  let j = dy < 0 ? Math.ceil(y) - 1 : Math.floor(y)
  let k = dz < 0 ? Math.ceil(z) - 1 : Math.floor(z)
  const tx = dx === 0 ? Infinity : Math.abs(1 / dx)
  const ty = dy === 0 ? Infinity : Math.abs(1 / dy)
  const tz = dz === 0 ? Infinity : Math.abs(1 / dz)
  let a = dx === 0 ? Infinity : (i + (dx > 0 ? 1 : 0) - x) / dx
  let b = dy === 0 ? Infinity : (j + (dy > 0 ? 1 : 0) - y) / dy
  let c = dz === 0 ? Infinity : (k + (dz > 0 ? 1 : 0) - z) / dz
  let enter = 0
  while (enter < limit) {
    const end = Math.min(a, b, c, limit)
    if (!(end > enter)) return false // no representable progress
    if (visit(i, j, k, enter, end)) return true
    if (end === limit) break
    if (a === end) { i += sx; a += tx }
    if (b === end) { j += sy; b += ty }
    if (c === end) { k += sz; c += tz }
    enter = end
  }
  return false
}
