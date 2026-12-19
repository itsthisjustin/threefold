// Three Piñata by Daniel Greenheck (MIT). Author-time fracture, independent
// of animation, gameplay and runtime physics.
import * as THREE from 'three';
import { rng } from 'threefold/authoring';
import { DestructibleMesh, FractureOptions } from '@dgreenheck/three-pinata';

export const fractureCredit =
  'Three Piñata © 2023 Daniel Greenheck (MIT) https://github.com/dgreenheck/three-pinata';

// Three Piñata accepts explicit cell centres. Reject samples outside the
// object instead of clamping them to an edge. Coincident centres at a corner
// otherwise produce zero-length bisectors and unbounded subdivision.
function impactCells(size, point, radius, mode, count, seed) {
  const r = rng(seed);
  const axes = ['x', 'y', 'z'].sort((a, b) => size[a] - size[b]);
  const fixed = mode === 'pane' && axes.shift();
  const spread = radius ?? size[axes[0]] * 0.3;
  const spacing = size[axes[0]] * 0.09 / Math.pow(count, 1 / axes.length);
  const cells = [];
  for (let i = 0; i < count; i++) {
    const p = new THREE.Vector3();
    if (fixed) p[fixed] = size[fixed] / 2;
    for (let trial = 0; ; trial++) {
      // Mix small pieces at the impact with larger, more distant pieces.
      // Fall back to uniform sampling for a tiny or very large radius.
      if (i % 5 < 3 && trial < 32) {
        const distance = spread * r.float() ** 1.5;
        const angle = r.range(0, 2 * Math.PI);
        const v = fixed ? 0 : r.range(-1, 1);
        const width = distance * Math.sqrt(1 - v * v);
        const [a, b, c] = axes;
        p[a] = point[a] + width * Math.cos(angle);
        p[b] = point[b] + width * Math.sin(angle);
        if (c) p[c] = point[c] + distance * v;
        if (axes.some((axis) => p[axis] <= 0 || p[axis] >= size[axis])) continue;
      } else {
        for (const axis of axes) p[axis] = r.range(0, size[axis]);
      }
      if (cells.every((other) => other.distanceToSquared(p) >= spacing * spacing)) break;
    }
    cells.push(p);
  }
  return cells;
}

/**
 * Split a static single-material mesh into ordinary meshes with local pivots.
 * The returned group can take the place of the source under its existing parent.
 * Impact coordinates and radius use the geometry's local units, before scaling.
 */
export function fractureMesh(
  mesh,
  { seed = 1, pieces = 12, mode = 'solid', impact, radius, inside = mesh?.material } = {},
) {
  if (
    !mesh?.isMesh ||
    mesh.isSkinnedMesh ||
    mesh.isInstancedMesh ||
    !mesh.material?.isMaterial ||
    !inside?.isMaterial
  )
    throw new TypeError('Expected one static mesh with an outside and an inside material');
  const geometry = mesh.geometry;
  if (
    !geometry.attributes.position ||
    Object.keys(geometry.morphAttributes).length ||
    ['position', 'normal', 'uv'].some((k) => geometry.attributes[k]?.isInterleavedBufferAttribute)
  )
    throw new TypeError('Expected ordinary, static BufferGeometry attributes');
  if (!Number.isSafeInteger(pieces) || pieces < 2 || pieces > 128)
    throw new RangeError('Use 2 to 128 pieces');
  if (!Number.isSafeInteger(seed) || seed < 1 || seed > 0xffffffff)
    throw new RangeError('Expected a positive 32-bit seed');
  if (!['solid', 'pane'].includes(mode)) throw new RangeError('Choose solid or pane fracture');
  if (
    impact !== undefined &&
    (!Array.isArray(impact) || impact.length !== 3 || !impact.every(Number.isFinite))
  )
    throw new TypeError('Impact must be a local [x, y, z] coordinate');
  if (radius !== undefined && (!impact || !Number.isFinite(radius) || radius <= 0))
    throw new RangeError('A positive radius requires an impact point');
  const length = geometry.index?.count ?? geometry.attributes.position.count;
  if (geometry.drawRange.start || geometry.drawRange.count < length)
    throw new RangeError('Fracture requires the complete surface, without a partial draw range');
  const copy = geometry.clone();
  // For one material all faces belong to the original exterior. Upstream
  // treats two groups as a mesh which has already been partially sliced.
  copy.clearGroups();
  if (!copy.attributes.normal) copy.computeVertexNormals();
  copy.computeBoundingBox();
  const dims = copy.boundingBox.getSize(new THREE.Vector3());
  if (!dims.toArray().every((n) => Number.isFinite(n) && n > 0))
    throw new RangeError('Fracture requires a solid with nonzero thickness');
  const hit = impact && new THREE.Vector3(...impact);
  if (hit && !copy.boundingBox.clone().expandByScalar(1e-6 * dims.length()).containsPoint(hit))
    throw new RangeError('Impact must lie inside the local bounds of the mesh');
  // The library's vertex matching assumes nonnegative coordinates. Shift
  // the working copy into that frame to preserve both sides of e.g. a square
  // tile centred at the origin. Restore the offset on the fragment pivots.
  const min = copy.boundingBox.min.clone();
  copy.translate(-min.x, -min.y, -min.z);
  const slicer = new DestructibleMesh(copy, mesh.material, inside);
  const shards = slicer.fracture(
    new FractureOptions({
      fragmentCount: pieces,
      seed,
      fractureMethod: 'voronoi',
      voronoiOptions: {
        mode: mode === 'pane' ? '2.5D' : '3D',
        projectionAxis: 'auto',
        seedPoints: hit && impactCells(dims, hit.sub(min), radius, mode, pieces, seed),
      },
    }),
  );
  const group = new THREE.Group();
  group.name = mesh.name || 'Fracture';
  group.userData.credit = fractureCredit;
  group.position.copy(mesh.position);
  group.quaternion.copy(mesh.quaternion);
  group.scale.copy(mesh.scale);
  if (!mesh.matrixAutoUpdate) {
    group.matrixAutoUpdate = false;
    group.matrix.copy(mesh.matrix);
  }
  const shared = inside === mesh.material;
  for (const shard of shards) {
    if (shared) shard.geometry.clearGroups();
    const part = new THREE.Mesh(shard.geometry, shared ? inside : shard.material);
    part.name = 'shard_' + group.children.length;
    part.position.copy(shard.position).add(min);
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    group.add(part);
  }
  return group;
}
