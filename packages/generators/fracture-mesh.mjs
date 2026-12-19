// Three Piñata by Daniel Greenheck (MIT). Author-time fracture, independent
// of animation, gameplay and runtime physics.
import * as THREE from 'three';
import { DestructibleMesh, FractureOptions } from '@dgreenheck/three-pinata';

export const fractureCredit =
  'Three Piñata © 2023 Daniel Greenheck (MIT) https://github.com/dgreenheck/three-pinata';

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
  const copy = geometry.clone();
  if (!copy.attributes.normal) copy.computeVertexNormals();
  copy.computeBoundingBox();
  const dims = copy.boundingBox.getSize(new THREE.Vector3());
  if (!dims.toArray().every((n) => Number.isFinite(n) && n > 0))
    throw new RangeError('Fracture requires a solid with nonzero thickness');
  const slicer = new DestructibleMesh(copy, mesh.material, inside);
  const shards = slicer.fracture(
    new FractureOptions({
      fragmentCount: pieces,
      seed,
      fractureMethod: 'voronoi',
      voronoiOptions: {
        mode: mode === 'pane' ? '2.5D' : '3D',
        projectionAxis: 'auto',
        impactPoint: impact && new THREE.Vector3(...impact),
        impactRadius: radius,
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
  for (const shard of shards) {
    const part = new THREE.Mesh(shard.geometry, shard.material);
    part.name = 'shard_' + group.children.length;
    part.position.copy(shard.position);
    part.castShadow = mesh.castShadow;
    part.receiveShadow = mesh.receiveShadow;
    group.add(part);
  }
  return group;
}
