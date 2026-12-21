// Calibration fixture for local AO (packages/compiler/ao.mjs): small objects in a
// corner, under sky light only plus a weak sun, so ambient occlusion is what
// you see. Compare both targets; THREEFOLD_NO_AO=1 for the same without AO.
//
//   threefold compare tests/fixtures/ao.js --views corner,radio

import * as THREE from 'three';
import { builder } from 'threefold/authoring';
import radio from '../../assets/electronics/radio.js';
import table from '../../assets/furniture/table.js';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  paintCream: new THREE.MeshStandardMaterial({ color: 0xe0d9c2, roughness: 0.6, metalness: 0 }),
  paintWhite: new THREE.MeshStandardMaterial({ color: 0xe6e6e0, roughness: 0.6, metalness: 0 }),
};

export const id = 'ao_fixture';
export const ao = true;
export const views = {
  corner: { eye: [1.6, 1.3, 1.6], target: [-0.2, 0.5, -0.2], fov: 55 },
  radio: { eye: [0.55, 1.05, 0.55], target: [0.05, 0.85, -0.1], fov: 40 },
};

export default function aoFixture() {
  const b = builder();
  const wall = MAT.paintWhite, floor = MAT.concrete;
  b.box(floor, [0.5, -0.05, 0.5], 3, 0.1, 3, { name: 'floor' });
  b.box(wall, [-1, 1.2, 0.5], 0.1, 2.4, 3, { name: 'wall_left' });
  b.box(wall, [0.5, 1.2, -1], 3, 2.4, 0.1, { name: 'wall_back' });
  // a few small blocks: contact shadows between them and on the floor
  for (const [x, z, s] of [[-0.6, -0.6, 0.3], [-0.25, -0.6, 0.2], [-0.6, -0.25, 0.15]]) b.box(MAT.paintCream, [x, s / 2, z], s, s, s, { bevel: 0.004 });
  b.at([0.1, 0, -0.1], () => {
    const t = b.add(table({ width: 0.8, depth: 0.5, height: 0.76 }));
    const r = b.add(radio());
    r.position.set(0, t.userData.top, 0);
  });
  b.add(new THREE.HemisphereLight(0xdfe8f5, 0x6f6a62, 1.6));
  const sun = new THREE.DirectionalLight(0xfff2e0, 0.6);
  sun.position.set(3, 5, 2);
  b.add(sun);
  return b.root;
}
