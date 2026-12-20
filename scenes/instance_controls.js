// bin/threefold tour scenes/instance_controls.js --tour edit
import * as THREE from 'three';
import palette from './instances.js';

export const id = 'instance_controls';
export const views = { bars: { eye: [2, 3, 6.5], target: [0, 0.75, 0], fov: 32 } };
const rest = {
  instances: { bars: {
    2: { position: [0, 0.5, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1], color: [74 / 255, 197 / 255, 144 / 255], visible: true },
    3: { visible: true },
  } },
  objects: { bars: { count: 5, changed: false } },
};
export const tours = {
  edit: [
    { view: 'bars' }, { assert: rest }, { screenshot: 'rest' },
    { interact: 'bars', expect: { result: 'changed' } },
    { assert: { instances: { bars: {
      2: { position: [0, 1, 0], rotation: [0, 0.382683, 0, 0.92388], scale: [1, 2, 1], color: [1, 0.25, 0.65] },
      3: { visible: false },
    } } } },
    { screenshot: 'edited' },
    { interact: 'bars', expect: { result: 'hidden' } },
    { assert: { instances: { bars: { 2: { visible: false }, 3: { visible: false } } } } },
    { screenshot: 'hidden' },
    { reset: true }, { view: 'bars' }, { assert: rest }, { screenshot: 'restored' },
  ],
};

export default function scene() {
  const root = palette();
  const bars = root.getObjectByName('bars');
  bars.userData.threefold = { id: 'bars', instances: 'dynamic', script: './scripts/instances.ts' };
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6, 0.12, 3), new THREE.MeshStandardMaterial({ color: 0xc4ccd2 }));
  floor.position.y = -0.06;
  root.add(floor);
  return root;
}
