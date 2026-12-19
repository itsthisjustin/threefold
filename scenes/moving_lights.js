// Lights that move: a PointLight carried round a
// room on an animated arm and a SpotLight on a turning turret, beside static
// lights. A light inside an object that moves goes with it in the native
// game (threefold.runtime.lights re-lists it in the light grid each frame).
//
//   bin/threefold compare scenes/moving_lights.js --tour sweep --max-changed 0.01
//
// The tour holds both clips at three times on both targets; a light left
// where it was authored shows up as a lit patch in the wrong place.
import * as THREE from 'three';

export const id = 'moving_lights';
export const views = {
  room: { eye: [0, 2.6, 4.4], target: [0, 0.6, 0], fov: 55 },
  overhead: { eye: [0.01, 6.5, 0.6], target: [0, 0, 0], fov: 55 },
};

const std = (color, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });

export default function movingLights() {
  const root = new THREE.Group();
  const floor = new THREE.Mesh(new THREE.BoxGeometry(6, 0.1, 6), std(0xb8b4ac)); floor.position.y = -0.05; root.add(floor);
  const wallM = std(0xd8d4cc);
  for (const [x, z, w, d] of [[0, -3, 6, 0.1], [-3, 0, 0.1, 6], [3, 0, 0.1, 6]]) {
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 2.4, d), wallM); wall.position.set(x, 1.2, z); root.add(wall);
  }
  for (const [x, z] of [[-1.6, -1.2], [1.4, 1.1], [0.2, -1.8]]) {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.6, 0.4), std(0x7a8a9a, 0.6)); box.position.set(x, 0.3, z); root.add(box);
  }
  root.add(new THREE.HemisphereLight(0xdde6f0, 0x403a34, 0.25));
  // a static light for contrast
  const fixed = new THREE.PointLight(0x80b0ff, 2.5, 3.5); fixed.position.set(-2.4, 1.6, 2.2); root.add(fixed);

  // a lamp on an arm turning round the room's centre
  const arm = new THREE.Group(); arm.name = 'arm';
  const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffb060, emissiveIntensity: 1 }));
  lamp.position.set(1.8, 0.9, 0); arm.add(lamp);
  const warm = new THREE.PointLight(0xffb060, 6, 4.5); warm.name = 'warm'; warm.position.set(1.8, 0.9, 0); arm.add(warm);
  root.add(arm);

  // a turret sweeping a spot light across the back wall
  const turret = new THREE.Group(); turret.name = 'turret'; turret.position.set(0, 1.9, 2.2);
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.3), std(0x333333, 0.5)); turret.add(head);
  const beam = new THREE.SpotLight(0xffffff, 40, 9, THREE.MathUtils.degToRad(14), 0.3); beam.name = 'beam';
  beam.position.set(0, 0, -0.16);
  beam.target.position.set(0, -0.55, -1); turret.add(beam, beam.target);
  root.add(turret);

  const yaw = (name, k) => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), k).toArray();
  const orbit = new THREE.AnimationClip('orbit', 8, [new THREE.QuaternionKeyframeTrack('arm.quaternion', [0, 2, 4, 6, 8],
    [0, 1, 2, 3, 4].flatMap((k) => yaw('arm', (k * Math.PI) / 2)))]);
  const sweep = new THREE.AnimationClip('sweep', 4, [new THREE.QuaternionKeyframeTrack('turret.quaternion', [0, 2, 4],
    [yaw('t', 0.6), yaw('t', -0.6), yaw('t', 0.6)].flat())]);
  root.animations = [orbit, sweep];
  return root;
}

export const autoplay = ['orbit', 'sweep'];

const at = (t) => [{ animation: { clip: 'orbit', time: t * 2 } }, { animation: { clip: 'sweep', time: t } }];
export const tours = {
  sweep: [
    { view: 'room' },
    ...at(0.0), { screenshot: 'start' },
    ...at(1.0), { screenshot: 'quarter' },
    ...at(2.5), { view: 'overhead' }, { screenshot: 'later' },
  ],
};
