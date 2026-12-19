// Calibration fixture: a white floor and wall lit only by one point light
// (Three.js units: candela, inverse-square falloff with a range window).
import * as THREE from 'three';
export const id = 'point_light_calibration';
export const stage = false;   // lit by its one point light only
export const views = { front: { eye: [0, 1.2, 3.2], target: [0, 0.8, 0], fov: 50 } };
export default function () {
  const g = new THREE.Group();
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(4, 0.02, 3), m); floor.position.set(0, -0.01, 0);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(4, 2.5, 0.02), m); wall.position.set(0, 1.25, -1.5);
  const lamp = new THREE.PointLight(0xffffff, 6, 9); lamp.position.set(0, 2.0, 0);
  g.add(floor, wall, lamp);
  return g;
}
