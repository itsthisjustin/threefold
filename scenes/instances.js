// One material and one geometry. Compare the baked Defold batch to native Three.js instances.
import * as THREE from 'three';

export const id = 'instances';
export const stage = false;
export const views = { palette: { eye: [0, 2.6, 5], target: [0, 0.5, 0], fov: 32 } };

export default function palette() {
  const root = new THREE.Group();
  const colors = [0xee5048, 0xffad37, 0x4ac590, 0x378dda, 0x9961d2];
  const bars = new THREE.InstancedMesh(new THREE.BoxGeometry(0.7, 1, 0.7),
    new THREE.MeshStandardMaterial({ roughness: 0.8 }), colors.length);
  bars.name = 'bars';
  colors.forEach((color, i) => {
    const height = 0.5 + i * 0.25;
    bars.setMatrixAt(i, new THREE.Matrix4().makeScale(1, height, 1).setPosition(i - 2, height / 2, 0));
    bars.setColorAt(i, new THREE.Color(color));
  });
  const sun = new THREE.DirectionalLight(0xffffff, 2);
  sun.position.set(-3, 5, 2);
  root.add(bars, sun, new THREE.AmbientLight(0xffffff, 1));
  return root;
}
