// Point and spot lights as data: a float texture the fragment shader reads,
// with a world-space grid of cells listing the lights that reach each cell
// (clustered forward shading, clustered in world space). Any number of lights;
// a pixel loops only over the lights of its cell. Built here, at compile
// time, so it is deterministic and testable; the runtime only uploads it and
// rewrites a light's colour texel when a script changes it.
//
// Texture: RGBA32F, LIGHT_TEX_WIDTH texels per row, read with texelFetch by
// linear texel index i -> (i % W, i / W):
//   light k, texels 4k .. 4k+3:  (position, range) (sRGB colour, intensity)
//                                (beam direction, cos angle | -2 = point) (cos inner, 0, 0, 0)
//   cell c, texel cell_base + c: (offset into the index list, count,
//                                 offset of its moving lights, their count)
//   index j, texel index_base + floor(j / 4), component j % 4: a light number
//
// Moving lights (in an object that moves: animated, scripted, a motion
// group) are left out of the static lists. The runtime
// (threefold.runtime.lights) moves their texels every frame and lists them
// in the cells their range reaches, in index space reserved after the static
// lists (`reserve`: enough for every cell each one could reach at once).
import * as THREE from 'three';

export const LIGHT_TEX_WIDTH = 256;
export const MAX_PER_CELL = 128;       // the shader's loop bound
const MAX_CELLS = 16384;

/** Does a light reach an axis-aligned box? Range sphere, then (spots) a cone-sphere test. */
function reaches(L, box) {
  const p = new THREE.Vector3(...L.position);
  if (L.radius > 0 && box.distanceToPoint(p) > L.radius) return false;
  if (L.type !== 'spot' || box.containsPoint(p)) return true;
  const sphere = box.getBoundingSphere(new THREE.Sphere());
  const v = sphere.center.clone().sub(p);
  const d = v.length();
  if (d <= sphere.radius) return true;
  const angle = Math.acos(Math.min(1, Math.max(-1, v.dot(new THREE.Vector3(...L.direction)) / d)));
  return angle <= Math.acos(L.cos_outer) + Math.asin(Math.min(1, sphere.radius / d));
}

/**
 * lights: lighting.point_lights (position, radius, color, intensity, type, direction, cos_outer, cos_inner)
 * bounds: THREE.Box3 of the scene's geometry. Returns null when there are no lights.
 */
export function buildLightGrid(lights, bounds, diag = () => {}) {
  if (!lights.length) return null;
  const box = bounds.clone().expandByScalar(0.5);
  const size = box.getSize(new THREE.Vector3());
  // cells of at least 0.5 m, at most MAX_CELLS of them
  let cell = Math.max(0.5, Math.max(size.x, size.y, size.z) / 32);
  const dimsFor = (c) => [size.x, size.y, size.z].map((s) => Math.max(1, Math.ceil(s / c)));
  let dims = dimsFor(cell);
  while (dims[0] * dims[1] * dims[2] > MAX_CELLS) { cell *= 1.25; dims = dimsFor(cell); }
  const [nx, ny, nz] = dims;
  const lists = [];
  const fixed = lights.map((L, i) => (L.moving ? -1 : i)).filter((i) => i >= 0);
  let worst = 0;
  const cb = new THREE.Box3();
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    cb.min.set(box.min.x + x * cell, box.min.y + y * cell, box.min.z + z * cell);
    cb.max.copy(cb.min).addScalar(cell);
    const list = [];
    for (const i of fixed) if (reaches(lights[i], cb)) list.push(i);
    if (list.length > MAX_PER_CELL) {
      // keep the strongest at the cell's centre
      const c = cb.getCenter(new THREE.Vector3());
      list.sort((a, b) => lights[b].intensity / Math.max(c.distanceToSquared(new THREE.Vector3(...lights[b].position)), 0.25)
        - lights[a].intensity / Math.max(c.distanceToSquared(new THREE.Vector3(...lights[a].position)), 0.25));
      list.length = MAX_PER_CELL;
    }
    worst = Math.max(worst, list.length);
    lists.push(list);
  }
  const over = lists.filter((l) => l.length >= MAX_PER_CELL).length;
  if (over) diag('warning', 'light-limit', null, `${over} light-grid cell(s) are reached by more than ${MAX_PER_CELL} lights; each keeps the ${MAX_PER_CELL} strongest`);

  const cellBase = lights.length * 4;
  const indexBase = cellBase + lists.length;
  const indices = [];
  const cells = [];   // sparse: [cell, offset, count] for cells with lights
  lists.forEach((l, c) => { if (l.length) { cells.push(c, indices.length, l.length); indices.push(...l); } });
  // index space for the moving lights: the cells a range sphere can span (all of them for an unlimited range)
  let reserve = 0;
  for (const L of lights) if (L.moving) {
    reserve += L.radius > 0 ? Math.min(nx * ny * nz, [nx, ny, nz].reduce((a, n) => a * Math.min(n, Math.ceil((2 * L.radius) / cell) + 1), 1)) : nx * ny * nz;
  }
  const texels = indexBase + Math.ceil((indices.length + reserve) / 4);
  const height = Math.max(1, Math.ceil(texels / LIGHT_TEX_WIDTH));
  const data = [];
  for (const L of lights) {
    const spot = L.type === 'spot';
    data.push(...L.position, L.radius || 0, ...L.color, L.intensity,
      ...(spot ? L.direction : [0, 0, 0]), spot ? L.cos_outer : -2, spot ? L.cos_inner : 0, 0, 0, 0);
  }
  const r = (v) => +v.toFixed(6);
  return {
    width: LIGHT_TEX_WIDTH, height, count: lights.length,
    grid_min: [...box.min.toArray().map(r), r(cell)], grid_dims: [nx, ny, nz, 0],
    layout: [cellBase, indexBase, LIGHT_TEX_WIDTH, lights.length],
    lights: data.map(r), cells, indices, reserve,
    stats: { cells: lists.length, lit_cells: cells.length / 3, max_per_cell: worst, indices: indices.length, moving: lights.filter((L) => L.moving).length },
  };
}
