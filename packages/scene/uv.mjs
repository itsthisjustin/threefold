// UV re-projection for textures authored in meters, on request
// (userData.threefold.uv on a material or mesh). Three.js primitives carry
// 0..1 UVs per face, so a 3 m wall and a 0.3 m drawer front would show a
// texture once each.
//   box    planar coordinates in meters, in the object's scaled local space:
//          each triangle is projected along its dominant normal axis, and U
//          runs along whichever in-plane axis is longer for the whole mesh,
//          so grain follows boards, rails and pipes.
//   world  for building surfaces (brick, tile, plaster): courses stay level
//          and line up across separate pieces and around corners; UVs come
//          from world coordinates, with V up.
//   keep   the geometry's own UVs (the default).
// The compiler and the browser preview both call these, so they match.

import * as THREE from 'three';

export function applyBoxUVs(geometry, scale = new THREE.Vector3(1, 1, 1)) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = g.attributes.position;
  g.computeBoundingBox();
  const size = new THREE.Vector3(); g.boundingBox.getSize(size).multiply(scale);
  const uv = new Float32Array(pos.count * 2);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  const axes = ['x', 'y', 'z'];
  for (let t = 0; t < pos.count; t += 3) {
    a.fromBufferAttribute(pos, t).multiply(scale);
    b.fromBufferAttribute(pos, t + 1).multiply(scale);
    c.fromBufferAttribute(pos, t + 2).multiply(scale);
    n.subVectors(c, b).cross(a.clone().sub(b));
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const dom = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
    let [p, q] = axes.filter((_, i) => i !== dom);
    if (size[q] > size[p]) [p, q] = [q, p]; // U along the longer extent
    for (let k = 0; k < 3; k++) {
      const v = [a, b, c][k];
      uv[(t + k) * 2] = v[p];
      uv[(t + k) * 2 + 1] = v[q];
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** UV mode for a mesh: the explicit userData.threefold.uv, else the geometry's own UVs. */
export function uvModeFor(explicit) {
  return explicit || 'keep';
}

/**
 * World projection: positions are taken through `matrixWorld`. Vertical faces
 * get U along the wall (as seen from the side the face points to) and V = world
 * height; horizontal faces get U = x, V = -z. Courses stay level on every wall.
 */
export function applyWorldUVs(geometry, matrixWorld) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const pos = g.attributes.position;
  const uv = new Float32Array(pos.count * 2);
  const w = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const n = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t < pos.count; t += 3) {
    for (let k = 0; k < 3; k++) w[k].fromBufferAttribute(pos, t + k).applyMatrix4(matrixWorld);
    n.crossVectors(e1.subVectors(w[1], w[0]), e2.subVectors(w[2], w[0])).normalize();
    const vertical = Math.abs(n.y) < 0.7;
    // right-hand direction when facing the surface: cross(up, n) = (nz, 0, -nx)
    let tx = n.z, tz = -n.x;
    const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    for (let k = 0; k < 3; k++) {
      const v = w[k];
      uv[(t + k) * 2] = vertical ? v.x * tx + v.z * tz : v.x;
      uv[(t + k) * 2 + 1] = vertical ? v.y : -v.z;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
