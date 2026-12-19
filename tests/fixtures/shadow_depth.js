// Two casters on opposite sides of the light frustum's depth midpoint.
// Both must cast short shadows to screen-right on a uniformly lit floor.
// A diagonal split across the floor indicates a clip-depth mismatch.
import * as THREE from 'three';
export const id = 'shadow_depth';
export const views = { front: { eye: [3, 4, 7], target: [0, 0, 0], fov: 50 } };

export default function () {
  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-0.5, 1, 0.64);
  sun.castShadow = true;
  scene.add(sun, new THREE.AmbientLight(0xffffff, 0.42));
  function box(x, y, z, width, height, color) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, width),
      new THREE.MeshStandardMaterial({ color }));
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
  }
  box(0, -0.1, 0, 8, 0.2, 0xcccccc);
  box(-1, 0.5, 1, 0.7, 1, 0xdb6622);
  box(1, 0.6, -1, 0.7, 1.2, 0xdb6622);
  return scene;
}
