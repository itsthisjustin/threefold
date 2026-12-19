// Rigid joint rig with a baked clip: a drone hovering on
// a sampled track, with a camera mount joint attached to the body. The clip
// is produced by rig.bake() (offline sampling) and played by the same
// sampled-track runtime as imported clips.
import * as THREE from 'three';
import { rig, meta } from 'threefold/authoring';

export const id = 'rig_fixture';
export const views = { front: { eye: [0, 0.5, 1.6], target: [0, 0.35, 0], fov: 50 } };
export const tours = { default: [
  { wait: 0.5 },
  { assert: { animations: { hover: { playing: true } } } },
  { screenshot: 'hover' },
] };

export default function () {
  const r = rig({ id: 'drone' });
  const body = r.joint('body', { position: [0, 0.35, 0] });
  const cam = r.joint('camera_mount', { parent: body, position: [0, 0.05, 0.12] });
  // the body: a box with four rotor stubs
  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.22), new THREE.MeshStandardMaterial({ color: 0x3a6ab0, roughness: 0.5 }));
  body.add(shell);
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    const rotor = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 16), new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.4 }));
    rotor.position.set(x * 0.13, 0.04, z * 0.13);
    body.add(rotor);
  }
  const lens = new THREE.Mesh(new THREE.SphereGeometry(0.03, 16, 12), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 }));
  cam.add(lens);
  // a baked hover: the body rises and falls, the mount tilts
  r.bake('hover', 2, (t) => {
    body.position.y = 0.35 + Math.sin(t * Math.PI * 2) * 0.04;
    cam.rotation.x = Math.sin(t * Math.PI * 2) * 0.15;
  });
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2, 0.02, 1.2), new THREE.MeshStandardMaterial({ color: 0x8a8a8a, roughness: 0.9 }));
  floor.position.y = -0.01;
  const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(1, 3, 4);
  r.root.add(floor, sun, new THREE.HemisphereLight(0xdde6f0, 0x555048, 1.2));
  r.root.animations = r.clips;
  r.root.userData.threefold = { autoplay: ['hover'] };
  return r.root;
}