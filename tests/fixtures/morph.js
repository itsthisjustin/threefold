// Morph targets: a geometry feature.
//
// Three.js morph targets are per-vertex position (and normal) deltas played
// by weight. The Defold backend has no morph pipeline, so a mesh with
// non-zero weights cannot be represented faithfully; normalize() reports it
// as an error instead of drawing the wrong shape silently. A mesh whose
// morphs exist but have zero influence is a warning: the base shape is drawn.
// This fixture pins both behaviours.
import * as THREE from 'three';

export const id = 'morph_fixture';
export const params = { played: { type: 'boolean', default: true, description: 'Include the mesh whose morph target has non-zero influence (an error).' } };
export const views = { front: { eye: [0, 0.4, 1.6], target: [0, 0.25, 0], fov: 50 } };

export default function ({ played = true } = {}) {
  const g = new THREE.Group();
  const geo = () => {
    const b = new THREE.BoxGeometry(0.4, 0.4, 0.4, 2, 2, 2);
    const pos = b.attributes.position;
    const morph = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      morph[i * 3] = 0; morph[i * 3 + 1] = -pos.getY(i) * 0.6; morph[i * 3 + 2] = 0;
    }
    b.morphAttributes.position = [new THREE.BufferAttribute(morph, 3)];
    return b;
  };
  const meshes = [];
  if (played !== false) {
    const m = new THREE.Mesh(geo(), new THREE.MeshStandardMaterial({ color: 0xb0563a, roughness: 0.6 }));
    m.name = 'played';
    m.position.set(-0.35, 0.25, 0);
    m.morphTargetInfluences = [0.5];
    meshes.push(m);
  }
  const idle = new THREE.Mesh(geo(), new THREE.MeshStandardMaterial({ color: 0x3a6ab0, roughness: 0.6 }));
  idle.name = 'idle';
  idle.position.set(0.35, 0.25, 0);
  meshes.push(idle);
  g.add(...meshes);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 }));
  floor.position.y = -0.01; g.add(floor);
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1, 3, 4); g.add(sun);
  g.add(new THREE.HemisphereLight(0xdde6f0, 0x555048, 1.2));
  return g;
}