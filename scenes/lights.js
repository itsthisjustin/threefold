// The many-lights fixture: more point and spot lights
// than any fixed slot count, all rendered. Point and spot lights go into a
// light texture with a world-space grid (packages/compiler/lightgrid.mjs); a
// pixel shades the lights listed for its cell.
//
//   bin/threefold compare scenes/lights.js
//
// A 20 m corridor: 12 coloured ceiling lights with limited range, three spot
// lights on the wall with different cones and penumbras, no sun.
import * as THREE from 'three';
import { builder } from 'threefold/authoring';

// Materials: plain Three.js, one instance each so meshes that share one batch together.
const MAT = {
  concrete: new THREE.MeshStandardMaterial({ color: 0x8c8c87, roughness: 0.9, metalness: 0 }),
  metalBrass: new THREE.MeshStandardMaterial({ color: 0xb59447, roughness: 0.3, metalness: 0.9 }),
  metalSteel: new THREE.MeshStandardMaterial({ color: 0x9ea1a6, roughness: 0.35, metalness: 0.9 }),
  paintBlue: new THREE.MeshStandardMaterial({ color: 0x597399, roughness: 0.6, metalness: 0 }),
  plasterWhite: new THREE.MeshStandardMaterial({ color: 0xdedbd4, roughness: 0.85, metalness: 0 }),
  woodOak: new THREE.MeshStandardMaterial({ color: 0x8c6642, roughness: 0.78, metalness: 0 }),
};

export const id = 'lights_test';
export const description = 'Twelve point lights and three spot lights along a corridor, no sun.';
export const views = {
  corridor: { eye: [0, 1.6, 9.5], target: [0, 1.0, -4], fov: 60 },
  spots: { eye: [0.6, 1.5, 2.5], target: [-1.4, 1.2, -1], fov: 55 },
  far_end: { eye: [0, 1.6, -4], target: [0, 1.0, -10], fov: 60 },
};

const COLORS = [0xff4433, 0xffaa33, 0xffee55, 0x66ff66, 0x33ddff, 0x4466ff, 0xaa55ff, 0xff55cc, 0xffffff, 0xff8844, 0x88ffcc, 0xccccff];

export default function lightsTest() {
  const b = builder();
  const wall = MAT.plasterWhite, floor = MAT.concrete;
  b.floor(floor, [-1.5, -10, 1.5, 10], 0, 0.1);
  b.floor(wall, [-1.5, -10, 1.5, 10], 2.6, 0.1);
  b.wall(wall, [-1.5, -10], [-1.5, 10], 2.6, 0.1);
  b.wall(wall, [1.5, -10], [1.5, 10], 2.6, 0.1);
  b.wall(wall, [-1.5, -10], [1.5, -10], 2.6, 0.1);
  COLORS.forEach((c, i) => {
    const z = -9 + i * (18 / 11);
    const L = new THREE.PointLight(c, 3.5, 3.2, 2);
    L.position.set(i % 2 ? 0.6 : -0.6, 2.3, z);
    b.add(L);
    b.box(MAT.metalSteel, [L.position.x, 2.53, z], 0.16, 0.04, 0.16);
  });
  // spot lights on the left wall, aimed down and across
  [[-6, 25, 0.1], [-1, 18, 0.6], [4, 35, 0.3]].forEach(([z, deg, pen], i) => {
    const s = new THREE.SpotLight(0xfff0d8, 30, 8, THREE.MathUtils.degToRad(deg), pen, 2);
    s.position.set(-1.35, 2.2, z);
    s.target.position.set(0.6, 0, z + 0.3);
    b.add(s); b.add(s.target);
    b.box(MAT.metalBrass, [-1.4, 2.2, z], 0.1, 0.1, 0.1);
  });
  b.box(MAT.paintBlue, [0.5, 0.4, -2], 0.5, 0.8, 0.5, { bevel: 0.01 });
  b.box(MAT.woodOak, [-0.6, 0.3, 3], 0.6, 0.6, 0.6, { bevel: 0.01 });
  b.add(new THREE.HemisphereLight(0x8090a0, 0x302820, 0.15));
  return b.root;
}
